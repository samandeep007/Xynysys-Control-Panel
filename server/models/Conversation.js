import mongoose from 'mongoose';

const attachmentSchema = new mongoose.Schema({
  name: String,
  url: String,
  type: String,
  size: { type: Number, default: 0 },
  publicId: { type: String, default: '' }
}, { _id: true });

const messageSchema = new mongoose.Schema({
  sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  body: { type: String, default: '', trim: true, maxlength: 4000 },
  attachments: [attachmentSchema],
  editedAt: Date,
  deletedAt: Date,
  deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true });

const conversationSchema = new mongoose.Schema({
  name: { type: String, trim: true, default: '' },
  avatarUrl: { type: String, default: '' },
  avatarPublicId: { type: String, default: '' },
  type: {
    type: String,
    enum: ['organization', 'team', 'group', 'direct'],
    required: true
  },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', default: null },
  members: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  deletedFor: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  messages: [messageSchema],
  active: { type: Boolean, default: true }
}, { timestamps: true });

conversationSchema.index({ type: 1, team: 1 });

export default mongoose.models.Conversation || mongoose.model('Conversation', conversationSchema);
