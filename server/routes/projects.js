import{Router}from'express';import multer from'multer';import{z}from'zod';import Project from'../models/Project.js';import Task from'../models/Task.js';import Risk from'../models/Risk.js';import Decision from'../models/Decision.js';import Artifact from'../models/Artifact.js';import Signoff from'../models/Signoff.js';import Activity from'../models/Activity.js';import User from'../models/User.js';import Team from'../models/Team.js';import{auth,allow}from'../middleware/auth.js';import{audit}from'../utils/audit.js';import{projectFilterFor,canAccessProject}from'../utils/projectAccess.js';import cloudinary,{uploadBuffer,configureCloudinary}from'../config/cloudinary.js';
const r=Router();const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:12*1024*1024}});r.use(auth);
r.get('/',async(req,res)=>{const projects=await Project.find(projectFilterFor(req.user)).populate('owner','name email employeeId').sort({updatedAt:-1});res.json({projects})});
r.post('/',allow('Admin','Project Manager'),async(req,res)=>{const v=z.object({name:z.string().min(2),code:z.string().min(2),description:z.string().optional()}).safeParse(req.body);if(!v.success)return res.status(400).json({message:'Name and code are required'});try{const p=await Project.create({...v.data,owner:req.user._id,members:[req.user._id]});await audit({req,project:p._id,action:'Project created',detail:`${p.code} • ${p.name}`,entityType:'Project',entityId:p._id});res.status(201).json({project:p})}catch(e){res.status(e.code===11000?409:500).json({message:e.code===11000?'Project code already exists':'Could not create project'})}});
r.get('/:id',async(req,res)=>{
  const access=await canAccessProject(req.user,req.params.id);
  if(!access.project)return res.status(404).json({message:'Project not found'});
  if(!access.allowed)return res.status(403).json({message:'This project is outside your authorized scope.'});

  const project=await Project.findById(req.params.id)
    .populate('owner','name email employeeId avatarUrl title role')
    .populate('members','name email role employeeId avatarUrl title department team active githubUrl')
    .populate('projectMembers.user','name email role employeeId avatarUrl title department team active githubUrl');

  let taskFilter={project:project._id};

  if(['Admin','Auditor','Project Manager'].includes(req.user.role)){
    // Managers and Admin have the project-wide delivery view.
    taskFilter={project:project._id};
  }else if(req.user.role==='Lead'){
    // Leads see their own assignments plus work they created for their team.
    taskFilter={
      project:project._id,
      $or:[
        {reporter:req.user._id},
        {assignee:req.user._id},
        {assignees:req.user._id}
      ]
    };
  }else{
    // Members and Interns never see another employee's work.
    taskFilter={
      project:project._id,
      $or:[
        {assignee:req.user._id},
        {assignees:req.user._id}
      ]
    };
  }

  const[tasks,risks,decisions,artifacts,signoffs,activity]=await Promise.all([
    Task.find(taskFilter)
      .populate('reporter','name employeeId avatarUrl title role')
      .populate('assignee','name employeeId avatarUrl title role')
      .populate('assignees','name employeeId avatarUrl title role')
      .sort({createdAt:-1}),
    Risk.find({project:project._id}).populate('owner','name').sort({createdAt:-1}),
    Decision.find({project:project._id}).populate('owner','name').sort({createdAt:-1}),
    Artifact.find({project:project._id}).populate('owner','name').sort({createdAt:-1}),
    Signoff.find({project:project._id}).populate('signer','name').sort({signedAt:-1}),
    Activity.find({project:project._id}).populate('actor','name employeeId avatarUrl role title').sort({createdAt:-1}).limit(150)
  ]);

  res.json({project,tasks,risks,decisions,artifacts,signoffs,activity});
});
r.patch('/:id/phases/:phaseId',allow('Admin','Project Manager','Lead'),async(req,res)=>{
  const access=await canAccessProject(req.user,req.params.id);
  if(!access.project)return res.status(404).json({message:'Project not found'});
  const leadConnected=req.user.role==='Lead'&&(access.project.members||[]).some(memberId=>String(memberId)===String(req.user._id));
  const managerOwner=req.user.role==='Project Manager'&&String(access.project.owner)===String(req.user._id);
  if(req.user.role!=='Admin'&&!managerOwner&&!leadConnected){
    return res.status(403).json({message:'Only Admin, the owning Project Manager, or a connected Team Lead can manage project stages.'});
  }

  const v=z.object({status:z.enum(['Not Started','In Progress','In Review','Signed Off'])}).safeParse(req.body);
  if(!v.success)return res.status(400).json({message:'Invalid phase status'});

  const p=await Project.findById(req.params.id);
  const ph=p.phases.id(req.params.phaseId);
  if(!ph)return res.status(404).json({message:'Phase not found'});

  ph.status=v.data.status;
  if(v.data.status==='In Progress'&&!ph.startedAt)ph.startedAt=new Date();
  if(v.data.status==='Signed Off')ph.completedAt=new Date();
  p.recalculate();
  if(p.progress===100)p.status='Completed';
  await p.save();

  await audit({req,project:p._id,action:'SDLC phase updated',detail:`${ph.name} → ${ph.status}`,entityType:'Phase',entityId:ph._id});
  res.json({project:p});
});

