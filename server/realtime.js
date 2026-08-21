import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import User from './models/User.js';
import Conversation from './models/Conversation.js';
import { env } from './config/env.js';
import { SESSION_COOKIE } from './config/session.js';

function cookieValue(header='',name){
  for(const part of header.split(';')){
    const[key,...rest]=part.trim().split('=');
    if(key===name)return decodeURIComponent(rest.join('='));
  }
  return null;
}

const refId=value=>String(value?._id??value??'');
function canAccess(user,conversation){
  if(conversation.type==='organization')return true;
  if(conversation.type==='team')return refId(conversation.team)===refId(user.team);
  return (conversation.members||[]).some(member=>refId(member)===refId(user._id));
}

export function attachRealtime(httpServer,allowedOrigins=[]){
  const cors=allowedOrigins.length?{origin:allowedOrigins,credentials:true}:undefined;
  const io=new Server(httpServer,{
    ...(cors?{cors}:{}),
    transports:['websocket','polling'],
    maxHttpBufferSize:1e6,
    pingTimeout:20000,
    pingInterval:25000
  });

  const connections=new Map();

  io.use(async(socket,next)=>{
    try{
      const token=cookieValue(socket.handshake.headers.cookie||'',SESSION_COOKIE);
      if(!token)return next(new Error('Authentication required'));

      const decoded=jwt.verify(token,env.JWT_SECRET,{
        algorithms:['HS256'],issuer:'xynysys-control',audience:'xynysys-control-web'
      });
      const user=await User.findById(decoded.sub).select('name role title team avatarUrl active employeeId');
      if(!user?.active)return next(new Error('Account unavailable'));
      socket.user=user;
      next();
    }catch{
      next(new Error('Unauthorized'));
    }
  });

  io.on('connection',socket=>{
    const uid=String(socket.user._id);
    connections.set(uid,(connections.get(uid)||0)+1);
    socket.join(`user:${uid}`);
    socket.join('organization');
    socket.join(`role:${socket.user.role}`);
    if(socket.user.team)socket.join(`team:${socket.user.team}`);
    io.emit('presence:update',[...connections.keys()]);

    socket.on('conversation:join',async id=>{
      try{
        if(!id)return;
        const conversation=await Conversation.findById(id).select('type team members');
        if(conversation&&canAccess(socket.user,conversation))socket.join(`conversation:${id}`);
      }catch{}
    });
    socket.on('conversation:leave',id=>{if(id)socket.leave(`conversation:${id}`)});
    socket.on('typing:start',async id=>{
      try{
        const conversation=await Conversation.findById(id).select('type team members');
        if(conversation&&canAccess(socket.user,conversation)){
          socket.to(`conversation:${id}`).emit('typing:update',{
            conversationId:id,user:{_id:uid,name:socket.user.name},typing:true
          });
        }
      }catch{}
    });
    socket.on('typing:stop',id=>{
      if(id)socket.to(`conversation:${id}`).emit('typing:update',{
        conversationId:id,user:{_id:uid,name:socket.user.name},typing:false
      });
    });

    socket.on('disconnect',()=>{
      const count=(connections.get(uid)||1)-1;
      if(count<=0)connections.delete(uid);else connections.set(uid,count);
      io.emit('presence:update',[...connections.keys()]);
    });
  });

  return io;
}
