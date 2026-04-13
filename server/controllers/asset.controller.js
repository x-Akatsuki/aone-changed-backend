import { db } from '../config/db.js';
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Types;

// --- Video Assets Controllers ---

export const getVideos = async (req, res) => {
  try {
    const { courseId, isFree } = req.query;
    const query = {};
    if (courseId) query.courseId = courseId;
    
    if (isFree === 'true') {
      // Preserve exact multi-data-type filtering logic from monolith
      query.$or = [
        { isFree: true },
        { isFree: 'true' },
        { isFree: 1 },
        { price: 0 },
        { price: '0' }
      ];
    }
    
    const videos = await db.collection('videos').find(query).toArray();
    res.json(videos);
  } catch (error) {
    console.error('Error fetching videos:', error);
    res.status(500).json({ error: 'Failed to fetch videos' });
  }
};

export const createVideo = async (req, res) => {
  try {
    const videoData = { ...req.body };
    
    // Preserve exact fuzzy course-linking behavior
    if (!videoData.courseId && videoData.course) {
      const course = await db.collection('courses').findOne({
        $or: [
          { name: videoData.course },
          { title: videoData.course },
          { id: videoData.course }
        ]
      });
      if (course) {
        videoData.courseId = course.id || course._id.toString();
        videoData.courseName = course.name || course.title;
      }
    }
    
    const result = await db.collection('videos').insertOne(videoData);
    res.status(201).json({ _id: result.insertedId, ...videoData });
  } catch (error) {
    console.error('Error creating video:', error);
    res.status(500).json({ error: 'Failed to create video' });
  }
};

export const updateVideo = async (req, res) => {
  try {
    const id = req.params.id;
    const query = {
      $or: [
        { id: id },
        { _id: ObjectId.isValid(id) ? new ObjectId(id) : null }
      ].filter(v => v.id || v._id)
    };
    
    const { _id, ...updateData } = req.body;
    const result = await db.collection('videos').updateOne(query, { $set: updateData });
    
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Video not found' });
    res.json({ success: true, message: 'Video updated' });
  } catch (error) {
    console.error('Error updating video:', error);
    res.status(500).json({ error: 'Failed to update video' });
  }
};

export const deleteVideo = async (req, res) => {
  try {
    const id = req.params.id;
    const query = {
      $or: [
        { id: id },
        { _id: ObjectId.isValid(id) ? new ObjectId(id) : null }
      ].filter(v => v.id || v._id)
    };
    
    const result = await db.collection('videos').deleteOne(query);
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Video not found' });
    res.json({ success: true, message: 'Video deleted' });
  } catch (error) {
    console.error('Error deleting video:', error);
    res.status(500).json({ error: 'Failed to delete video' });
  }
};

// --- Administrative Asset Controllers ---

export const deleteAllVideosAdmin = async (req, res) => {
  try {
    const result = await db.collection('videos').deleteMany({});
    res.json({ success: true, message: `Deleted ${result.deletedCount} videos` });
  } catch (error) {
    console.error('Error deleting all videos:', error);
    res.status(500).json({ error: 'Failed to delete all videos' });
  }
};

export const bulkCreateVideos = async (req, res) => {
  try {
    const { videos } = req.body;
    if (!Array.isArray(videos) || videos.length === 0) {
      return res.status(400).json({ error: 'No videos provided' });
    }
    const result = await db.collection('videos').insertMany(videos);
    res.status(201).json({ success: true, inserted: result.insertedCount });
  } catch (error) {
    console.error('Bulk create videos error:', error);
    res.status(500).json({ error: 'Failed to bulk create videos' });
  }
};

export const bulkUpdateVideos = async (req, res) => {
  try {
    const updates = Array.isArray(req.body) ? req.body : Object.values(req.body);
    let updatedCount = 0;
    
    for (const update of updates) {
      const { id, _id, ...data } = update;
      if (id) {
        await db.collection('videos').updateOne({ id }, { $set: data });
        updatedCount++;
      }
    }
    res.json({ success: true, message: `Updated ${updatedCount} videos` });
  } catch (error) {
    console.error('Bulk update videos error:', error);
    res.status(500).json({ error: 'Failed to update all videos' });
  }
};
