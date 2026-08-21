import mongoose from 'mongoose';
import { env } from './env.js';

function redact(uri=''){
  return String(uri).replace(/\/\/([^@/]+)@/,'//***@');
}

export async function connectDB(){
  const uri=env.MONGODB_URI.trim();

  console.log('[database] protocol: mongodb');
  console.log(`[database] target: ${redact(uri)}`);

  await mongoose.connect(uri,{
    serverSelectionTimeoutMS:15000,
    connectTimeoutMS:15000,
    socketTimeoutMS:45000,
    maxPoolSize:20,
    minPoolSize:1,
    maxIdleTimeMS:60000,
    retryWrites:true
  });

  console.log(`[database] connected: ${mongoose.connection.name}`);

  mongoose.connection.on('error',error=>{
    console.error('[database] connection error',{message:error.message,code:error.code});
  });
  mongoose.connection.on('disconnected',()=>console.warn('[database] disconnected'));
  mongoose.connection.on('reconnected',()=>console.log('[database] reconnected'));
}

export function databaseReady(){
  return mongoose.connection.readyState===1;
}
