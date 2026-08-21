import{Router}from'express';import multer from'multer';import Artifact from'../models/Artifact.js';import{auth,allow}from'../middleware/auth.js';import cloudinary,{configureCloudinary}from'../config/cloudinary.js';import{audit}from'../utils/audit.js';import{canAccessProject}from'../utils/projectAccess.js';
const r=Router();const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:25*1024*1024}});r.use(auth);
r.post('/artifacts/upload',allow('Admin','Project Manager','Lead','Member'),upload.single('file'),async(req,res)=>{try{
  if(!req.file)return res.status(400).json({message:'Choose a file to upload.'});
  if(!req.body.project)return res.status(400).json({message:'Project is required.'});
  const access=await canAccessProject(req.user,req.body.project);
  if(!access.project)return res.status(404).json({message:'Project not found.'});
  if(!access.allowed)return res.status(403).json({message:'This project is outside your authorized scope.'});
  if(req.user.role==='Project Manager'&&String(access.project.owner)!==String(req.user._id))return res.status(403).json({message:'Only the owning Project Manager can upload manager-level project artifacts.'});
  if(!configureCloudinary())return res.status(503).json({message:'Cloudinary is not configured on this environment.'});
  const dataUri=`data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
  const result=await cloudinary.uploader.upload(dataUri,{folder:`xynysys-control/${access.project._id}`,resource_type:'auto',use_filename:true,unique_filename:true});
  const item=await Artifact.create({project:access.project._id,name:req.body.name||req.file.originalname,type:req.body.type||req.file.mimetype,url:result.secure_url,status:req.body.status||'Draft',owner:req.user._id,notes:req.body.notes});
  await audit({req,project:item.project,action:'Artifact uploaded',detail:item.name,entityType:'Artifact',entityId:item._id});res.status(201).json({item});
}catch(e){res.status(400).json({message:e.message})}});export default r;
