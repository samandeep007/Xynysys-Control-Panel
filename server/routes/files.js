import{Router}from'express';
import multer from'multer';
import Project from'../models/Project.js';
import ProjectFile from'../models/ProjectFile.js';
import{auth}from'../middleware/auth.js';
import cloudinary,{configureCloudinary}from'../config/cloudinary.js';
import{audit}from'../utils/audit.js';
import{canAccessProject}from'../utils/projectAccess.js';

const r=Router();
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:50*1024*1024}});
r.use(auth);

const id=v=>String(v?._id||v||'');
const folder=v=>{
  let x=String(v||'/').replace(/\\/g,'/').trim();
  if(!x.startsWith('/'))x='/'+x;
  x=x.replace(/\/+/g,'/');
  if(x.length>1&&x.endsWith('/'))x=x.slice(0,-1);
  return x;
};

function projectFileManager(user,project){
  return user.role==='Admin'||(user.role==='Project Manager'&&id(project.owner)===id(user._id));
}
function canMutateItem(user,project,item){
  return projectFileManager(user,project)||id(item.uploadedBy)===id(user._id);
}

r.get('/projects/:projectId',async(req,res)=>{
  const access=await canAccessProject(req.user,req.params.projectId);
  const p=access.project;
  if(!p)return res.status(404).json({message:'Project not found'});
  if(!access.allowed)return res.status(403).json({message:'This project is outside your authorized scope.'});

  const f=folder(req.query.folder);
  const items=await ProjectFile.find({project:p._id,folder:f})
    .populate('uploadedBy','name employeeId avatarUrl role')
    .sort({kind:-1,name:1});

  res.json({
    folder:f,
    items,
    permissions:{canManageAll:projectFileManager(req.user,p)}
  });
});

r.post('/projects/:projectId/folders',async(req,res)=>{
  const access=await canAccessProject(req.user,req.params.projectId);
  const p=access.project;
  if(!p)return res.status(404).json({message:'Project not found'});
  if(!access.allowed)return res.status(403).json({message:'This project is outside your authorized scope.'});
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});

  const parent=folder(req.body.folder);
  const name=String(req.body.name||'').trim().replace(/[\\/]/g,'');
  if(!name)return res.status(400).json({message:'Folder name required'});
  if(await ProjectFile.exists({project:p._id,folder:parent,name,kind:'folder'}))return res.status(409).json({message:'Folder already exists'});

  const item=await ProjectFile.create({project:p._id,kind:'folder',name,folder:parent,uploadedBy:req.user._id});
  await audit({req,project:p._id,action:'Shared folder created',detail:`${parent}/${name}`,entityType:'ProjectFile',entityId:item._id});
  res.status(201).json({item});
});

r.post('/projects/:projectId/upload',upload.array('files',20),async(req,res)=>{
  if(!req.files?.length)return res.status(400).json({message:'Choose files'});
  const access=await canAccessProject(req.user,req.params.projectId);
  const p=access.project;
  if(!p)return res.status(404).json({message:'Project not found'});
  if(!access.allowed)return res.status(403).json({message:'This project is outside your authorized scope.'});
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  if(!configureCloudinary())return res.status(503).json({message:'Cloudinary is not configured'});

  const parent=folder(req.body.folder),created=[];
  for(const file of req.files){
    const data=`data:${file.mimetype};base64,${file.buffer.toString('base64')}`;
    const result=await cloudinary.uploader.upload(data,{
      folder:`xynysys-control/projects/${p._id}${parent==='/'?'':parent}`,
      resource_type:'auto',use_filename:true,unique_filename:true
    });
    created.push(await ProjectFile.create({
      project:p._id,kind:'file',name:file.originalname,folder:parent,
      mimeType:file.mimetype,size:file.size,url:result.secure_url,publicId:result.public_id,
      uploadedBy:req.user._id
    }));
  }
  await audit({req,project:p._id,action:'Shared files uploaded',detail:`${created.length} file(s)`,entityType:'ProjectFile'});
  res.status(201).json({items:created});
});

r.patch('/:id',async(req,res)=>{
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  const item=await ProjectFile.findById(req.params.id);
  if(!item)return res.status(404).json({message:'File not found'});
  const access=await canAccessProject(req.user,item.project);
  if(!access.project||!access.allowed)return res.status(403).json({message:'This item is outside your authorized project scope.'});
  if(!canMutateItem(req.user,access.project,item))return res.status(403).json({message:'You can edit only files/folders you created. Project Managers can manage the whole project drive.'});

  if(req.body.name!==undefined){
    const name=String(req.body.name||'').trim().replace(/[\\/]/g,'');
    if(!name)return res.status(400).json({message:'Name is required.'});
    item.name=name;
  }
  if(req.body.description!==undefined)item.description=String(req.body.description||'');
  if(req.body.starred!==undefined)item.starred=Boolean(req.body.starred);
  await item.save();

  await audit({req,project:item.project,action:'Shared item updated',detail:item.name,entityType:'ProjectFile',entityId:item._id});
  res.json({item});
});

r.delete('/:id',async(req,res)=>{
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  const item=await ProjectFile.findById(req.params.id);
  if(!item)return res.status(404).json({message:'File not found'});
  const access=await canAccessProject(req.user,item.project);
  if(!access.project||!access.allowed)return res.status(403).json({message:'This item is outside your authorized project scope.'});
  if(!canMutateItem(req.user,access.project,item))return res.status(403).json({message:'You can delete only files/folders you created. Project Managers can manage the whole project drive.'});

  if(item.kind==='folder'){
    const path=item.folder==='/'?`/${item.name}`:`${item.folder}/${item.name}`;
    const children=await ProjectFile.find({project:item.project,$or:[{folder:path},{folder:{$regex:`^${path.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}/`}}]});
    for(const child of children){
      if(child.kind==='file'&&child.publicId&&configureCloudinary()){
        try{await cloudinary.uploader.destroy(child.publicId,{resource_type:'auto'})}catch{}
      }
      await child.deleteOne();
    }
  }

  if(item.kind==='file'&&item.publicId&&configureCloudinary()){
    try{await cloudinary.uploader.destroy(item.publicId,{resource_type:'auto'})}catch{}
  }
  await item.deleteOne();
  await audit({req,project:item.project,action:'Shared item deleted',detail:item.name,entityType:'ProjectFile',entityId:item._id});
  res.json({ok:true});
});

export default r;
