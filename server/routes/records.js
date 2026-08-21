import { Router } from 'express';
import multer from'multer';
import { auth, allow } from '../middleware/auth.js';
import Project from '../models/Project.js';
import Team from '../models/Team.js';
import Task from '../models/Task.js';
import Notification from '../models/Notification.js';
import Risk from '../models/Risk.js';
import Decision from '../models/Decision.js';
import Artifact from '../models/Artifact.js';
import Signoff from '../models/Signoff.js';
import User from '../models/User.js';
import { audit } from '../utils/audit.js';
import { canAccessProject } from '../utils/projectAccess.js';
import { uploadBuffer } from '../config/cloudinary.js';

const r=Router();
const submissionUpload=multer({storage:multer.memoryStorage(),limits:{fileSize:25*1024*1024,files:8}});
r.use(auth);

const id=v=>String(v?._id||v||'');

async function validateAssignees(actor,ids=[],project=null){
  const unique=[...new Set((ids||[]).filter(Boolean).map(String))];
  if(!unique.length)return {ok:true,users:[]};

  const users=await User.find({_id:{$in:unique},active:true}).select('_id team role name');
  if(users.length!==unique.length)return {ok:false,message:'One or more selected employees are unavailable.'};

  if(users.some(user=>['Admin','Auditor'].includes(user.role))){
    return {ok:false,message:'Administrators and Auditors cannot be work assignees.'};
  }

  if(actor.role==='Admin'){
    // Master user can assign work to Managers, Leads and Members.
    return {ok:true,users};
  }

  if(project){
    const memberSet=new Set((project.members||[]).map(String));
    const outside=users.find(user=>!memberSet.has(String(user._id)));
    if(outside)return {ok:false,message:'Work can be assigned only to employees connected to this project.'};
  }

  if(actor.role==='Project Manager'){
    const managed=await Team.find({manager:actor._id,active:true}).select('_id');
    const managedIds=new Set(managed.map(x=>String(x._id)));
    const invalid=users.find(user=>!['Lead','Member','Intern'].includes(user.role)||!managedIds.has(String(user.team||'')));
    if(invalid)return {ok:false,message:'Project Managers can assign work only to Leads, Members or Interns inside teams they manage.'};
    return {ok:true,users};
  }
  if(actor.role==='Lead'){
    const invalid=users.find(user=>!['Member','Intern'].includes(user.role)||String(user.team||'')!==String(actor.team||''));
    if(invalid)return {ok:false,message:'Team Leads can assign work only to Members or Interns in their own team.'};
    return {ok:true,users};
  }

  return {ok:false,message:'Your role cannot assign work.'};
}

function authority(actor,task,project){
  const admin=actor.role==='Admin';
  const reporterRole=task.reporter?.role;
  const reporterId=id(task.reporter);
  const projectManager=actor.role==='Project Manager'&&id(project.owner)===id(actor._id);
  const leadOwn=actor.role==='Lead'&&reporterId===id(actor._id);

  // Source-of-authority rule:
  // Admin-created work can only be structurally changed by Admin.
  if(reporterRole==='Admin')return {canEdit:admin,canReview:admin};
  // Manager-created work can be changed/reviewed by Admin or that project's owning manager.
  if(reporterRole==='Project Manager')return {canEdit:admin||projectManager,canReview:admin||projectManager};
  // Lead-created work can be changed by Admin, owning PM, or that Lead.
  if(reporterRole==='Lead')return {canEdit:admin||projectManager||leadOwn,canReview:admin||projectManager||leadOwn};
  return {canEdit:admin||projectManager||leadOwn,canReview:admin||projectManager||leadOwn};
}

async function populatedTask(taskId){
  return Task.findById(taskId)
    .populate('project','name code owner members status')
    .populate('assignee','name employeeId avatarUrl role title team')
    .populate('assignees','name employeeId avatarUrl role title team')
    .populate('reporter','name employeeId avatarUrl role title team')
    .populate('submissions.assignee','name employeeId avatarUrl role title')
    .populate('submissions.reviewedBy','name employeeId avatarUrl role title')
    .populate('complianceReviews.reviewer','name employeeId avatarUrl title role')
    .populate('coachingRequests.requestedBy','name employeeId avatarUrl role title')
    .populate('coachingRequests.handledBy','name employeeId avatarUrl role title')
    .populate('postReviews.author','name employeeId avatarUrl');
}

