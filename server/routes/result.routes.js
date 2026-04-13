import express from 'express';
import { adminMiddleware } from '../middleware/auth.js';
import {
  getStudentTestResults,
  getAdminTestResults,
  deleteAllTestResults,
  deleteTestResult,
  reevaluateTest,
  rawInsertTestResult,
} from '../controllers/result.controller.js';

const router = express.Router();

// Student result routes
router.get('/students/:id/test-results', getStudentTestResults);

// Admin result routes (all require admin auth)
router.get('/admin/test-results', adminMiddleware, getAdminTestResults);
router.delete('/admin/test-results', adminMiddleware, deleteAllTestResults);
router.delete('/admin/test-results/:id', adminMiddleware, deleteTestResult);

// Reevaluate (admin only — modifies stored scores)
router.post('/tests/:id/reevaluate', adminMiddleware, reevaluateTest);

// [UNSAFE] Raw insert — admin only, legacy compatibility
router.post('/students/:id/test-results', adminMiddleware, rawInsertTestResult);

export default router;
