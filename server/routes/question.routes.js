import express from 'express';
import {
  getAllQuestions,
  createQuestion,
  bulkUpdateQuestions,
  updateQuestion,
  deleteQuestion,
  deleteAllQuestions,
  bulkDeleteQuestions,
  bulkCreateQuestions,
  bulkExcelUpload
} from '../controllers/question.controller.js';
import { excelUpload } from '../middleware/upload.middleware.js';

const router = express.Router();

// Question Bank Routes
router.get('/', getAllQuestions);
router.post('/', createQuestion);
router.put('/update-all', bulkUpdateQuestions);
router.delete('/', deleteAllQuestions);

// Bulk Operations
router.post('/bulk', bulkCreateQuestions);
router.post('/bulk-delete', bulkDeleteQuestions);
router.post('/bulk-excel', excelUpload.single('file'), bulkExcelUpload);

// Specific Question Operations
router.put('/:id', updateQuestion);
router.delete('/:id', deleteQuestion);

export default router;
