import { Router } from 'express';
import { z } from 'zod';
import User from '../models/User.js';
import Team from '../models/Team.js';
import { auth } from '../middleware/auth.js';
import { nextEmployeeId } from '../utils/employeeId.js';
import { nextCompanyEmail } from '../utils/companyEmail.js';
import { canCreateRole } from '../utils/permissions.js';
import { workforceScopeQuery } from '../utils/workforceAccess.js';

const r = Router();
r.use(auth);

r.get('/', async (req, res) => {
  const scope=await workforceScopeQuery(req.user);
  const filter=['Admin','Auditor'].includes(req.user.role)?scope:{...scope,active:true};
  const users = await User.find(filter)
    .select('-passwordHash')
    .populate('manager', 'name title employeeId avatarUrl role')
    .populate('team', 'name code lead')
    .sort({ name: 1 });

  res.json({ users });
});

r.post('/', async (req, res) => {
  const parsed = z.object({
    name: z.string().min(2),
    password: z.string().min(8),
    role: z.enum(['Admin','Project Manager','Lead','Member','Intern','Auditor']),
    title: z.string().optional(),
    department: z.string().optional(),
    team: z.string().nullable().optional(),
    manager: z.string().nullable().optional()
  }).safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ message: 'Invalid employee details' });
  }

  const data = parsed.data;

  if (!canCreateRole(req.user.role, data.role)) {
    return res.status(403).json({
      message:
        req.user.role === 'Project Manager'
          ? 'Project Managers can create Team Leads and Team Members within their own team.'
          : 'Your role cannot create employee accounts.'
    });
  }

  let team = data.team || null;
  let manager = data.manager || null;

  // Project Managers create people inside teams they manage.
  if(req.user.role==='Project Manager'){
    if(!data.team)return res.status(400).json({message:'Choose one of your managed teams.'});
    const selectedTeam=await Team.findOne({_id:data.team,manager:req.user._id,active:true});
    if(!selectedTeam)return res.status(403).json({message:'You can add employees only to teams you manage.'});
    team=String(selectedTeam._id);
    if(data.role==='Lead'){
      if(selectedTeam.lead)return res.status(409).json({message:'This team already has a Team Lead. Each team can have only one Team Lead.'});
      manager=String(req.user._id);
    }else{
      if(!selectedTeam.lead)return res.status(409).json({message:'Assign the Team Lead before adding Members or Interns to this team.'});
      manager=String(selectedTeam.lead);
    }
  }

  // Admin cannot assign a non-member manager/team relationship accidentally.
  if (req.user.role === 'Admin' && team) {
    const selectedTeam = await Team.findById(team);
    if (!selectedTeam) return res.status(400).json({ message: 'Selected team does not exist.' });

    if (data.role === 'Project Manager' && String(selectedTeam.lead || '') !== '') {
      return res.status(400).json({
        message: 'Assign Project Managers as team managers from the Teams/Organization screen.'
      });
    }
  }

  let user;
  // Company email is generated server-side from the employee's name.
  // The unique User.email index is the final concurrency guard.
  for(let attempt=0;attempt<5&&!user;attempt++){
    const email=await nextCompanyEmail(data.name);
    try{
      user=await User.create({
    name: data.name,
    email,
    passwordHash: await User.hashPassword(data.password),
    role: data.role,
    title:data.title||(data.role==='Project Manager'?'Project Manager':data.role==='Lead'?'Team Lead':data.role==='Intern'?'Intern':'Team Member'),
    department: data.department || 'Delivery',
    team,
    manager,
    employeeId:await nextEmployeeId(),
    employmentType:data.role==='Intern'?'Intern':'Full-time',
    active:true
      });
    }catch(error){
      if(error?.code!==11000||!String(error?.message||'').includes('email'))throw error;
    }
  }
  if(!user)return res.status(409).json({message:'Could not allocate a unique company email. Please try again.'});

  if(data.role==='Lead'&&team)await Team.findOneAndUpdate({_id:team,$or:[{lead:null},{lead:{$exists:false}}]},{$set:{lead:user._id}});

  const safe = await User.findById(user._id)
    .select('-passwordHash')
    .populate('manager', 'name title employeeId avatarUrl role')
    .populate('team','name code manager lead');

  req.app.get('io')?.emit('people:created', { user: safe });
  res.status(201).json({ user: safe });
});

export default r;
