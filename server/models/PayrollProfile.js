import mongoose from 'mongoose';

const schema=new mongoose.Schema({
  user:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,unique:true,index:true},
  encryptedPayload:{type:String,default:'',select:false},
  completionStatus:{type:String,enum:['Missing','Complete'],default:'Missing',index:true},
  missingFields:{type:[String],default:[]},
  completedAt:Date,
  lastSubmittedAt:Date
},{timestamps:true});

export default mongoose.model('PayrollProfile',schema);
