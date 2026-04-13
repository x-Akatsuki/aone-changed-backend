import express from 'express';
import * as testSeriesController from '../controllers/testseries.controller.js';

const router = express.Router();

router.get('/', testSeriesController.getAllTestSeries);
router.post('/', testSeriesController.createTestSeries);
router.delete('/', testSeriesController.deleteAllTestSeries);
router.post('/bulk', testSeriesController.bulkCreateTestSeries);
router.put('/update-all', testSeriesController.updateAllTestSeries);

router.put('/:id', testSeriesController.updateTestSeries);
router.delete('/:id', testSeriesController.deleteTestSeries);

export default router;
