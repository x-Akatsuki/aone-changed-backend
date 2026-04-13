import express from 'express';
import {
  getBanners,
  createBanner,
  updateBanner,
  deleteBanner,
  getNews,
  createNews,
  updateNews,
  deleteNews,
  getQuickLinks,
  createQuickLink,
  updateQuickLink,
  deleteQuickLink,
  getInstructions,
  createInstruction,
  updateInstruction,
  deleteInstruction,
  getBlogPosts,
  createBlogPost,
  updateBlogPost,
  deleteBlogPost,
  getExamDocuments,
  createExamDocument,
  updateExamDocument,
  deleteExamDocument
} from '../controllers/content.controller.js';

const router = express.Router();

// Banners
router.get('/banners', getBanners);
router.post('/banners', createBanner);
router.put('/banners/:id', updateBanner);
router.delete('/banners/:id', deleteBanner);

// News
router.get('/news', getNews);
router.post('/news', createNews);
router.put('/news/:id', updateNews);
router.delete('/news/:id', deleteNews);

// Quick Links
router.get('/quick-links', getQuickLinks);
router.post('/quick-links', createQuickLink);
router.put('/quick-links/:id', updateQuickLink);
router.delete('/quick-links/:id', deleteQuickLink);

// Instructions
router.get('/instructions', getInstructions);
router.post('/instructions', createInstruction);
router.put('/instructions/:id', updateInstruction);
router.delete('/instructions/:id', deleteInstruction);

// Blog
router.get('/blog', getBlogPosts);
router.post('/blog', createBlogPost);
router.put('/blog/:id', updateBlogPost);
router.delete('/blog/:id', deleteBlogPost);

// Exam Documents
router.get('/exam-documents', getExamDocuments);
router.post('/exam-documents', createExamDocument);
router.put('/exam-documents/:id', updateExamDocument);
router.delete('/exam-documents/:id', deleteExamDocument);

export default router;
