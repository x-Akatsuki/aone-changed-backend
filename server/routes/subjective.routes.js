import express from 'express';
import {
  getAllSubjectiveTests,
  createSubjectiveTest,
  updateSubjectiveTest,
  deleteSubjectiveTest,
  deleteAllSubjectiveTests,
  bulkCreateSubjectiveTests,
  bulkUpdateSubjectiveTests
} from '../controllers/subjective.controller.js';

const router = express.Router();

// Subjective Test Management Routes
router.get('/', getAllSubjectiveTests);
router.post('/', createSubjectiveTest);
router.delete('/', deleteAllSubjectiveTests);

// Bulk Operations
router.post('/bulk', bulkCreateSubjectiveTests);
router.put('/update-all', bulkUpdateSubjectiveTests);

// Specific Test Operations
router.put('/:id', updateSubjectiveTest);
router.delete('/:id', deleteSubjectiveTest);

export default router;
