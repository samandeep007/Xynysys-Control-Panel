import { Router } from 'express';
import multer from 'multer';
import Conversation from '../models/Conversation.js';
import Team from '../models/Team.js';
import User from '../models/User.js';
import Notification from '../models/Notification.js';
import { auth } from '../middleware/auth.js';
import cloudinary, { uploadBuffer, configureCloudinary, cloudinaryStatus, verifyCloudinary } from '../config/cloudinary.js';

const r = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
r.use(auth);

function refId(value){return String(value?._id ?? value ?? '')}

function canEditAvatar(user, conversation) {
  if (conversation.type === 'direct') return false;
  if (user.role === 'Admin') return true;
  if (conversation.type === 'group') {
    return refId(conversation.createdBy) === refId(user._id);
  }
  if (conversation.type === 'team') {
    return ['Project Manager','Lead'].includes(user.role) &&
      refId(conversation.team) === refId(user.team);
  }
  return false;
}

function isDeletedFor(user, conversation) {
  return (conversation.deletedFor || []).some(id => refId(id) === refId(user._id));
}

function canAccess(user,c){
  if(c.type==='organization')return true;
  if(c.type==='team')return refId(c.team)===refId(user.team);
  return (c.members||[]).some(member=>refId(member)===refId(user._id));
}


async function visibleUsers(user) {
  // Xynysys is one internal organization: active employees are discoverable for DMs.
  return User.find({ active:true })
    .select('name employeeId avatarUrl role title team department active')
    .sort({name:1})
    .lean();
}

async function ensureDefaults(user) {
  let org = await Conversation.findOne({ type:'organization', active:true });
  if (!org) org = await Conversation.create({ name:'Xynysys Organization', type:'organization', createdBy:user._id, members:[] });
  if (user.team) {
    let teamChat = await Conversation.findOne({ type:'team', team:user.team, active:true });
    if (!teamChat) {
      const team=await Team.findById(user.team).select('name');
      if(team) await Conversation.create({name:team.name,type:'team',team:team._id,createdBy:user._id,members:[]});
    }
  }
}


r.get('/cloud/status', async (req, res) => {
  const status = cloudinaryStatus();
  if (!status.configured) return res.status(503).json({
    ...status,
    message: 'Cloudinary is not configured. Set CLOUDINARY_URL or CLOUDINARY_CLOUD_NAME/API_KEY/API_SECRET.'
  });

  try {
    await verifyCloudinary();
    res.json({ ...status, healthy: true });
  } catch (error) {
    console.error('[cloudinary verify]', error);
    res.status(502).json({
      ...status,
      healthy: false,
      message: 'Cloudinary credentials were found but could not be verified.'
    });
  }
});

r.get('/people', async(req,res)=>{const people=await visibleUsers(req.user);res.json({people,users:people})});

r.get('/', async (req,res)=>{
  await ensureDefaults(req.user);
  const clauses=[{type:'organization',active:true},{members:req.user._id,active:true}];
  if(req.user.team) clauses.push({type:'team',team:req.user.team,active:true});
  const conversations=await Conversation.find({$or:clauses,deletedFor:{$ne:req.user._id}})
    .select('-messages').populate('team','name code').populate('members','name employeeId avatarUrl role title active')
    .sort({updatedAt:-1}).lean();
  res.json({conversations});
});

r.post('/direct', async(req,res)=>{
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  const target=await User.findOne({_id:req.body.userId,active:true}).select('name team role title employeeId avatarUrl');
  if(!target)return res.status(404).json({message:'Employee not found'});
  if(String(target._id)===String(req.user._id))return res.status(400).json({message:'Choose another employee'});
  
  let c=await Conversation.findOne({type:'direct',members:{$all:[req.user._id,target._id]},active:true});
  if(!c)c=await Conversation.create({name:'',type:'direct',members:[req.user._id,target._id],createdBy:req.user._id});
  else if((c.deletedFor||[]).some(id=>String(id)===String(req.user._id))){
    c.deletedFor=(c.deletedFor||[]).filter(id=>String(id)!==String(req.user._id));
    await c.save();
  }
  const populated=await Conversation.findById(c._id).populate('members','name employeeId avatarUrl role title active');
  res.json({conversation:populated});
});

r.post('/groups', async(req,res)=>{
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  const name=String(req.body.name||'').trim(); if(!name)return res.status(400).json({message:'Group name is required'});
  const visible=await visibleUsers(req.user); const allowed=new Set(visible.map(x=>String(x._id)));
  const members=[...new Set([String(req.user._id),...(req.body.memberIds||[]).map(String)])].filter(id=>allowed.has(id));
  if(members.length<2)return res.status(400).json({message:'Select at least one other person'});
  const group=await Conversation.create({name,type:'group',members,createdBy:req.user._id});
  res.status(201).json({group});
});

