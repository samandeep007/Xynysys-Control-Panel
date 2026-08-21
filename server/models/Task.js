import mongoose from 'mongoose';

const submissionAttachmentSchema=new mongoose.Schema({
  name:{type:String,required:true},
  url:{type:String,required:true},
  type:{type:String,default:''},
  size:{type:Number,default:0},
  publicId:{type:String,default:''}
},{_id:true});

const submissionSchema=new mongoose.Schema({
  assignee:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  description:{type:String,required:true,trim:true},
  attachments:[submissionAttachmentSchema],
  submittedAt:{type:Date,default:Date.now,index:true},
  status:{type:String,enum:['Pending Review','Approved','Declined','Coaching Required'],default:'Pending Review'},
  reviewedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null},
  reviewReason:{type:String,default:'',trim:true},
  coachingNote:{type:String,default:'',trim:true},
  reviewedAt:Date
},{_id:true});

const complianceSchema=new mongoose.Schema({
  reviewer:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  decision:{type:String,enum:['Approved','Declined','Changes Suggested'],required:true},
  note:{type:String,default:'',trim:true},
  createdAt:{type:Date,default:Date.now}
},{_id:true});

const coachingSchema=new mongoose.Schema({
  requestedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  note:{type:String,required:true,trim:true},
  status:{type:String,enum:['Requested','Acknowledged','Completed','Cancelled'],default:'Requested'},
  managerNote:{type:String,default:'',trim:true},
  handledBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null},
  handledAt:Date,
  createdAt:{type:Date,default:Date.now}
},{_id:true});

const reviewSchema=new mongoose.Schema({
  author:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  summary:{type:String,required:true,trim:true},
  createdAt:{type:Date,default:Date.now}
},{_id:true});

const schema=new mongoose.Schema({
  project:{type:mongoose.Schema.Types.ObjectId,ref:'Project',required:true,index:true},
  title:{type:String,required:true,trim:true},
  description:{type:String,default:''},
  status:{type:String,enum:['Backlog','Todo','In Progress','Blocked','Review','Done'],default:'Todo'},
  priority:{type:String,enum:['Low','Medium','High','Critical'],default:'Medium'},
  assignee:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null},
  assignees:[{type:mongoose.Schema.Types.ObjectId,ref:'User'}],
  reporter:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null,index:true},
  dueDate:Date,
  labels:[String],
  estimateHours:{type:Number,min:0,default:0},
  actualHours:{type:Number,min:0,default:0},

  submissions:[submissionSchema],
  complianceReviews:[complianceSchema],
  coachingRequests:[coachingSchema],
  postReviews:[reviewSchema]
},{timestamps:true});

schema.index({project:1,status:1});
schema.index({assignees:1});
schema.index({'submissions.assignee':1,'submissions.submittedAt':-1});

export default mongoose.models.Task || mongoose.model('Task',schema);