const defs={
  tasks:{Model:Task,label:'Work item',roles:['Admin','Project Manager','Lead'],map:(body,user)=>({...body,reporter:user._id})},
  risks:{Model:Risk,label:'Risk',roles:['Admin','Project Manager','Lead']},
  decisions:{Model:Decision,label:'Decision',roles:['Admin','Project Manager','Lead']},
  artifacts:{Model:Artifact,label:'Artifact',roles:['Admin','Project Manager','Lead','Member']},
  signoffs:{Model:Signoff,label:'Sign-off',roles:['Admin','Project Manager','Lead'],map:(body,user)=>({...body,signer:user._id,signerName:body.signerName||user.name,signedAt:new Date()})}
};

for(const[type,definition]of Object.entries(defs)){
  r.post(`/${type}`,allow(...definition.roles),async(req,res)=>{
    try{
      const access=await canAccessProject(req.user,req.body.project);
      if(!access.project)return res.status(404).json({message:'Project not found'});
      if(!access.allowed)return res.status(403).json({message:'This project is outside your authorized scope.'});

      // Only Admin or the owning PM can create manager-level records in a project.
      if(type==='tasks'&&req.user.role==='Project Manager'&&id(access.project.owner)!==id(req.user._id)){
        return res.status(403).json({message:'Only the owning Project Manager can assign work in this project.'});
      }

      let body=definition.map?definition.map(req.body,req.user):{...req.body};

      if(type==='tasks'){
        const incoming=Array.isArray(req.body.assignees)?req.body.assignees:(req.body.assignee?[req.body.assignee]:[]);
        const validation=await validateAssignees(req.user,incoming,access.project);
        if(!validation.ok)return res.status(403).json({message:validation.message});

        body.assignees=incoming;
        body.assignee=incoming[0]||null;

        // Admin-assigned people become project members automatically so the task/project are connected.
        if(req.user.role==='Admin'&&incoming.length){
          await Project.findByIdAndUpdate(access.project._id,{$addToSet:{members:{$each:incoming}}});
        }
      }

      const item=await definition.Model.create(body);
      await audit({req,project:item.project,action:`${definition.label} recorded`,detail:item.title||item.name||item.subject||'',entityType:definition.label,entityId:item._id});

      if(type==='tasks'){
        for(const recipient of [...new Set((item.assignees||[]).map(String).filter(x=>x!==id(req.user._id)))]){
          const note=await Notification.create({
            user:recipient,type:'task',title:`New work: ${item.title}`,
            body:item.dueDate?`Due ${new Date(item.dueDate).toLocaleDateString()}`:`Assigned by ${req.user.name}`,
            href:`/work/${item._id}`
          });
          req.app.get('io')?.to(`user:${recipient}`).emit('notification:new',note);
        }
      }
      res.status(201).json({item});
    }catch(error){res.status(400).json({message:error.message})}
  });
}

r.get('/tasks/:id',async(req,res)=>{
  const task=await populatedTask(req.params.id);
  if(!task)return res.status(404).json({message:'Work item not found.'});
  const project=await Project.findById(task.project?._id||task.project).select('owner members archived');
  if(!project||project.archived)return res.status(404).json({message:'Project not found.'});

  const assigned=(task.assignees||[]).some(user=>id(user)===id(req.user._id))||id(task.assignee)===id(req.user._id);
  const member=(project.members||[]).some(x=>id(x)===id(req.user._id));
  const authz=authority(req.user,task,project);

  if(!(assigned||member||authz.canEdit||['Admin','Auditor'].includes(req.user.role))){
    return res.status(403).json({message:'You do not have access to this work item.'});
  }

  res.json({
    task,
    permissions:{
      canEditDetails:authz.canEdit,
      canManageAssignees:authz.canEdit,
      canReviewSubmissions:authz.canReview,
      canSubmit:assigned,
      canCompliance:authz.canReview,
      canGiveCoaching:authz.canReview,
      canRequestCoaching:assigned,
      canPostReview:false,
      sourceAuthority:task.reporter?.role||'Unknown'
    }
  });
});

r.patch('/tasks/:id',async(req,res)=>{
  const task=await Task.findById(req.params.id).populate('reporter','role');
  if(!task)return res.status(404).json({message:'Work item not found.'});
  const project=await Project.findById(task.project).select('owner members archived');
  if(!project||project.archived)return res.status(404).json({message:'Project not found.'});

  const authz=authority(req.user,task,project);
  if(!authz.canEdit){
    return res.status(403).json({
      message:task.reporter?.role==='Admin'
        ?'Admin-assigned work is locked for the assignee and project manager.'
        :'You do not have authority to change this work definition.'
    });
  }

  if(req.body.assignees!==undefined){
    const validation=await validateAssignees(req.user,req.body.assignees,project);
    if(!validation.ok)return res.status(403).json({message:validation.message});
    task.assignees=req.body.assignees;
    task.assignee=req.body.assignees?.[0]||null;
  }

  for(const key of ['title','description','status','priority','dueDate']){
    if(req.body[key]!==undefined)task[key]=req.body[key];
  }
  if(req.body.estimateHours!==undefined)task.estimateHours=req.body.estimateHours;
  if(req.body.actualHours!==undefined)task.actualHours=req.body.actualHours;
  if(req.body.estimate!==undefined)task.estimateHours=req.body.estimate;
  if(req.body.actual!==undefined)task.actualHours=req.body.actual;
  await task.save();

  const populated=await populatedTask(task._id);
  const payload=populated.toObject();
  payload.estimate=payload.estimateHours;payload.actual=payload.actualHours;
  res.json({task:payload});
});

