import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import User from '../models/User.js';
import { auth } from '../middleware/auth.js';
import { env } from '../config/env.js';
import { SESSION_COOKIE,sessionCookieOptions,clearSessionCookieOptions } from '../config/session.js';
import { audit } from '../utils/audit.js';

const r=Router();

const publicUser=user=>({
  _id:user._id,
  name:user.name,
  email:user.email,
  role:user.role,
  title:user.title,
  department:user.department,
  avatarUrl:user.avatarUrl,
  team:user.team,
  employeeId:user.employeeId
});

r.post('/login',async(req,res)=>{
  const parsed=z.object({email:z.string().email(),password:z.string().min(8).max(200)}).safeParse(req.body);
  if(!parsed.success)return res.status(400).json({message:'Valid email and password required'});

  const user=await User.findOne({email:parsed.data.email.toLowerCase(),active:true}).select('+passwordHash');
  if(!user||!await user.verifyPassword(parsed.data.password)){
    return res.status(401).json({message:'Invalid credentials'});
  }

  user.lastLoginAt=new Date();
  await user.save();

  const token=jwt.sign(
    {sub:String(user._id),role:user.role},
    env.JWT_SECRET,
    {expiresIn:'10h',algorithm:'HS256',issuer:'xynysys-control',audience:'xynysys-control-web'}
  );

  res.cookie(SESSION_COOKIE,token,sessionCookieOptions()).json({user:publicUser(user)});
});

r.post('/change-password',auth,async(req,res)=>{
  const parsed=z.object({
    currentPassword:z.string().min(8).max(200),
    newPassword:z.string().min(12).max(200)
  }).safeParse(req.body);

  if(!parsed.success){
    return res.status(400).json({message:'Current password and a new password of at least 12 characters are required.'});
  }

  const user=await User.findById(req.user._id).select('+passwordHash');
  if(!user||!await user.verifyPassword(parsed.data.currentPassword)){
    return res.status(400).json({message:'Current password is incorrect.'});
  }
  if(parsed.data.currentPassword===parsed.data.newPassword){
    return res.status(400).json({message:'New password must be different.'});
  }

  user.passwordHash=await User.hashPassword(parsed.data.newPassword);
  await user.save();

  // Force re-authentication after a credential change.
  res.clearCookie(SESSION_COOKIE,clearSessionCookieOptions()).json({ok:true,reauthenticate:true});
});

r.post('/logout',auth,async(req,res,next)=>{
  try{
    await audit({req,action:'Signed out',detail:`${req.user.name} signed out. Attendance was left unchanged.`,entityType:'User',entityId:req.user._id});
    res.clearCookie(SESSION_COOKIE,clearSessionCookieOptions()).json({ok:true});
  }catch(err){next(err)}
});

r.get('/me',auth,(req,res)=>res.json({user:publicUser(req.user)}));

export default r;
