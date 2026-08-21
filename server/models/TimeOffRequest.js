import mongoose from 'mongoose';

const timeOffRequestSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  type: {
    type: String,
    enum: ['Vacation','Personal','Sick','Bereavement','Unpaid','Other'],
    default: 'Vacation'
  },
  startDate: { type: Date, required: true, index: true },
  endDate: { type: Date, required: true },
  portion: { type: String, enum: ['Full day','Morning','Afternoon'], default: 'Full day' },
  requestedDays: { type: Number, default: 1, min: 0.5 },
  reason: { type: String, default: '', trim: true, maxlength: 1000 },
  status: { type: String, enum: ['Pending','Approved','Declined','Cancelled'], default: 'Pending', index: true },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  reviewedAt: { type: Date, default: null },
  reviewNote: { type: String, default: '', trim: true, maxlength: 1000 },
  cancelledAt: { type: Date, default: null },
  calendarEvent: { type: mongoose.Schema.Types.ObjectId, ref: 'CalendarEvent', default: null },
  payrollState: { type: String, enum: ['Eligible','Locked'], default: 'Eligible', index: true },
  payrollRun: { type: mongoose.Schema.Types.ObjectId, ref: 'PayrollRun', default: null, index: true },
  payrollLockedAt: { type: Date, default: null }
}, { timestamps: true });

timeOffRequestSchema.index({ user: 1, startDate: 1, endDate: 1 });
timeOffRequestSchema.index({ status: 1, startDate: 1 });

export default mongoose.models.TimeOffRequest || mongoose.model('TimeOffRequest', timeOffRequestSchema);
