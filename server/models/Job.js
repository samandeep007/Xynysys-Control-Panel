import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  title:{type:String,required:true,trim:true},
  code:{type:String,required:true,unique:true,uppercase:true,trim:true},
  department:{type:String,required:true,trim:true},
  location:{type:String,default:'Internal'},
  employmentType:{type:String,enum:['Full-time','Part-time','Contract','Internal Transfer','Temporary'],default:'Full-time'},
  level:{type:String,default:'Open'},
  summary:{type:String,default:''},
  contentHtml:{type:String,required:true},
  status:{type:String,enum:['Draft','Open','Closed'],default:'Draft',index:true},
  hiringManager:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null},
  createdBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  publishedAt:Date,
  closesAt:Date
},{timestamps:true});

schema.index({status:1,createdAt:-1});
export default mongoose.models.Job || mongoose.model('Job',schema);
