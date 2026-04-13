import express from 'express';
import {
  getLiveClasses,
  createLiveClass,
  updateLiveClass,
  deleteLiveClass,
  getLiveVideos,
  createLiveVideo,
  updateLiveVideo,
  deleteLiveVideo,
  getCourseLiveClasses,
  deleteCourseLiveClass,
  syncLiveStreamsReconciliation
} from '../controllers/liveclass.controller.js';
import { adminMiddleware } from '../middleware/auth.js';

const router = express.Router();

// Live Video Admin
router.get('/live-videos', getLiveVideos);
router.post('/live-videos', createLiveVideo);
router.put('/live-videos/:id', updateLiveVideo);
router.delete('/live-videos/:id', deleteLiveVideo);

// Live Class Admin
router.get('/live-classes', getLiveClasses);
router.post('/live-classes', createLiveClass);
router.put('/live-classes/:id', updateLiveClass);
router.delete('/live-classes/:id', deleteLiveClass);

// Course Specific Live Classes
router.get('/courses/:courseId/live-classes', getCourseLiveClasses);
router.delete('/courses/:courseId/live-classes/:id', deleteCourseLiveClass);

// Admin Reconciliation
router.post('/admin/sync-live-streams', adminMiddleware, syncLiveStreamsReconciliation);

export default router;
