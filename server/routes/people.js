import { Router } from 'express';
import { z } from 'zod';
import User from '../models/User.js';
import Team from '../models/Team.js';
import Task from '../models/Task.js';
import KPI from '../models/KPI.js';
import Notification from '../models/Notification.js';
import PayrollProfile from '../models/PayrollProfile.js';
import { payrollFieldLabels } from '../utils/payrollProfile.js';
import { auth, allow } from '../middleware/auth.js';
import { uploadBuffer } from '../config/cloudinary.js';
import { canCreateTeam } from '../utils/permissions.js';
import { employeeWithinManagedScope } from '../utils/workforceAccess.js';
import { canAccessProject } from '../utils/projectAccess.js';
import multer from 'multer';
import { closeOpenShift } from '../services/attendanceLifecycle.js';

const r = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }
});

r.use(auth);

function isEngineeringDepartment(value=''){
  return /(engineering|software|development|technology|platform|qa|quality assurance|devops|infrastructure|cloud|data|security)/i.test(String(value));
}


r.get('/directory',async(req,res)=>{
  let userFilter=req.user.role==='Admin'?{}:{active:true},teamFilter={active:true};
  if(req.user.role==='Project Manager'){
    const managed=await Team.find({manager:req.user._id,active:true}).select('_id');
    const ids=managed.map(x=>x._id);
    userFilter={active:true,$or:[{_id:req.user._id},{team:{$in:ids}}]};
    teamFilter={active:true,manager:req.user._id};
  }else if(['Lead','Member','Intern'].includes(req.user.role)){
    userFilter=req.user.team?{active:true,team:req.user.team}:{active:true,_id:req.user._id};
    teamFilter=req.user.team?{active:true,_id:req.user.team}:{active:true,_id:null};
  }
  const[users,teams]=await Promise.all([
    User.find(userFilter).select('-passwordHash').populate('manager','name title employeeId avatarUrl role team').populate('team','name code manager lead').sort({name:1}),
    Team.find(teamFilter).populate('manager','name title employeeId avatarUrl role').populate('lead','name title employeeId avatarUrl role team').sort({name:1})
  ]);
  let safeUsers=users;
  if(req.user.role==='Admin'){
    const profiles=await PayrollProfile.find({user:{$in:users.map(user=>user._id)}}).select('user completionStatus missingFields lastSubmittedAt').lean();
    const byUser=new Map(profiles.map(profile=>[String(profile.user),profile]));
    safeUsers=users.map(user=>{
      const obj=user.toObject();
      const profile=byUser.get(String(user._id));
      const missing=profile?.missingFields||[];
      obj.payrollProfileStatus={
        completionStatus:profile?.completionStatus||'Missing',
        missingCount:profile?missing.length:13,
        missingLabels:profile?payrollFieldLabels(missing):payrollFieldLabels(['legalName','sin','addressLine1','city','province','postalCode','taxProvince','paymentMethod','bankName','institutionNumber','transitNumber','accountNumber','accountType']),
        lastSubmittedAt:profile?.lastSubmittedAt||null
      };
      return obj;
    });
  }
  res.json({users:safeUsers,teams});
});