r.patch('/:id/members',allow('Admin','Project Manager'),async(req,res)=>{
  const access=await canAccessProject(req.user,req.params.id);
  if(!access.project)return res.status(404).json({message:'Project not found.'});
  if(!access.allowed||(req.user.role!=='Admin'&&String(access.project.owner)!==String(req.user._id)))return res.status(403).json({message:'Only Admin or the owning Project Manager can manage project members.'});

  // New contract: assignments [{user,role}]. Legacy memberIds is still accepted and becomes Member.
  let assignments=Array.isArray(req.body.assignments)
    ? req.body.assignments.map(row=>({user:String(row?.user||''),role:String(row?.role||'Member')})).filter(row=>row.user)
    : Array.isArray(req.body.memberIds)
      ? req.body.memberIds.filter(Boolean).map(user=>({user:String(user),role:'Member'}))
      : null;

  if(!assignments)return res.status(400).json({message:'assignments must be an array.'});

  const allowedRoles=new Set(['Team Lead','Member','Intern']);
  if(assignments.some(row=>!allowedRoles.has(row.role))){
    return res.status(400).json({message:'Project role must be Team Lead, Member, or Intern.'});
  }

  // A person can occur only once.
  const byUser=new Map();
  for(const row of assignments)byUser.set(row.user,row);
  assignments=[...byUser.values()];

  // Exactly zero or one Team Lead is valid; never two.
  const leads=assignments.filter(row=>row.role==='Team Lead');
  if(leads.length>1)return res.status(409).json({message:'A project can have only one Team Lead.'});

  const ownerId=String(access.project.owner);
  // Owner is the Project Manager and is not duplicated as a project-member role.
  assignments=assignments.filter(row=>row.user!==ownerId);
  const memberIds=assignments.map(row=>row.user);

  const requested=await User.find({_id:{$in:memberIds},active:true}).select('_id name role team');
  if(requested.length!==memberIds.length){
    return res.status(400).json({message:'One or more selected employees are unavailable or inactive.'});
  }

  // Project role cannot elevate an employee beyond sensible organizational eligibility.
  for(const row of assignments){
    const person=requested.find(x=>String(x._id)===row.user);
    if(row.role==='Team Lead'&&!['Lead','Member','Intern'].includes(person.role)){
      return res.status(400).json({message:`${person.name} cannot be assigned as this project's Team Lead.`});
    }
    if(row.role==='Intern'&&person.role!=='Intern'){
      return res.status(400).json({message:`${person.name} is not an Intern in the organization.`});
    }
  }

  if(req.user.role==='Project Manager'){
    const managedTeams=await Team.find({manager:req.user._id,active:true}).select('_id');
    const managedIds=new Set(managedTeams.map(team=>String(team._id)));
    const outside=requested.find(person=>!managedIds.has(String(person.team||'')));
    if(outside)return res.status(403).json({message:'Project Managers can add only employees from teams they manage.'});
  }

  const project=await Project.findById(req.params.id);
  const finalIds=[...new Set([ownerId,...memberIds])];
  const previous=(project.members||[]).map(String);
  const added=finalIds.filter(id=>!previous.includes(id));
  const removed=previous.filter(id=>!finalIds.includes(id)&&id!==ownerId);

  project.members=finalIds;
  project.projectMembers=assignments;
  await project.save();

  if(added.length){
    const names=(await User.find({_id:{$in:added}}).select('name')).map(x=>x.name);
    await audit({req,project:project._id,action:'Project members added',detail:names.join(', '),entityType:'Project',entityId:project._id,metadata:{memberIds:added}});
  }
  if(removed.length){
    const names=(await User.find({_id:{$in:removed}}).select('name')).map(x=>x.name);
    await audit({req,project:project._id,action:'Project members removed',detail:names.join(', '),entityType:'Project',entityId:project._id,metadata:{memberIds:removed}});
  }
  await audit({req,project:project._id,action:'Project roles updated',detail:assignments.map(row=>`${row.role}`).join(', ')||'No assigned project roles',entityType:'Project',entityId:project._id,metadata:{assignments}});

  const populated=await Project.findById(project._id)
    .populate('owner','name email employeeId avatarUrl title role team')
    .populate('members','name email role employeeId avatarUrl title department team active githubUrl')
    .populate('projectMembers.user','name email role employeeId avatarUrl title department team active githubUrl');

  req.app.get('io')?.emit('project:members-updated',{projectId:String(project._id),members:populated.members,projectMembers:populated.projectMembers});
  res.json({project:populated});
});

