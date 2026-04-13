import express from 'express';
import * as testController from '../controllers/test.controller.js';
import { excelUpload } from '../middleware/upload.middleware.js';

const router = express.Router({ mergeParams: true });

// Standalone MCQ Framework routes (/api/tests)
router.get('/', testController.getAllTests);
router.post('/', testController.createTest);
router.delete('/', testController.deleteAllTests);
router.post('/bulk', testController.bulkCreateTests);
router.put('/update-all', testController.updateAllTests);

router.get('/:id', testController.getTestById);
router.put('/:id', testController.updateTest);
router.delete('/:id', testController.deleteTest);
router.post('/:id/duplicate', testController.duplicateTest);
router.get('/:id/export', testController.exportTestToFile);

// Bulk operations with middleware
router.post('/:testId/bulk-excel', excelUpload.single('file'), testController.bulkExcelImport);
router.post('/:testId/bulk-questions', testController.bulkQuestionsImport);

export default router;
