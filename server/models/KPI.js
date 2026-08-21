import mongoose from 'mongoose';
const schema=new mongoose.Schema({
  user:{type:mongoose.Schema.Types.ObjectId,ref:'User',required:true},
  project:{type:mongoose.Schema.Types.ObjectId,ref:'Project'},
  name:{type:String,required:true},
  category:{type:String,enum:['Delivery','Quality','Velocity','Reliability','Collaboration','Growth','Custom'],default:'Delivery'},
  unit:{type:String,default:'%'},
  target:{type:Number,required:true},
  actual:{type:Number,default:0},
  weight:{type:Number,default:1,min:0},
  period:{type:String,default:'Monthly'},
  periodStart:Date,
  periodEnd:Date,
  status:{type:String,enum:['On Track','Watch','Off Track'],default:'On Track'},
  notes:String,
  objective:{type:String,default:'',trim:true},
  parentGoal:{type:mongoose.Schema.Types.ObjectId,ref:'KPI',default:null},
  scope:{type:String,enum:['Individual','Team','Department','Company'],default:'Individual'},
  dueDate:Date,
  assignedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User'}
},{timestamps:true});
export default mongoose.model('KPI',schema);
