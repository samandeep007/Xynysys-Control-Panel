import mongoose from 'mongoose';

const breakSchema = new mongoose.Schema({
  startedAt:{type:Date,required:true},
  endedAt:{type:Date,default:null},
  type:{type:String,enum:['Break','Meal'],default:'Break'},
  note:{type:String,default:''}
},{_id:true});


const activitySchema = new mongoose.Schema({
  startedAt:{type:Date,required:true},
  endedAt:{type:Date,default:null},
  type:{type:String,enum:['Shift','Break','Lunch','Meeting','Training','Coaching','Other'],required:true},
  code:{type:String,required:true,trim:true,uppercase:true,maxlength:20},
  note:{type:String,default:'',maxlength:250},
  countsAsWork:{type:Boolean,default:true},
  durationMinutes:{type:Number,default:0,min:0}
},{_id:true});


const adjustmentHistorySchema = new mongoose.Schema({
  adjustedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  adjustedAt:{type:Date,default:Date.now},
  reason:{type:String,required:true,trim:true},
  before:{type:mongoose.Schema.Types.Mixed,default:{}},
  after:{type:mongoose.Schema.Types.Mixed,default:{}}
},{_id:true});

const correctionSchema = new mongoose.Schema({
  requestedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  requestedClockIn:Date,
  requestedClockOut:Date,
  reason:{type:String,required:true,trim:true},
  status:{type:String,enum:['Pending','Approved','Declined'],default:'Pending'},
  reviewedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User'},
  reviewedAt:Date,
  reviewNote:{type:String,default:''}
},{timestamps:true});

const schema = new mongoose.Schema({
  user:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,index:true},
  clockIn:{type:Date,required:true},
  clockOut:{type:Date,default:null},
  status:{type:String,enum:['Open','Closed','Adjusted'],default:'Open',index:true},
  breaks:[breakSchema],
  activities:[activitySchema],
  note:{type:String,default:''},
  source:{type:String,enum:['Web','Admin'],default:'Web'},
  totalMinutes:{type:Number,default:0,min:0},
  breakMinutes:{type:Number,default:0,min:0},
  netMinutes:{type:Number,default:0,min:0},
  editedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User'},
  editedAt:Date,
  editReason:{type:String,default:''},
  corrections:[correctionSchema],
  adjustmentHistory:[adjustmentHistorySchema],
  payrollState:{type:String,enum:['Eligible','Locked'],default:'Eligible',index:true},
  payrollRun:{type:mongoose.Schema.Types.ObjectId,ref:'PayrollRun',default:null,index:true},
  payrollLockedAt:{type:Date,default:null},
  voidedAt:{type:Date,default:null},
  voidedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null},
  voidReason:{type:String,default:'',trim:true,maxlength:500}
},{timestamps:true});

schema.index({user:1,clockIn:-1});
schema.index({clockIn:-1,status:1});
schema.index({user:1,status:1},{unique:true,partialFilterExpression:{status:'Open'}});

export default mongoose.models.TimeEntry||mongoose.model('TimeEntry',schema);