r.get('/:id', async(req,res)=>{
  const conversation=await Conversation.findById(req.params.id)
    .populate('team','name code').populate('members','name employeeId avatarUrl role title active')
    .populate('messages.sender','name employeeId avatarUrl role title active');
  if(!conversation)return res.status(404).json({message:'Conversation not found'});
  if(isDeletedFor(req.user,conversation))return res.status(404).json({message:'Conversation not found'});
  if(!canAccess(req.user,conversation))return res.status(403).json({message:'You do not have access to this conversation'});
  res.json({conversation});
});


r.post('/:id/avatar', upload.single('avatar'), async (req, res, next) => {
  try {
    if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
    if (!req.file) return res.status(400).json({ message: 'Choose an image.' });
    if (!req.file.mimetype?.startsWith('image/')) {
      return res.status(400).json({ message: 'Chat photo must be an image.' });
    }

    const conversation = await Conversation.findById(req.params.id);
    if (!conversation) return res.status(404).json({ message: 'Conversation not found.' });
    if (!canAccess(req.user, conversation)) {
      return res.status(403).json({ message: 'You do not have access to this conversation.' });
    }
    if (!canEditAvatar(req.user, conversation)) {
      return res.status(403).json({ message: 'You cannot change this chat photo.' });
    }

    if(!configureCloudinary()){
      return res.status(503).json({ message: 'Cloud file storage is unavailable on this server.' });
    }
    const data=`data:${req.file.mimetype};base64,${req.file.buffer.toString('base64')}`;
    const result=await cloudinary.uploader.upload(data,{
      folder:`xynysys-control/chat-avatars/${conversation._id}`,
      resource_type:'image',
      use_filename:true,
      unique_filename:true
    });

    const previousPublicId = conversation.avatarPublicId;
    conversation.avatarUrl = result.secure_url;
    conversation.avatarPublicId = result.public_id;
    await conversation.save();

    if (previousPublicId && previousPublicId !== result.public_id && configureCloudinary()) {
      cloudinary.uploader.destroy(previousPublicId, { resource_type: 'image' }).catch(() => {});
    }

    const io = req.app.get('io');
    io?.to(`conversation:${conversation._id}`).emit('conversation:updated', {
      conversationId: String(conversation._id),
      patch: { avatarUrl: conversation.avatarUrl }
    });

    res.json({ avatarUrl: conversation.avatarUrl });
  } catch (error) {
    console.error('[chat avatar upload]', {
      message: error?.message,
      http_code: error?.http_code,
      name: error?.name
    });
    next(error);
  }
});

r.delete('/:id', async (req, res) => {
  if(req.user.role==='Auditor')return res.status(403).json({message:'Auditor access is read-only.'});
  const conversation = await Conversation.findById(req.params.id);
  if (!conversation) return res.status(404).json({ message: 'Conversation not found.' });
  if (!canAccess(req.user, conversation)) {
    return res.status(403).json({ message: 'You do not have access to this conversation.' });
  }

  if (['organization','team'].includes(conversation.type)) {
    return res.status(403).json({ message: 'Organization and team channels cannot be deleted.' });
  }

  const deleteForEveryone =
    req.query.everyone === 'true' &&
    (req.user.role === 'Admin' ||
      (conversation.type === 'group' && refId(conversation.createdBy) === refId(req.user._id)));

  if (deleteForEveryone) {
    conversation.active = false;
    await conversation.save();
  } else {
    if (!(conversation.deletedFor || []).some(id => refId(id) === refId(req.user._id))) {
      conversation.deletedFor.push(req.user._id);
      await conversation.save();
    }
  }

  req.app.get('io')?.to(`conversation:${conversation._id}`).emit('conversation:deleted', {
    conversationId: String(conversation._id),
    everyone: deleteForEveryone,
    userId: String(req.user._id)
  });

  res.json({ ok: true, everyone: deleteForEveryone });
});