r.get('/profile/:id',async(req,res)=>{
  const target=await User.findById(req.params.id)
    .select('-passwordHash')
    .populate('manager','name title employeeId avatarUrl role')
    .populate('team','name code manager lead');

  if(!target)return res.status(404).json({message:'Employee not found.'});

  const self=String(target._id)===String(req.user._id);
  const admin=req.user.role==='Admin';
  const auditor=req.user.role==='Auditor';

  let managingManager=false;
  if(req.user.role==='Project Manager'&&target.team){
    managingManager=Boolean(await Team.exists({
      _id:target.team?._id||target.team,
      manager:req.user._id,
      active:true
    }));
  }

  const sameTeam=Boolean(
    req.user.team&&target.team&&
    String(target.team?._id||target.team)===String(req.user.team?._id||req.user.team)
  );

  // Employee directory/profile identity can still be visible within scope.
  if(!self&&!admin&&!auditor&&!managingManager&&!sameTeam){
    return res.status(403).json({message:'This employee is outside your visible organization scope.'});
  }

  if(!target.active&&!admin&&!managingManager){
    return res.status(404).json({message:'Employee not found.'});
  }

  // Work history is private to the employee, Admin, and their Project Manager.
  const canViewWorkHistory=self||admin||managingManager;
  let tasks=[];

  if(canViewWorkHistory){
    tasks=await Task.find({
      $or:[{assignee:target._id},{assignees:target._id}]
    })
      .populate('project','name code owner')
      .populate('assignees','name employeeId avatarUrl title role')
      .populate('reporter','name employeeId avatarUrl title role')
      .sort({updatedAt:-1})
      .limit(100);
  }

  const completed=tasks.filter(task=>task.status==='Done').length;
  const activeTasks=tasks.filter(task=>task.status!=='Done');
  const overdue=activeTasks.filter(task=>task.dueDate&&new Date(task.dueDate)<new Date()).length;
  const kpis=canViewWorkHistory
    ? await KPI.find({user:target._id}).populate('project','name code').sort({createdAt:-1}).limit(12)
    : [];

  const kpiSummary={
    total:kpis.length,
    onTrack:kpis.filter(kpi=>kpi.status==='On Track').length,
    watch:kpis.filter(kpi=>kpi.status==='Watch').length
  };

  let payrollProfileStatus=null;
  if(self||admin){
    const profile=await PayrollProfile.findOne({user:target._id}).select('completionStatus missingFields lastSubmittedAt').lean();
    const missing=profile?.missingFields||[];
    payrollProfileStatus={
      completionStatus:profile?.completionStatus||'Missing',
      missingCount:profile?missing.length:13,
      missingLabels:profile?payrollFieldLabels(missing):payrollFieldLabels(['legalName','sin','addressLine1','city','province','postalCode','taxProvince','paymentMethod','bankName','institutionNumber','transitNumber','accountNumber','accountType']),
      lastSubmittedAt:profile?.lastSubmittedAt||null
    };
  }

  res.json({
    user:target,
    payrollProfileStatus,
    recentWork:tasks.slice(0,6),
    workHistory:tasks,
    kpis,
    canViewWorkHistory,
    workSummary:{
      total:tasks.length,
      completed,
      active:activeTasks.length,
      overdue
    },
    kpiSummary
  });
});


r.get('/me', async (req, res) => {
  const user = await User.findById(req.user._id)
    .select('-passwordHash')
    .populate('manager', 'name title employeeId avatarUrl')
    .populate('team', 'name code manager lead');

  const [tasks, kpis] = await Promise.all([
    Task.find({ $or:[{assignee:req.user._id},{assignees:req.user._id}] }).populate('project','name code owner').populate('assignees','name employeeId avatarUrl title role').populate('reporter','name employeeId avatarUrl title role').sort({updatedAt:-1}),
    KPI.find({ user: req.user._id }).populate('project', 'name code').sort({ createdAt: -1 })
  ]);

  const done = tasks.filter(t => t.status === 'Done').length;
  const active = tasks.filter(t => !['Done', 'Backlog'].includes(t.status)).length;
  const overdue = tasks.filter(
    t => t.dueDate && new Date(t.dueDate) < new Date() && t.status !== 'Done'
  ).length;

  const payrollProfile=await PayrollProfile.findOne({user:req.user._id}).select('completionStatus missingFields lastSubmittedAt').lean();
  const payrollMissing=payrollProfile?.missingFields||[];
  const payrollProfileStatus={
    completionStatus:payrollProfile?.completionStatus||'Missing',
    missingCount:payrollProfile?payrollMissing.length:13,
    missingLabels:payrollProfile?payrollFieldLabels(payrollMissing):payrollFieldLabels(['legalName','sin','addressLine1','city','province','postalCode','taxProvince','paymentMethod','bankName','institutionNumber','transitNumber','accountNumber','accountType']),
    lastSubmittedAt:payrollProfile?.lastSubmittedAt||null
  };
  res.json({ user, payrollProfileStatus, tasks, kpis, summary: { assigned: tasks.length, done, active, overdue } });
});

