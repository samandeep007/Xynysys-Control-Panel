import mongoose from'mongoose';
const lineSchema=new mongoose.Schema({
  employee:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  employeeName:String,employeeId:String,hourlyRate:Number,overtimeRate:Number,
  regularHours:Number,overtimeHours:Number,ptoHours:Number,totalPaidHours:Number,
  regularPay:Number,overtimePay:Number,ptoPay:Number,grossPay:Number,
  deductions:[{code:String,label:String,rate:Number,amount:Number}],
  totalDeductions:Number,netPay:Number,
  description:String,
  attendanceEntryIds:[{type:mongoose.Schema.Types.ObjectId,ref:'TimeEntry'}],
  timeOffRequestIds:[{type:mongoose.Schema.Types.ObjectId,ref:'TimeOffRequest'}],
  adjustmentIds:[{type:mongoose.Schema.Types.ObjectId,ref:'PayrollAdjustment'}]
},{_id:true});
const schema=new mongoose.Schema({
  periodStart:{type:Date,required:true},periodEnd:{type:Date,required:true},payoutDate:{type:Date,required:true,index:true},
  status:{type:String,enum:['Draft','Ready','Finalized','Paid'],default:'Draft',index:true},
  currency:{type:String,default:'CAD'},settingsSnapshot:{type:mongoose.Schema.Types.Mixed},
  lines:[lineSchema],totals:{grossPay:Number,deductions:Number,netPay:Number},
  generatedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User'},
  reconciliation:{type:mongoose.Schema.Types.Mixed,default:{}},
  calculationVersion:{type:String,default:'XCP-2026.08'},
  reviewedAt:Date,finalizedAt:Date,paidAt:Date
},{timestamps:true});
schema.index({periodStart:1,periodEnd:1,payoutDate:1},{unique:true});
export default mongoose.models.PayrollRun||mongoose.model('PayrollRun',schema);
