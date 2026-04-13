import express from 'express';
import {
  getMessages,
  createMessage,
  updateMessage,
  deleteMessage,
  getNotifications,
  createNotification,
  sendBatchNotification,
  updateNotification,
  bulkUpdateNotifications,
  deleteNotification
} from '../controllers/communication.controller.js';

const router = express.Router();

// Messages
router.get('/messages', getMessages);
router.post('/messages', createMessage);
router.put('/messages/:id', updateMessage);
router.delete('/messages/:id', deleteMessage);

// Notifications
router.get('/notifications', getNotifications);
router.post('/notifications', createNotification);
router.post('/notifications/send', sendBatchNotification);
router.put('/notifications/bulk-update', bulkUpdateNotifications);
router.put('/notifications/:id', updateNotification);
router.delete('/notifications/:id', deleteNotification);

export default router;