r.patch('/me', async (req, res) => {
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  const allowed = ['name', 'title', 'department', 'location', 'phone', 'bio', 'skills', 'timezone', 'githubUrl'];
  const patch = {};

  for (const key of allowed) {
    if (req.body[key] !== undefined) patch[key] = req.body[key];
  }

  if (typeof patch.skills === 'string') {
    patch.skills = patch.skills.split(',').map(x => x.trim()).filter(Boolean);
  }

  if (patch.githubUrl !== undefined) {
    const current = await User.findById(req.user._id).select('department');
    const department = patch.department ?? current?.department ?? '';
    if (patch.githubUrl && !isEngineeringDepartment(department)) {
      return res.status(403).json({ message: 'GitHub profiles are available to engineering/technology employees.' });
    }
    if (patch.githubUrl && !/^https:\/\/github\.com\/[A-Za-z0-9-]+\/?$/i.test(String(patch.githubUrl).trim())) {
      return res.status(400).json({ message: 'Enter a valid GitHub profile URL.' });
    }
    patch.githubUrl = String(patch.githubUrl || '').trim();
  }

  const user = await User.findByIdAndUpdate(req.user._id, patch, {
    new: true,
    runValidators: true
  }).select('-passwordHash');

  res.json({ user });
});

r.post('/me/avatar', upload.single('file'), async (req, res) => {
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  if (!req.file) return res.status(400).json({ message: 'Choose an image' });
  if (!req.file.mimetype.startsWith('image/')) {
    return res.status(400).json({ message: 'Profile photo must be an image' });
  }

  const result = await uploadBuffer(req.file.buffer, {
    folder: `xynysys-control/profiles/${req.user._id}`,
    resource_type: 'image'
  });

  const user = await User.findByIdAndUpdate(
    req.user._id,
    { avatarUrl: result.secure_url, avatarPublicId: result.public_id },
    { new: true }
  ).select('-passwordHash');

  res.json({ user });
});

// Admin and Project Managers create/manage teams.
r.post('/teams',async(req,res)=>{
  if(!canCreateTeam(req.user.role))return res.status(403).json({message:'You cannot create teams.'});
  const parsed=z.object({name:z.string().min(2),code:z.string().optional(),description:z.string().optional(),department:z.string().optional(),manager:z.string().optional(),lead:z.string().nullable().optional(),members:z.array(z.string()).optional()}).safeParse(req.body);
  if(!parsed.success)return res.status(400).json({message:'Invalid team details.'});
  const managerId=req.user.role==='Project Manager'?String(req.user._id):String(parsed.data.manager||'');
  const manager=await User.findById(managerId);
  if(!manager||manager.role!=='Project Manager')return res.status(400).json({message:'Every team must have a Project Manager.'});
  let lead=null;
  if(parsed.data.lead){
    lead=await User.findOne({_id:parsed.data.lead,role:'Lead',active:true});
    if(!lead)return res.status(400).json({message:'Selected Team Lead is unavailable.'});
    if(lead.team||await Team.exists({lead:lead._id,active:true}))return res.status(409).json({message:'That Team Lead already belongs to or leads another team.'});
  }
  const team=await Team.create({name:parsed.data.name,code:parsed.data.code,description:parsed.data.description,department:parsed.data.department||manager.department||'Delivery',manager:manager._id,lead:lead?._id||null});
  if(lead){lead.team=team._id;lead.manager=manager._id;lead.title='Team Lead';await lead.save();}
  res.status(201).json({team:await Team.findById(team._id).populate('manager','name title employeeId avatarUrl role').populate('lead','name title employeeId avatarUrl role')});
});
r.patch('/teams/:id',async(req,res)=>{
  const team=await Team.findById(req.params.id);if(!team||!team.active)return res.status(404).json({message:'Team not found.'});
  const ok=req.user.role==='Admin'||(req.user.role==='Project Manager'&&String(team.manager)===String(req.user._id));
  if(!ok)return res.status(403).json({message:'Only Admin or this team’s Project Manager can manage it.'});
  if(req.body.lead!==undefined){
    const next=String(req.body.lead||'');
    if(!next){if(team.lead)await User.updateOne({_id:team.lead},{$unset:{team:1},$set:{manager:team.manager}});await User.updateMany({team:team._id,role:{$in:['Member','Intern']}},{$unset:{team:1,manager:1}});team.lead=null;}
    else{
      const lead=await User.findOne({_id:next,role:'Lead',active:true});if(!lead)return res.status(400).json({message:'Selected Team Lead is unavailable.'});
      const other=await Team.findOne({_id:{$ne:team._id},lead:lead._id,active:true});if(other||lead.team&&String(lead.team)!==String(team._id))return res.status(409).json({message:'That Team Lead already belongs to another team.'});
      if(team.lead&&String(team.lead)!==String(lead._id))await User.updateOne({_id:team.lead},{$unset:{team:1},$set:{manager:team.manager}});
      team.lead=lead._id;lead.team=team._id;lead.manager=team.manager;lead.title='Team Lead';await lead.save();
      await User.updateMany({team:team._id,role:{$in:['Member','Intern']}},{$set:{manager:lead._id}});
    }
  }
  if(req.body.name!==undefined)team.name=String(req.body.name||'').trim();
  if(req.body.description!==undefined)team.description=String(req.body.description||'');
  if(req.body.department!==undefined)team.department=String(req.body.department||'');
  await team.save();res.json({team});
});
r.patch('/teams/:id/members',async(req,res)=>{
  const team=await Team.findById(req.params.id);if(!team||!team.active)return res.status(404).json({message:'Team not found.'});
  const ok=req.user.role==='Admin'||(req.user.role==='Project Manager'&&String(team.manager)===String(req.user._id));
  if(!ok)return res.status(403).json({message:'Only Admin or this team’s Project Manager can manage members.'});
  if(!team.lead)return res.status(409).json({message:'Assign the Team Lead before adding Members or Interns.'});
  const ids=[...new Set((req.body.memberIds||[]).map(String))];
  const selected=await User.find({_id:{$in:ids},active:true,role:{$in:['Member','Intern']}});
  if(selected.length!==ids.length)return res.status(400).json({message:'Teams can contain Members and Interns beneath the Team Lead.'});
  const conflict=selected.find(x=>x.team&&String(x.team)!==String(team._id));if(conflict)return res.status(409).json({message:`${conflict.name} already belongs to another team.`});
  const current=await User.find({team:team._id,role:{$in:['Member','Intern']}}).select('_id');
  const removed=current.map(x=>String(x._id)).filter(x=>!ids.includes(x));
  if(removed.length)await User.updateMany({_id:{$in:removed}},{$unset:{team:1,manager:1}});
  if(ids.length)await User.updateMany({_id:{$in:ids}},{$set:{team:team._id,manager:team.lead}});
  res.json({ok:true});
});

