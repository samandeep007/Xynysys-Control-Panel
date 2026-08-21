import { Router } from 'express';
import CalendarEvent from '../models/CalendarEvent.js';
import Notification from '../models/Notification.js';
import User from '../models/User.js';
import Team from '../models/Team.js';
import { auth } from '../middleware/auth.js';
import { canAccessProject } from '../utils/projectAccess.js';
import { managedTeamIds } from '../utils/workforceAccess.js';

const r = Router();
r.use(auth);
const id=v=>String(v?._id||v||'');

async function teamScope(user){
  if(user.role==='Admin')return null;
  if(user.role==='Project Manager')return new Set(await managedTeamIds(user));
  if(user.role==='Lead'&&user.team)return new Set([id(user.team)]);
  return new Set();
}

async function validateEventTargets(user,{visibility,team,assignees=[],project}){
  if(user.role==='Auditor')return {ok:false,status:403,message:'Auditor access is read-only.'};
  if(!['organization','team','private'].includes(visibility))return {ok:false,status:400,message:'Invalid calendar visibility.'};
  if(visibility==='organization'&&user.role!=='Admin')return {ok:false,status:403,message:'Only Admin can create organization-wide events.'};

  let effectiveTeam=null;
  if(visibility==='team'){
    if(!['Admin','Project Manager','Lead'].includes(user.role))return {ok:false,status:403,message:'Your role cannot create team calendar events.'};
    if(user.role==='Admin'){
      if(!team)return {ok:false,status:400,message:'Choose a team for a team-visible event.'};
      const exists=await Team.exists({_id:team,active:true});
      if(!exists)return {ok:false,status:404,message:'Team not found.'};
      effectiveTeam=team;
    }else{
      const scope=await teamScope(user);
      const requested=id(team||user.team);
      if(!requested||!scope.has(requested))return {ok:false,status:403,message:'This team is outside your authorized scope.'};
      effectiveTeam=requested;
    }
  }

  if(project){
    const access=await canAccessProject(user,project);
    if(!access.project)return {ok:false,status:404,message:'Project not found.'};
    if(!access.allowed)return {ok:false,status:403,message:'This project is outside your authorized scope.'};
  }

  const unique=[...new Set((assignees||[]).filter(Boolean).map(String))];
  if(unique.length&&user.role!=='Admin'){
    const people=await User.find({_id:{$in:unique},active:true}).select('_id team').lean();
    if(people.length!==unique.length)return {ok:false,status:400,message:'One or more assignees are unavailable.'};
    if(['Member','Intern'].includes(user.role)){
      if(unique.some(x=>x!==id(user._id)))return {ok:false,status:403,message:'Employees can create private calendar items only for themselves.'};
    }else{
      const scope=await teamScope(user);
      const outside=people.find(person=>id(person._id)!==id(user._id)&&!scope.has(id(person.team)));
      if(outside)return {ok:false,status:403,message:'You can assign calendar events only within your authorized team scope.'};
    }
  }
  return {ok:true,effectiveTeam,assignees:unique};
}

async function canMutateEvent(user,event){
  if(user.role==='Auditor')return false;
  if(user.role==='Admin')return true;
  if(id(event.createdBy)===id(user._id))return true;
  if(!['Project Manager','Lead'].includes(user.role)||!event.team)return false;
  const scope=await teamScope(user);
  return scope.has(id(event.team));
}

r.get('/', async (req, res) => {
  const { from, to } = req.query;
  const dateFilter = {};
  if (from || to) {
    dateFilter.startAt = {};
    if (from) dateFilter.startAt.$gte = new Date(from);
    if (to) dateFilter.startAt.$lte = new Date(to);
  }
  const visibility=[{createdBy:req.user._id},{assignees:req.user._id}];
  if(req.user.role==='Admin'||req.user.role==='Auditor'){
    visibility.push({visibility:'organization'},{visibility:'team'});
  }else{
    const scope=await teamScope(req.user);
    if(scope.size)visibility.push({visibility:'team',team:{$in:[...scope]}});
  }
  const events=await CalendarEvent.find({...dateFilter,$or:visibility})
    .populate('project','name code').populate('team','name code')
    .populate('assignees','name employeeId avatarUrl').populate('createdBy','name employeeId').sort({startAt:1});
  res.json({events});
});

r.post('/',async(req,res)=>{
  const {title,description='',type='Other',startAt,endAt=null,allDay=false,project=null,team=null,assignees=[],visibility='private'}=req.body;
  if(!title?.trim()||!startAt)return res.status(400).json({message:'Title and start date are required.'});
  if(endAt&&new Date(endAt)<=new Date(startAt))return res.status(400).json({message:'End time must be after the start time.'});
  const check=await validateEventTargets(req.user,{visibility,team,assignees,project});
  if(!check.ok)return res.status(check.status).json({message:check.message});
  const event=await CalendarEvent.create({title:title.trim(),description,type,startAt,endAt,allDay,project,team:check.effectiveTeam,assignees:check.assignees,createdBy:req.user._id,visibility});
  let recipients=[];
  if(visibility==='organization')recipients=await User.find({active:true,_id:{$ne:req.user._id}}).select('_id').lean();
  else if(visibility==='team'&&check.effectiveTeam)recipients=await User.find({active:true,team:check.effectiveTeam,_id:{$ne:req.user._id}}).select('_id').lean();
  else recipients=check.assignees.filter(x=>x!==id(req.user._id)).map(_id=>({_id}));
  if(recipients.length){
    const notes=await Notification.insertMany(recipients.map(x=>({user:x._id,type:type==='Deadline'?'deadline':'task',title:`${type}: ${title}`,body:new Date(startAt).toLocaleString(),href:'/calendar'})));
    for(const note of notes)req.app.get('io')?.to(`user:${note.user}`).emit('notification:new',note);
  }
  res.status(201).json({event});
});

r.patch('/:id',async(req,res)=>{
  const event=await CalendarEvent.findById(req.params.id);if(!event)return res.status(404).json({message:'Event not found.'});
  if(!(await canMutateEvent(req.user,event)))return res.status(403).json({message:'You cannot edit this calendar event.'});
  const next={
    visibility:req.body.visibility??event.visibility,
    team:req.body.team??event.team,
    assignees:req.body.assignees??event.assignees,
    project:req.body.project??event.project
  };
  const check=await validateEventTargets(req.user,next);if(!check.ok)return res.status(check.status).json({message:check.message});
  const allowed=['title','description','type','startAt','endAt','allDay'];for(const key of allowed)if(Object.prototype.hasOwnProperty.call(req.body,key))event[key]=req.body[key];
  event.visibility=next.visibility;event.team=check.effectiveTeam;event.assignees=check.assignees;event.project=next.project||null;
  if(!event.title?.trim()||!event.startAt)return res.status(400).json({message:'Title and start date are required.'});
  if(event.endAt&&new Date(event.endAt)<=new Date(event.startAt))return res.status(400).json({message:'End time must be after the start time.'});
  await event.save();res.json({event});
});

r.delete('/:id',async(req,res)=>{
  const event=await CalendarEvent.findById(req.params.id);if(!event)return res.status(404).json({message:'Event not found.'});
  if(!(await canMutateEvent(req.user,event)))return res.status(403).json({message:'You cannot delete this calendar event.'});
  await event.deleteOne();res.json({ok:true});
});
export default r;
