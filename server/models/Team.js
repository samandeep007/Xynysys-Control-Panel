import mongoose from 'mongoose';
const schema=new mongoose.Schema({
  name:{type:String,required:true,trim:true},
  code:{type:String,trim:true,uppercase:true},
  description:String,
  manager:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,index:true},
  lead:{type:mongoose.Schema.Types.ObjectId,ref:'User',default:null},
  department:String,icon:{type:String,default:'Layers3'},active:{type:Boolean,default:true},
  color:{type:String,default:'#6D63FF'}
},{timestamps:true});
schema.index({manager:1,name:1},{unique:true});
schema.index({lead:1},{unique:true,sparse:true});
export default mongoose.models.Team||mongoose.model('Team',schema);
