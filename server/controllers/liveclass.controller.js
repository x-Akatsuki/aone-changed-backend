import { db } from '../config/db.js';
import mongoose from 'mongoose';
import { syncLiveStream } from '../services/liveStream.service.js';
import { findCourse, getRelatedCourseIds } from '../services/course.service.js';

const { ObjectId } = mongoose.Types;

/**
 * Controller-local helper to calculate live stream status.
 * Matches the 'Strict manual control' implementation from server.js.
 */
const calculateStreamStatus = (item) => {
  const lifecycleStatus = (item.streamStatus || item.status || 'upcoming').toLowerCase();
  
  if (['ended', 'inactive', 'completed', 'disable', 'finished'].includes(lifecycleStatus)) {
    return 'ended';
  }
  
  if (lifecycleStatus === 'live') {
    return 'live';
  }
  
  return 'upcoming';
};

// --- Live Video Admin Controllers ---

export const getLiveVideos = async (req, res) => {
  try {
    const liveVideos = await db.collection('liveVideos').find({}).toArray();
    const courseLiveStreams = await db.collection('liveClasses').find({}).toArray();

    const allSessions = [...liveVideos, ...courseLiveStreams];

    const calculated = allSessions.map(item => {
      const status = calculateStreamStatus(item);
      return {
        ...item,
        _id: item._id,
        id: (item.id || item._id)?.toString(),
        status,
        isLive: status === 'live'
      };
    }).sort((a, b) => new Date(a.publishOn || a.date || a.createdAt) - new Date(b.publishOn || b.date || b.createdAt));

    res.json(calculated);
  } catch (error) {
    console.error('Error fetching live videos:', error);
    res.status(500).json({ error: 'Failed to fetch live videos' });
  }
};

export const createLiveVideo = async (req, res) => {
  try {
    const result = await syncLiveStream(null, req.body, 'create');
    res.status(201).json({ success: true, ...result });
  } catch (error) {
    console.error('Create live video error:', error);
    res.status(500).json({ error: 'Failed to create live video' });
  }
};

export const updateLiveVideo = async (req, res) => {
  try {
    const { _id, ...updateData } = req.body;
    await syncLiveStream(req.params.id, updateData, 'update');
    res.json({ success: true, message: 'Live video updated and synced' });
  } catch (error) {
    console.error('Update live video error:', error);
    res.status(500).json({ error: 'Failed to update live video' });
  }
};

export const deleteLiveVideo = async (req, res) => {
  try {
    await syncLiveStream(req.params.id, null, 'delete');
    res.json({ success: true, message: 'Live video deleted across all collections' });
  } catch (error) {
    console.error('Delete live video error:', error);
    res.status(500).json({ error: 'Failed to delete live video' });
  }
};

// --- Live Class Admin Controllers ---

export const getLiveClasses = async (req, res) => {
  try {
    const classes = await db.collection('liveClasses').find({}).toArray();
    res.json(classes);
  } catch (error) {
    console.error('Error fetching live classes:', error);
    res.status(500).json({ error: 'Failed to fetch live classes' });
  }
};

export const createLiveClass = async (req, res) => {
  try {
    const result = await db.collection('liveClasses').insertOne(req.body);
    res.status(201).json({ _id: result.insertedId, ...req.body });
  } catch (error) {
    console.error('Error creating live class:', error);
    res.status(500).json({ error: 'Failed to create live class' });
  }
};

export const updateLiveClass = async (req, res) => {
  try {
    const { _id, ...updateData } = req.body;
    const result = await db.collection('liveClasses').updateOne(
      { id: req.params.id },
      { $set: updateData }
    );
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Live class not found' });
    res.json({ success: true, message: 'Live class updated' });
  } catch (error) {
    console.error('Error updating live class:', error);
    res.status(500).json({ error: 'Failed to update live class' });
  }
};

export const deleteLiveClass = async (req, res) => {
  try {
    const result = await db.collection('liveClasses').deleteOne({ id: req.params.id });
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Live class not found' });
    res.json({ success: true, message: 'Live class deleted' });
  } catch (error) {
    console.error('Error deleting live class:', error);
    res.status(500).json({ error: 'Failed to delete live class' });
  }
};

// --- Course Specific Live Class Controllers ---

export const getCourseLiveClasses = async (req, res) => {
  try {
    const course = await findCourse(req.params.courseId);
    if (!course) return res.json([]);

    const idVariants = await getRelatedCourseIds(course, req.params.courseId);
    const ninetyDaysAgo = new Date();
    ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
    const dateLimit = ninetyDaysAgo.toISOString().split('T')[0];

    const query = {
      $and: [
        { courseId: { $in: idVariants } },
        {
          $or: [
            { date: { $gte: dateLimit } },
            { publishOn: { $gte: ninetyDaysAgo.toISOString() } },
            { createdAt: { $gte: ninetyDaysAgo } },
            { scheduledDate: { $gte: dateLimit } },
            { status: 'live' }
          ]
        }
      ]
    };

    const projection = {
      title: 1, name: 1, teacherName: 1, instructor: 1,
      scheduledTime: 1, scheduledDate: 1, publishOn: 1,
      date: 1, createdAt: 1, endTime: 1, endDateTime: 1,
      joinBeforeMinutes: 1, status: 1, meetingLink: 1,
      url: 1, videoUrl: 1, link: 1, id: 1
    };

    const [c1, c2, c3] = await Promise.all([
      db.collection('liveVideos').find(query).project(projection).toArray(),
      db.collection('liveClasses').find(query).project(projection).toArray(),
      db.collection('videos').find({ ...query, contentType: { $in: ['youtube_zoom', 'live_stream'] } }).project(projection).toArray()
    ]);

    const merged = [...c1, ...c2, ...c3].map(item => {
      if (!item.date && item.publishOn) {
        const d = new Date(item.publishOn);
        if (!isNaN(d.getTime())) {
          item.date = d.toISOString().split('T')[0];
          item.startTime = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        }
      }

      if (!item.id && item._id) {
        item.id = item._id.toString();
      }

      if (!item.meetingLink) {
        item.meetingLink = item.url || item.videoUrl || item.link;
      }

      item.status = calculateStreamStatus(item);

      return item;
    }).sort((a, b) => new Date(a.date || a.publishOn || a.createdAt) - new Date(b.date || b.publishOn || b.createdAt));

    res.json(merged);
  } catch (error) {
    console.error('Error fetching course live classes:', error);
    res.status(500).json({ error: 'Failed to fetch live classes' });
  }
};

export const deleteCourseLiveClass = async (req, res) => {
  try {
    const result = await db.collection('liveClasses').deleteOne({ id: req.params.id, courseId: req.params.courseId });
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Live class not found' });
    res.json({ success: true, message: 'Live class deleted' });
  } catch (error) {
    console.error('Error deleting live class:', error);
    res.status(500).json({ error: 'Failed to delete live class' });
  }
};

export const syncLiveStreamsReconciliation = async (req, res) => {
  try {
    console.log('[MIGRATION] Starting safe live stream reconciliation...');
    const liveVideos = await db.collection('liveVideos').find({}).toArray();
    let updatedCount = 0;

    for (const lv of liveVideos) {
      const id = (lv.id || lv._id)?.toString();
      if (!id) continue;
      
      const updateData = { ...lv };
      delete updateData._id;
      
      await syncLiveStream(id, updateData, 'update');
      updatedCount++;
    }

    res.json({ success: true, message: `Reconciliation complete. Processed ${updatedCount} streams.` });
  } catch (error) {
    console.error('Reconciliation error:', error);
    res.status(500).json({ error: 'Failed to reconcile live streams' });
  }
};
