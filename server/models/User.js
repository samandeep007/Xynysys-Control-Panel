import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const schema = new mongoose.Schema({
  name:{type:String,required:true,trim:true},
  email:{type:String,required:true,unique:true,lowercase:true,trim:true},
  passwordHash:{type:String,required:true,select:false},
  role:{type:String,enum:['Admin','Project Manager','Lead','Member','Intern','Auditor'],default:'Member'},
  active:{type:Boolean,default:true},
  employmentStatus:{type:String,enum:['Active','Resigned','Terminated','Leave'],default:'Active'},
  resignedAt:Date,
  offboardingReason:String,
  deactivatedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User'},
  title:{type:String,default:'Team Member'},
  department:{type:String,default:'Delivery'},
  location:{type:String,default:'Hamilton, Ontario'},
  phone:String,
  bio:String,
  githubUrl:{type:String,default:'',trim:true},
  skills:[String],
  avatarUrl:String,
  avatarPublicId:String,
  manager:{type:mongoose.Schema.Types.ObjectId,ref:'User'},
  team:{type:mongoose.Schema.Types.ObjectId,ref:'Team'},
  employeeId:{type:String,unique:true,sparse:true,index:true,trim:true},
  startDate:Date,
  employmentType:{type:String,enum:['Full-time','Part-time','Contract','Intern'],default:'Full-time'},
  timezone:{type:String,default:'America/Toronto'},
  workSchedule:{
    monday:{enabled:{type:Boolean,default:true},hours:{type:Number,default:8,min:0,max:24}},
    tuesday:{enabled:{type:Boolean,default:true},hours:{type:Number,default:8,min:0,max:24}},
    wednesday:{enabled:{type:Boolean,default:true},hours:{type:Number,default:8,min:0,max:24}},
    thursday:{enabled:{type:Boolean,default:true},hours:{type:Number,default:8,min:0,max:24}},
    friday:{enabled:{type:Boolean,default:true},hours:{type:Number,default:8,min:0,max:24}},
    saturday:{enabled:{type:Boolean,default:false},hours:{type:Number,default:0,min:0,max:24}},
    sunday:{enabled:{type:Boolean,default:false},hours:{type:Number,default:0,min:0,max:24}}
  },
  lastLoginAt:Date,
  baseHourlyPay:{type:Number,default:0,min:0,select:false},
  ptoAnnualHours:{type:Number,default:0,min:0,select:false},
  ptoOpeningBalanceHours:{type:Number,default:0,min:0,select:false}
},{timestamps:true});

schema.methods.verifyPassword=function(p){return bcrypt.compare(p,this.passwordHash)};
schema.statics.hashPassword=p=>bcrypt.hash(p,12);
export default mongoose.model('User',schema);
