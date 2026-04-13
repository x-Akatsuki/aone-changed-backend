import { db } from '../config/db.js';
import mongoose from 'mongoose';
const { ObjectId } = mongoose.Types;
import { findCourse } from '../services/course.service.js';
import { evaluateTest } from '../services/grading.service.js';
import { logReevaluation, logError } from '../utils/logger.js';

const REEVALUATE_BATCH_SIZE = 50;

/**
 * Enriches a test result document with human-readable names
 * sourced from tests, courses, and students collections.
 * No-throw: all sub-lookups fail silently to avoid breaking result lists.
 */
export const enrichResult = async (r) => {
  if (!r.testName && r.testId) {
    try {
      const t = await db.collection('tests').findOne({ id: r.testId });
      if (t) {
        r.testName = t.name || t.title || '';
        r.courseId = r.courseId || t.courseId || '';
        r.courseName = r.courseName || t.courseName || t.course || '';
      }
    } catch (e) { }
  }
  if (!r.studentName && r.studentId) {
    try {
      const s = await db.collection('students').findOne({ id: r.studentId });
      if (s) r.studentName = s.name || '';
    } catch (e) { }
  }
  if (!r.courseName && r.courseId) {
    try {
      const c = await findCourse(r.courseId);
      if (c) r.courseName = c.name || c.title || '';
    } catch (e) { }
  }
  return r;
};

// GET /api/students/:id/test-results
export const getStudentTestResults = async (req, res) => {
  try {
    const results = await db.collection('testResults')
      .find({ studentId: req.params.id })
      .sort({ submittedAt: -1 })
      .toArray();

    const enriched = await Promise.all(results.map(enrichResult));
    res.json(enriched);
  } catch (error) {
    logError({ action: 'GET_STUDENT_RESULTS', error, context: { studentId: req.params.id } });
    res.status(500).json({ error: 'Failed to fetch test results' });
  }
};

/**
 * GET /api/admin/test-results
 * Uses MongoDB aggregation with $lookup to resolve testName, studentName,
 * and courseName in a single pipeline — avoids N+1 in-process loops.
 * Falls back gracefully if lookup collections are empty.
 */
export const getAdminTestResults = async (req, res) => {
  try {
    const { studentId, courseId, testId } = req.query;
    const matchStage = {};
    if (studentId) matchStage.studentId = studentId;
    if (courseId) matchStage.courseId = courseId;
    if (testId) matchStage.testId = testId;

    const pipeline = [
      { $match: matchStage },
      { $sort: { submittedAt: -1 } },
      // Resolve testName + courseId from tests collection when missing
      {
        $lookup: {
          from: 'tests',
          let: { tid: '$testId', hasName: { $gt: ['$testName', ''] } },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $not: ['$$hasName'] },
                    { $eq: ['$id', '$$tid'] }
                  ]
                }
              }
            },
            { $limit: 1 },
            { $project: { _id: 0, name: 1, title: 1, courseId: 1, courseName: 1, course: 1 } }
          ],
          as: '_testLookup'
        }
      },
      // Resolve studentName from students collection when missing
      {
        $lookup: {
          from: 'students',
          let: { sid: '$studentId', hasName: { $gt: ['$studentName', ''] } },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $not: ['$$hasName'] },
                    { $eq: ['$id', '$$sid'] }
                  ]
                }
              }
            },
            { $limit: 1 },
            { $project: { _id: 0, name: 1 } }
          ],
          as: '_studentLookup'
        }
      },
      // Merge looked-up fields back into the document
      {
        $addFields: {
          testName: {
            $cond: {
              if: { $gt: ['$testName', ''] },
              then: '$testName',
              else: { $ifNull: [{ $arrayElemAt: ['$_testLookup.name', 0] }, { $arrayElemAt: ['$_testLookup.title', 0] }] }
            }
          },
          studentName: {
            $cond: {
              if: { $gt: ['$studentName', ''] },
              then: '$studentName',
              else: { $ifNull: [{ $arrayElemAt: ['$_studentLookup.name', 0] }, ''] }
            }
          },
          courseId: {
            $cond: {
              if: { $gt: ['$courseId', ''] },
              then: '$courseId',
              else: { $ifNull: [{ $arrayElemAt: ['$_testLookup.courseId', 0] }, ''] }
            }
          },
          courseName: {
            $cond: {
              if: { $gt: ['$courseName', ''] },
              then: '$courseName',
              else: {
                $ifNull: [
                  { $arrayElemAt: ['$_testLookup.courseName', 0] },
                  { $arrayElemAt: ['$_testLookup.course', 0] },
                  ''
                ]
              }
            }
          }
        }
      },
      // Clean up internal lookup arrays
      { $project: { _testLookup: 0, _studentLookup: 0 } }
    ];

    const results = await db.collection('testResults').aggregate(pipeline).toArray();
    res.json(results);
  } catch (error) {
    logError({ action: 'GET_ADMIN_RESULTS', error });
    res.status(500).json({ error: 'Failed to fetch test results' });
  }
};