// Admin can manage everyone. Project Manager can manage only Members
// who belong to their own team and report to them.
r.patch('/users/:id', async (req, res) => {
  if(!['Admin','Project Manager'].includes(req.user.role))return res.status(403).json({message:'Only Admin or an authorized Project Manager can edit employee records.'});
  const employee = await User.findById(req.params.id);
  if (!employee) return res.status(404).json({ message: 'Employee not found' });

  if (req.user.role !== 'Admin' && !(await employeeWithinManagedScope(req.user, employee))) {
    return res.status(403).json({
      message: 'You can manage only Team Members assigned to your own team.'
    });
  }

  const patch = {};

  if (req.user.role === 'Admin') {
    const allowed = [
      'name',
      'role',
      'title',
      'department',
      'location',
      'phone',
      'bio',
      'manager',
      'team',
      'employmentType',
      'startDate',
      'active',
      'githubUrl',
      'baseHourlyPay',
      'ptoAnnualHours',
      'ptoOpeningBalanceHours'
    ];

    for (const key of allowed) {
      if (req.body[key] !== undefined) patch[key] = req.body[key] || null;
    }

    // Prevent accidentally making a Project Manager through a lower-level edit flow
    // without explicit Admin authority (this route is Admin-authorized here).
  } else {
    // Project Managers cannot change role, team, manager, active state, or access level.
    const allowed = ['name', 'title', 'department', 'location', 'phone', 'bio', 'githubUrl'];
    for (const key of allowed) {
      if (req.body[key] !== undefined) patch[key] = req.body[key];
    }
  }

  const user = await User.findByIdAndUpdate(req.params.id, patch, {
    new: true,
    runValidators: true
  })
    .select('-passwordHash')
    .populate('manager', 'name title employeeId avatarUrl role')
    .populate('team', 'name code manager lead');

  res.json({ user });
});

