import { db } from '../config/db.js';
import mongoose from 'mongoose';
import { findCourse } from '../services/course.service.js';

const { ObjectId } = mongoose.Types;

// --- Watch Progress Controllers ---
export const getWatchProgress = async (req, res) => {
  try {
    const progress = await db.collection('watch_progress').findOne({
      userId: req.user.studentId,
      videoId: req.params.videoId
    });
    res.json(progress || { watchedTime: 0 });
  } catch (err) {
    res.status(500).json({ error: 'Failed' });
  }
};

export const updateWatchProgress = async (req, res) => {
  const { courseId, videoId, watchedTime } = req.body;
  try {
    await db.collection('watch_progress').updateOne(
      { userId: req.user.studentId, videoId },
      { $set: { courseId, watchedTime, updatedAt: new Date() } },
      { upsert: true }
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed' });
  }
};

// --- Watch History Controllers (Canonical) ---
export const getWatchHistory = async (req, res) => {
  try {
    const studentId = req.params.studentId || req.params.id;
    const history = await db.collection('watchHistory')
      .find({ studentId })
      .sort({ watchedAt: -1 })
      .limit(100)
      .toArray();

    const videoIds = history.map(h => h.videoId).filter(Boolean);
    const obIds = videoIds.filter(id => ObjectId.isValid(id)).map(id => new ObjectId(id));

    const videos = await db.collection('videos').find({
      $or: [
        { id: { $in: videoIds } },
        { _id: { $in: obIds } }
      ]
    }).toArray();

    const videoMap = {};
    for (const v of videos) {
      videoMap[v.id || v._id.toString()] = v;
    }

    const populatedHistory = history.map(h => {
      const liveVideo = videoMap[h.videoId];
      if (liveVideo) {
        return {
          ...h,
          title: liveVideo.title || h.title,
          thumbnail: liveVideo.thumbnail || liveVideo.thumbnailUrl || h.thumbnail,
          duration: liveVideo.duration || h.duration,
          youtubeUrl: liveVideo.youtubeUrl || liveVideo.videoUrl || null
        };
      }
      return h;
    });

    res.json(populatedHistory);
  } catch (error) {
    console.error('Fetch watch history error:', error);
    res.status(500).json({ error: 'Failed to fetch watch history' });
  }
};

export const updateWatchHistory = async (req, res) => {
  try {
    const studentId = req.params.studentId || req.params.id;
    const { videoId, title, courseId, courseTitle, thumbnail, duration, watchProgress } = req.body;

    if (!videoId) return res.status(400).json({ error: 'videoId is required' });

    const now = new Date();
    const progressValue = watchProgress !== undefined ? Number(watchProgress) : 0;

    await db.collection('watchHistory').updateOne(
      { studentId, videoId },
      {
        $set: {
          studentId,
          videoId,
          title: title || '',
          courseId: courseId || '',
          courseTitle: courseTitle || '',
          thumbnail: thumbnail || '',
          duration: duration || '',
          watchedAt: now
        }
      },
      { upsert: true }
    );

    if (progressValue > 0) {
      await db.collection('watchHistory').updateOne(
        { studentId, videoId },
        { $max: { watchProgress: progressValue } }
      );
    }

    res.json({ success: true });
  } catch (error) {
    console.error('Update watch history error:', error);
    res.status(500).json({ error: 'Failed to update watch history' });
  }
};

export const clearWatchHistory = async (req, res) => {
  try {
    const studentId = req.params.studentId || req.params.id;
    await db.collection('watchHistory').deleteMany({ studentId });
    res.json({ success: true });
  } catch (error) {
    console.error('Clear watch history error:', error);
    res.status(500).json({ error: 'Failed to clear watch history' });
  }
};

// --- Course Progress Controllers ---
export const getCourseProgress = async (req, res) => {
  try {
    const course = await findCourse(req.params.courseId);
    const courseId = course ? (course.id || course._id.toString()) : req.params.courseId;

    const enrollment = await db.collection('enrollments').findOne({
      studentId: req.params.id,
      courseId: { $in: [courseId, req.params.courseId] }
    });

    if (!enrollment) {
      return res.json({ completedVideos: [], completedTests: [], completedNotes: [] });
    }

    res.json(enrollment.progress || { completedVideos: [], completedTests: [], completedNotes: [] });
  } catch (error) {
    console.error('Error fetching enrollment progress:', error);
    res.status(500).json({ error: 'Failed to fetch progress' });
  }
};

export const updateCourseProgress = async (req, res) => {
  try {
    const { videoId, testId, noteId, action } = req.body;

    const updateField = videoId ? 'progress.completedVideos' :
      testId ? 'progress.completedTests' :
        'progress.completedNotes';
    const itemId = videoId || testId || noteId;

    if (action === 'complete') {
      await db.collection('enrollments').updateOne(
        { studentId: req.params.id, courseId: req.params.courseId },
        { $addToSet: { [updateField]: itemId } }
      );
    } else {
      await db.collection('enrollments').updateOne(
        { studentId: req.params.id, courseId: req.params.courseId },
        { $pull: { [updateField]: itemId } }
      );
    }

    res.json({ success: true, message: 'Progress updated' });
  } catch (error) {
    console.error('Error updating progress:', error);
    res.status(500).json({ error: 'Failed to update progress' });
  }
};

// --- General Learning Progress ---
export const getGeneralProgress = async (req, res) => {
  try {
    const progress = await db.collection('studentProgress').findOne({ studentId: req.params.id });
    if (!progress) {
      res.json({ physics: 45, chemistry: 60, biology: 35 });
    } else {
      res.json(progress);
    }
  } catch (error) {
    console.error('Error fetching student progress:', error);
    res.status(500).json({ error: 'Failed to fetch progress' });
  }
};

export const updateGeneralProgress = async (req, res) => {
  try {
    await db.collection('studentProgress').updateOne(
      { studentId: req.params.id },
      { $set: { ...req.body, studentId: req.params.id } },
      { upsert: true }
    );
    res.json({ success: true, message: 'Progress updated' });
  } catch (error) {
    console.error('Error updating student progress:', error);
    res.status(500).json({ error: 'Failed to update progress' });
  }
};
