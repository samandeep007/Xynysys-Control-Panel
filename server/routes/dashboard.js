import { Router } from 'express';
import { auth } from '../middleware/auth.js';
import Project from '../models/Project.js';
import Task from '../models/Task.js';
import Risk from '../models/Risk.js';
import Signoff from '../models/Signoff.js';
import Activity from '../models/Activity.js';
import CalendarEvent from '../models/CalendarEvent.js';
import User from '../models/User.js';
import { projectFilterFor } from '../utils/projectAccess.js';
import { managedTeamIds } from '../utils/workforceAccess.js';

const r = Router();

const clamp = n => Math.max(0, Math.min(100, Math.round(n || 0)));
const dayStart = d => { const x = new Date(d); x.setHours(0,0,0,0); return x; };
const dayEnd = d => { const x = new Date(d); x.setHours(23,59,59,999); return x; };

function buckets(days){
  const today = dayStart(new Date());
  return Array.from({length:days},(_,i)=>{
    const date = new Date(today); date.setDate(today.getDate()-(days-1-i));
    return {date, start:dayStart(date), end:dayEnd(date), label:date.toLocaleDateString(undefined,{month:'short',day:'numeric'})};
  });
}

function taskWasOpenAt(task, end){
  if(new Date(task.createdAt)>end) return false;
  if(task.status==='Done' && new Date(task.updatedAt)<=end) return false;
  return true;
}

function riskWasOpenAt(risk, end){
  if(new Date(risk.createdAt)>end) return false;
  if(risk.status==='Closed' && new Date(risk.updatedAt)<=end) return false;
  return true;
}

function phaseScoreAt(project, end){
  const scores={'Not Started':0,'In Progress':.35,'In Review':.75,'Signed Off':1};
  if(!project.phases?.length) return project.progress || 0;
  let total=0;
  for(const phase of project.phases){
    let status='Not Started';
    if(phase.completedAt && new Date(phase.completedAt)<=end) status='Signed Off';
    else if(phase.startedAt && new Date(phase.startedAt)<=end) status=phase.status==='Not Started'?'In Progress':phase.status;
    else if(!phase.startedAt && !phase.completedAt) status=phase.status;
    total += scores[status] || 0;
  }
  return clamp((total/project.phases.length)*100);
}