r.post('/users/:id/deactivate', async (req, res) => {
  if(req.user.role!=='Admin')return res.status(403).json({message:'Only Admin can deactivate employees.'});
  if (String(req.params.id) === String(req.user._id)) return res.status(400).json({ message: 'You cannot deactivate your own account.' });
  const employee = await User.findById(req.params.id);
  if (!employee) return res.status(404).json({ message: 'Employee not found.' });
  if(req.user.role==='Project Manager' && !(await employeeWithinManagedScope(req.user,employee))) return res.status(403).json({message:'You can deactivate only members of your own team.'});
  if(req.user.role==='Project Manager' && !['Member','Lead','Intern'].includes(employee.role)) return res.status(403).json({message:'Project Managers cannot deactivate managers or administrators.'});
  if (employee.role === 'Admin') {
    const admins = await User.countDocuments({ role:'Admin', active:true });
    if (admins <= 1) return res.status(400).json({ message: 'The last active Administrator cannot be deactivated.' });
  }
  employee.active = false;
  employee.employmentStatus = req.body.status === 'Terminated' ? 'Terminated' : 'Resigned';
  employee.resignedAt = new Date();
  employee.offboardingReason = String(req.body.reason || '').trim();
  employee.deactivatedBy = req.user._id;
  await closeOpenShift({user:employee,req,at:new Date(),reason:'admin-force-close',status:'Adjusted',editedBy:req.user._id,editReason:`Offboarding: ${employee.offboardingReason||employee.employmentStatus}`}).catch(()=>null);
  await employee.save();
  if(employee.role==='Project Manager')await Team.updateMany({manager:employee._id},{$set:{active:false}});
  if(employee.role==='Lead')await Team.updateMany({lead:employee._id},{$unset:{lead:1}});
  await User.updateMany({ manager:employee._id }, { $unset:{ manager:1 } });
  const io=req.app.get('io'); if(io)io.to(`user:${employee._id}`).emit('account:deactivated',{reason:employee.offboardingReason});
  res.json({ ok:true });
});

r.delete('/users/:id', async (req,res)=>{
  if(req.user.role!=='Admin')return res.status(403).json({message:'Only Admin can remove employees.'});
  if(String(req.params.id)===String(req.user._id))return res.status(400).json({message:'You cannot remove your own account.'});
  const employee=await User.findById(req.params.id);if(!employee)return res.status(404).json({message:'Employee not found.'});
  if(req.user.role==='Project Manager'&&!(await employeeWithinManagedScope(req.user,employee)))return res.status(403).json({message:'You can remove only members of your own team.'});
  if(req.user.role==='Project Manager'&&!['Member','Lead','Intern'].includes(employee.role))return res.status(403).json({message:'Project Managers cannot remove managers or administrators.'});
  if(employee.role==='Admin'){const admins=await User.countDocuments({role:'Admin',active:true});if(admins<=1)return res.status(400).json({message:'The last active Administrator cannot be removed.'});}
  employee.active=false;employee.employmentStatus='Inactive';employee.resignedAt=new Date();employee.offboardingReason=String(req.body?.reason||'Removed from active workforce').trim();employee.deactivatedBy=req.user._id;await closeOpenShift({user:employee,req,at:new Date(),reason:'admin-force-close',status:'Adjusted',editedBy:req.user._id,editReason:`Offboarding: ${employee.offboardingReason}`}).catch(()=>null);await employee.save();
  req.app.get('io')?.to(`user:${employee._id}`).emit('account:deactivated',{reason:employee.offboardingReason});
  res.json({ok:true,softDeleted:true});
});

r.post('/users/:id/reactivate', async (req, res) => {
  if(req.user.role!=='Admin')return res.status(403).json({message:'Only Admin can reactivate employees.'});
  const existing=await User.findById(req.params.id);if(!existing)return res.status(404).json({message:'Employee not found'});if(req.user.role==='Project Manager'&&!(await employeeWithinManagedScope(req.user,existing)))return res.status(403).json({message:'You can reactivate only members of your own team.'});
  const employee=await User.findByIdAndUpdate(req.params.id,{active:true,employmentStatus:'Active',$unset:{resignedAt:1,offboardingReason:1,deactivatedBy:1}},{new:true}).select('-passwordHash');
  if(!employee)return res.status(404).json({message:'Employee not found'});
  res.json({user:employee});
});