r.patch('/:id/github',allow('Admin','Project Manager'),async(req,res)=>{
  const access=await canAccessProject(req.user,req.params.id);
  if(!access.project)return res.status(404).json({message:'Project not found.'});
  if(!access.allowed)return res.status(403).json({message:'This project is outside your authorized scope.'});
  if(req.user.role==='Project Manager'&&String(access.project.owner)!==String(req.user._id))return res.status(403).json({message:'Only the owning Project Manager can change the GitHub repository.'});

  let value=String(req.body.githubRepoUrl||'').trim();

  if(value){
    try{
      const parsed=new URL(value);
      if(!['github.com','www.github.com'].includes(parsed.hostname.toLowerCase())){
        return res.status(400).json({message:'Repository must be hosted on github.com.'});
      }
      const parts=parsed.pathname.split('/').filter(Boolean);
      if(parts.length<2){
        return res.status(400).json({message:'Enter a complete GitHub repository URL.'});
      }
      const owner=parts[0];
      const repo=parts[1].replace(/\.git$/i,'');
      value=`https://github.com/${owner}/${repo}`;
    }catch{
      return res.status(400).json({
        message:'Enter a valid GitHub URL, for example https://github.com/xynysys/project.'
      });
    }
  }

  const project=await Project.findById(req.params.id);
  project.githubRepoUrl=value;
  await project.save();

  await audit({
    req,
    project:project._id,
    action:value?'GitHub repository connected':'GitHub repository disconnected',
    detail:value||'Repository link removed',
    entityType:'Project',
    entityId:project._id,
    metadata:{githubRepoUrl:value}
  });

  const populated=await Project.findById(project._id)
    .populate('owner','name email employeeId')
    .populate('members','name email role employeeId avatarUrl title department team active githubUrl');

  res.json({project:populated});
});


