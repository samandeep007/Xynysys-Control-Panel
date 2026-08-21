import { Router } from 'express';
import Job from '../models/Job.js';
import JobApplication from '../models/JobApplication.js';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import { auth } from '../middleware/auth.js';

const r=Router();
r.use(auth);

function cleanHtml(value=''){
  // Admin-authored content only. Preserve formatting while removing executable content.
  return String(value)
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi,'')
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi,'')
    .replace(/\son\w+\s*=\s*"[^"]*"/gi,'')
    .replace(/\son\w+\s*=\s*'[^']*'/gi,'')
    .replace(/javascript:/gi,'');
}

r.get('/',async(req,res)=>{
  const filter=req.user.role==='Admin'?{}:{status:'Open'};
  const jobs=await Job.find(filter)
    .populate('hiringManager','name title employeeId avatarUrl')
    .populate('createdBy','name employeeId')
    .sort({status:1,createdAt:-1});
  res.json({jobs});
});

r.get('/applications/me',async(req,res)=>{
  const applications=await JobApplication.find({applicant:req.user._id})
    .populate('job','title code department status location employmentType')
    .sort({createdAt:-1});
  res.json({applications});
});

r.get('/:id',async(req,res)=>{
  const job=await Job.findById(req.params.id)
    .populate('hiringManager','name title employeeId avatarUrl')
    .populate('createdBy','name employeeId');
  if(!job)return res.status(404).json({message:'Role not found.'});
  if(job.status!=='Open'&&req.user.role!=='Admin')return res.status(404).json({message:'Role not found.'});

  let myApplication=null;
  if(req.user.role!=='Admin'){
    myApplication=await JobApplication.findOne({job:job._id,applicant:req.user._id});
  }

  let applications=[];
  if(req.user.role==='Admin'){
    applications=await JobApplication.find({job:job._id})
      .populate('applicant','name title department employeeId avatarUrl githubUrl')
      .sort({createdAt:-1});
  }

  res.json({job,myApplication,applications});
});

r.post('/',async(req,res)=>{
  if(req.user.role!=='Admin')return res.status(403).json({message:'Only Administrators can create internal roles.'});

  const {title,code,department,location='Internal',employmentType='Full-time',level='Open',summary='',contentHtml,status='Draft',hiringManager=null,closesAt=null}=req.body;
  if(!title?.trim()||!code?.trim()||!department?.trim()||!contentHtml?.trim()){
    return res.status(400).json({message:'Title, code, department and job content are required.'});
  }

  try{
    const job=await Job.create({
      title:title.trim(),
      code:code.trim().toUpperCase(),
      department:department.trim(),
      location,
      employmentType,
      level,
      summary,
      contentHtml:cleanHtml(contentHtml),
      status,
      hiringManager:hiringManager||null,
      createdBy:req.user._id,
      publishedAt:status==='Open'?new Date():null,
      closesAt:closesAt||null
    });
    res.status(201).json({job});
  }catch(error){
    res.status(error.code===11000?409:400).json({message:error.code===11000?'Job code already exists.':error.message});
  }
});

r.patch('/:id',async(req,res)=>{
  if(req.user.role!=='Admin')return res.status(403).json({message:'Only Administrators can edit internal roles.'});
  const job=await Job.findById(req.params.id);
  if(!job)return res.status(404).json({message:'Role not found.'});

  const fields=['title','department','location','employmentType','level','summary','status','hiringManager','closesAt'];
  for(const key of fields)if(req.body[key]!==undefined)job[key]=req.body[key]||null;
  if(req.body.code!==undefined)job.code=String(req.body.code).trim().toUpperCase();
  if(req.body.contentHtml!==undefined)job.contentHtml=cleanHtml(req.body.contentHtml);
  if(req.body.status==='Open'&&!job.publishedAt)job.publishedAt=new Date();
  await job.save();
  res.json({job});
});


r.delete('/:id',async(req,res)=>{
  if(req.user.role!=='Admin')return res.status(403).json({message:'Only Administrators can delete internal roles.'});
  const job=await Job.findById(req.params.id);
  if(!job)return res.status(404).json({message:'Role not found.'});

  const applications=await JobApplication.countDocuments({job:job._id});
  if(applications>0){
    return res.status(409).json({message:'This role has applications and cannot be deleted. Close the role instead to preserve hiring history.'});
  }

  await job.deleteOne();
  res.json({ok:true});
});

r.post('/:id/apply',async(req,res)=>{
  if(!['Project Manager','Lead','Member','Intern'].includes(req.user.role))return res.status(403).json({message:'Your role cannot submit internal job applications.'});
  const job=await Job.findOne({_id:req.params.id,status:'Open'});
  if(!job)return res.status(404).json({message:'This role is not open.'});

  try{
    const application=await JobApplication.create({
      job:job._id,
      applicant:req.user._id,
      note:String(req.body.note||'').trim()
    });

    const admins=await User.find({role:'Admin',active:true}).select('_id').lean();
    if(admins.length){
      const notes=await Notification.insertMany(admins.map(admin=>({
        user:admin._id,
        type:'system',
        title:`Internal application: ${job.title}`,
        body:`${req.user.name} applied for ${job.code}`,
        href:`/careers/${job._id}`
      })));
      const io=req.app.get('io');
      for(const note of notes)io?.to(`user:${note.user}`).emit('notification:new',note);
    }

    res.status(201).json({application});
  }catch(error){
    if(error.code===11000)return res.status(409).json({message:'You have already applied for this role.'});
    throw error;
  }
});

r.patch('/applications/:applicationId',async(req,res)=>{
  if(req.user.role!=='Admin')return res.status(403).json({message:'Only Administrators can review applications.'});
  const allowed=['Applied','Under Review','Interview','Selected','Not Selected','Withdrawn'];
  if(!allowed.includes(req.body.status))return res.status(400).json({message:'Invalid application status.'});

  const application=await JobApplication.findById(req.params.applicationId).populate('job','title code');
  if(!application)return res.status(404).json({message:'Application not found.'});
  application.status=req.body.status;
  application.reviewedBy=req.user._id;
  application.reviewedAt=new Date();
  await application.save();

  const note=await Notification.create({
    user:application.applicant,
    type:'system',
    title:`Application update: ${application.job.title}`,
    body:`Your application is now ${application.status}.`,
    href:`/careers/${application.job._id}`
  });
  req.app.get('io')?.to(`user:${note.user}`).emit('notification:new',note);

  res.json({application});
});

r.post('/applications/:applicationId/withdraw',async(req,res)=>{
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  const application=await JobApplication.findOne({_id:req.params.applicationId,applicant:req.user._id});
  if(!application)return res.status(404).json({message:'Application not found.'});
  if(['Selected','Not Selected'].includes(application.status))return res.status(400).json({message:'This application can no longer be withdrawn.'});
  application.status='Withdrawn';
  await application.save();
  res.json({application});
});

export default r;
