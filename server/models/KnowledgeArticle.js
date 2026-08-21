import mongoose from 'mongoose';
const schema=new mongoose.Schema({title:{type:String,required:true,trim:true},summary:{type:String,default:'',trim:true},content:{type:String,default:'',trim:true},category:{type:String,enum:['Company','Engineering','Operations','Security','People','Project'],default:'Company'},tags:[String],status:{type:String,enum:['Draft','Published','Archived'],default:'Draft'},owner:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},project:{type:mongoose.Schema.Types.ObjectId,ref:'Project',default:null},reviewedAt:Date},{timestamps:true});
schema.index({title:'text',summary:'text',content:'text',tags:'text'});schema.index({status:1,category:1,updatedAt:-1});
export default mongoose.models.KnowledgeArticle||mongoose.model('KnowledgeArticle',schema);
