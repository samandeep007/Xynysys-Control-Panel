import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import mongoose from 'mongoose';
import path from 'path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'url';
import { createServer } from 'node:http';

import { env } from './config/env.js';
import { connectDB,databaseReady } from './config/db.js';
import { bootstrapConfiguredAdmin } from './config/admin.js';
import { backfillEmployeeIds } from './utils/employeeId.js';
import { attachRealtime } from './realtime.js';
import { startPayrollScheduler, stopPayrollScheduler } from './services/payrollScheduler.js';

import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import peopleRoutes from './routes/people.js';
import projectRoutes from './routes/projects.js';
import recordRoutes from './routes/records.js';
import dashboardRoutes from './routes/dashboard.js';
import uploadRoutes from './routes/uploads.js';
import organizationRoutes from './routes/organization.js';
import messageRoutes from './routes/messages.js';
import calendarRoutes from './routes/calendar.js';
import notificationRoutes from './routes/notifications.js';
import fileRoutes from './routes/files.js';
import careerRoutes from './routes/careers.js';
import operationsRoutes from './routes/operations.js';
import attendanceRoutes from './routes/attendance.js';
import payrollRoutes from './routes/payroll.js';

import { cleanupLegacyIndexes } from './migrations/cleanupLegacyIndexes.js';
import { normalizeLegacyUsers } from './migrations/normalizeLegacyUsers.js';
import { backfillTaskAssignees } from './migrations/backfillTaskAssignees.js';
import { normalizeTeamHierarchy } from './migrations/normalizeTeamHierarchy.js';

const app=express();
const isProduction=process.argv.includes('--production')||env.NODE_ENV==='production';
const port=env.PORT;
const __dirname=path.dirname(fileURLToPath(import.meta.url));
const distPath=path.resolve(__dirname,'../dist');

app.disable('x-powered-by');
app.set('trust proxy',1);
mongoose.set('strictQuery',true);

app.use((req,res,next)=>{
  const requestId=req.get('x-request-id')||crypto.randomUUID();
  req.id=requestId;
  res.setHeader('x-request-id',requestId);
  next();
});

// Helmet remains enabled in every environment. The CSP differs:
// - Production: strict, no inline/eval JavaScript.
// - Development: Vite + @vitejs/plugin-react inject React Refresh code that
//   requires inline/eval execution. This relaxation is NEVER used in production.
const productionCsp={
  directives:{
    defaultSrc:["'self'"],
    baseUri:["'self'"],
    objectSrc:["'none'"],
    frameAncestors:["'none'"],
    scriptSrc:["'self'"],
    styleSrc:["'self'","'unsafe-inline'",'https://fonts.googleapis.com'],
    fontSrc:["'self'",'https://fonts.gstatic.com','data:'],
    imgSrc:["'self'",'data:','blob:','https:'],
    mediaSrc:["'self'",'blob:','https:'],
    connectSrc:["'self'",'ws:','wss:'],
    formAction:["'self'"]
  }
};

const developmentCsp={
  directives:{
    defaultSrc:["'self'"],
    baseUri:["'self'"],
    objectSrc:["'none'"],
    frameAncestors:["'none'"],
    // Required only for Vite React Refresh/HMR during local development.
    scriptSrc:["'self'","'unsafe-inline'","'unsafe-eval'"],
    styleSrc:["'self'","'unsafe-inline'",'https://fonts.googleapis.com'],
    fontSrc:["'self'",'https://fonts.gstatic.com','data:'],
    imgSrc:["'self'",'data:','blob:','https:','http:'],
    mediaSrc:["'self'",'blob:','https:','http:'],
    connectSrc:["'self'",'ws:','wss:','http:','https:'],
    formAction:["'self'"]
  }
};

app.use(helmet({
  // strict-production: enforce the no-inline/no-eval policy in deployed builds.
  // vite-development: React Refresh requires the relaxed policy only in local development.
  contentSecurityPolicy:isProduction?productionCsp:developmentCsp,
  crossOriginResourcePolicy:{policy:'cross-origin'},
  referrerPolicy:{policy:'no-referrer'}
}));

