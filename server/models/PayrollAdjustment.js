import mongoose from 'mongoose';
const schema=new mongoose.Schema({
  employee:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true,index:true},
  sourcePayrollRun:{type:mongoose.Schema.Types.ObjectId,ref:'PayrollRun',default:null},
  sourceTimeEntry:{type:mongoose.Schema.Types.ObjectId,ref:'TimeEntry',default:null},
  kind:{type:String,enum:['Hours','Earnings','Deduction'],default:'Hours'},
  hours:{type:Number,default:0},
  amount:{type:Number,default:0},
  reason:{type:String,required:true,trim:true,maxlength:1000},
  status:{type:String,enum:['Pending','Applied','Void'],default:'Pending',index:true},
  createdBy:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  appliedPayrollRun:{type:mongoose.Schema.Types.ObjectId,ref:'PayrollRun',default:null},
  appliedAt:{type:Date,default:null}
},{timestamps:true});
export default mongoose.models.PayrollAdjustment||mongoose.model('PayrollAdjustment',schema);
