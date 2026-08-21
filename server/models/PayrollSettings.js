import mongoose from'mongoose';
const schema=new mongoose.Schema({
  singleton:{type:String,default:'default',unique:true},
  companyName:{type:String,default:'Xynysys Corporation'},
  employerAddress:{type:String,default:'Hamilton, Ontario, Canada'},
  employerPhone:{type:String,default:''},
  employerEmail:{type:String,default:''},
  currency:{type:String,default:'CAD',uppercase:true,trim:true,match:/^[A-Z]{3}$/},
  payFrequency:{type:String,enum:['Weekly','Biweekly','Semi-monthly','Monthly'],default:'Biweekly'},
  nextPayoutDate:{type:Date,default:null},
  periodAnchorDate:{type:Date,default:null},
  standardDayHours:{type:Number,default:8,min:0,max:24},
  paidBreakMinutes:{type:Number,default:15,min:0},
  unpaidBreakMinutes:{type:Number,default:15,min:0},
  lunchMinutes:{type:Number,default:30,min:0},
  overtimeWeeklyHours:{type:Number,default:44,min:0,max:168},
  overtimeMultiplier:{type:Number,default:1.5,min:1,max:5},
  longShiftWarningHours:{type:Number,default:12,min:1,max:24},
  calculationVersion:{type:String,default:'XCP-2026.08'},
  deductions:[{code:String,label:String,rate:{type:Number,min:0,max:100,default:0},enabled:{type:Boolean,default:true}}],
  employerItems:[{code:String,label:String,rate:{type:Number,min:0,max:100,default:0},enabled:{type:Boolean,default:true}}],
  updatedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User'}
},{timestamps:true});
export default mongoose.models.PayrollSettings||mongoose.model('PayrollSettings',schema);
