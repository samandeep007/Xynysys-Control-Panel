import Project from '../models/Project.js';

export function projectFilterFor(user) {
  if (['Admin','Auditor'].includes(user.role)) return { archived:false };
  if (user.role === 'Project Manager') {
    return { archived:false, $or:[{owner:user._id},{members:user._id}] };
  }
  return { archived:false, members:user._id };
}

export async function canAccessProject(user, projectId) {
  const project = await Project.findById(projectId).select('owner members archived');
  if (!project || project.archived) return { allowed:false, project:null };
  if (['Admin','Auditor'].includes(user.role)) return { allowed:true, project };

  const own = String(project.owner||'') === String(user._id);
  const member = (project.members||[]).some(id=>String(id)===String(user._id));

  if (user.role === 'Project Manager') return { allowed:own||member, project };
  return { allowed:member, project };
}

export async function requireProjectAccess(req,res,next) {
  const id=req.params.id||req.params.projectId||req.body.project;
  if(!id)return res.status(400).json({message:'Project is required.'});
  const result=await canAccessProject(req.user,id);
  if(!result.project)return res.status(404).json({message:'Project not found.'});
  if(!result.allowed)return res.status(403).json({message:'This project is outside your authorized scope.'});
  req.projectAccess=result.project;
  next();
}
