import express from 'express';
import {
  getSettings,
  updateSettings,
  getDashboardStats
} from '../controllers/system.controller.js';

const router = express.Router();

// Settings
router.get('/settings', getSettings);
router.put('/settings', updateSettings);

// Dashboard
router.get('/dashboard/stats', getDashboardStats);

export default router;
