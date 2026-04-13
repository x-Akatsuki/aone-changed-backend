import express from 'express';
import {
  getVideos,
  createVideo,
  updateVideo,
  deleteVideo,
  deleteAllVideosAdmin,
  bulkCreateVideos,
  bulkUpdateVideos
} from '../controllers/asset.controller.js';

const router = express.Router();

// General Video Asset Routes
router.get('/videos', getVideos);
router.post('/videos', createVideo);
router.put('/videos/:id', updateVideo);
router.delete('/videos/:id', deleteVideo);

// Bulk & Admin Operations
router.post('/videos/bulk', bulkCreateVideos);
router.put('/videos/update-all', bulkUpdateVideos);
router.delete('/videos', deleteAllVideosAdmin);

export default router;
