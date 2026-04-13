import express from 'express';
import {
  getStudentCourses,
  enrollStudent,
  checkEnrollment
} from '../controllers/enrollment.controller.js';

const router = express.Router();

// Student-facing Admission & Enrollment checks
router.get('/students/:id/courses', getStudentCourses);
router.get('/students/:id/enrolled/:courseId', checkEnrollment);

// Enrollment Actions
router.post('/students/:id/enroll', enrollStudent);

export default router;