async function assignedTask(req,res){
  if(req.user.role==='Auditor'){res.status(403).json({message:'Auditor access is read-only.'});return null}
  const task=await Task.findById(req.params.id);
  if(!task){res.status(404).json({message:'Work item not found.'});return null}
  const assigned=id(task.assignee)===id(req.user._id)||(task.assignees||[]).some(x=>id(x)===id(req.user._id));
  if(!assigned){res.status(403).json({message:'Only an assigned employee can perform this action.'});return null}
  return task;
}

r.post('/tasks/:id/submission',submissionUpload.array('files',8),async(req,res)=>{
  try{
    const task=await assignedTask(req,res);if(!task)return;
    const description=String(req.body.description||'').trim();

    if(description.length<20){
      return res.status(400).json({message:'Submission details are mandatory and must be at least 20 characters.'});
    }

    const attachments=[];
    for(const file of req.files||[]){
      const result=await uploadBuffer(file.buffer,{
        folder:`xynysys-control/work-submissions/${task._id}/${req.user._id}`,
        resource_type:'auto'
      });
      attachments.push({
        name:file.originalname,
        url:result.secure_url,
        type:file.mimetype,
        size:file.size,
        publicId:result.public_id||''
      });
    }

    // Every submission is immutable history. Resubmission creates a new version.
    task.submissions.push({
      assignee:req.user._id,
      description,
      attachments,
      status:'Pending Review',
      submittedAt:new Date()
    });

    task.status='Review';
    await task.save();

    const submission=task.submissions[task.submissions.length-1];
    const reporter=id(task.reporter);
    if(reporter){
      const note=await Notification.create({
        user:reporter,
        type:'task',
        title:`Submission ready: ${task.title}`,
        body:`${req.user.name} submitted a new work version for review.`,
        href:`/work/${task._id}`
      });
      req.app.get('io')?.to(`user:${reporter}`).emit('notification:new',note);
    }

    res.status(201).json({submission});
  }catch(error){
    const status=error?.code==='LIMIT_FILE_SIZE'?413:400;
    res.status(status).json({
      message:error?.code==='LIMIT_FILE_SIZE'
        ?'A submission file exceeds the 25 MB limit.'
        :(error.message||'Could not submit work for review.')
    });
  }
});

r.post('/tasks/:id/submissions/:submissionId/review',async(req,res)=>{
  const task=await Task.findById(req.params.id).populate('reporter','role');
  if(!task)return res.status(404).json({message:'Work item not found.'});
  const project=await Project.findById(task.project).select('owner members');
  const authz=authority(req.user,task,project);
  if(!authz.canReview)return res.status(403).json({message:'You do not have authority to review this submission.'});

  const submission=task.submissions.id(req.params.submissionId);
  if(!submission)return res.status(404).json({message:'Submission not found.'});
  if(id(submission.assignee)===id(req.user._id))return res.status(403).json({message:'You cannot review your own submission.'});

  const action=String(req.body.action||'');
  const reason=String(req.body.reason||'').trim();
  const coachingNote=String(req.body.coachingNote||'').trim();

  if(!['Approve','Decline','Request Coaching','Coaching Note'].includes(action)){
    return res.status(400).json({message:'Choose a valid review action.'});
  }
  if(action==='Decline'&&reason.length<5)return res.status(400).json({message:'A decline reason is required.'});
  if(['Request Coaching','Coaching Note'].includes(action)&&coachingNote.length<5){
    return res.status(400).json({message:'Add a coaching note.'});
  }

  if(action==='Approve')submission.status='Approved';
  if(action==='Decline')submission.status='Declined';
  if(action==='Request Coaching')submission.status='Coaching Required';
  if(action==='Coaching Note'&&submission.status==='Pending Review')submission.status='Coaching Required';

  submission.reviewedBy=req.user._id;
  submission.reviewReason=reason;
  submission.coachingNote=coachingNote;
  submission.reviewedAt=new Date();

  const allAssigned=(task.assignees||[]).map(String);
  const latestByAssignee=new Map();
  for(const sub of task.submissions){
    const key=id(sub.assignee);
    const previous=latestByAssignee.get(key);
    if(!previous||new Date(sub.submittedAt)>new Date(previous.submittedAt))latestByAssignee.set(key,sub);
  }
  const allLatestApproved=allAssigned.length&&allAssigned.every(assigneeId=>latestByAssignee.get(assigneeId)?.status==='Approved');
  task.status=allLatestApproved?'Done':'Review';

  await task.save();

  const note=await Notification.create({
    user:submission.assignee,type:'task',title:`Work review: ${task.title}`,
    body:action==='Approve'?'Your submission was approved.':action==='Decline'?`Declined: ${reason}`:`Coaching: ${coachingNote}`,
    href:`/work/${task._id}`
  });
  req.app.get('io')?.to(`user:${note.user}`).emit('notification:new',note);
  res.json({submission,status:task.status});
});

