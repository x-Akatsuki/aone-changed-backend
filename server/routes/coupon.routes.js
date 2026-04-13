import express from 'express';
import {
  getCoupons,
  validateCoupon,
  bulkCreateCoupons,
  bulkUpdateCoupons,
  createCoupon,
  updateCoupon,
  deleteCoupon,
  deleteAllCoupons
} from '../controllers/coupon.controller.js';
import { adminMiddleware } from '../middleware/auth.js';

const router = express.Router();

// IMPORTANT: Specific routes (validate, bulk) MUST come before /:id routes
router.get('/', getCoupons);
router.post('/validate', validateCoupon);
router.post('/bulk', bulkCreateCoupons);
router.put('/update-all', bulkUpdateCoupons);

router.post('/', createCoupon);
router.put('/:id', updateCoupon);
router.delete('/:id', deleteCoupon);
router.delete('/', deleteAllCoupons);

export default router;
