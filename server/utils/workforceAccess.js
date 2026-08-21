import Team from '../models/Team.js';

const id=v=>String(v?._id||v||'');

export async function managedTeamIds(user){
  if(!user||user.role!=='Project Manager')return [];
  const teams=await Team.find({manager:user._id,active:true}).select('_id').lean();
  return teams.map(team=>id(team._id));
}

export async function employeeWithinManagedScope(actor,employee){
  if(!actor||!employee)return false;
  if(actor.role==='Admin')return true;
  if(actor.role==='Project Manager'){
    if(!['Lead','Member','Intern'].includes(employee.role))return false;
    const teams=new Set(await managedTeamIds(actor));
    return Boolean(employee.team&&teams.has(id(employee.team)));
  }
  if(actor.role==='Lead'){
    return ['Member','Intern'].includes(employee.role)&&Boolean(actor.team)&&id(employee.team)===id(actor.team);
  }
  return id(actor._id)===id(employee._id);
}

export async function workforceScopeQuery(actor,{includeTeamForLead=true}={}){
  if(['Admin','Auditor'].includes(actor.role))return {};
  if(actor.role==='Project Manager'){
    const teams=await managedTeamIds(actor);
    return {$or:[{_id:actor._id},{team:{$in:teams}}]};
  }
  if(actor.role==='Lead'&&includeTeamForLead&&actor.team)return {$or:[{_id:actor._id},{team:actor.team}]};
  return {_id:actor._id};
}