if(env.allowedOrigins.length){
  app.use(cors({
    origin(origin,callback){
      if(!origin||env.allowedOrigins.includes(origin))return callback(null,true);
      return callback(new Error('Origin not allowed by CORS policy.'));
    },
    credentials:true,
    methods:['GET','POST','PATCH','PUT','DELETE','OPTIONS'],
    allowedHeaders:['Content-Type','Authorization','X-Request-Id','X-Requested-With']
  }));
}

// Public production assets are handled before CORS, parsers, API guards,
// authentication and rate limiting. Nothing downstream can turn them into 403 JSON.
if(isProduction){
  const assetsPath=path.join(distPath,'assets');
  if(!fs.existsSync(path.join(distPath,'index.html')))console.error(`[static] Missing build: ${distPath}`);

  app.get('/assets/:file',(req,res)=>{
    const file=path.basename(req.params.file);
    const fullPath=path.join(assetsPath,file);
    if(file!==req.params.file||!fs.existsSync(fullPath)||!fs.statSync(fullPath).isFile()){
      return res.status(404).type('text/plain').send('Asset not found');
    }
    res.setHeader('Cache-Control','no-store, no-cache, must-revalidate');
    res.setHeader('X-Content-Type-Options','nosniff');
    if(file.endsWith('.css'))res.type('text/css; charset=utf-8');
    else if(file.endsWith('.js'))res.type('application/javascript; charset=utf-8');
    return res.sendFile(fullPath);
  });

  app.use(express.static(distPath,{
    index:false,fallthrough:true,etag:false,maxAge:0,
    setHeaders(res){res.setHeader('Cache-Control','no-store, no-cache, must-revalidate');}
  }));
}

app.use(express.json({limit:'1mb'}));
app.use(express.urlencoded({extended:false,limit:'1mb'}));
app.use(cookieParser());
app.use(morgan(isProduction?'combined':'dev'));

// Dynamic API responses should never be cached by browsers or shared proxies.
app.use('/api',(req,res,next)=>{
  res.setHeader('Cache-Control','no-store');
  next();
});

// Cookie-authenticated mutations require a non-simple AJAX header. Combined with
// host-only SameSite=Strict cookies and exact CORS allowlisting, this blocks
// cross-site form submissions from mutating portal data.
app.use('/api',(req,res,next)=>{
  if(['GET','HEAD','OPTIONS'].includes(req.method))return next();
  if(req.get('x-requested-with')==='XMLHttpRequest')return next();
  return res.status(403).json({message:'Invalid request origin.',requestId:req.id});
});

const apiLimiter=rateLimit({
  windowMs:15*60*1000,
  limit:1200,
  standardHeaders:true,
  legacyHeaders:false,
  skip:req=>req.path.startsWith('/health')
});
app.use('/api',apiLimiter);

const loginLimiter=rateLimit({
  windowMs:15*60*1000,
  limit:15,
  standardHeaders:true,
  legacyHeaders:false,
  skipSuccessfulRequests:true,
  message:{message:'Too many sign-in attempts. Try again later.'}
});
app.use('/api/auth/login',loginLimiter);

app.get('/api/health/build',(req,res)=>{
  const assetsDir=path.join(distPath,'assets');
  const assets=isProduction&&fs.existsSync(assetsDir)?fs.readdirSync(assetsDir).filter(name=>/\.(js|css)$/.test(name)).sort():[];
  res.setHeader('Cache-Control','no-store');
  res.json({ok:true,mode:isProduction?'production':'development',assets});
});

app.get('/api/health/live',(req,res)=>res.json({ok:true,status:'live'}));
app.get('/api/health/ready',(req,res)=>{
  const ready=databaseReady();
  res.status(ready?200:503).json({ok:ready,status:ready?'ready':'not-ready'});
});
// Backward-compatible health endpoint and Render health-check target fallback.
app.get('/api/health',(req,res)=>{
  const ready=databaseReady();
  res.status(ready?200:503).json({ok:ready,status:ready?'ready':'not-ready'});
});

app.use('/api/auth',authRoutes);
app.use('/api/users',userRoutes);
app.use('/api/people',peopleRoutes);
app.use('/api/organization',organizationRoutes);
app.use('/api/notifications',notificationRoutes);
app.use('/api/calendar',calendarRoutes);
app.use('/api/messages',messageRoutes);
app.use('/api/careers',careerRoutes);
app.use('/api/files',fileRoutes);
app.use('/api/projects',projectRoutes);
app.use('/api/dashboard',dashboardRoutes);
app.use('/api/operations',operationsRoutes);
app.use('/api/attendance',attendanceRoutes);
app.use('/api/payroll',payrollRoutes);
app.use('/api',recordRoutes);
app.use('/api',uploadRoutes);

