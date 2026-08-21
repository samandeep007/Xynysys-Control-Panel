import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { env } from '../config/env.js';
import { SESSION_COOKIE } from '../config/session.js';

export async function auth(req,res,next){
  try{
    const token=req.cookies?.[SESSION_COOKIE];
    if(!token)return res.status(401).json({message:'Authentication required'});

    const decoded=jwt.verify(token,env.JWT_SECRET,{algorithms:['HS256'],issuer:'xynysys-control',audience:'xynysys-control-web'});
    const user=await User.findById(decoded.sub);
    if(!user||!user.active)return res.status(401).json({message:'Account unavailable'});

    req.user=user;
    next();
  }catch{
    return res.status(401).json({message:'Invalid or expired session'});
  }
}

export const allow=(...roles)=>(req,res,next)=>
  roles.includes(req.user.role)?next():res.status(403).json({message:'Insufficient permission'});