r.post('/tasks/:id/compliance',async(req,res)=>{
  const task=await Task.findById(req.params.id).populate('reporter','role');
  if(!task)return res.status(404).json({message:'Work item not found.'});

  const project=await Project.findById(task.project).select('owner members');
  const authz=authority(req.user,task,project);
  if(!authz.canReview){
    return res.status(403).json({message:'Compliance decisions belong to the assigning authority, not the assignee.'});
  }

  const decision=String(req.body.decision||'');
  const note=String(req.body.note||'').trim();
  if(!['Approved','Declined','Changes Suggested'].includes(decision)){
    return res.status(400).json({message:'Choose Approve, Decline, or Suggest changes.'});
  }
  if(decision!=='Approved'&&note.length<5){
    return res.status(400).json({message:'Add a reason or suggested change.'});
  }

  task.complianceReviews.push({reviewer:req.user._id,decision,note});
  await task.save();

  // Notify all assignees because compliance is about the work definition.
  for(const assigneeId of [...new Set((task.assignees||[]).map(String))]){
    const notification=await Notification.create({
      user:assigneeId,type:'task',
      title:`Compliance update: ${task.title}`,
      body:decision==='Approved'?'Work compliance approved.':`${decision}: ${note.slice(0,120)}`,
      href:`/work/${task._id}`
    });
    req.app.get('io')?.to(`user:${assigneeId}`).emit('notification:new',notification);
  }

  res.status(201).json({review:task.complianceReviews[task.complianceReviews.length-1]});
});

r.post('/tasks/:id/coaching',async(req,res)=>{
  const task=await assignedTask(req,res);if(!task)return;
  const noteText=String(req.body.note||'').trim();
  if(noteText.length<5)return res.status(400).json({message:'Describe what coaching you need.'});
  task.coachingRequests.push({requestedBy:req.user._id,note:noteText});
  await task.save();

  const reporter=id(task.reporter);
  if(reporter){
    const note=await Notification.create({user:reporter,type:'task',title:`Coaching requested: ${task.title}`,body:`${req.user.name}: ${noteText.slice(0,120)}`,href:`/work/${task._id}`});
    req.app.get('io')?.to(`user:${reporter}`).emit('notification:new',note);
  }
  res.status(201).json({request:task.coachingRequests.at(-1)});
});

r.post('/tasks/:id/coaching/:requestId/respond',async(req,res)=>{
  const task=await Task.findById(req.params.id).populate('reporter','role');
  if(!task)return res.status(404).json({message:'Work item not found.'});
  const project=await Project.findById(task.project).select('owner members');
  if(!authority(req.user,task,project).canReview)return res.status(403).json({message:'You cannot respond to this coaching request.'});
  const request=task.coachingRequests.id(req.params.requestId);
  if(!request)return res.status(404).json({message:'Coaching request not found.'});
  const managerNote=String(req.body.managerNote||'').trim();
  if(managerNote.length<5)return res.status(400).json({message:'Add a coaching note.'});
  request.managerNote=managerNote;request.status=req.body.status||'Acknowledged';request.handledBy=req.user._id;request.handledAt=new Date();
  await task.save();
  res.json({request});
});

r.post('/tasks/:id/post-review',async(req,res)=>{
  const task=await assignedTask(req,res);if(!task)return;
  const summary=String(req.body.summary||'').trim();
  if(summary.length<20)return res.status(400).json({message:'Post-review summary must be at least 20 characters.'});
  task.postReviews.push({author:req.user._id,summary});await task.save();
  res.status(201).json({review:task.postReviews.at(-1)});
});

export default r;