r.post('/:id/messages', upload.array('files', 8), async (req, res, next) => {
  try {
    if (req.user.role === 'Auditor') {
      return res.status(403).json({ message: 'Auditor access is read-only.' });
    }

    const conversation = await Conversation.findById(req.params.id);
    if (!conversation) return res.status(404).json({ message: 'Conversation not found.' });
    if (!canAccess(req.user, conversation)) {
      return res.status(403).json({ message: 'You do not have access to this conversation.' });
    }

    const body = String(req.body.body || '').trim();
    const attachments = [];

    // IMPORTANT: this is intentionally the exact upload helper used by profile
    // photos elsewhere in this app. No chat-specific Cloudinary config path.
    for (const file of req.files || []) {
      const isImage = file.mimetype?.startsWith('image/');
      const result = await uploadBuffer(file.buffer, {
        folder: `xynysys-control/messages/${conversation._id}`,
        resource_type: isImage ? 'image' : 'auto'
      });

      attachments.push({
        name: file.originalname,
        url: result.secure_url,
        type: file.mimetype,
        size: file.size,
        publicId: result.public_id || ''
      });
    }

    if (!body && !attachments.length) {
      return res.status(400).json({ message: 'Write a message or attach a file.' });
    }

    conversation.messages.push({
      sender: req.user._id,
      body,
      attachments
    });
    await conversation.save();

    const populated = await Conversation.findById(conversation._id)
      .populate('messages.sender', 'name employeeId avatarUrl role title active department team');

    const message = populated.messages[populated.messages.length - 1];
    const io = req.app.get('io');
    io?.to(`conversation:${conversation._id}`).emit('message:new', {
      conversationId: String(conversation._id),
      message
    });

    let recipients = [];
    if (conversation.type === 'organization') {
      recipients = await User.find({ active: true, _id: { $ne: req.user._id } }).select('_id').lean();
    } else if (conversation.type === 'team') {
      recipients = await User.find({
        active: true,
        team: conversation.team,
        _id: { $ne: req.user._id }
      }).select('_id').lean();
    } else {
      recipients = conversation.members
        .filter(id => String(id) !== String(req.user._id))
        .map(_id => ({ _id }));
    }

    if (recipients.length) {
      const preview = body || `${attachments.length} file${attachments.length === 1 ? '' : 's'} shared`;
      const notes = await Notification.insertMany(recipients.map(recipient => ({
        user: recipient._id,
        type: 'message',
        title: `New message${conversation.name ? ` in ${conversation.name}` : ''}`,
        body: preview.slice(0, 160),
        href: `/messages/${conversation._id}`
      })));

      for (const note of notes) {
        io?.to(`user:${note.user}`).emit('notification:new', note);
      }
    }

    res.status(201).json({ message });
  } catch (error) {
    next(error);
  }
});

r.patch('/:id/messages/:messageId', async (req, res) => {
  if (req.user.role === 'Auditor') {
    return res.status(403).json({ message: 'Auditor access is read-only.' });
  }

  const conversation = await Conversation.findById(req.params.id);
  if (!conversation) return res.status(404).json({ message: 'Conversation not found.' });
  if (!canAccess(req.user, conversation)) {
    return res.status(403).json({ message: 'You do not have access to this conversation.' });
  }

  const message = conversation.messages.id(req.params.messageId);
  if (!message) return res.status(404).json({ message: 'Message not found.' });
  if (message.deletedAt) return res.status(400).json({ message: 'Deleted messages cannot be edited.' });
  if (refId(message.sender) !== refId(req.user._id)) {
    return res.status(403).json({ message: 'You can edit only your own messages.' });
  }

  const body = String(req.body.body || '').trim();
  if (!body) return res.status(400).json({ message: 'Message text cannot be empty.' });

  message.body = body;
  message.editedAt = new Date();
  await conversation.save();

  const populated = await Conversation.findById(conversation._id)
    .populate('messages.sender', 'name employeeId avatarUrl role title active department team');
  const updated = populated.messages.id(message._id);

  req.app.get('io')?.to(`conversation:${conversation._id}`).emit('message:updated', {
    conversationId: String(conversation._id),
    message: updated
  });

  res.json({ message: updated });
});

r.delete('/:id/messages/:messageId', async (req, res) => {
  if (req.user.role === 'Auditor') {
    return res.status(403).json({ message: 'Auditor access is read-only.' });
  }

  const conversation = await Conversation.findById(req.params.id);
  if (!conversation) return res.status(404).json({ message: 'Conversation not found.' });
  if (!canAccess(req.user, conversation)) {
    return res.status(403).json({ message: 'You do not have access to this conversation.' });
  }

  const message = conversation.messages.id(req.params.messageId);
  if (!message) return res.status(404).json({ message: 'Message not found.' });

  const mine = refId(message.sender) === refId(req.user._id);
  if (!mine && req.user.role !== 'Admin') {
    return res.status(403).json({ message: 'You can delete only your own messages.' });
  }

  if (message.deletedAt) return res.json({ ok: true });

  // Remove the actual cloud assets when possible.
  for (const attachment of message.attachments || []) {
    if (attachment.publicId && configureCloudinary()) {
      cloudinary.uploader.destroy(attachment.publicId, {
        resource_type: attachment.type?.startsWith('image/') ? 'image' : 'raw'
      }).catch(() => {});
    }
  }

  message.body = '';
  message.attachments = [];
  message.deletedAt = new Date();
  message.deletedBy = req.user._id;
  await conversation.save();

  req.app.get('io')?.to(`conversation:${conversation._id}`).emit('message:deleted', {
    conversationId: String(conversation._id),
    messageId: String(message._id),
    deletedAt: message.deletedAt
  });

  res.json({ ok: true, messageId: message._id });
});

export default r;