r.get('/performance/:id', async (req, res) => {
  const id = req.params.id === 'me' ? req.user._id : req.params.id;

  if (
    String(id) !== String(req.user._id) &&
    !['Admin', 'Project Manager', 'Lead', 'Auditor'].includes(req.user.role)
  ) {
    return res.status(403).json({ message: 'Forbidden' });
  }

  // Project Manager may inspect only their own team.
  if (['Project Manager','Lead'].includes(req.user.role) && String(id) !== String(req.user._id)) {
    const target = await User.findById(id).select('team manager role');
    if (!target || !(await employeeWithinManagedScope(req.user, target))) {
      return res.status(403).json({ message: 'You can view performance only for your own team.' });
    }
  }

  const [user, tasks, kpis] = await Promise.all([
    User.findById(id)
      .select('-passwordHash')
      .populate('manager', 'name title employeeId avatarUrl')
      .populate('team', 'name code manager lead'),
    Task.find({ $or:[{assignee:id},{assignees:id}] }).populate('project', 'name code owner').populate('assignees','name employeeId avatarUrl title role').sort({ updatedAt: -1 }),
    KPI.find({ user: id }).populate('project', 'name code').sort({ createdAt: -1 })
  ]);

  if (!user) return res.status(404).json({ message: 'Employee not found' });

  const completed = tasks.filter(t => t.status === 'Done').length;
  const onTime = tasks.filter(
    t => t.status === 'Done' && (!t.dueDate || t.updatedAt <= t.dueDate)
  ).length;
  const avgKpi = kpis.length
    ? Math.round(
        kpis.reduce(
          (sum, kpi) =>
            sum + Math.min(130, (kpi.actual / Math.max(kpi.target, 1)) * 100),
          0
        ) / kpis.length
      )
    : 0;

  res.json({
    user,
    tasks,
    kpis,
    metrics: {
      completed,
      onTimeRate: completed ? Math.round((onTime / completed) * 100) : 100,
      avgKpi,
      open: tasks.filter(t => t.status !== 'Done').length
    }
  });
});

r.post('/kpis', allow('Admin', 'Project Manager', 'Lead'), async (req, res) => {
  if(req.body.project){
    const access=await canAccessProject(req.user,req.body.project);
    if(!access.project)return res.status(404).json({message:'Project not found.'});
    if(!access.allowed)return res.status(403).json({message:'This project is outside your authorized scope.'});
  }
  if (['Project Manager','Lead'].includes(req.user.role)) {
    const target = await User.findById(req.body.user).select('team manager role');
    if (!target || !(await employeeWithinManagedScope(req.user, target))) {
      return res.status(403).json({ message: 'KPIs can be assigned only to your own team members.' });
    }
  }

  const item = await KPI.create({ ...req.body, assignedBy: req.user._id });
  if (String(req.body.user) !== String(req.user._id)) {
    const note = await Notification.create({ user:req.body.user, type:'kpi', title:`New KPI: ${item.name}`, body:`Target ${item.target}${item.unit||''}`, href:'/performance' });
    req.app.get('io')?.to(`user:${req.body.user}`).emit('notification:new', note);
  }
  res.status(201).json({ item });
});

r.patch('/kpis/:id', async (req, res) => {
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  const kpi = await KPI.findById(req.params.id);
  if (!kpi) return res.status(404).json({ message: 'KPI not found' });

  const self = String(kpi.user) === String(req.user._id);

  if (self) {
    if (req.body.actual !== undefined) kpi.actual = req.body.actual;
    if (req.body.notes !== undefined) kpi.notes = req.body.notes;
  } else if (['Admin','Project Manager','Lead'].includes(req.user.role)) {
    if(req.user.role!=='Admin'){
      const target = await User.findById(kpi.user).select('team manager role');
      if (!target || !(await employeeWithinManagedScope(req.user, target))) return res.status(403).json({ message: 'You can manage KPIs only for your own team.' });
    }
    if(req.body.project!==undefined&&req.body.project){
      const access=await canAccessProject(req.user,req.body.project);
      if(!access.project)return res.status(404).json({message:'Project not found.'});
      if(!access.allowed)return res.status(403).json({message:'This project is outside your authorized scope.'});
    }
    for(const field of ['project','name','category','unit','target','actual','weight','period','periodStart','periodEnd','notes','objective','parentGoal','scope','dueDate']){
      if(req.body[field]!==undefined)kpi[field]=req.body[field];
    }
  } else {
    return res.status(403).json({ message: 'Forbidden' });
  }

  const ratio = kpi.actual / Math.max(kpi.target, 1);
  kpi.status = ratio >= 0.9 ? 'On Track' : ratio >= 0.7 ? 'Watch' : 'Off Track';
  await kpi.save();

  res.json({ item: kpi });
});

export default r;
