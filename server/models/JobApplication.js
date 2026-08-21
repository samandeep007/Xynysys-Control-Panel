import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  job:{type:mongoose.Schema.Types.ObjectId,ref:'Job',required:true,index:true},
  applicant:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,index:true},
  note:{type:String,default:''},
  status:{type:String,enum:['Applied','Under Review','Interview','Selected','Not Selected','Withdrawn'],default:'Applied'},
  reviewedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null},
  reviewedAt:Date
},{timestamps:true});

schema.index({job:1,applicant:1},{unique:true});
export default mongoose.models.JobApplication || mongoose.model('JobApplication',schema);
