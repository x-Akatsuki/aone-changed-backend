import express from 'express';
import {
  getWatchProgress,
  updateWatchProgress,
  getWatchHistory,
  updateWatchHistory,
  clearWatchHistory,
  getCourseProgress,
  updateCourseProgress,
  getGeneralProgress,
  updateGeneralProgress
} from '../controllers/student.controller.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

// Watch Progress (Session-based)
router.get('/watch-progress/:courseId/:videoId', authMiddleware, getWatchProgress);
router.post('/watch-progress', authMiddleware, updateWatchProgress);

// Watch History (Id-based)
router.get('/students/:studentId/watch-history', getWatchHistory);
router.post('/students/:studentId/watch-history', updateWatchHistory);
router.delete('/students/:studentId/watch-history', clearWatchHistory);

// Also mapping /api/students/:id/... for general learning progress
router.get('/students/:id/courses/:courseId/progress', getCourseProgress);
router.put('/students/:id/courses/:courseId/progress', updateCourseProgress);
router.get('/students/:id/progress', getGeneralProgress);
router.put('/students/:id/progress', updateGeneralProgress);

// Legacy/Duplicate mappings (if needed for backward compatibility during transition)
router.get('/students/:id/watch-history', getWatchHistory);
router.post('/students/:id/watch-history', updateWatchHistory);

export default router;
