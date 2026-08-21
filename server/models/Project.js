import mongoose from 'mongoose';

const projectMemberSchema=new mongoose.Schema({
  user:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  role:{type:String,enum:['Team Lead','Member','Intern'],default:'Member'}
},{_id:false});

const phaseSchema=new mongoose.Schema({
  name:String,
  description:String,
  status:{type:String,enum:['Not Started','In Progress','In Review','Signed Off'],default:'Not Started'},
  startedAt:Date,
  completedAt:Date
},{_id:true});


const defaults=[
  'Product Discovery','Requirements Engineering','System & Architecture Design',
  'UX/UI Design','Project Planning','Development','Testing & QA',
  'Pre-production','Production Launch','Operations & Evolution'
];

const schema=new mongoose.Schema({
  name:{type:String,required:true},
  code:{type:String,required:true,unique:true,uppercase:true},
  description:String,
  githubRepoUrl:{type:String,default:'',trim:true},
  deploymentUrl:{type:String,default:'',trim:true},

  profileImageUrl:{type:String,default:''},
  profileImagePublicId:{type:String,default:''},
  coverImageUrl:{type:String,default:''},
  coverImagePublicId:{type:String,default:''},

  status:{type:String,enum:['Planned','Active','At Risk','On Hold','Completed'],default:'Active'},
  owner:{type:mongoose.Schema.Types.ObjectId,ref:'User'},
  members:[{type:mongoose.Schema.Types.ObjectId,ref:'User'}],
  projectMembers:{type:[projectMemberSchema],default:[]},
  startDate:Date,
  targetDate:Date,
  progress:{type:Number,min:0,max:100,default:0},
  budget:{type:Number,min:0},
  tags:[String],
  phases:{
    type:[phaseSchema],
    default:()=>defaults.map((name,index)=>({name,description:`SDLC Phase ${index+1}`}))
  },
  archived:{type:Boolean,default:false}
},{timestamps:true});

schema.methods.recalculate=function(){
  const total=this.phases.length||1;
  const scores={'Not Started':0,'In Progress':.35,'In Review':.75,'Signed Off':1};
  this.progress=Math.round(this.phases.reduce((sum,phase)=>sum+(scores[phase.status]||0),0)/total*100);
};

export default mongoose.models.Project || mongoose.model('Project',schema);
