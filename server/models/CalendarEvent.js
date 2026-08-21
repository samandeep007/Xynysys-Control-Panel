import mongoose from 'mongoose';

const calendarEventSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  type: {
    type: String,
    enum: ['Task', 'Deadline', 'Meeting', 'Milestone', 'Reminder', 'Other'],
    default: 'Other'
  },
  startAt: { type: Date, required: true },
  endAt: { type: Date, default: null },
  allDay: { type: Boolean, default: false },
  project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', default: null },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', default: null },
  assignees: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  visibility: {
    type: String,
    enum: ['organization', 'team', 'private'],
    default: 'team'
  }
}, { timestamps: true });

calendarEventSchema.index({ startAt: 1 });
calendarEventSchema.index({ team: 1, startAt: 1 });

export default mongoose.models.CalendarEvent || mongoose.model('CalendarEvent', calendarEventSchema);