// DELETE /api/admin/test-results (delete all)
export const deleteAllTestResults = async (req, res) => {
  try {
    const result = await db.collection('testResults').deleteMany({});
    res.json({ success: true, message: `Deleted ${result.deletedCount} records` });
  } catch (error) {
    logError({ action: 'DELETE_ALL_RESULTS', error });
    res.status(500).json({ error: 'Failed to delete test results' });
  }
};

// DELETE /api/admin/test-results/:id
export const deleteTestResult = async (req, res) => {
  try {
    const { id } = req.params;
    const query = {
      $or: [
        { id: id },
        { _id: ObjectId.isValid(id) ? new ObjectId(id) : null }
      ].filter(v => v.id || v._id)
    };
    const result = await db.collection('testResults').deleteOne(query);
    if (result.deletedCount === 0) {
      return res.status(404).json({ error: 'Test result not found' });
    }
    res.json({ success: true, message: 'Test result deleted' });
  } catch (error) {
    logError({ action: 'DELETE_RESULT', error, context: { id: req.params.id } });
    res.status(500).json({ error: 'Failed to delete test result' });
  }
};

/**
 * POST /api/tests/:id/reevaluate
 * Re-grades all past submissions for a given test using the current
 * correct answers from the questions collection.
 * Non-destructive: only scoring fields are overwritten, original answers preserved.
 * Processes in batches of REEVALUATE_BATCH_SIZE to avoid memory spikes.
 */
export const reevaluateTest = async (req, res) => {
  const testId = req.params.id;
  try {
    // Fetch current test configuration
    const orConditions = [
      { id: testId },
      { id: !isNaN(testId) ? Number(testId) : null },
    ].filter(v => v.id !== null && v.id !== undefined);
    if (ObjectId.isValid(testId)) orConditions.push({ _id: new ObjectId(testId) });

    const test = await db.collection('tests').findOne({ $or: orConditions });
    if (!test) {
      return res.status(404).json({ error: 'Test not found' });
    }

    // Fetch current authoritative questions
    const questionFilter = {
      $or: [
        { testId: testId },
        { testId: test.id || test._id.toString() }
      ]
    };
    if (!isNaN(testId)) questionFilter.$or.push({ testId: Number(testId) });

    const questions = await db.collection('questions').find(questionFilter).toArray();
    if (questions.length === 0) {
      return res.status(400).json({ error: 'No questions found for this test. Cannot re-evaluate.' });
    }

    const totalSubmissions = await db.collection('testResults').countDocuments({ testId });
    if (totalSubmissions === 0) {
      return res.json({ success: true, message: 'No submissions found to re-evaluate.', updated: 0 });
    }

    // Process in batches to avoid loading all results into memory
    let updatedCount = 0;
    let skip = 0;

    while (skip < totalSubmissions) {
      const batch = await db.collection('testResults')
        .find({ testId })
        .skip(skip)
        .limit(REEVALUATE_BATCH_SIZE)
        .toArray();

      if (batch.length === 0) break;

      for (const submission of batch) {
        const { answers } = submission;
        if (!answers || typeof answers !== 'object') continue;

        const evaluation = evaluateTest({ questions, answers, test });

        await db.collection('testResults').updateOne(
          { _id: submission._id },
          {
            $set: {
              questionResults: evaluation.questionResults,
              totalQuestions: evaluation.totalQuestions,
              correctAnswers: evaluation.correctAnswers,
              wrongAnswers: evaluation.wrongAnswers,
              unanswered: evaluation.unanswered,
              totalMarks: evaluation.totalMarks,
              obtainedMarks: evaluation.obtainedMarks,
              negativeMarksTotal: evaluation.negativeMarksTotal,
              percentage: evaluation.percentage,
              reevaluatedAt: new Date()
            }
          }
        );
        updatedCount++;
      }

      skip += REEVALUATE_BATCH_SIZE;
    }

    logReevaluation({ testId, testName: test.name || test.title, updatedCount });

    res.json({
      success: true,
      message: `Re-evaluated ${updatedCount} submission(s) for test "${test.name || test.title || testId}".`,
      updated: updatedCount
    });
  } catch (error) {
    logError({ action: 'REEVALUATE', error, context: { testId } });
    res.status(500).json({ error: 'Failed to re-evaluate test' });
  }
};

/**
 * POST /api/students/:id/test-results
 * [UNSAFE] Raw insert — bypasses grading engine entirely.
 * Restricted to admin. Kept for legacy mobile app compatibility only.
 * Do not use for new features.
 */
export const rawInsertTestResult = async (req, res) => {
  try {
    const result = await db.collection('testResults').insertOne({
      ...req.body,
      studentId: req.params.id,
      submittedAt: new Date()
    });
    res.status(201).json({ _id: result.insertedId, ...req.body });
  } catch (error) {
    logError({ action: 'RAW_INSERT_RESULT', error, context: { studentId: req.params.id } });
    res.status(500).json({ error: 'Failed to save test result' });
  }
};