function normalizeHttpUrl(value,label){
  const text=String(value||'').trim();
  if(!text)return '';
  try{
    const u=new URL(text);
    if(!['http:','https:'].includes(u.protocol))throw new Error();
    return u.toString().replace(/\/$/,'');
  }catch{
    const error=new Error(`${label} must be a valid http/https URL.`);
    error.status=400;
    throw error;
  }
}
async function managerProject(req,res){
  const access=await canAccessProject(req.user,req.params.id);
  if(!access.project){
    res.status(404).json({message:'Project not found.'});
    return null;
  }
  if(!access.allowed){
    res.status(403).json({message:'This project is outside your authorized scope.'});
    return null;
  }
  if(!['Admin','Project Manager'].includes(req.user.role)){
    res.status(403).json({message:'Only Admin or the owning Project Manager can change project settings.'});
    return null;
  }
  if(req.user.role==='Project Manager'&&String(access.project.owner)!==String(req.user._id)){
    res.status(403).json({message:'Only the Project Manager who owns this project can change its settings.'});
    return null;
  }
  return Project.findById(req.params.id);
}

r.patch('/:id/settings',allow('Admin','Project Manager'),async(req,res)=>{
  try{
    const project=await managerProject(req,res);if(!project)return;
    if(req.body.name!==undefined)project.name=String(req.body.name||'').trim();
    if(req.body.description!==undefined)project.description=String(req.body.description||'');
    if(req.body.status!==undefined){
      if(!['Planned','Active','At Risk','On Hold','Completed'].includes(req.body.status))return res.status(400).json({message:'Invalid project status.'});
      project.status=req.body.status;
    }
    if(req.body.startDate!==undefined)project.startDate=req.body.startDate?new Date(req.body.startDate):null;
    if(req.body.targetDate!==undefined)project.targetDate=req.body.targetDate?new Date(req.body.targetDate):null;

    if(req.body.githubRepoUrl!==undefined){
      const raw=String(req.body.githubRepoUrl||'').trim();
      if(raw){
        const u=new URL(raw);
        if(!['github.com','www.github.com'].includes(u.hostname.toLowerCase()))return res.status(400).json({message:'GitHub repository must be hosted on github.com.'});
        const parts=u.pathname.split('/').filter(Boolean);
        if(parts.length<2)return res.status(400).json({message:'Enter a complete GitHub repository URL.'});
        project.githubRepoUrl=`https://github.com/${parts[0]}/${parts[1].replace(/\.git$/i,'')}`;
      }else project.githubRepoUrl='';
    }
    if(req.body.deploymentUrl!==undefined)project.deploymentUrl=normalizeHttpUrl(req.body.deploymentUrl,'Deployment URL');

    await project.save();
    await audit({req,project:project._id,action:'Project settings updated',detail:'General project settings changed',entityType:'Project',entityId:project._id});
    res.json({project});
  }catch(error){
    res.status(error.status||400).json({message:error.message||'Could not update project settings.'});
  }
});

r.post('/:id/media/:kind',allow('Admin','Project Manager'),upload.single('file'),async(req,res,next)=>{
  try{
    const project=await managerProject(req,res);if(!project)return;
    if(!req.file||!req.file.mimetype?.startsWith('image/'))return res.status(400).json({message:'Choose an image file.'});
    if(!['profile','cover'].includes(req.params.kind))return res.status(400).json({message:'Invalid project image type.'});

    const result=await uploadBuffer(req.file.buffer,{
      folder:`xynysys-control/projects/${project._id}`,
      resource_type:'image'
    });

    const isProfile=req.params.kind==='profile';
    const oldPublicId=isProfile?project.profileImagePublicId:project.coverImagePublicId;
    if(isProfile){
      project.profileImageUrl=result.secure_url;
      project.profileImagePublicId=result.public_id||'';
    }else{
      project.coverImageUrl=result.secure_url;
      project.coverImagePublicId=result.public_id||'';
    }
    await project.save();

    if(oldPublicId&&configureCloudinary()){
      cloudinary.uploader.destroy(oldPublicId,{resource_type:'image'}).catch(()=>{});
    }
    await audit({req,project:project._id,action:isProfile?'Project profile image updated':'Project cover image updated',detail:'Project branding changed',entityType:'Project',entityId:project._id});
    res.json({project});
  }catch(error){next(error)}
});


export default r;
