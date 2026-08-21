import { Router } from 'express';
import Notification from '../models/Notification.js';
import { auth } from '../middleware/auth.js';

const r = Router();
r.use(auth);

r.get('/', async (req, res) => {
  const notifications = await Notification.find({ user: req.user._id })
    .sort({ createdAt: -1 })
    .limit(100);

  const unread = notifications.filter(n => !n.readAt).length;
  res.json({ notifications, unread });
});

r.patch('/:id/read', async (req, res) => {
  const item = await Notification.findOneAndUpdate(
    { _id: req.params.id, user: req.user._id },
    { readAt: new Date() },
    { new: true }
  );
  if (!item) return res.status(404).json({ message: 'Notification not found.' });
  res.json({ item });
});

r.post('/read-all', async (req, res) => {
  await Notification.updateMany(
    { user: req.user._id, readAt: null },
    { readAt: new Date() }
  );
  res.json({ ok: true });
});

export default r;
