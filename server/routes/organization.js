import express from'express';
import User from'../models/User.js';import Team from'../models/Team.js';import{auth}from'../middleware/auth.js';
const router=express.Router();router.use(auth);
router.get('/tree',async(req,res,next)=>{try{
 let teams=[],users=[],scope='master';
 if(['Admin','Auditor'].includes(req.user.role)){
  [teams,users]=await Promise.all([
   Team.find({active:true}).populate('manager','name employeeId title role avatarUrl').populate('lead','name employeeId title role avatarUrl team').lean(),
   User.find({active:true}).select('name email employeeId title role team manager avatarUrl department employmentType').populate('team','name code manager lead').populate('manager','name employeeId title role avatarUrl').lean()
  ]);
 }else if(req.user.role==='Project Manager'){
  scope='managed';teams=await Team.find({manager:req.user._id,active:true}).populate('manager','name employeeId title role avatarUrl').populate('lead','name employeeId title role avatarUrl team').lean();
  const ids=teams.map(x=>x._id);users=await User.find({active:true,$or:[{_id:req.user._id},{team:{$in:ids}}]}).select('name email employeeId title role team manager avatarUrl department employmentType').populate('team','name code manager lead').populate('manager','name employeeId title role avatarUrl').lean();
 }else{
  scope='team';const team=req.user.team?await Team.findOne({_id:req.user.team,active:true}).populate('manager','name employeeId title role avatarUrl').populate('lead','name employeeId title role avatarUrl team').lean():null;
  teams=team?[team]:[];users=req.user.team?await User.find({active:true,team:req.user.team}).select('name email employeeId title role team manager avatarUrl department employmentType').populate('team','name code manager lead').populate('manager','name employeeId title role avatarUrl').lean():[req.user];
  if(team?.manager&&!users.some(x=>String(x._id)===String(team.manager._id)))users.unshift(team.manager);
 }
 res.json({scope,users,teams});
}catch(e){next(e)}});
export default router;
