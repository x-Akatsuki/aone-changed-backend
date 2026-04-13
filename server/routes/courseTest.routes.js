import express from 'express';
import * as testController from '../controllers/test.controller.js';

const router = express.Router({ mergeParams: true });

// Routes for Course-linked Tests (/api/courses/:courseId/tests)
router.get('/', testController.getCourseTests);
router.post('/', testController.addTestToCourse);
router.put('/:testId', testController.updateCourseTest);
router.delete('/:testId', testController.deleteCourseTest);

export default router;