// Unknown API routes must return JSON, never the SPA index.html.
app.use('/api',(req,res)=>res.status(404).json({message:'API route not found'}));

if(isProduction){
  // SPA navigation fallback comes last, after every API route.
  app.get('*',(req,res)=>{
    res.setHeader('Cache-Control','no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma','no-cache');
    res.setHeader('Expires','0');
    res.type('html').sendFile(path.join(distPath,'index.html'));
  });
}else{
  const { createServer:createViteServer }=await import('vite');
  const vite=await createViteServer({server:{middlewareMode:true},appType:'spa'});
  app.use(vite.middlewares);
}

app.use((err,req,res,next)=>{
  const requestId=req.id||'unknown';
  const status=Number(err?.status||err?.statusCode)||500;


  console.error('[request:error]',{
    requestId,
    method:req.method,
    path:req.originalUrl,
    status,
    name:err?.name,
    code:err?.code,
    message:err?.message,
    ...(isProduction?{}:{stack:err?.stack})
  });

  if(err?.name==='MulterError'){
    const message=err.code==='LIMIT_FILE_SIZE'?'That file is too large for this upload.':`Upload failed: ${err.message}`;
    return res.status(413).json({message,requestId});
  }

  if(err?.code==='CLOUDINARY_NOT_CONFIGURED'||String(err?.message||'').toLowerCase().includes('cloudinary')){
    const message=err?.code==='CLOUDINARY_NOT_CONFIGURED'
      ?'Cloudinary is not configured.'
      :err?.http_code===401
        ?'Cloudinary authentication failed.'
        :'Cloud upload failed.';
    return res.status(502).json({message,requestId});
  }

  if(String(err?.message||'').includes('CORS policy')){
    return res.status(403).json({message:'Origin not allowed.',requestId});
  }

  res.status(status>=400&&status<600?status:500).json({
    message:status>=500?'Unexpected server error':(err?.message||'Request failed'),
    requestId
  });
});

let httpServer;
let shuttingDown=false;

async function shutdown(signal,exitCode=0){
  if(shuttingDown)return;
  shuttingDown=true;
  console.log(`[shutdown] ${signal} received`);

  const forceTimer=setTimeout(()=>{
    console.error('[shutdown] forced exit after timeout');
    process.exit(1);
  },15000);
  forceTimer.unref();

  try{
    if(httpServer){
      await new Promise(resolve=>httpServer.close(()=>resolve()));
    }
    stopPayrollScheduler();
    await mongoose.disconnect();
    console.log('[shutdown] complete');
    process.exit(exitCode);
  }catch(error){
    console.error('[shutdown] failed',{message:error.message});
    process.exit(1);
  }
}

process.on('SIGTERM',()=>shutdown('SIGTERM',0));
process.on('SIGINT',()=>shutdown('SIGINT',0));
process.on('unhandledRejection',reason=>{
  console.error('[process] unhandled rejection',reason);
  shutdown('unhandledRejection',1);
});
process.on('uncaughtException',error=>{
  console.error('[process] uncaught exception',error);
  shutdown('uncaughtException',1);
});

try{
  await connectDB();
  await cleanupLegacyIndexes();
  await normalizeLegacyUsers();
  await bootstrapConfiguredAdmin();
  await backfillEmployeeIds();
  await backfillTaskAssignees();
  await normalizeTeamHierarchy();
  startPayrollScheduler();

  httpServer=createServer(app);
  const io=attachRealtime(httpServer,env.allowedOrigins);
  app.set('io',io);

  httpServer.listen(port,'0.0.0.0',()=>{
    console.log(`[startup] Xynysys Control listening on 0.0.0.0:${port}`);
    console.log(`[startup] mode: ${isProduction?'production':'development'}`);
    console.log(`[security] CSP profile: ${isProduction?'strict-production':'vite-development'}`);
  });
}catch(error){
  console.error('[startup] failed',{code:error?.code,message:error?.message});
  if(error?.code==='INVALID_ENVIRONMENT')console.error(error.message);
  await mongoose.disconnect().catch(()=>{});
  process.exit(1);
}