r.get('/', auth, async (req,res,next)=>{
  try{
    const requestedDays = Number(req.query.days || 7);
    const days = [7,30,90].includes(requestedDays) ? requestedDays : 7;
    const projectFilter={...projectFilterFor(req.user),status:{$ne:'Completed'}};
    const projects=await Project.find(projectFilter)
      .populate('owner','name employeeId avatarUrl')
      .sort({updatedAt:-1})
      .lean();
    const ids=projects.map(p=>p._id);
    const projectScope={project:{$in:ids}};
    const since=new Date(); since.setDate(since.getDate()-Math.max(days,30));
    const taskScope={...projectScope};
    if(req.user.role==='Lead')taskScope.$or=[{reporter:req.user._id},{assignee:req.user._id},{assignees:req.user._id}];
    if(['Member','Intern'].includes(req.user.role))taskScope.$or=[{assignee:req.user._id},{assignees:req.user._id}];
    const operationalView=['Admin','Auditor','Project Manager','Lead'].includes(req.user.role);
    const calendarTeams=req.user.role==='Project Manager'?await managedTeamIds(req.user):(req.user.team?[String(req.user.team)]:[]);
    const calendarVisibility=[{visibility:'organization'},{createdBy:req.user._id},{assignees:req.user._id}];
    if(calendarTeams.length)calendarVisibility.push({visibility:'team',team:{$in:calendarTeams}});

    const [tasks,risks,signoffs,activities,calendar,onlineUsers]=await Promise.all([
      Task.find(taskScope).select('project title status priority assignee assignees dueDate createdAt updatedAt').populate('project','name code').lean(),
      operationalView?Risk.find(projectScope).select('project title status impact probability reviewDate createdAt updatedAt').populate('project','name code').lean():Promise.resolve([]),
      operationalView?Signoff.find(projectScope).select('project subject decision signedAt createdAt').lean():Promise.resolve([]),
      operationalView?Activity.find(projectScope).populate('actor','name avatarUrl role').populate('project','name code').sort({createdAt:-1}).limit(10).lean():Promise.resolve([]),
      CalendarEvent.find({startAt:{$gte:new Date(),$lte:new Date(Date.now()+1000*60*60*24*30)},$or:calendarVisibility}).populate('project','name code').sort({startAt:1}).limit(6).lean(),
      User.countDocuments({active:true})
    ]);

    const openTasks=tasks.filter(t=>t.status!=='Done').length;
    const highRisks=risks.filter(x=>x.status!=='Closed'&&(x.impact==='Critical'||(x.impact==='High'&&x.probability==='High'))).length;
    const health=projects.length?clamp(projects.reduce((a,p)=>a+(p.status==='At Risk'?Math.max(0,(p.progress||0)-20):(p.progress||0)),0)/projects.length):100;
    const completedTasks=tasks.filter(t=>t.status==='Done').length;
    const deliveryVelocity=tasks.length?clamp((completedTasks/tasks.length)*100):100;

    const timeline=buckets(days);
    const trends=timeline.map(({date,end,label})=>{
      const activeProjects=projects.filter(p=>new Date(p.createdAt)<=end);
      const portfolioHealth=activeProjects.length?clamp(activeProjects.reduce((sum,p)=>sum+phaseScoreAt(p,end),0)/activeProjects.length):100;
      const openWork=tasks.filter(t=>taskWasOpenAt(t,end)).length;
      const priorityRisk=risks.filter(x=>riskWasOpenAt(x,end)&&(x.impact==='Critical'||(x.impact==='High'&&x.probability==='High'))).length;
      const governance=signoffs.filter(s=>new Date(s.signedAt||s.createdAt)<=end).length;
      const done=tasks.filter(t=>t.status==='Done'&&new Date(t.updatedAt)<=end).length;
      return {date:date.toISOString(),label,portfolioHealth,openWork,priorityRisk,governance,done};
    });

    const now=new Date();
    const overdue=tasks.filter(t=>t.status!=='Done'&&t.dueDate&&new Date(t.dueDate)<now).sort((a,b)=>new Date(a.dueDate)-new Date(b.dueDate));
    const blocked=tasks.filter(t=>t.status==='Blocked').sort((a,b)=>new Date(b.updatedAt)-new Date(a.updatedAt));
    const critical=risks.filter(x=>x.status!=='Closed'&&(x.impact==='Critical'||(x.impact==='High'&&x.probability==='High')));
    const attention=[
      ...critical.slice(0,3).map(x=>({type:'risk',severity:'high',title:x.title,detail:`${x.project?.code||'Project'} · ${x.impact} impact`,href:`/projects/${x.project?._id||x.project}`})),
      ...overdue.slice(0,3).map(x=>({type:'overdue',severity:'warn',title:x.title,detail:`${x.project?.code||'Project'} · overdue ${new Date(x.dueDate).toLocaleDateString()}`,href:`/projects/${x.project?._id||x.project}`})),
      ...blocked.slice(0,2).map(x=>({type:'blocked',severity:'warn',title:x.title,detail:`${x.project?.code||'Project'} · blocked work`,href:`/projects/${x.project?._id||x.project}`}))
    ].slice(0,4);

    res.json({
      generatedAt:new Date().toISOString(),
      counts:{projects:projects.length,openTasks,highRisks,signoffs:signoffs.length,completedTasks,people:onlineUsers},
      health,
      deliveryVelocity,
      projects:projects.slice(0,8),
      trends,
      attention,
      activities:activities.map(a=>({
        _id:a._id,action:a.action,detail:a.detail,createdAt:a.createdAt,
        actor:a.actor?{name:a.actor.name,avatarUrl:a.actor.avatarUrl,role:a.actor.role}:null,
        project:a.project?{_id:a.project._id,name:a.project.name,code:a.project.code}:null
      })),
      upcoming:calendar.map(e=>({_id:e._id,title:e.title,type:e.type,startAt:e.startAt,endAt:e.endAt,project:e.project?{_id:e.project._id,name:e.project.name,code:e.project.code}:null}))
    });
  }catch(err){next(err)}
});

export default r;
