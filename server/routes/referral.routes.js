import express from 'express';
import {
  generateReferralCode,
  getReferralStats,
  getReferralHistory,
  applyReferralCode,
  getAdminReferralSettings,
  updateAdminReferralSettings,
  getAllReferralsAdmin,
  updateReferralStatusAdmin
} from '../controllers/referral.controller.js';

const router = express.Router();

// Student Routes
router.post('/referrals/generate', generateReferralCode);
router.post('/referrals/apply', applyReferralCode);
router.get('/referrals/:studentId', getReferralStats);
router.get('/referrals/:studentId/history', getReferralHistory);

// Admin Routes
router.get('/admin/referral-settings', getAdminReferralSettings);
router.put('/admin/referral-settings', updateAdminReferralSettings);
router.get('/admin/referrals', getAllReferralsAdmin);
router.put('/admin/referrals/update-status', updateReferralStatusAdmin);

export default router;
