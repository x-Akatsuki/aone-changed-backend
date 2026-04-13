import 'dotenv/config';
import app from './app.js';
import http from 'http';
import { connectDB, db } from './config/db.js';
import Student from './models/Student.js';
import mongoose from 'mongoose';
const { ObjectId } = mongoose.Types;

// Local helpers that are still needed by the routes in this file
import { findCourse, getRelatedCourseIds, getCourseIdVariants, syncDemoVideoWithFreeContent } from './services/course.service.js';
import { syncLiveStream } from './services/liveStream.service.js';
import { evaluateTest } from './services/grading.service.js';
import { validateSubmitPayload, validateTestId } from './middleware/validation.middleware.js';
import { logSubmission, logError } from './utils/logger.js';
import { sendEmail, templates } from './utils/email.js';
import { calculatePriceBreakdown } from './utils/helpers.js';
import { 
  generateTokens, 
  verifyAccessToken, 
  verifyRefreshToken, 
  authMiddleware, 
  adminMiddleware, 
  optionalAuth,
  generateSignedUrl,
  verifySignedUrl
} from './middleware/auth.js';
import { publicLimiter, authLimiter } from './middleware/security.js';
import bcrypt from 'bcrypt';
import * as XLSX from 'xlsx';
import { Document, Packer, Paragraph, TextRun, AlignmentType, HeadingLevel } from 'docx';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import crypto from 'crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProduction = process.env.NODE_ENV === 'production';
const currentPort = process.env.PORT || 5000;

import { excelUpload } from './middleware/upload.middleware.js';

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = "uploads/";
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname)),
});
const upload = multer({ storage });

const apkStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = "uploads/apks/";
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => cb(null, "AOneTarget.apk"),
});
const uploadAPK = multer({ storage: apkStorage });

// App state that is still being transitioned
const otpStore = new Map();
const resetOtpStore = new Map();

// Helper functions used by various routes in this file




// Routes
app.get('/api/secure-video/:filename', authMiddleware, async (req, res) => {
  try {
    const { filename } = req.params;
    const { sig, exp } = req.query;

    if (sig && exp) {
      if (!verifySignedUrl(filename, sig, exp)) {
        return res.status(403).json({ error: 'Invalid or expired video URL' });
      }
    }

    let student = null;

    if (req.user) {
      student = await db.collection('students').findOne({
        $or: [
          { id: req.user.studentId },
          ...(req.user.studentId && /^[a-f\d]{24}$/i.test(req.user.studentId) ? [{ _id: new ObjectId(req.user.studentId) }] : [])
        ]
      });
    } else if (req._legacySession && req.cookies.sessionToken) {
      student = await db.collection('students').findOne({ sessionToken: req.cookies.sessionToken });
    }

    if (!student) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const filePath = path.join(__dirname, 'uploads', filename);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Video not found' });
    }

    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline');

    const stat = fs.statSync(filePath);
    const imageUrl = process.env.DEFAULT_SPLASH_URL || "https://res.cloudinary.com/dffu9799t/image/upload/v1741168434/aot/images/splash_default.jpg";

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
      const chunkSize = end - start + 1;

      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize
      });

      fs.createReadStream(filePath, { start, end }).pipe(res);
    } else {
      res.setHeader('Content-Length', stat.size);
      fs.createReadStream(filePath).pipe(res);
    }
  } catch (error) {
    console.error('Secure video error:', error);
    res.status(500).json({ error: 'Failed to stream video' });
  }
});

// Secure video streaming above still uses local path for legacy files if they exist

// Multer instances have been moved to server/middleware/upload.middleware.js

// Excel/CSV file parser middleware
// Excel upload only — do not use for images/videos/pdfs


app.use((req, res, next) => {
  if (req.path.startsWith('/api') || req.path === '/health') {
    // [LOG REMOVED] Synchronous file append was blocking the event loop here.
  }

  const isConnected = mongoose.connection.readyState === 1 || mongoose.connection.readyState === 2; // 1 = connected, 2 = connecting
  if (req.path.startsWith('/api') && !isConnected && !req.path.includes('/heartbeat')) {
    console.log(`[DB Pending] Rejecting ${req.path} - Database still connecting...`);
    return res.status(503).json({
      error: 'Database connecting, please retry',
      connecting: true
    });
  }
  next();
});

if (isProduction) {
  app.use(express.static(path.join(__dirname, "dist")));
}


// Database connection and startup logic removed, handled in server.js bootstrap.

// Watch Progress API


// Initialize DB on startup
connectDB();

// File Upload endpoint
app.get('/api/ping', (req, res) => {
  console.log('Ping received');
  res.json({ message: 'pong', timestamp: new Date(), version: '1.0.3' });
});

// === Watch History Routes ===

// === End Watch History Routes ===

// Routes for Folders
app.get('/api/courses/:courseId/folders', async (req, res) => {
  try {
    const course = await findCourse(req.params.courseId);
    if (!course) return res.json([]);

    const idVariants = await getRelatedCourseIds(course, req.params.courseId);
    const query = {
      courseId: { $in: idVariants }
    };
    const folders = await Folder.find(query).sort({ order: 1, sortingOrder: 1 }).lean();
    res.json(folders || []);
  } catch (error) {
    console.error('Fetch folders error:', error);
    res.status(500).json({ error: 'Failed to fetch' });
  }
});

app.post('/api/courses/:courseId/folders', async (req, res) => {
  try {
    const folderData = {
      ...req.body,
      courseId: req.params.courseId,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    const folder = new Folder(folderData);
    await folder.save();
    res.status(201).json(folder);
  } catch (error) {
    console.error('Create folder error:', error);
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/courses/:courseId/folders/:folderId', async (req, res) => {
  console.log(`PUT /api/courses/${req.params.courseId}/folders/${req.params.folderId}`);
  try {
    const course = await findCourse(req.params.courseId);
    const folderId = req.params.folderId;

    const query = {
      $or: [
        { id: folderId },
        { _id: ObjectId.isValid(folderId) ? new ObjectId(folderId) : null }
      ].filter(v => v.id || v._id)
    };

    if (course) {
      query.courseId = { $in: [course.id, course._id.toString(), req.params.courseId] };
    }

    const { _id, ...updateData } = req.body;
    const result = await Folder.updateOne(
      query,
      { $set: { ...updateData, updatedAt: new Date() } }
    );
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Folder not found' });
    res.json({ success: true, message: 'Folder updated' });
  } catch (error) {
    console.error('Update folder error:', error);
    res.status(500).json({ error: 'Failed to update folder' });
  }
});

app.delete('/api/courses/:courseId/folders/:folderId', async (req, res) => {
  console.log(`DELETE /api/courses/${req.params.courseId}/folders/${req.params.folderId}`);
  try {
    const course = await findCourse(req.params.courseId);
    const folderId = req.params.folderId;
    const courseId = course ? (course.id || course._id.toString()) : req.params.courseId;

    // Local helper to normalize an ID to a plain string
    const toStr = (id) => (id ? id.toString() : null);

    // Recursive function to find all nested folder IDs (as strings)
    const getAllNestedFolderIds = async (id) => {
      let ids = [toStr(id)].filter(Boolean);
      const subFolders = await Folder.find({
        $or: [
          { parentId: id },
          { parentId: toStr(id) },
          ...(ObjectId.isValid(id) ? [{ parentId: new ObjectId(id) }] : [])
        ],
        courseId: courseId
      }).lean();

      for (const sub of subFolders) {
        const subId = toStr(sub.id || sub._id);
        if (subId) {
          const nestedIds = await getAllNestedFolderIds(subId);
          ids = [...ids, ...nestedIds];
        }
      }
      return ids;
    };

    const allFolderStringIds = Array.from(new Set(await getAllNestedFolderIds(folderId)));
    const allFolderObjectIds = allFolderStringIds
      .filter(id => ObjectId.isValid(id))
      .map(id => new ObjectId(id));

    // Filter for all folders to delete (match by custom string id OR ObjectId _id)
    const folderFilter = {
      $or: [
        { id: { $in: allFolderStringIds } },
        { _id: { $in: allFolderObjectIds } }
      ]
    };

    // Filter for all content within those folders
    const contentFilter = {
      $or: [
        { folderId: { $in: allFolderStringIds } },
        { folderId: { $in: allFolderObjectIds } }
      ]
    };

    // Delete content within these folders and the folders themselves
    await Promise.all([
      db.collection('videos').deleteMany(contentFilter),
      db.collection('notes').deleteMany(contentFilter),
      db.collection('pdfs').deleteMany(contentFilter),
      db.collection('tests').deleteMany(contentFilter),
      Folder.deleteMany(folderFilter)
    ]);

    res.json({ success: true, message: 'Folder and its content deleted' });
  } catch (error) {
    console.error('Delete folder error:', error);
    res.status(500).json({ error: 'Failed to delete folder' });
  }
});

// Old generic /api/upload route removed per design audit v2

// ✅ REAL DOCX Generation Endpoint
app.post('/api/generate-docx', async (req, res) => {
  try {
    const { questions, title = 'Question Paper' } = req.body;
    if (!questions || !Array.isArray(questions)) {
      return res.status(400).json({ error: 'Questions array required' });
    }

    const children = [
      new Paragraph({
        text: title.toUpperCase(),
        heading: HeadingLevel.HEADING_1,
        alignment: AlignmentType.CENTER,
        spacing: { after: 600 }
      })
    ];

    questions.forEach((q, idx) => {
      // Question Header
      children.push(new Paragraph({
        children: [
          new TextRun({ text: `Question ${idx + 1}: `, bold: true, size: 28 }),
          new TextRun({ text: (q.questionEn || q.question || '').replace(/<[^>]*>/g, '').trim(), size: 28 })
        ],
        spacing: { before: 400, after: 200 }
      }));

      // Options
      if (q.options && Array.isArray(q.options)) {
        q.options.forEach((opt, optIdx) => {
          children.push(new Paragraph({
            children: [
              new TextRun({ text: `${String.fromCharCode(65 + optIdx)}) `, bold: true, size: 24 }),
              new TextRun({ text: String(opt).replace(/<[^>]*>/g, '').trim(), size: 24 })
            ],
            indent: { left: 400 },
            spacing: { after: 100 }
          }));
        });
      }

      // Metadata (Answer & Marks)
      children.push(new Paragraph({
        children: [
          new TextRun({ text: "Correct Answer: ", bold: true, size: 22 }),
          new TextRun({ text: String(q.correctAnswer || '').toUpperCase(), bold: true, color: "008000", size: 22 }),
          new TextRun({ text: "    |    ", size: 22 }),
          new TextRun({ text: `Marks: +${q.positiveMarks} / ${q.negativeMarks}`, size: 22 })
        ],
        spacing: { before: 200, after: 300 }
      }));
    });

    const doc = new Document({
      sections: [{ children }]
    });

    const buffer = await Packer.toBuffer(doc);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', 'attachment; filename="output.docx"');
    res.send(buffer);
  } catch (err) {
    console.error('DOCX Generation Error:', err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});


// APK Download endpoint - serves the latest APK file
app.get('/api/download/apk', (req, res) => {
  try {
    // Directories to search for APK
    const searchDirs = [
      path.join(__dirname, 'uploads'),
      path.join(__dirname, 'attached_assets'),
      path.join(__dirname, 'apk'),
      __dirname
    ];

    let apkPath = null;
    for (const dir of searchDirs) {
      if (fs.existsSync(dir)) {
        const files = fs.readdirSync(dir);
        const apkFiles = files.filter(f => f.endsWith('.apk')).sort().reverse(); // Latest first
        if (apkFiles.length > 0) {
          apkPath = path.join(dir, apkFiles[0]);
          break;
        }
      }
    }

    if (apkPath && fs.existsSync(apkPath)) {
      const filename = path.basename(apkPath);
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.sendFile(apkPath);
    } else {
      res.status(404).json({ error: 'APK file not found. Please upload via admin panel.' });
    }
  } catch (error) {
    console.error('APK download error:', error);
    res.status(500).json({ error: 'Failed to serve APK' });
  }
});

// APK upload endpoint (admin only)
app.post('/api/upload/apk', uploadAPK.single('apk'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No APK file uploaded' });
    const apkDir = path.join(__dirname, 'uploads');
    const newName = `AoneTarget_Latest_${Date.now()}.apk`;
    const newPath = path.join(apkDir, newName);
    fs.renameSync(req.file.path, newPath);
    res.json({ success: true, message: 'APK uploaded successfully', filename: newName });
  } catch (error) {
    console.error('APK upload error:', error);
    res.status(500).json({ error: 'APK upload failed' });
  }
});

// Routes for Courses
// Course & Package routes moved to ./routes/course.routes.js

// Bulk create courses
app.post('/api/courses/bulk', async (req, res) => {
  try {
    const { courses } = req.body;
    if (!Array.isArray(courses) || courses.length === 0) return res.status(400).json({ error: 'No courses provided' });
    const result = await db.collection('courses').insertMany(courses);
    res.status(201).json({ success: true, inserted: result.insertedCount });
  } catch (error) {
    res.status(500).json({ error: 'Failed to bulk create courses' });
  }
});


// Specific routes follow below...




// Routes for Instructors
app.get('/api/instructors', async (req, res) => {
  try {
    const instructors = await db.collection('instructors').find({}).toArray();
    res.json(instructors);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch instructors' });
  }
});

// Routes for Course Videos
// Course identity helpers moved to ./services/course.service.js

// Alias for getRelatedCourseIds used in some parts of the code


// Routes for Course Videos
app.get('/api/courses/:id/videos', async (req, res) => {
  try {
    const course = await findCourse(req.params.id);
    if (!course) return res.json([]);

    const idVariants = await getRelatedCourseIds(course, req.params.id);
    const primaryId = req.params.id;

    // --- CHECK ENROLLMENT ---
    const studentId = req.query.studentId || req.headers['student-id'];
    const adminId = req.headers['x-admin-id'];
    let isEnrolled = false;

    if (adminId) {
      isEnrolled = true;
    } else if (studentId) {
      const student = await db.collection('students').findOne({
        $or: [
          { id: studentId },
          { _id: ObjectId.isValid(studentId) ? new ObjectId(studentId) : null }
        ].filter(f => f.id || f._id)
      });
      if (student) {
        const enrolledCourses = student.enrolledCourses || [];
        isEnrolled = idVariants.some(id => enrolledCourses.includes(id)) ||
          (course.price === 0 || course.isFree === true); // Free courses are always "enrolled"
      }
    }

    // If not enrolled and not a free course, only return demo video
    if (!isEnrolled && course.price > 0) {
      if (course.demoVideo) {
        return res.json([{
          id: 'demo_' + (course.id || course._id),
          _id: 'demo_' + (course.id || course._id),
          title: 'Course Preview (Demo)',
          youtubeUrl: course.demoVideo,
          videoUrl: course.demoVideo,
          url: course.demoVideo,
          isFree: true,
          isDemo: true,
          thumbnail: course.thumbnail || course.imageUrl,
          duration: 'Preview',
          order: -1,
          contentType: 'video'
        }]);
      }
      return res.json([]);
    }
    // --- END ENROLLMENT CHECK ---

    // Fetch from all relevant batches
    let allRawVideos = await db.collection('videos').find({
      courseId: { $in: idVariants },
      status: { $nin: ['inactive', 'deleted'] }
    }).sort({ order: 1 }).toArray();

    if (allRawVideos.length === 0) {
      const courseNames = [course.name, course.title].filter(Boolean);
      if (courseNames.length > 0) {
        allRawVideos = await db.collection('videos').find({
          $or: [
            { course: { $in: courseNames } },
            { courseId: { $in: idVariants } }
          ],
          status: { $nin: ['inactive', 'deleted'] }
        }).sort({ order: 1 }).toArray();
      }
    }

    // Aggressive Deduplication Strategy
    // 1. Prioritize videos from the primary batch
    const uniqueVideos = [];
    const seenTitles = new Set();
    const seenUrls = new Set();
    const seenIds = new Set();

    const normalizeUrl = (url) => {
      if (!url) return '';
      try {
        let u = url.trim().toLowerCase();
        if (u.includes('youtube.com/watch?v=')) {
          const id = u.split('v=')[1]?.split('&')[0];
          if (id) return `yt:${id}`;
        }
        if (u.includes('youtu.be/')) {
          const id = u.split('youtu.be/')[1]?.split('?')[0];
          if (id) return `yt:${id}`;
        }
        if (u.includes('youtube.com/embed/')) {
          const id = u.split('embed/')[1]?.split('?')[0];
          if (id) return `yt:${id}`;
        }
        return u.replace(/\/$/, '');
      } catch (e) { return url.toLowerCase(); }
    };

    const normalizeTitle = (title) => {
      if (!title) return '';
      return title.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    };

    // First pass: Add videos from the current specific batch
    allRawVideos.forEach(v => {
      if (normalizeId(v.courseId) === normalizeId(primaryId)) {
        const title = normalizeTitle(v.title);
        const url = normalizeUrl(v.youtubeUrl || v.videoUrl || v.url);
        const id = v.id || v._id?.toString();

        if (title) seenTitles.add(title);
        if (url) seenUrls.add(url);
        if (id) seenIds.add(id);

        uniqueVideos.push(v);
      }
    });

    // Second pass: Add videos from other related batches ONLY if they are unique
    allRawVideos.forEach(v => {
      if (normalizeId(v.courseId) !== normalizeId(primaryId)) {
        const title = normalizeTitle(v.title);
        const url = normalizeUrl(v.youtubeUrl || v.videoUrl || v.url);
        const id = v.id || v._id?.toString();

        const isDuplicate =
          (id && seenIds.has(id)) ||
          (title && seenTitles.has(title)) ||
          (url && seenUrls.has(url));

        if (!isDuplicate) {
          if (title) seenTitles.add(title);
          if (url) seenUrls.add(url);
          if (id) seenIds.add(id);
          uniqueVideos.push(v);
        }
      }
    });

    // If admin and course has a demoVideo that's not already in the list, prepend it
    if (adminId && course.demoVideo) {
      const demoNormUrl = normalizeUrl(course.demoVideo);
      const alreadyPresent = uniqueVideos.some(v => normalizeUrl(v.youtubeUrl || v.videoUrl || v.url) === demoNormUrl);
      if (!alreadyPresent) {
        uniqueVideos.unshift({
          id: 'demo_' + (course.id || course._id),
          _id: 'demo_' + (course.id || course._id),
          title: 'Course Preview (Demo)',
          youtubeUrl: course.demoVideo,
          videoUrl: course.demoVideo,
          url: course.demoVideo,
          isFree: true,
          isDemo: true,
          thumbnail: course.thumbnail || course.imageUrl,
          duration: 'Preview',
          order: -1,
          contentType: 'video'
        });
      }
    }

    // --- MAPPING AND FALLBACK LOGIC ---
    const mappedVideos = uniqueVideos.map(v => {
      const videoUrl = v.youtubeUrl || v.videoUrl || v.url || '';
      const hasProvider = !!v.provider;
      
      let provider = v.provider;
      if (!hasProvider) {
        const url = videoUrl.toLowerCase();
        if (url.includes('youtube.com') || url.includes('youtu.be')) {
          provider = 'youtube';
        } else if (url.includes('.m3u8')) {
          provider = 'hls';
        } else {
          provider = 'direct';
        }
      }

      return {
        ...v,
        provider,
        // Ensure the player always sees the expected fields
        youtubeUrl: provider === 'youtube' ? (v.youtubeUrl || videoUrl) : v.youtubeUrl,
        streamUrl: (provider === 'hls' || provider === 'direct') ? (v.streamUrl || videoUrl) : v.streamUrl,
        videoUrl: videoUrl // Keep for backward compatibility
      };
    });

    res.json(mappedVideos);

  } catch (error) {
    console.error('Fetch videos error:', error);
    res.status(500).json({ error: 'Failed to fetch videos' });
  }
});
// Import Content Route (copy or move items between courses)
app.post('/api/courses/import', async (req, res) => {
  console.log('[AGENT_ROUTER] POST /api/courses/import', req.body);
  try {
    const { sourceCourseId, targetCourseId, itemIds, action } = req.body;
    if (!sourceCourseId || !targetCourseId || !itemIds || !Array.isArray(itemIds)) {
      return res.status(400).json({ error: 'Missing required parameters' });
    }

    const contentCollections = ['videos', 'notes', 'pdfs', 'tests'];
    let processedCount = 0;

    // Helper: build query list for an id (String + ObjectId)
    const buildIdQuery = (itemId) => {
      const queryList = [{ id: String(itemId) }];
      if (ObjectId.isValid(itemId)) {
        try { queryList.push({ _id: new ObjectId(itemId) }); } catch (e) { }
      }
      return queryList;
    };

    // Recursive helper function to process a folder and all its descendants
    const processFolderRecursively = async (sourceFolder, targetCourseId, action, targetParentId = null) => {
      let targetFolderId;

      if (action === 'copy') {
        // 1. Create new folder in target course
        const newFolder = { ...sourceFolder };
        delete newFolder._id;
        newFolder.id = `folder_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
        newFolder.courseId = String(targetCourseId);
        newFolder.parentId = targetParentId;
        newFolder.createdAt = new Date().toISOString();
        const result = await db.collection('folders').insertOne(newFolder);
        targetFolderId = newFolder.id; // Use custom ID string for consistency with frontend preference
      } else {
        // action === 'move'
        // 1. Update existing folder
        await db.collection('folders').updateOne(
          { _id: sourceFolder._id },
          { $set: { courseId: String(targetCourseId), parentId: targetParentId } }
        );
        targetFolderId = sourceFolder._id.toString();
      }

      // 2. Identify all possible ID variants for this folder to find its children
      const folderIdStr = sourceFolder.id || (sourceFolder._id ? sourceFolder._id.toString() : null);
      const folderOidStr = sourceFolder._id ? sourceFolder._id.toString() : null;
      const folderMatchIds = [...new Set([folderIdStr, folderOidStr].filter(Boolean))];
      // Include actual ObjectIds for the query
      const folderMatchOids = folderMatchIds.filter(id => ObjectId.isValid(id)).map(id => new ObjectId(id));
      const childrenFilter = { folderId: { $in: [...folderMatchIds, ...folderMatchOids] } };

      // 3. Process immediate content children (videos, notes, etc.)
      for (const collName of contentCollections) {
        const items = await db.collection(collName).find(childrenFilter).toArray();
        for (const item of items) {
          if (action === 'copy') {
            const newItem = { ...item };
            delete newItem._id;
            newItem.id = `${collName}_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
            newItem.courseId = String(targetCourseId);
            newItem.folderId = targetFolderId;
            newItem.createdAt = new Date().toISOString();
            await db.collection(collName).insertOne(newItem);
          } else {
            // move
            await db.collection(collName).updateOne(
              { _id: item._id },
              { $set: { courseId: String(targetCourseId) } }
            );
          }
        }
      }

      // 4. Process sub-folders recursively
      const subFolders = await db.collection('folders').find({
        parentId: { $in: [...folderMatchIds, ...folderMatchOids] }
      }).toArray();

      for (const sub of subFolders) {
        await processFolderRecursively(sub, targetCourseId, action, targetFolderId);
      }
    };

    for (const itemId of itemIds) {
      // Find the item in 'folders' first
      const sourceFolder = await db.collection('folders').findOne({ $or: buildIdQuery(itemId) });

      if (sourceFolder) {
        await processFolderRecursively(sourceFolder, targetCourseId, action, null);
        processedCount++;
      } else {
        // Not a folder, search in content collections
        for (const collName of contentCollections) {
          const item = await db.collection(collName).findOne({ $or: buildIdQuery(itemId) });
          if (item) {
            if (action === 'copy') {
              const newItem = { ...item };
              delete newItem._id;
              newItem.id = `${collName}_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
              newItem.courseId = String(targetCourseId);
              newItem.folderId = null; // direct import goes to root
              newItem.createdAt = new Date().toISOString();
              await db.collection(collName).insertOne(newItem);
            } else {
              // move
              await db.collection(collName).updateOne(
                { _id: item._id },
                { $set: { courseId: String(targetCourseId), folderId: null } }
              );
            }
            processedCount++;
            break; // item found and processed
          }
        }
      }
    }

    res.status(200).json({ success: true, processed: processedCount });
  } catch (error) {
    console.error('Import action error:', error);
    res.status(500).json({ error: 'Failed to process import action' });
  }
});

app.post('/api/courses/:id/videos', async (req, res) => {
  console.log(`[AGENT_ROUTER] POST /api/courses/${req.params.id}/videos`, req.body);
  try {
    const course = await findCourse(req.params.id);
    const courseId = course ? (course._id ? course._id.toString() : course.id) : req.params.id;

    // Sanitize folderId
    let folderId = req.body.folderId;
    if (folderId === 'null' || folderId === 'undefined' || !folderId) {
      folderId = null;
    } else {
      folderId = String(folderId);
    }

    const videoData = { ...req.body };
    const isLiveStream = videoData.contentType === 'live_stream' || videoData.type === 'live';

    const video = {
      ...videoData,
      ...(isLiveStream ? {
        title: videoData.title,
        platform: videoData.platform,
        meetingLink: videoData.meetingLink || videoData.link || videoData.url,
        startTime: videoData.startTime || videoData.publishOn || videoData.startDateTime,
        startDateTime: videoData.startDateTime || videoData.startTime || videoData.publishOn,
        publishOn: videoData.publishOn || videoData.startTime || videoData.startDateTime,
        isFree: videoData.isFree,
        isPaid: videoData.isPaid !== undefined ? videoData.isPaid : !videoData.isFree,
        thumbnail: videoData.thumbnail || videoData.image,
        contentType: 'live_stream', // Legacy compatibility
        type: videoData.type || 'live',
        status: videoData.status || 'upcoming',
        url: videoData.meetingLink || videoData.url || videoData.link
      } : {}),
      courseId: String(courseId),
      folderId: folderId,
      provider: videoData.provider || 'youtube',
      streamUrl: videoData.streamUrl,
      youtubeUrl: videoData.youtubeUrl,
      createdAt: new Date().toISOString()
    };
    if (isLiveStream) {
      // Preserve end times and other streaming control fields
      if (videoData.endTime) video.endTime = videoData.endTime;
      if (videoData.endDateTime) video.endDateTime = videoData.endDateTime;
      if (videoData.joinBeforeMinutes) video.joinBeforeMinutes = videoData.joinBeforeMinutes;
      if (videoData.visibility) video.visibility = videoData.visibility;
    }
    delete video.instructor;

    if (isLiveStream) {
      // Use central sync helper for live streams
      const syncResult = await syncLiveStream(null, video, 'create');
      res.status(201).json({ _id: syncResult._id, ...video });
    } else {
      const result = await db.collection('videos').insertOne(video);
      res.status(201).json({ _id: result.insertedId, ...video });
    }
  } catch (error) {
    console.error('Video save error:', error);
    res.status(500).json({ error: 'Failed to add video' });
  }
});


app.put('/api/courses/:id/videos/:videoId', async (req, res) => {
  try {
    const course = await findCourse(req.params.id);
    const videoId = req.params.videoId;

    const query = {
      $or: [
        { id: videoId },
        { _id: ObjectId.isValid(videoId) ? new ObjectId(videoId) : null }
      ].filter(v => v.id || v._id)
    };

    if (course) {
      query.courseId = { $in: [String(course.id || ''), String(course._id || ''), req.params.id] };
    }

    const { _id, ...updateData } = req.body;
    const isLiveStream = updateData.contentType === 'live_stream' || updateData.type === 'live';

    const finalUpdate = { ...updateData };

    if (isLiveStream) {
      Object.assign(finalUpdate, {
        title: updateData.title || finalUpdate.title,
        platform: updateData.platform || finalUpdate.platform,
        meetingLink: updateData.meetingLink || updateData.link || updateData.url || finalUpdate.meetingLink,
        startTime: updateData.startTime || updateData.publishOn || updateData.startDateTime || finalUpdate.startTime,
        startDateTime: updateData.startDateTime || updateData.startTime || updateData.publishOn || finalUpdate.startDateTime,
        publishOn: updateData.publishOn || updateData.startTime || updateData.startDateTime || finalUpdate.publishOn,
        isFree: updateData.isFree !== undefined ? updateData.isFree : finalUpdate.isFree,
        isPaid: updateData.isPaid !== undefined ? updateData.isPaid : (updateData.isFree !== undefined ? !updateData.isFree : finalUpdate.isPaid),
        thumbnail: updateData.thumbnail || updateData.image || finalUpdate.thumbnail,
        contentType: 'live_stream', // Legacy compatibility
        type: updateData.type || 'live',
        status: updateData.status || finalUpdate.status || 'upcoming',
        url: updateData.meetingLink || updateData.url || updateData.link || finalUpdate.url
      });

      // Preserve end times and other streaming control fields
      if (updateData.endTime) finalUpdate.endTime = updateData.endTime;
      if (updateData.endDateTime) finalUpdate.endDateTime = updateData.endDateTime;
      if (updateData.joinBeforeMinutes) finalUpdate.joinBeforeMinutes = updateData.joinBeforeMinutes;
      if (updateData.visibility) finalUpdate.visibility = updateData.visibility;
    }
    delete finalUpdate.instructor;

    // Sanitize folderId if present in update
    if (finalUpdate.folderId !== undefined) {
      if (finalUpdate.folderId === 'null' || finalUpdate.folderId === 'undefined' || !finalUpdate.folderId) {
        finalUpdate.folderId = null;
      } else {
        finalUpdate.folderId = String(finalUpdate.folderId);
      }
    }

    // Ensure provider fields are preserved in update
    if (updateData.provider) finalUpdate.provider = updateData.provider;
    if (updateData.streamUrl !== undefined) finalUpdate.streamUrl = updateData.streamUrl;
    if (updateData.youtubeUrl !== undefined) finalUpdate.youtubeUrl = updateData.youtubeUrl;

    if (isLiveStream) {
      // Use central sync helper for live streams
      await syncLiveStream(videoId, finalUpdate, 'update');
      res.json({ success: true, message: 'Live stream updated and synced' });
    } else {
      const result = await db.collection('videos').updateOne(
        query,
        { $set: { ...finalUpdate, updatedAt: new Date().toISOString() } }
      );
      if (result.matchedCount === 0) return res.status(404).json({ error: 'Video not found' });
      res.json({ success: true, message: 'Video updated' });
    }
  } catch (error) {
    console.error('Video update error:', error);
    res.status(500).json({ error: 'Failed to update video' });
  }
});


app.post('/api/live-stream/start/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const update = {
      status: 'live',
      streamStatus: 'live',
      isLive: true,
      startedAt: new Date().toISOString()
    };

    const query = {
      $or: [
        { id: id },
        { _id: ObjectId.isValid(id) ? new ObjectId(id) : null }
      ].filter(v => v.id || v._id)
    };

    // Use central sync helper
    await syncLiveStream(id, update, 'update');
    res.json({ success: true, message: 'Live stream started successfully' });
  } catch (error) {
    console.error('Start live stream error:', error);
    res.status(500).json({ error: 'Failed to start live stream' });
  }
});


app.post('/api/live-stream/end/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const update = {
      status: 'ended',
      streamStatus: 'ended',
      isLive: false,
      endedAt: new Date().toISOString(),
      endTime: new Date().toISOString() // Compatibility with legacy getCalculatedLiveStatus if any remains
    };

    const query = {
      $or: [
        { id: id },
        { _id: ObjectId.isValid(id) ? new ObjectId(id) : null }
      ].filter(v => v.id || v._id)
    };

    // Use central sync helper
    await syncLiveStream(id, update, 'update');
    res.json({ success: true, message: 'Live stream ended successfully' });
  } catch (error) {
    console.error('End live stream error:', error);
    res.status(500).json({ error: 'Failed to end live stream' });
  }
});
app.delete('/api/courses/:id/videos/:videoId', async (req, res) => {
  try {
    const course = await findCourse(req.params.id);
    const videoId = req.params.videoId;

    const query = {
      $or: [
        { id: videoId },
        { _id: ObjectId.isValid(videoId) ? new ObjectId(videoId) : null }
      ].filter(v => v.id || v._id)
    };

    if (course) {
      query.courseId = { $in: [course.id, course._id.toString(), req.params.id] };
    }

    // Check if this is a live stream by looking it up first (Zero Breaking: safe delete)
    const video = await db.collection('videos').findOne(query);
    const isLiveStream = video && (video.contentType === 'live_stream' || video.type === 'live' || video.platform);

    if (isLiveStream) {
      await syncLiveStream(videoId, null, 'delete');
      res.json({ success: true, message: 'Live stream deleted across all collections' });
    } else {
      const result = await db.collection('videos').deleteOne(query);
      if (result.deletedCount === 0) return res.status(404).json({ error: 'Video not found' });
      res.json({ success: true, message: 'Video deleted' });
    }
  } catch (error) {
    console.error('Delete video error:', error);
    res.status(500).json({ error: 'Failed to delete video' });
  }
});



// Generic routes for Videos


// Generic routes for Notes (consistency with CourseContentManager bulk actions)
app.put('/api/notes/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const query = {
      $or: [
        { id: id },
        { _id: ObjectId.isValid(id) ? new ObjectId(id) : null }
      ].filter(v => v.id || v._id)
    };
    const { _id, ...updateData } = req.body;
    let result = await db.collection('pdfs').updateOne(query, { $set: updateData });
    if (result.matchedCount === 0) {
      result = await db.collection('notes').updateOne(query, { $set: updateData });
    }
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed' });
  }
});

app.delete('/api/notes/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const query = {
      $or: [
        { id: id },
        { _id: ObjectId.isValid(id) ? new ObjectId(id) : null }
      ].filter(v => v.id || v._id)
    };
    let result = await db.collection('pdfs').deleteOne(query);
    if (result.deletedCount === 0) {
      result = await db.collection('notes').deleteOne(query);
    }
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed' });
  }
});

// Generic routes for PDFs
app.get('/api/pdfs', async (req, res) => {
  try {
    const { courseId, isFree } = req.query;
    const query = {};
    if (courseId) query.courseId = courseId;
    if (isFree === 'true') query.isFree = true;
    
    const pdfs = await db.collection('pdfs').find(query).sort({ sortBy: 1 }).toArray();
    res.json(pdfs);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch PDFs' });
  }
});

app.put('/api/pdfs/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const query = {
      $or: [
        { id: id },
        { _id: ObjectId.isValid(id) ? new ObjectId(id) : null }
      ].filter(v => v.id || v._id)
    };
    const { _id, ...updateData } = req.body;
    await db.collection('pdfs').updateOne(query, { $set: updateData });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed' });
  }
});

app.delete('/api/pdfs/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const query = {
      $or: [
        { id: id },
        { _id: ObjectId.isValid(id) ? new ObjectId(id) : null }
      ].filter(v => v.id || v._id)
    };
    const result = await db.collection('pdfs').deleteOne(query);
    if (result.deletedCount === 0) return res.status(404).json({ error: 'PDF not found' });
    res.json({ success: true, message: 'PDF deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete PDF' });
  }
});

// Tests management logic moved to test.controller.js



// Removed Demo Content routes

// Routes for Course Notes (uses pdfs collection - consistent with admin uploads)
app.get('/api/courses/:id/notes', async (req, res) => {
  try {
    const course = await findCourse(req.params.id);
    if (!course) return res.json([]);

    const idVariants = await getRelatedCourseIds(course, req.params.id);
    const primaryId = req.params.id;
    const query = {
      courseId: { $in: idVariants },
      status: { $nin: ['inactive', 'deleted'] }
    };

    // Check both pdfs and notes collections for backward compatibility
    // Sort by sortBy first (new), then order (legacy), then creation date
    const pdfs = await db.collection('pdfs').find(query).sort({ sortBy: 1, order: 1, createdAt: -1 }).toArray();
    const notes = await db.collection('notes').find(query).sort({ sortBy: 1, order: 1, createdAt: -1 }).toArray();
    
    // Merge all raw notes
    const allRawNotes = [...pdfs, ...notes];

    // Aggressive Deduplication Strategy
    const uniqueNotes = [];
    const seenTitles = new Set();
    const seenUrls = new Set();
    const seenIds = new Set();

    const normalizeUrl = (url) => {
      if (!url) return '';
      return url.trim().toLowerCase().replace(/\/$/, '');
    };

    // First pass: Add notes from the current specific batch
    allRawNotes.forEach(n => {
      if (normalizeId(n.courseId) === normalizeId(primaryId)) {
        const title = (n.title || '').trim().toLowerCase();
        const url = normalizeUrl(n.fileUrl || n.url);
        const id = n.id || n._id?.toString();

        if (title) seenTitles.add(title);
        if (url) seenUrls.add(url);
        if (id) seenIds.add(id);

        uniqueNotes.push(n);
      }
    });

    // Second pass: Add notes from other related batches ONLY if they are unique
    allRawNotes.forEach(n => {
      if (normalizeId(n.courseId) !== normalizeId(primaryId)) {
        const title = (n.title || '').trim().toLowerCase();
        const url = normalizeUrl(n.fileUrl || n.url);
        const id = n.id || n._id?.toString();

        const isDuplicate =
          (id && seenIds.has(id)) ||
          (title && seenTitles.has(title)) ||
          (url && seenUrls.has(url));

        if (!isDuplicate) {
          if (title) seenTitles.add(title);
          if (url) seenUrls.add(url);
          if (id) seenIds.add(id);
          uniqueNotes.push(n);
        }
      }
    });

    res.json(uniqueNotes);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch notes' });
  }
});

app.post('/api/courses/:id/notes', async (req, res) => {
  try {
    const course = await findCourse(req.params.id);
    const courseId = course ? (course.id || course._id.toString()) : req.params.id;

    const note = {
      ...req.body,
      courseId,
      createdAt: new Date().toISOString()
    };
    const result = await db.collection('pdfs').insertOne(note);
    res.status(201).json({ _id: result.insertedId, ...note });
  } catch (error) {
    res.status(500).json({ error: 'Failed to add note' });
  }
});

app.put('/api/courses/:id/notes/:noteId', async (req, res) => {
  try {
    const course = await findCourse(req.params.id);
    const noteId = req.params.noteId;

    const query = {
      $or: [
        { id: noteId },
        { _id: ObjectId.isValid(noteId) ? new ObjectId(noteId) : null }
      ].filter(v => v.id || v._id)
    };

    if (course) {
      query.courseId = { $in: [course.id, course._id.toString(), req.params.id] };
    }

    const { _id, ...updateData } = req.body;
    // Try pdfs collection first, then notes
    let result = await db.collection('pdfs').updateOne(
      query,
      { $set: { ...updateData, updatedAt: new Date().toISOString() } }
    );
    if (result.matchedCount === 0) {
      result = await db.collection('notes').updateOne(
        query,
        { $set: { ...updateData, updatedAt: new Date().toISOString() } }
      );
    }
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Note not found' });
    res.json({ success: true, message: 'Note updated' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update note' });
  }
});

app.delete('/api/courses/:id/notes/:noteId', async (req, res) => {
  try {
    const course = await findCourse(req.params.id);
    const noteId = req.params.noteId;

    const query = {
      $or: [
        { id: noteId },
        { _id: ObjectId.isValid(noteId) ? new ObjectId(noteId) : null }
      ].filter(v => v.id || v._id)
    };

    if (course) {
      query.courseId = { $in: [course.id, course._id.toString(), req.params.id] };
    }

    // Try pdfs collection first, then notes
    let result = await db.collection('pdfs').deleteOne(query);
    if (result.deletedCount === 0) {
      result = await db.collection('notes').deleteOne(query);
    }
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Note not found' });
    res.json({ success: true, message: 'Note deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete note' });
  }
});


// Routes for Course Tests
app.get('/api/courses/:id/tests', async (req, res) => {
  try {
    const course = await findCourse(req.params.id);
    if (!course) return res.json([]);

    const idVariants = await getRelatedCourseIds(course, req.params.id);

    // Initial query to find tests directly associated with this course
    let query = {
      $or: [
        { courseId: { $in: idVariants } },
        { testSeriesId: { $in: idVariants } }
      ],
      isSeries: { $ne: true }, // Filter out Test Series containers
      $and: [{ $or: [{ status: 'active' }, { status: { $exists: false } }] }]
    };

    // Include tests from explicitly attached test series
    if (course.content && Array.isArray(course.content.testSeries) && course.content.testSeries.length > 0) {
      const attachedSeries = await db.collection('tests').find({
        $or: [
          { name: { $in: course.content.testSeries } },
          { title: { $in: course.content.testSeries } },
          { seriesName: { $in: course.content.testSeries } }
        ],
        isSeries: true
      }).toArray();

      const attachedSeriesIds = attachedSeries.map(s => String(s.id || s._id || ''));
      if (attachedSeriesIds.length > 0) {
        query.$or.push({ testSeriesId: { $in: attachedSeriesIds } });
      }
    }

    const tests = await db.collection('tests').find(query).toArray();
    console.log(`GET /api/courses/${req.params.id}/tests - Found ${tests.length} tests (filtered for course and attached series)`);
    res.json(tests);
  } catch (error) {
    console.error('Error fetching course tests:', error);
    res.status(500).json({ error: 'Failed to fetch course tests' });
  }
});


// calculateStreamStatus moved to server/services/liveStream.service.js
// syncLiveStream moved to server/services/liveStream.service.js


app.get('/api/courses/:id/live-classes', optionalAuth, async (req, res) => {
  try {
    const courseId = req.params.id;
    const course = await findCourse(courseId);
    const idVariants = await getRelatedCourseIds(course, courseId);
    
    // Limits: 90 days ago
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

    const [c1, c2, c3] = await Promise.all([
      db.collection('liveVideos').find(query).toArray(),
      db.collection('liveClasses').find(query).toArray(),
      db.collection('videos').find({ ...query, contentType: { $in: ['youtube_zoom', 'live_stream'] } }).toArray()
    ]);

    // Check enrollment for private streams if student is logged in
    const adminId = req.headers['x-admin-id'];
    let isEnrolled = !!adminId;

    if (!isEnrolled && req.user && req.user.studentId) {
      const enrollment = await db.collection('enrollments').findOne({
        studentId: req.user.studentId,
        courseId: { $in: idVariants }
      });
      isEnrolled = !!enrollment;
    }

    // Deduplication Map (Step 8)
    const dedupeMap = new Map();
    const processItem = (item) => {
       const streamId = (item.id || item.streamId || item._id)?.toString();
       if (!streamId) return;

       // If duplicate, source-of-truth wins
       if (dedupeMap.has(streamId) && !item.platform) return;

       item.status = calculateStreamStatus(item);

       // Standardization of metadata (Step 7)
       if (!item.meetingLink) {
         item.meetingLink = item.url || item.videoUrl || item.link;
       }
       if (!item.pdf1 && item.pdf1Url) item.pdf1 = item.pdf1Url;
       if (!item.pdf2 && item.pdf2Url) item.pdf2 = item.pdf2Url;
       if (!item.studyMaterial && item.studyMaterialUrl) item.studyMaterial = item.studyMaterialUrl;

       dedupeMap.set(streamId, item);
    };

    // Prioritize c1 (liveVideos)
    [...c3, ...c2, ...c1].forEach(processItem);

    const merged = Array.from(dedupeMap.values())
      .filter(item => {
        // Visibility Filter: 
        if (item.visibility === 'private' && !isEnrolled) return false;
        return true;
      })
      .sort((a, b) => new Date(a.date || a.publishOn || a.createdAt || 0) - new Date(b.date || b.publishOn || b.createdAt || 0));

    res.json(merged);
  } catch (error) {
    console.error('Error fetching course live classes:', error);
    res.status(500).json({ error: 'Failed to fetch live classes' });
  }
});


// Routes for Course Posts
app.get('/api/courses/:id/posts', async (req, res) => {
  try {
    const course = await findCourse(req.params.id);
    if (!course) return res.json([]);
    const query = {
      courseId: { $in: [String(course.id || ''), String(course._id || ''), req.params.id].filter(Boolean) }
    };
    const posts = await db.collection('posts').find(query).sort({ createdAt: -1 }).toArray();
    res.json(posts);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch posts' });
  }
});

app.post('/api/courses/:id/posts', async (req, res) => {
  try {
    const course = await findCourse(req.params.id);
    if (!course) return res.status(404).json({ error: 'Course not found' });
    const courseId = course.id || course._id.toString();
    const post = {
      ...req.body,
      courseId,
      createdAt: new Date().toISOString(),
      likes: 0,
      comments: []
    };
    const result = await db.collection('posts').insertOne(post);
    res.status(201).json({ _id: result.insertedId, ...post });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create post' });
  }
});

app.delete('/api/courses/:id/posts/:postId', async (req, res) => {
  try {
    const postId = req.params.postId;
    const filter = ObjectId.isValid(postId) ? { _id: new ObjectId(postId) } : { id: postId };
    const result = await db.collection('posts').deleteOne(filter);
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Post not found' });
    res.json({ success: true, message: 'Post deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete post' });
  }
});

// Single Course & Package handlers moved to ./routes/course.routes.js


// Routes for Students/Users
app.get('/api/users/:id', async (req, res) => {
  try {
    const user = await db.collection('users').findOne({ id: req.params.id });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json(user);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch user' });
  }
});

app.post('/api/users', async (req, res) => {
  try {
    const result = await db.collection('users').insertOne(req.body);
    res.status(201).json({ _id: result.insertedId, ...req.body });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create user' });
  }
});

// Routes for Students
app.get('/api/students', async (req, res) => {
  try {
    const students = await Student.find({}, {
      academic: 0,
      documents: 0,
      fees: 0,
      notes: 0
    }).sort({ _id: -1 }).lean();
    
    // Map to include hasPassword and strip password
    const safeStudents = students.map(s => {
      const { password, ...safeS } = s;
      return { ...safeS, hasPassword: !!password };
    });

    console.log('GET /api/students - Optimized Payload - Found', students.length, 'students');
    res.json(safeStudents);
  } catch (error) {
    console.error('Error fetching students:', error);
    res.status(500).json({ error: 'Failed to fetch students', details: error.message });
  }
});

app.get('/api/students/:id', async (req, res) => {
  try {
    let query = { id: req.params.id };
    if (mongoose.Types.ObjectId.isValid(req.params.id)) {
      query = { $or: [{ id: req.params.id }, { _id: req.params.id }] };
    }
    const student = await Student.findOne(query).lean();
    if (!student) {
      return res.status(404).json({ error: 'Student not found' });
    }
    const { password, ...safeStudent } = student;
    res.json({ ...safeStudent, hasPassword: !!password });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch student' });
  }
});

app.get('/api/students/:id/live-classes', async (req, res) => {
  try {
    let studentId = req.params.id;
    let studentQuery = { id: studentId };
    if (mongoose.Types.ObjectId.isValid(studentId)) {
      studentQuery = { $or: [{ id: studentId }, { _id: studentId }] };
    }
    const student = await Student.findOne(studentQuery).lean();
    if (!student) return res.status(404).json({ error: 'Student not found' });

    // Step 4: Fetch strictly from enrollment records
    // This is the source of truth for what a student has "purchased"
    const enrollmentRecords = await db.collection('enrollments').find({
      $or: [
        { studentId: studentId },
        { studentId: student._id?.toString() }
      ]
    }).project({ courseId: 1, batchId: 1 }).toArray();

    if (enrollmentRecords.length === 0 && (!student.enrolledCourses || student.enrolledCourses.length === 0)) {
       return res.json([]); // No purchases -> No live classes
    }

    const enrolledCourseIds = new Set([
      ...(student.enrolledCourses || []),
      ...enrollmentRecords.map(e => e.courseId)
    ].filter(Boolean));

    const studentBatchIds = new Set(enrollmentRecords.map(e => e.batchId).filter(Boolean).map(String));

    // Get all variants (ID, _id, etc) for all enrolled courses to ensure matching
    let allIdVariants = [];
    for (const enrolledId of enrolledCourseIds) {
      const variants = await getCourseIdVariants(enrolledId);
      allIdVariants = [...allIdVariants, ...variants];
    }
    allIdVariants = [...new Set(allIdVariants)];

    const query = { 
      courseId: { $in: allIdVariants }
    };

    // Step 4: Fetch from 3 collections (liveVideos is source of truth)
    const [c1, c2, c3] = await Promise.all([
      db.collection('liveVideos').find(query).toArray(),
      db.collection('liveClasses').find(query).toArray(),
      db.collection('videos').find({ ...query, contentType: { $in: ['youtube_zoom', 'live_stream'] } }).toArray()
    ]);

    // Step 8: Deduplication & Strict Batch Filtering
    const dedupeMap = new Map();

    const processItem = (item) => {
      const streamId = (item.id || item.streamId || item._id)?.toString();
      if (!streamId) return;

      // STRICT BATCH FILTERING:
      // If a stream has a batchId assigned, only students in that batch see it.
      // If it doesn't have a batchId, it's course-wide.
      if (item.batchId && !studentBatchIds.has(String(item.batchId))) {
        return;
      }

      // Step 6: Dynamic Status
      item.status = calculateStreamStatus(item);

      // Step 7: Consolidate Attachments visibility
      if (!item.pdf1 && item.pdf1Url) item.pdf1 = item.pdf1Url;
      if (!item.pdf2 && item.pdf2Url) item.pdf2 = item.pdf2Url;
      if (!item.studyMaterial && item.studyMaterialUrl) item.studyMaterial = item.studyMaterialUrl;

      // Deduplicate: liveVideos (c1) wins because it's processed last
      dedupeMap.set(streamId, item);
    };

    // c3 (videos) -> c2 (liveClasses) -> c1 (liveVideos) 
    [...c3, ...c2, ...c1].forEach(processItem); 

    const finalStreams = Array.from(dedupeMap.values())
      .sort((a, b) => {
        const timeA = new Date(a.scheduledTime || a.startTime || a.publishOn || a.date || 0).getTime();
        const timeB = new Date(b.scheduledTime || b.startTime || b.publishOn || b.date || 0).getTime();
        return timeA - timeB;
      });

    res.json(finalStreams);
  } catch (error) {
    console.error('Error fetching student live classes:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});


app.post('/api/students', async (req, res) => {
  try {
    console.log('POST /api/students - Received admission data:', req.body);
    const { email, phone } = req.body;

    // Duplicate check
    const existingStudent = await Student.findOne({
      $or: [
        { phone },
        ...(email ? [{ email }] : [])
      ]
    });

    if (existingStudent) {
      const field = existingStudent.phone === phone ? 'phone' : 'email';
      return res.status(400).json({ error: `Student with this ${field} already exists.` });
    }

    // Generate unique student ID
    const studentId = "STU-" + Date.now() + Math.floor(Math.random() * 1000);

    // Hash password if provided
    let hashedPassword = null;
    if (req.body.password) {
      const salt = await bcrypt.genSalt(10);
      hashedPassword = await bcrypt.hash(req.body.password, salt);
    }

    // Structure data for new schema
    const studentData = {
      id: studentId,
      userId: (req.body.userId || "").trim() || studentId, // Use provide userId or fallback to auto ID
      password: hashedPassword,
      name: (req.body.name || "").trim(),
      email: (req.body.email && req.body.email.trim()) ? req.body.email.trim() : null, // Handle empty string as null for sparse unique index
      phone: (req.body.phone || "").trim(),
      dob: req.body.dob,
      city: req.body.city,
      state: req.body.state,
      course: req.body.course,
      highQualification: req.body.highQualification,
      status: req.body.status || 'active',
      registrationType: req.body.registrationType || 'regular',
      registrationDate: req.body.registrationDate || new Date().toISOString().split('T')[0],
      district: req.body.district,
      gender: req.body.gender,
      whatsAppNumber: req.body.whatsAppNumber,
      alternateNumber: req.body.alternateNumber,
      alternateWhatsAppNumber: req.body.alternateWhatsAppNumber || req.body.alternateNumber,
      class: req.body.class,
      notes: req.body.notes,
      paymentStatus: req.body.paymentStatus || 'pending',

      admission: {
        fatherName: (req.body.fatherName || "").trim(),
        motherName: (req.body.motherName || "").trim(),
        gender: req.body.gender,
        alternatePhone: (req.body.alternateNumber || req.body.alternatePhone || "").trim(),
        fullAddress: req.body.fullAddress || req.body.address,
        batchTiming: req.body.batchTiming,
        admissionDate: req.body.admissionDate || new Date()
      },
      fees: {
        totalFees: Number(req.body.totalFees || 0),
        paidAmount: Number(req.body.paidAmount || 0),
        remainingAmount: Number(req.body.totalFees || 0) - Number(req.body.paidAmount || 0)
      },
      academic: {
        previousClass: req.body.previousClass,
        schoolName: req.body.schoolName,
        marksPercentage: req.body.marksPercentage,
        passingYear: req.body.passingYear
      },
      documents: {
        aadharCard: req.body.aadharCard,
        marksheet: req.body.marksheet,
        photo: req.body.photo,
        profilePhoto: req.body.profilePhoto
      }
    };

    const student = new Student(studentData);
    await student.save();

    console.log('Student created successfully with ID:', studentId);

    const studentObj = student.toObject ? student.toObject() : student;
    const { password, ...safeStudent } = studentObj;

    res.status(201).json({
      ...safeStudent,
      hasPassword: !!password
    });
  } catch (error) {
    console.error('Error creating student (FULL ERROR):', error);
    res.status(500).json({
      error: error.code === 11000 ? 'Duplicate key error: A student with this phone or email already exists.' : 'Failed to create student',
      details: error.message
    });
  }
});

app.put('/api/students/:id', async (req, res) => {
  try {
    console.log('PUT /api/students/:id - Updating student:', req.params.id, req.body);
    const { _id, ...body } = req.body;

    const updateData = {
      name: body.name ? body.name.trim() : body.name,
      email: (body.email && body.email.trim()) ? body.email.toLowerCase().trim() : null, // Handle empty string as null
      phone: body.phone ? body.phone.trim() : body.phone,
      userId: body.userId ? body.userId.trim() : body.userId,
      highQualification: body.highQualification,
      dob: body.dob,
      city: body.city,
      state: body.state,
      course: body.course,
      status: body.status,
      registrationType: body.registrationType,
      registrationDate: body.registrationDate,
      district: body.district,
      gender: body.gender,
      whatsAppNumber: body.whatsAppNumber,
      alternateNumber: body.alternateNumber,
      alternateWhatsAppNumber: body.alternateWhatsAppNumber || body.alternateNumber,
      class: body.class,
      notes: body.notes,
      paymentStatus: body.paymentStatus,
      admission: {
        fatherName: body.fatherName ? body.fatherName.trim() : body.fatherName,
        motherName: body.motherName ? body.motherName.trim() : body.motherName,
        gender: body.gender,
        alternatePhone: (body.alternateNumber || body.alternatePhone || "").trim(),
        fullAddress: body.fullAddress || body.address,
        batchTiming: body.batchTiming,
        admissionDate: body.admissionDate
      },
      fees: {
        totalFees: Number(body.totalFees || 0),
        paidAmount: Number(body.paidAmount || 0),
        remainingAmount: Number(body.totalFees || 0) - Number(body.paidAmount || 0)
      },
      academic: {
        previousClass: body.previousClass,
        schoolName: body.schoolName,
        marksPercentage: body.marksPercentage,
        passingYear: body.passingYear
      },
      documents: {
        aadharCard: body.aadharCard,
        marksheet: body.marksheet,
        photo: body.photo,
        profilePhoto: body.profilePhoto
      }
    };

    if (updateData.email) {
      const existing = await Student.findOne({
        email: updateData.email,
        id: { $ne: req.params.id }
      });
      if (existing) {
        return res.status(400).json({ error: 'This email address is already registered to another student.' });
      }
    }

    if (body.password) {
      const salt = await bcrypt.genSalt(10);
      updateData.password = await bcrypt.hash(body.password, salt);
    }

    const student = await Student.findOneAndUpdate(
      { id: req.params.id },
      { $set: updateData },
      { new: true, runValidators: true }
    );

    if (!student) {
      console.warn('Student not found:', req.params.id);
      return res.status(404).json({ error: 'Student not found' });
    }

    console.log('Student updated successfully:', req.params.id);

    const studentObj = student.toObject ? student.toObject() : student;
    const { password, ...safeStudent } = studentObj;

    res.json({
      ...safeStudent,
      hasPassword: !!password
    });
  } catch (error) {
    console.error('Error updating student (FULL ERROR):', error);
    res.status(500).json({
      error: error.code === 11000 ? 'Duplicate key error: A student with this phone or email already exists.' : 'Failed to update student',
      details: error.message
    });
  }
});

app.delete('/api/students/:id', async (req, res) => {
  try {
    console.log('DELETE /api/students/:id - Deleting student:', req.params.id);
    const result = await db.collection('students').deleteOne({ id: req.params.id });
    if (result.deletedCount === 0) {
      console.warn('Student not found for deletion:', req.params.id);
      return res.status(404).json({ error: 'Student not found' });
    }
    console.log('Student deleted successfully:', req.params.id);
    res.json({ success: true, message: 'Student deleted' });
  } catch (error) {
    console.error('Error deleting student:', error);
    res.status(500).json({ error: 'Failed to delete student', details: error.message });
  }
});

// DELETE ALL students
app.delete('/api/students', async (req, res) => {
  try {
    const result = await db.collection('students').deleteMany({});
    res.json({ success: true, message: `Deleted ${result.deletedCount} students` });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete all students' });
  }
});

// Bulk create students (JSON body)
app.post('/api/students/bulk', async (req, res) => {
  try {
    const { students } = req.body;
    if (!Array.isArray(students) || students.length === 0) return res.status(400).json({ error: 'No students provided' });
    const result = await db.collection('students').insertMany(students);
    res.status(201).json({ success: true, inserted: result.insertedCount });
  } catch (error) {
    res.status(500).json({ error: 'Failed to bulk create students' });
  }
});

// Update all students (bulk update)
app.put('/api/students/update-all', async (req, res) => {
  try {
    const { updates } = req.body;
    if (!Array.isArray(updates)) return res.status(400).json({ error: 'Updates must be an array' });
    for (const update of updates) {
      const { id, _id, ...data } = update;
      await db.collection('students').updateOne({ id }, { $set: data });
    }
    res.json({ success: true, message: `Updated ${updates.length} students` });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update all students' });
  }
});

// Bulk upload students from Excel/CSV file
app.post('/api/students/bulk-excel', excelUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const jsonData = XLSX.utils.sheet_to_json(worksheet, { defval: '' });
    if (jsonData.length === 0) return res.status(400).json({ error: 'No data found in file' });

    const students = jsonData.map((row, idx) => ({
      id: row.id || row.ID || `ST-${String(Date.now() + idx).slice(-6)}`,
      name: row.name || row.Name || row['Full Name'] || row['Student Name'] || '',
      email: row.email || row.Email || '',
      phone: String(row.phone || row.Phone || row.Mobile || row.mobile || ''),
      dob: row.dob || row.DOB || row['Date of Birth'] || '',
      course: row.course || row.Course || '',
      city: row.city || row.City || '',
      registrationDate: row.registrationDate || row['Registration Date'] || new Date().toISOString().split('T')[0],
      registrationType: row.registrationType || row['Registration Type'] || 'regular',
      status: (row.status || row.Status || 'active').toString().toLowerCase(),
      paymentStatus: (row.paymentStatus || row['Payment Status'] || 'pending').toString().toLowerCase(),
      notes: row.notes || row.Notes || ''
    })).filter(s => s.name || s.email || s.phone);

    if (students.length === 0) return res.status(400).json({ error: 'No valid student data found' });
    const result = await db.collection('students').insertMany(students);
    res.json({ success: true, inserted: result.insertedCount, students });
  } catch (error) {
    console.error('Excel upload error:', error);
    res.status(500).json({ error: 'Failed to process Excel file: ' + error.message });
  }
});

// Routes for Orders/Payments
app.post('/api/orders', async (req, res) => {
  try {
    const order = {
      ...req.body,
      createdAt: new Date(),
      status: 'pending'
    };
    const result = await db.collection('orders').insertOne(order);
    res.status(201).json({ _id: result.insertedId, ...order });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create order' });
  }
});

app.get('/api/orders/:userId', async (req, res) => {
  try {
    const orders = await db.collection('orders').find({ userId: req.params.userId }).toArray();
    res.json(orders);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch orders' });
  }
});

// Routes for Buyers
app.get('/api/buyers', async (req, res) => {
  try {
    const buyers = await db.collection('buyers').find({}).toArray();
    res.json(buyers);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch buyers' });
  }
});

app.post('/api/buyers', async (req, res) => {
  try {
    const result = await db.collection('buyers').insertOne(req.body);
    res.status(201).json({ _id: result.insertedId, ...req.body });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create buyer' });
  }
});

app.put('/api/buyers/:id', async (req, res) => {
  try {
    const idParam = req.params.id;
    const { _id, id: rawId, ...updateData } = req.body;

    console.log(`[Buyer Update Attempt] URL ID: ${idParam}`);

    // EXTREMELY AGGRESSIVE FILTER: Try every possible way to find this record
    const filterConditions = [
      { _id: idParam },
      { id: idParam }
    ];

    if (mongoose.Types.ObjectId.isValid(idParam)) {
      filterConditions.push({ _id: new mongoose.Types.ObjectId(idParam) });
    }

    // FALLBACK: If we have the name and amount, search by those too
    if (updateData.studentName && updateData.amount) {
      filterConditions.push({
        studentName: updateData.studentName,
        amount: updateData.amount
      });
    }

    const filter = { $or: filterConditions };

    // 1. Find the document first to confirm we have it
    const targetDoc = await db.collection('buyers').findOne(filter);

    if (!targetDoc) {
      console.log(`[Buyer Update FAILED] No doc matched any filter for ID: ${idParam}`);
      return res.status(404).json({
        error: 'Buyer not found',
        details: `We searched for ID ${idParam} and student name ${updateData.studentName} but no record was found.`
      });
    }

    // 2. Perform the update using its specific _id
    const result = await db.collection('buyers').updateOne(
      { _id: targetDoc._id },
      { $set: { ...updateData, updatedAt: new Date().toISOString() } }
    );

    // 3. Return updated doc
    const updated = await db.collection('buyers').findOne({ _id: targetDoc._id });
    console.log(`[Buyer Update SUCCESS] Document updated: ${targetDoc._id}`);
    res.json(updated);
  } catch (error) {
    console.error('[Buyer Update Error]', error);
    res.status(500).json({ error: 'Failed to update: ' + error.message });
  }
});

app.delete('/api/buyers/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const filter = {
      $or: [
        { _id: id },
        { id: id }
      ]
    };

    if (mongoose.Types.ObjectId.isValid(id)) {
      filter.$or.push({ _id: new mongoose.Types.ObjectId(id) });
    }

    const result = await db.collection('buyers').deleteOne(filter);
    if (result.deletedCount === 0) {
      console.log(`Delete failed - Buyer not found for ID: ${id}`);
      return res.status(404).json({ error: 'Buyer not found' });
    }
    res.json({ success: true, message: 'Buyer deleted' });
  } catch (error) {
    console.error('Delete buyer error:', error);
    res.status(500).json({ error: 'Failed to delete buyer' });
  }
});

// DELETE ALL buyers
app.delete('/api/buyers', async (req, res) => {
  try {
    const result = await db.collection('buyers').deleteMany({});
    res.json({ success: true, message: `Deleted ${result.deletedCount} buyers` });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete all buyers' });
  }
});

// Bulk create buyers
app.post('/api/buyers/bulk', async (req, res) => {
  try {
    const { buyers } = req.body;
    if (!Array.isArray(buyers) || buyers.length === 0) return res.status(400).json({ error: 'No buyers provided' });
    const result = await db.collection('buyers').insertMany(buyers);
    res.status(201).json({ success: true, inserted: result.insertedCount });
  } catch (error) {
    res.status(500).json({ error: 'Failed to bulk create buyers' });
  }
});

// Update-all buyers
app.put('/api/buyers/update-all', async (req, res) => {
  try {
    const updates = (req.body && req.body.updates) ? req.body.updates : (Array.isArray(req.body) ? req.body : []);
    for (const update of updates) {
      const { id, _id, ...data } = update;
      if (id) await db.collection('buyers').updateOne({ id }, { $set: data });
    }
    res.json({ success: true, message: `Updated ${updates.length} buyers` });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update all buyers' });
  }
});

// Routes for Tokens
app.get('/api/tokens', async (req, res) => {
  try {
    const tokens = await db.collection('tokens').find({}).toArray();
    res.json(tokens);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch tokens' });
  }
});

app.post('/api/tokens', async (req, res) => {
  try {
    const result = await db.collection('tokens').insertOne(req.body);
    res.status(201).json({ _id: result.insertedId, ...req.body });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create token' });
  }
});

app.put('/api/tokens/:id', async (req, res) => {
  try {
    const { _id, ...updateData } = req.body;
    const result = await db.collection('tokens').updateOne(
      { id: req.params.id },
      { $set: updateData }
    );
    if (result.matchedCount === 0) {
      return res.status(404).json({ error: 'Token not found' });
    }
    res.json({ success: true, message: 'Token updated' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update token' });
  }
});

app.delete('/api/tokens/:id', async (req, res) => {
  try {
    const result = await db.collection('tokens').deleteOne({ id: req.params.id });
    if (result.deletedCount === 0) {
      return res.status(404).json({ error: 'Token not found' });
    }
    res.json({ success: true, message: 'Token deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete token' });
  }
});

// DELETE ALL tokens
app.delete('/api/tokens', async (req, res) => {
  try {
    const result = await db.collection('tokens').deleteMany({});
    res.json({ success: true, message: `Deleted ${result.deletedCount} tokens` });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete all tokens' });
  }
});

// Bulk create tokens
app.post('/api/tokens/bulk', async (req, res) => {
  try {
    const { tokens } = req.body;
    if (!Array.isArray(tokens) || tokens.length === 0) return res.status(400).json({ error: 'No tokens provided' });
    const result = await db.collection('tokens').insertMany(tokens);
    res.status(201).json({ success: true, inserted: result.insertedCount });
  } catch (error) {
    res.status(500).json({ error: 'Failed to bulk create tokens' });
  }
});

// Update-all tokens
app.put('/api/tokens/update-all', async (req, res) => {
  try {
    const updates = (req.body && req.body.updates) ? req.body.updates : (Array.isArray(req.body) ? req.body : []);
    for (const update of updates) {
      const { id, _id, ...data } = update;
      if (id) await db.collection('tokens').updateOne({ id }, { $set: data });
    }
    res.json({ success: true, message: `Updated ${updates.length} tokens` });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update all tokens' });
  }
});

// Routes for Coupons
// Coupon routes moved to ./routes/coupon.routes.js

// Admin Authentication Routes moved to ./routes/auth.routes.js

app.get('/api/admin/verify', async (req, res) => {
  try {
    const adminId = req.headers['x-admin-id'];

    if (!adminId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const admin = await db.collection('admins').findOne({ adminId });

    if (!admin) {
      return res.status(401).json({ error: 'Admin not found' });
    }

    res.json({
      success: true,
      adminId: admin.adminId,
      name: admin.name
    });
  } catch (error) {
    res.status(500).json({ error: 'Verification failed' });
  }
});

// Duplicated mount removed

// Get Dashboard Stats for Admin
app.get('/api/admin/dashboard-stats', async (req, res) => {
  try {
    const { type = 'Daily', date, from, to } = req.query;
    const now = new Date();

    let start, end;
    if (type === 'Custom' && from && to) {
      start = new Date(from);
      end = new Date(to);
    } else if (type === 'Weekly') {
      start = new Date(now);
      start.setDate(now.getDate() - 42); // 6 weeks
      end = now;
    } else if (type === 'Monthly') {
      start = new Date(now.getFullYear(), now.getMonth() - 5, 1);
      end = now;
    } else {
      const baseDate = date ? new Date(date) : now;
      start = new Date(baseDate);
      start.setDate(baseDate.getDate() - 14);
      end = baseDate;
    }

    const totalStudents = await db.collection('students').countDocuments();
    const totalCourses = await db.collection('courses').countDocuments();

    const duration = end.getTime() - start.getTime();
    const prevStart = new Date(start.getTime() - duration);
    const prevEnd = new Date(start.getTime());

    const purchases = await db.collection('purchases').find({
      status: 'completed',
      createdAt: { $gte: prevStart, $lte: end }
    }).toArray();

    const students = await db.collection('students').find({
      createdAt: { $gte: prevStart, $lte: end }
    }).toArray();

    let currentRevenue = 0, currentSales = 0;
    let prevRevenue = 0, prevSales = 0;

    purchases.forEach(p => {
      const d = new Date(p.createdAt);
      const amount = Number(p.amount) || 0;
      if (d >= start && d <= end) {
        currentRevenue += amount;
        currentSales += 1;
      } else if (d >= prevStart && d < start) {
        prevRevenue += amount;
        prevSales += 1;
      }
    });

    const dailyStats = {};
    if (type === 'Weekly') {
      let curr = new Date(start);
      while (curr <= end) {
        const key = `W_${curr.getTime()}`;
        dailyStats[key] = { name: `Week ${Math.ceil(curr.getDate() / 7)}`, sales: 0, revenue: 0, signups: 0, _s: curr.getTime(), _e: curr.getTime() + 7 * 24 * 60 * 60 * 1000 };
        curr.setDate(curr.getDate() + 7);
      }
    } else if (type === 'Monthly') {
      for (let i = 0; i < 6; i++) {
        const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
        const key = d.toISOString().substring(0, 7);
        dailyStats[key] = { name: d.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }), sales: 0, revenue: 0, signups: 0 };
      }
    } else {
      let curr = new Date(start);
      while (curr <= end) {
        const key = curr.toISOString().split('T')[0];
        dailyStats[key] = { name: curr.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }), sales: 0, revenue: 0, signups: 0 };
        curr.setDate(curr.getDate() + 1);
        if (Object.keys(dailyStats).length > 62) break;
      }
    }

    purchases.forEach(p => {
      const d = new Date(p.createdAt);
      if (d < start) return;
      let key;
      if (type === 'Weekly') key = Object.keys(dailyStats).find(k => d.getTime() >= dailyStats[k]._s && d.getTime() < dailyStats[k]._e);
      else if (type === 'Monthly') key = d.toISOString().substring(0, 7);
      else key = d.toISOString().split('T')[0];

      if (dailyStats[key]) {
        dailyStats[key].sales += 1;
        dailyStats[key].revenue += (Number(p.amount) || 0);
      }
    });

    students.forEach(s => {
      const d = new Date(s.createdAt);
      if (d < start) return;
      let key;
      if (type === 'Weekly') key = Object.keys(dailyStats).find(k => d.getTime() >= dailyStats[k]._s && d.getTime() < dailyStats[k]._e);
      else if (type === 'Monthly') key = d.toISOString().substring(0, 7);
      else key = d.toISOString().split('T')[0];
      if (dailyStats[key]) dailyStats[key].signups += 1;
    });

    const chartData = Object.keys(dailyStats).sort().map(k => ({
      ...dailyStats[k],
      vol: dailyStats[k].sales
    }));

    res.json({
      totalStudents, totalCourses,
      totalRevenue: currentRevenue,
      salesVolume: currentSales,
      prevRevenue, prevSales,
      rank: Math.max(1, 1271 - Math.floor(totalStudents / 5)),
      chartData
    });
  } catch (error) {
    console.error('Stats Error:', error);
    res.status(500).json({ error: 'Failed' });
  }
});

// Routes for Store/Products

app.get('/api/store', async (req, res) => {
  try {
    const products = await db.collection('store').find({}).toArray();
    res.json(products);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch store products' });
  }
});

// Routes for E-Books
app.get('/api/ebooks', async (req, res) => {
  try {
    const filter = {};
    if (req.query.subject) filter.subject = req.query.subject;
    const ebooks = await db.collection('ebooks').find(filter).sort({ createdAt: -1 }).toArray();
    res.json(ebooks);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch ebooks' });
  }
});

app.post('/api/ebooks', async (req, res) => {
  try {
    const ebook = { ...req.body, createdAt: new Date().toISOString() };
    const result = await db.collection('ebooks').insertOne(ebook);
    res.status(201).json({ _id: result.insertedId, ...ebook });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create ebook' });
  }
});

app.put('/api/ebooks/:id', async (req, res) => {
  try {
    const { _id, ...updateData } = req.body;
    const result = await db.collection('ebooks').updateOne(
      { id: req.params.id },
      { $set: { ...updateData, updatedAt: new Date().toISOString() } }
    );
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Ebook not found' });
    res.json({ success: true, message: 'Ebook updated' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update ebook' });
  }
});

app.delete('/api/ebooks/:id', async (req, res) => {
  try {
    const result = await db.collection('ebooks').deleteOne({ id: req.params.id });
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Ebook not found' });
    res.json({ success: true, message: 'Ebook deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete ebook' });
  }
});

app.post('/api/store', async (req, res) => {
  try {
    const result = await db.collection('store').insertOne(req.body);
    res.status(201).json({ _id: result.insertedId, ...req.body });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create product' });
  }
});

app.put('/api/store/:id', async (req, res) => {
  try {
    const { _id, ...updateData } = req.body;
    const result = await db.collection('store').updateOne(
      { id: req.params.id },
      { $set: updateData }
    );
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Product not found' });
    res.json({ success: true, message: 'Product updated' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update product' });
  }
});

app.delete('/api/store/:id', async (req, res) => {
  try {
    const result = await db.collection('store').deleteOne({ id: req.params.id });
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Product not found' });
    res.json({ success: true, message: 'Product deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete product' });
  }
});

// DELETE ALL store products
app.delete('/api/store', async (req, res) => {
  try {
    const result = await db.collection('store').deleteMany({});
    res.json({ success: true, message: `Deleted ${result.deletedCount} products` });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete all products' });
  }
});

// Bulk create store products
app.post('/api/store/bulk', async (req, res) => {
  try {
    const { products } = req.body;
    if (!Array.isArray(products) || products.length === 0) return res.status(400).json({ error: 'No products provided' });
    const result = await db.collection('store').insertMany(products);
    res.status(201).json({ success: true, inserted: result.insertedCount });
  } catch (error) {
    res.status(500).json({ error: 'Failed to bulk create products' });
  }
});

// Update-all store products
app.put('/api/store/update-all', async (req, res) => {
  try {
    const updates = (req.body && req.body.updates) ? req.body.updates : (Array.isArray(req.body) ? req.body : []);
    for (const update of updates) {
      const { id, _id, ...data } = update;
      if (id) await db.collection('store').updateOne({ id }, { $set: data });
    }
    res.json({ success: true, message: `Updated ${updates.length} products` });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update all products' });
  }
});

// Routes for Institute Settings
app.get('/api/institute', async (req, res) => {
  try {
    const settings = await db.collection('institute').findOne({});
    res.json(settings || { name: '', email: '', phone: '', address: '', logo: '' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch institute settings' });
  }
});

app.put('/api/institute', async (req, res) => {
  try {
    const { _id, ...updateData } = req.body;
    const result = await db.collection('institute').updateOne(
      {},
      { $set: updateData },
      { upsert: true }
    );
    res.json({ success: true, message: 'Institute settings updated' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update institute settings' });
  }
});


// Routes for Tests






app.patch('/api/tests/:id/publish', async (req, res) => {
  const id = req.params.id;
  const logToFile = (msg) => {
    // console.log(`[DEBUG][Publish] ${msg}`); // Synchronous file append removed - performance-limiting operation
    console.log(`[Publish] ${msg}`);
  };

  logToFile(`Starting publish for ID: ${id}`);
  try {
    const now = new Date();
    const formatted = now.toLocaleString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    });

    // Check by string, number id, or ObjectId
    const orConditions = [{ id: id }];
    if (!isNaN(id)) orConditions.push({ id: Number(id) });
    if (global.ObjectId && ObjectId.isValid(id)) {
      orConditions.push({ _id: new ObjectId(id) });
    }
    orConditions.push({ _id: id });

    logToFile(`Query conditions: ${JSON.stringify(orConditions)}`);

    const result = await db.collection('tests').updateOne(
      { $or: orConditions },
      { $set: { published: formatted, status: 'active', updatedAt: now.toISOString() } },
      { upsert: true }
    );

    logToFile(`Result: matched=${result.matchedCount}, upserted=${result.upsertedCount}, modified=${result.modifiedCount}`);

    res.json({ success: true, published: formatted });
  } catch (error) {
    logToFile(`ERROR: ${error.message}`);
    res.status(500).json({ error: 'Failed to publish test: ' + error.message });
  }
});

// Submit test answers
app.post('/api/tests/:testId/submit', validateTestId, validateSubmitPayload, async (req, res) => {
  try {
    const { studentId, answers, timeTaken } = req.body;
    const tid = req.params.testId;
    const orConditions = [
      { id: tid },
      { id: !isNaN(tid) ? Number(tid) : null },
      { _id: tid }
    ].filter(v => v.id !== null && v.id !== undefined || v._id !== null && v._id !== undefined);
    if (ObjectId.isValid(tid)) orConditions.push({ _id: new ObjectId(tid) });

    let test = await db.collection('tests').findOne({ $or: orConditions });
    if (!test) {
      const questionCount = await db.collection('questions').countDocuments({
        $or: [{ testId: tid }, { testId: !isNaN(tid) ? Number(tid) : tid }]
      });
      if (questionCount > 0) {
        test = { id: tid, temp: true };
      } else {
        return res.status(404).json({ error: 'Test not found' });
      }
    }

    const questionFilter = { $or: [{ testId: tid }, { testId: test.id || test._id.toString() }] };
    if (!isNaN(tid)) questionFilter.$or.push({ testId: Number(tid) });
    const separateQuestions = await db.collection('questions').find(questionFilter).toArray();
    const questions = separateQuestions.length > 0 ? separateQuestions : (test.questions || []);
    const evaluation = evaluateTest({ questions, answers, test });

    let studentName = '';
    try {
      const studentDoc = await db.collection('students').findOne({ id: studentId });
      studentName = studentDoc?.name || '';
    } catch (e) { }

    let courseName = test.courseName || test.course || '';
    if (!courseName && test.courseId) {
      try {
        const courseDoc = await findCourse(test.courseId);
        courseName = courseDoc?.name || courseDoc?.title || '';
      } catch (e) { }
    }

    const resultData = {
      id: `result_${Date.now()}`,
      testId: req.params.testId,
      testName: test.name || test.title || '',
      courseId: test.courseId || '',
      courseName,
      studentId,
      studentName,
      answers,
      ...evaluation,
      timeTaken,
      submittedAt: new Date()
    };

    await db.collection('testResults').insertOne(resultData);

    // Fire-and-forget: log after DB write, never block
    logSubmission({
      studentId,
      testId: req.params.testId,
      obtainedMarks: resultData.obtainedMarks,
      totalMarks: resultData.totalMarks,
      percentage: resultData.percentage,
      timeTaken
    });

    res.status(201).json(resultData);
  } catch (error) {
    logError({ action: 'SUBMIT', error, context: { testId: req.params.testId } });
    res.status(500).json({ error: 'Failed to submit test' });
  }
});

// Get tests by course








// POST /api/tests/:id/reevaluate → moved to result.controller.js (Phase 16)



// Bulk upload questions for a test from Excel (CSV/XLSX)
app.get('/api/tests/:id/export', async (req, res) => {
  try {
    const id = req.params.id;
    const { solution } = req.query;
    const orConditions = [
      { id: id },
      { id: !isNaN(id) ? Number(id) : null },
      { _id: id }
    ].filter(v => v.id !== null && v.id !== undefined || v._id !== null && v._id !== undefined);
    if (mongoose.Types.ObjectId.isValid(id)) orConditions.push({ _id: new mongoose.Types.ObjectId(id) });

    const test = await db.collection('tests').findOne({ $or: orConditions });
    if (!test) return res.status(404).json({ error: 'Test not found' });

    const testIdForQuestions = test.id || test._id.toString();
    const questionFilter = { $or: [{ testId: id }, { testId: testIdForQuestions }] };
    if (!isNaN(id)) questionFilter.$or.push({ testId: Number(id) });
    const questions = await db.collection('questions').find(questionFilter).toArray();

    // Since docx is already used in server.js, we'll generate a basic docx for now
    // The client's downloadFile helper handles the blob.
    const doc = new Document({
      sections: [{
        properties: {},
        children: [
          new Paragraph({
            text: test.name || test.title || 'Test',
            heading: HeadingLevel.HEADING_1,
            alignment: AlignmentType.CENTER,
          }),
          ...questions.flatMap((q, i) => [
            new Paragraph({
              children: [
                new TextRun({ text: `Q${i + 1}. ${q.question}`, bold: true }),
              ],
              spacing: { before: 200 },
            }),
            new Paragraph({ text: `A) ${q.optionA}` }),
            new Paragraph({ text: `B) ${q.optionB}` }),
            new Paragraph({ text: `C) ${q.optionC}` }),
            new Paragraph({ text: `D) ${q.optionD}` }),
            ...(solution === 'true' ? [
              new Paragraph({
                children: [
                  new TextRun({ text: `Correct Answer: ${q.correctAnswer}`, color: '008000', bold: true }),
                ],
              }),
              new Paragraph({ text: `Explanation: ${q.explanation || 'None'}` }),
            ] : []),
          ]),
        ],
      }],
    });

    const buffer = await Packer.toBuffer(doc);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename=${(test.name || 'test').replace(/\s+/g, '_')}.docx`);
    res.send(buffer);
  } catch (error) {
    console.error('Export error:', error);
    res.status(500).json({ error: 'Failed to export test' });
  }
});


// Routes for Test Series
// Test Series logic moved to testseries.controller.js



// Routes for Live Videos/Streams




// Redundant specific course video routes removed to ensure consistent behavior with the primary implementation above (line 1054+)




// Routes for Live Videos/Streams
app.get('/api/live-videos', async (req, res) => {
  try {
    const liveVideos = await db.collection('liveVideos').find({}).toArray();
    const courseLiveStreams = await db.collection('videos').find({
      contentType: { $in: ['live_stream', 'youtube_zoom'] }
    }).toArray();

    const allSessions = [...liveVideos, ...courseLiveStreams];
    const now = new Date();

    const calculated = allSessions.map(item => {
      const startTimeStr = item.publishOn || item.date || item.createdAt;
      const startTime = startTimeStr ? new Date(startTimeStr) : new Date();
      const targetEnd = item.endTime || item.endDateTime;
      const endTime = targetEnd ? new Date(targetEnd) : new Date(startTime.getTime() + 60 * 60 * 1000);
      const joinBeforeMin = parseInt(item.joinBeforeMinutes || 10);
      const joinTime = new Date(startTime.getTime() - joinBeforeMin * 60 * 1000);

      // Dynamic Status Calculation - REDUCED to respect stored status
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
    res.status(500).json({ error: 'Failed to fetch live videos' });
  }
});

app.post('/api/live-videos', async (req, res) => {
  try {
    const result = await syncLiveStream(null, req.body, 'create');
    res.status(201).json({ success: true, ...result });
  } catch (error) {
    console.error('Create live video error:', error);
    res.status(500).json({ error: 'Failed to create live video' });
  }
});


app.put('/api/live-videos/:id', async (req, res) => {
  try {
    const { _id, ...updateData } = req.body;
    await syncLiveStream(req.params.id, updateData, 'update');
    res.json({ success: true, message: 'Live video updated and synced' });
  } catch (error) {
    console.error('Update live video error:', error);
    res.status(500).json({ error: 'Failed to update live video' });
  }
});


app.delete('/api/live-videos/:id', async (req, res) => {
  try {
    await syncLiveStream(req.params.id, null, 'delete');
    res.json({ success: true, message: 'Live video deleted across all collections' });
  } catch (error) {
    console.error('Delete live video error:', error);
    res.status(500).json({ error: 'Failed to delete live video' });
  }
});



// Routes for PDFs/Notes

// Get notes/PDFs by course
app.get('/api/courses/:courseId/notes', async (req, res) => {
  try {
    const notes = await db.collection('pdfs').find({ courseId: req.params.courseId }).sort({ order: 1 }).toArray();
    res.json(notes);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch course notes' });
  }
});

// Add note to course
app.post('/api/courses/:courseId/notes', async (req, res) => {
  try {
    const noteData = { ...req.body, courseId: req.params.courseId };
    const result = await db.collection('pdfs').insertOne(noteData);
    res.status(201).json({ _id: result.insertedId, ...noteData });
  } catch (error) {
    console.error('[SERVER_ERROR] POST /api/courses/:courseId/notes:', error);
    res.status(500).json({ error: 'Failed to add note to course', details: error.message });
  }
});

// Update note in course
app.put('/api/courses/:courseId/notes/:noteId', async (req, res) => {
  try {
    const noteId = req.params.noteId;
    const { _id, ...updateData } = req.body;

    const query = {
      $or: [
        { id: noteId },
        { _id: ObjectId.isValid(noteId) ? new ObjectId(noteId) : null }
      ].filter(v => v.id || v._id),
      courseId: req.params.courseId
    };

    const result = await db.collection('pdfs').updateOne(query, { $set: updateData });
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Note not found' });
    res.json({ success: true, message: 'Note updated' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update note' });
  }
});

// Delete note from course
app.delete('/api/courses/:courseId/notes/:noteId', async (req, res) => {
  try {
    const result = await db.collection('pdfs').deleteOne({ id: req.params.noteId, courseId: req.params.courseId });
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Note not found' });
    res.json({ success: true, message: 'Note deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete note' });
  }
});

// Get tests by course

// Add test to course
// Course-linked test management moved to test.controller.js

app.post('/api/pdfs', async (req, res) => {
  try {
    const result = await db.collection('pdfs').insertOne(req.body);
    res.status(201).json({ _id: result.insertedId, ...req.body });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create PDF' });
  }
});

    // Redundant route removed for consolidation with line 1622

// DELETE ALL pdfs
app.delete('/api/pdfs', async (req, res) => {
  try {
    const result = await db.collection('pdfs').deleteMany({});
    res.json({ success: true, message: `Deleted ${result.deletedCount} PDFs` });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete all PDFs' });
  }
});

// Bulk create PDFs
app.post('/api/pdfs/bulk', async (req, res) => {
  try {
    const { pdfs } = req.body;
    if (!Array.isArray(pdfs) || pdfs.length === 0) return res.status(400).json({ error: 'No PDFs provided' });
    const result = await db.collection('pdfs').insertMany(pdfs);
    res.status(201).json({ success: true, inserted: result.insertedCount });
  } catch (error) {
    res.status(500).json({ error: 'Failed to bulk create PDFs' });
  }
});

// Update-all PDFs
app.put('/api/pdfs/update-all', async (req, res) => {
  try {
    const updates = Array.isArray(req.body) ? req.body : Object.values(req.body);
    for (const update of updates) {
      const { id, _id, ...data } = update;
      if (id) await db.collection('pdfs').updateOne({ id }, { $set: data });
    }
    res.json({ success: true, message: 'PDFs updated' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update all PDFs' });
  }
});

// Routes for Packages/Batches
app.get('/api/packages', async (req, res) => {
  try {
    const packages = await db.collection('packages').aggregate([
      {
        $addFields: {
          sortOrder: {
            $cond: {
              if: { $or: [{ $eq: ['$settings.sortingOrder', 0] }, { $not: ['$settings.sortingOrder'] }] },
              then: 1000,
              else: '$settings.sortingOrder'
            }
          }
        }
      },
      {
        $project: {
          description: 0,
          content: 0,
          features: 0
        }
      },
      { $sort: { sortOrder: 1, createdAt: -1 } }
    ]).toArray();
    res.json(packages);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch packages' });
  }
});

app.post('/api/packages', async (req, res) => {
  try {
    const result = await db.collection('packages').insertOne(req.body);
    const newPackage = { _id: result.insertedId, ...req.body };

    // Sync Demo Video
    if (newPackage.demoVideo) {
      await syncDemoVideoWithFreeContent(newPackage, result.insertedId.toString());
    }

    res.status(201).json(newPackage);
  } catch (error) {
    res.status(500).json({ error: 'Failed to create package' });
  }
});

app.put('/api/packages/:id', async (req, res) => {
  try {
    console.log(`PUT /api/packages/${req.params.id} - Body size: ${JSON.stringify(req.body).length} bytes`);
    const { _id, ...updateData } = req.body;
    const id = req.params.id;
    console.log(`Aggressive PUT/packages lookup for identifier: ${id}`);

    let record = await db.collection('packages').findOne({ $or: [{ id: id }, { _id: id }] });
    if (!record && mongoose.Types.ObjectId.isValid(id)) {
      record = await db.collection('packages').findOne({ _id: new mongoose.Types.ObjectId(id) });
    }

    let targetCollection = 'packages';
    if (!record) {
      record = await db.collection('courses').findOne({ $or: [{ id: id }, { _id: id }] });
      if (!record && mongoose.Types.ObjectId.isValid(id)) {
        record = await db.collection('courses').findOne({ _id: new mongoose.Types.ObjectId(id) });
      }
      if (record) targetCollection = 'courses';
    }

    if (!record) {
      console.warn(`[UPDATE FAILED] Package/Course not found in DB for id: ${id}`);
      return res.status(404).json({ error: 'Package/Course not found in DB' });
    }

    console.log(`[TARGET MATCH] Collection: ${targetCollection}, DB _id: ${record._id}`);

    const finalUpdate = { ...updateData, updatedAt: new Date().toISOString() };
    if (updateData.settings && record.settings) {
      finalUpdate.settings = { ...record.settings, ...updateData.settings };
    }
    if (updateData.content && record.content) {
      finalUpdate.content = { ...record.content, ...updateData.content };
    }

    await db.collection(targetCollection).updateOne(
      { _id: record._id },
      { $set: finalUpdate }
    );

    // Sync Demo Video
    if (finalUpdate.demoVideo !== undefined) {
      const fullRecord = { ...record, ...finalUpdate };
      await syncDemoVideoWithFreeContent(fullRecord, record._id.toString());
    }

    res.json({ success: true, message: 'Updated successfully', collection: targetCollection });
  } catch (error) {
    console.error(`Failed to update package ${req.params.id}:`, error);
    res.status(500).json({ error: 'Failed to update package', details: error.message });
  }
});

app.delete('/api/packages/:id', async (req, res) => {
  try {
    let filter = {
      $or: [
        { id: req.params.id },
        { _id: ObjectId.isValid(req.params.id) ? new ObjectId(req.params.id) : null }
      ].filter(f => f.id || f._id)
    };
    let result = await db.collection('packages').deleteOne(filter);
    if (result.deletedCount === 0) {
      result = await db.collection('courses').deleteOne(filter);
    }
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Package not found' });
    res.json({ success: true, message: 'Package/Course deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete package' });
  }
});

// Routes for Messages


// Routes for Blog


// Routes for Settings


// Splash Screen Settings
app.get('/api/splash-screen', async (req, res) => {
  try {
    const splash = await db.collection('settings').findOne({ type: 'splash_screen' });
    const defaultSplash = {
      type: 'splash_screen',
      imageUrl: process.env.DEFAULT_SPLASH_URL || '/attach-assist/ChatGPT_Image_Feb_8,_2026,_05_51_58_PM_1770553325908.png',
      isActive: true,
      duration: 3000
    };
    res.json(splash || defaultSplash);
  } catch (error) {
    console.error('Error fetching splash screen:', error);
    const defaultSplash = {
      type: 'splash_screen',
      imageUrl: process.env.DEFAULT_SPLASH_URL || '/attach-assist/ChatGPT_Image_Feb_8,_2026,_05_51_58_PM_1770553325908.png',
      isActive: true,
      duration: 3000
    };
    res.json(defaultSplash);
  }
});

app.put('/api/splash-screen', async (req, res) => {
  try {
    const { _id, ...updateData } = req.body;
    updateData.type = 'splash_screen';
    const result = await db.collection('settings').updateOne(
      { type: 'splash_screen' },
      { $set: updateData },
      { upsert: true }
    );
    res.json({ success: true, message: 'Splash screen settings updated' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update splash screen settings' });
  }
});

// Routes for Banners

// Routes for Quick Links








// Subjects and Topics routes moved to server/routes/academic.routes.js

app.get('/api/subcourses', async (req, res) => {
  try {
    const subcourses = await db.collection('subcourses').find({}).toArray();
    res.json(subcourses);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch subcourses' });
  }
});

app.post('/api/subcourses', async (req, res) => {
  try {
    const result = await db.collection('subcourses').insertOne(req.body);
    res.status(201).json({ _id: result.insertedId, ...req.body });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create subcourse' });
  }
});

app.put('/api/subcourses/:id', async (req, res) => {
  try {
    const { _id, ...updateData } = req.body;
    const result = await db.collection('subcourses').updateOne({ id: req.params.id }, { $set: updateData });
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Subcourse not found' });
    res.json({ success: true, message: 'Subcourse updated' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update subcourse' });
  }
});

app.delete('/api/subcourses/:id', async (req, res) => {
  try {
    const result = await db.collection('subcourses').deleteOne({ id: req.params.id });
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Subcourse not found' });
    res.json({ success: true, message: 'Subcourse deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete subcourse' });
  }
});











// Referral Routes




// Dashboard Stats API


// Student Authentication Routes
// OTP Storage (in-memory with expiry)


// Send OTP via Karix SMS for login
const otpLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 3, // limit to 3 requests per min
  message: { error: 'Too many OTP requests from this IP, please try again after a minute' }
});

app.post('/api/otp/send', otpLimiter, async (req, res) => {
  try {
    const { phone } = req.body;
    if (!phone) {
      return res.status(400).json({ error: 'Phone number is required' });
    }

    const cleanPhone = phone.replace(/\D/g, '');
    if (cleanPhone.length < 10) {
      return res.status(400).json({ error: 'Invalid phone number' });
    }

    // Goal 2: OTP ONLY FOR REGISTRATION
    const student = await Student.findOne({ $or: [{ phone: cleanPhone }, { phone }] });
    if (student) {
      return res.status(400).json({ error: 'User already registered, please login' });
    }

    const lastSent = otpStore.get(cleanPhone);
    if (lastSent && Date.now() - lastSent.createdAt < 30000) {
      return res.status(429).json({ error: 'Please wait 30 seconds before requesting another OTP' });
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();

    const apiKey = process.env.KARIX_API_KEY;
    const senderId = process.env.KARIX_SENDER_ID;
    const entityId = process.env.DLT_ENTITY_ID;
    const templateId = process.env.DLT_TEMPLATE_ID;


    // If any required Karix/DLT config is missing, in production we must fail.
    // In development, use a safe fallback: log the OTP and return a dev response.
    // For now, always use development fallback as requested, bypassing Karix.
    // In production, we would normally check for configuration here.
    const forceDummy = true;
    if (forceDummy || !apiKey || !senderId || !entityId || !templateId) {
      if (isProduction && !forceDummy) {
        return res.status(500).json({ error: 'SMS service not configured' });
      }

      console.warn(`Using development OTP fallback for ${cleanPhone}: ${otp}`);

      otpStore.set(cleanPhone, {
        otp,
        createdAt: Date.now(),
        attempts: 0
      });

      setTimeout(() => {
        const stored = otpStore.get(cleanPhone);
        if (stored && stored.otp === otp) {
          otpStore.delete(cleanPhone);
        }
      }, 5 * 60 * 1000);

      return res.json({
        success: true,
        message: 'OTP generated (Dummy - SMS not sent)'
      });
    }

    const dest = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
    const messageText = `Your OTP for Aone Target is ${otp}. Valid for 5 minutes. Do not share with anyone.`;

    const smsUrl = `https://japi.instaalerts.zone/httpapi/QueryStringReceiver`;
    const params = new URLSearchParams({
      ver: '1.0',
      key: apiKey,
      dest: dest,
      send: senderId,
      text: messageText,
      dlt_entity_id: entityId,
      dlt_template_id: templateId
    });

    const smsResponse = await fetch(`${smsUrl}?${params.toString()}`);
    const smsResult = await smsResponse.text();
    console.log('Karix SMS response:', smsResult);

    if (!smsResponse.ok || (smsResult && smsResult.toLowerCase().includes('error'))) {
      console.error('Karix SMS failed:', smsResult);
      return res.status(500).json({ error: 'Failed to send SMS. Please try again.' });
    }

    otpStore.set(cleanPhone, {
      otp,
      createdAt: Date.now(),
      attempts: 0
    });

    setTimeout(() => {
      const stored = otpStore.get(cleanPhone);
      if (stored && stored.otp === otp) {
        otpStore.delete(cleanPhone);
      }
    }, 5 * 60 * 1000);

    res.json({ success: true, message: 'OTP sent successfully' });
  } catch (error) {
    console.error('OTP send error:', error);
    res.status(500).json({ error: 'Failed to send OTP' });
  }
});

// Verify OTP and create a login session (OTP-only login) — JWT + Single Device
app.post('/api/otp/verify', authLimiter, async (req, res) => {
  try {
    const { phone, otp } = req.body;
    if (!phone || !otp) {
      return res.status(400).json({ error: 'Phone and OTP are required' });
    }

    const cleanPhone = phone.replace(/\D/g, '');
    const stored = otpStore.get(cleanPhone);

    if (!stored) {
      return res.status(400).json({ error: 'OTP expired or not sent. Please request a new OTP.' });
    }

    if (stored.attempts >= 5) {
      otpStore.delete(cleanPhone);
      return res.status(400).json({ error: 'Too many attempts. Please request a new OTP.' });
    }

    stored.attempts++;

    if (stored.attempts >= 3) {
      // Send security alert for multiple failed OTP attempts
      try {
        const student = await db.collection('students').findOne({ $or: [{ phone: cleanPhone }, { phone }] });
        if (student && student.email) {
          const { subject, html } = templates.securityAlert(student.name || 'Student', new Date().toLocaleString(), 'OTP Verification');
          sendEmail({ to: student.email, subject, html }).catch(e => console.error('Security alert email error:', e));
        }
      } catch (e) {
        console.error('Error sending security alert:', e);
      }
    }

    if (Date.now() - stored.createdAt > 5 * 60 * 1000) {
      otpStore.delete(cleanPhone);
      return res.status(400).json({ error: 'OTP expired. Please request a new OTP.' });
    }

    if (String(stored.otp) !== String(otp)) {
      return res.status(400).json({ error: 'Invalid OTP. Please try again.' });
    }

    otpStore.delete(cleanPhone);

    const student = await Student.findOne({ $or: [{ phone: cleanPhone }, { phone }] });

    if (!student) {
      return res.status(404).json({ error: 'Account not found. Please register first.' });
    }

    const crypto = await import('crypto');
    const incomingDeviceId = req.body.deviceId;
    
    if (!incomingDeviceId) {
      return res.status(400).json({ error: 'Device ID is required for secure login' });
    }

    // STRICT DEVICE LOCK LOGIC
    if (!student.deviceId) {
      student.deviceId = incomingDeviceId;
      student.deviceLocked = true;
      student.pendingDeviceId = null;
    } else {
      if (student.deviceLocked && student.deviceId !== incomingDeviceId) {
        student.pendingDeviceId = incomingDeviceId;
        await student.save();
        return res.status(403).json({ error: 'This account is locked to another device. Please contact admin.' });
      }
    }

    const sessionToken = crypto.randomBytes(32).toString('hex');
    
    // Check if user had a previous session for security alert
    const hadPreviousSession = student.activeDeviceId && student.activeDeviceId !== incomingDeviceId;

    student.sessionToken = sessionToken; // Legacy support
    student.activeDeviceId = incomingDeviceId; // Currently active connection
    student.lastLoginIP = req.realIP || req.ip || req.connection?.remoteAddress || '';
    student.failedAttempts = 0; // Reset failed attempts on success
    student.lastLoginAt = new Date();
    await student.save();

    // Fallback to standard token approach
    const secureSessionToken = sessionToken;

    console.log(`[LOGIN_SUCCESS] phone: ${student.phone}, deviceId: ${incomingDeviceId}`);

    const tokens = generateTokens(student.toObject());

    const { sessionToken: __, password: _pw, ...studentData } = student.toObject();

    res.cookie('sessionToken', sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 30 * 24 * 60 * 60 * 1000
    });

    res.cookie('refreshToken', tokens.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/auth/refresh',
      maxAge: 7 * 24 * 60 * 60 * 1000
    });

    // Send Login Success Email
    if (student.email) {
      const { subject, html } = templates.login(student.name, new Date().toLocaleString());
      sendEmail({ to: student.email, subject, html }).catch(e => console.error('Login email error:', e));
    }

    // Send Security Alert if a previous session was active (New Device/Browser login)
    if (hadPreviousSession && student.email) {
      const { subject, html } = templates.unauthorizedLogin(student.name, new Date().toLocaleString());
      sendEmail({ to: student.email, subject, html }).catch(e => console.error('Unauthorized login alert error:', e));
    }

    return res.json({
      success: true,
      verified: true,
      student: { ...studentData, sessionToken: secureSessionToken },
      accessToken: tokens.accessToken,
      deviceId: incomingDeviceId,
      sessionToken: secureSessionToken,
      previousSessionRevoked: hadPreviousSession
    });
  } catch (error) {
    console.error('OTP verify error:', error);
    res.status(500).json({ error: 'OTP verification failed' });
  }
});

// JWT Token Refresh
app.post('/api/auth/refresh', async (req, res) => {
  try {
    const refreshToken = req.cookies.refreshToken || req.body.refreshToken;
    if (!refreshToken) {
      return res.status(401).json({ error: 'Refresh token required' });
    }

    const decoded = verifyRefreshToken(refreshToken);

    const student = await Student.findOne({
      $or: [
        { id: decoded.studentId },
        ...(decoded.studentId && /^[a-f\d]{24}$/i.test(decoded.studentId) ? [{ _id: new ObjectId(decoded.studentId) }] : [])
      ]
    });

    if (!student) {
      return res.status(401).json({ error: 'User not found' });
    }

    const tokens = generateTokens(student.toObject());

    res.cookie('refreshToken', tokens.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/auth/refresh',
      maxAge: 7 * 24 * 60 * 60 * 1000
    });

    res.json({ accessToken: tokens.accessToken });
  } catch (error) {
    res.status(401).json({ error: 'Invalid refresh token' });
  }
});

// Heartbeat — validate session is still active + single device check
app.post('/api/heartbeat', async (req, res) => {
  try {
    const { deviceId: clientDeviceId, studentId } = req.body;

    let student = null;

    let token = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7);
    }
    if (!token && req.cookies?.accessToken) {
      token = req.cookies.accessToken;
    }

    if (token) {
      try {
        const decoded = verifyAccessToken(token);
        student = await db.collection('students').findOne({
          $or: [
            { id: decoded.studentId },
            ...(decoded.studentId && /^[a-f\d]{24}$/i.test(decoded.studentId) ? [{ _id: new ObjectId(decoded.studentId) }] : [])
          ]
        });
      } catch (e) { }
    }

    if (!student && req.cookies.sessionToken) {
      student = await db.collection('students').findOne({ sessionToken: req.cookies.sessionToken });
    }

    if (!student && studentId) {
      student = await db.collection('students').findOne({
        $or: [
          { id: studentId },
          ...(studentId && /^[a-f\d]{24}$/i.test(studentId) ? [{ _id: new ObjectId(studentId) }] : [])
        ]
      });
    }

    if (!student) {
      return res.json({ valid: false, reason: 'not_authenticated' });
    }

    if (clientDeviceId && student.activeDeviceId && clientDeviceId !== student.activeDeviceId) {
      return res.json({
        valid: false,
        reason: 'another_device',
        message: 'Your account is now active on another device. You have been logged out.'
      });
    }

    await db.collection('students').updateOne(
      { _id: student._id },
      { $set: { lastHeartbeat: new Date() } }
    );

    // Fetch the latest notification timestamp relevant to the student
    const enrolledCourses = student.enrolledCourses || [];

    const latestNotif = await db.collection('notifications').findOne(
      {
        $and: [
          {
            $or: [
              { targetStudentId: student.id },
              { targetStudentId: student._id.toString() },
              { targetStudentId: 'all' },
              { targetStudentId: { $exists: false } }
            ]
          },
          {
            $or: [
              { targetCourseId: { $in: enrolledCourses } },
              { targetCourseId: 'all' },
              { targetCourseId: null },
              { targetCourseId: { $exists: false } }
            ]
          }
        ]
      },
      { sort: { createdAt: -1 } }
    );

    const latestNotificationTime = latestNotif ? new Date(latestNotif.createdAt || latestNotif.updatedAt).getTime() : null;

    return res.json({ valid: true, latestNotificationTime });
  } catch (error) {
    return res.json({ valid: true });
  }
});

// Generate signed video URL
app.post('/api/video/sign-url', authMiddleware, async (req, res) => {
  try {
    const { videoPath, courseId } = req.body;
    if (!videoPath) {
      return res.status(400).json({ error: 'Video path required' });
    }

    let student = null;
    if (req.user) {
      student = await db.collection('students').findOne({
        $or: [
          { id: req.user.studentId },
          ...(req.user.studentId && /^[a-f\d]{24}$/i.test(req.user.studentId) ? [{ _id: new ObjectId(req.user.studentId) }] : [])
        ]
      });
    } else if (req._legacySession && req.cookies.sessionToken) {
      student = await db.collection('students').findOne({ sessionToken: req.cookies.sessionToken });
    }

    if (!student) {
      return res.status(401).json({ error: 'Not authenticated' });
    }

    if (courseId) {
      const enrolled = (student.enrolledCourses || []).map(c => String(c));
      if (!enrolled.includes(String(courseId))) {
        const video = await db.collection('videos').findOne({
          $or: [
            { url: { $regex: videoPath } },
            { videoUrl: { $regex: videoPath } }
          ]
        });
        if (!video || !video.isFree) {
          return res.status(403).json({ error: 'Not enrolled in this course' });
        }
      }
    }

    const filename = videoPath.split('/').pop();
    const { signature, expiry } = generateSignedUrl(filename, 3600);
    const signedUrl = `/api/secure-video/${filename}?sig=${signature}&exp=${expiry}`;

    res.json({ signedUrl, expiresAt: expiry });
  } catch (error) {
    console.error('Sign URL error:', error);
    res.status(500).json({ error: 'Failed to generate signed URL' });
  }
});

app.get('/api/me', async (req, res) => {
  try {
    let student = null;

    let token = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7);
    }
    if (!token && req.cookies?.accessToken) {
      token = req.cookies.accessToken;
    }

    if (token) {
      try {
        const decoded = verifyAccessToken(token);
        if (decoded && decoded.studentId) {
          student = await Student.findOne({
            $or: [
              { id: decoded.studentId },
              ...(typeof decoded.studentId === 'string' && /^[a-f\d]{24}$/i.test(decoded.studentId) ? [{ _id: new ObjectId(decoded.studentId) }] : [])
            ]
          });
        }
      } catch (e) {
        if (e.name === 'TokenExpiredError') {
          return res.status(401).json({ error: 'Token expired', code: 'TOKEN_EXPIRED' });
        }
        console.error('Access token verify error:', e.message);
      }
    }

    if (!student) {
      const sessionToken = req.cookies.sessionToken;
      if (!sessionToken) {
        return res.status(401).json({ error: 'Not authenticated' });
      }

      student = await Student.findOne({ sessionToken });
      if (!student) {
        res.clearCookie('sessionToken');
        return res.status(401).json({ error: 'Invalid session' });
      }
    }

    if (!student) {
      return res.status(401).json({ error: 'Student not found' });
    }

    const { sessionToken: __, password: _pw, ...studentData } = student.toObject();
    return res.json({ student: studentData });
  } catch (err) {
    console.error('API /me error:', err);
    return res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/logout', async (req, res) => {
  try {
    const sessionToken = req.cookies.sessionToken;
    if (sessionToken) {
      await Student.updateOne(
        { sessionToken },
        { $unset: { sessionToken: 1, activeDeviceId: 1 } }
      );
    }
    res.clearCookie('sessionToken');
    res.clearCookie('refreshToken', { path: '/api/auth/refresh' });
    res.json({ success: true });
  } catch (e) {
    res.clearCookie('sessionToken');
    res.json({ success: true });
  }
});

// Frontend student registration — JWT + Single Device
app.post('/api/students/register', publicLimiter, async (req, res) => {
  try {
    const { name, email, phone, username, class: studentClass, target, address, state, district, whatsAppNumber, alternateNumber, gender, dob, password } = req.body;

    if (!name || !phone) {
      return res.status(400).json({ error: 'Name and phone are required' });
    }

    const cleanPhone = phone.replace(/\D/g, '');

    // Goal 3: OTP Verification
    const stored = otpStore.get(cleanPhone);
    if (!stored || !stored.verified) {
      return res.status(400).json({ error: 'Please verify your phone number with OTP first' });
    }

    const cleanWA = whatsAppNumber ? whatsAppNumber.replace(/\D/g, '') : '';
    const cleanAlt = alternateNumber ? alternateNumber.replace(/\D/g, '') : '';
    const normalizedEmail = email ? email.toLowerCase().trim() : '';

    // Goal 3: Prevent duplicates (Email, Phone, Username)
    const existingStudent = await Student.findOne({
      $or: [
        { phone: cleanPhone },
        ...(normalizedEmail ? [{ email: normalizedEmail }] : []),
        ...(username ? [{ userId: username }, { username: username }] : [])
      ]
    });

    if (existingStudent) {
      if (normalizedEmail && existingStudent.email === normalizedEmail) {
        return res.status(400).json({ error: 'This email address is already registered.' });
      }
      if (username && (existingStudent.userId === username || existingStudent.username === username)) {
        return res.status(400).json({ error: 'This username is already taken.' });
      }
      return res.status(400).json({ error: 'Phone number already registered' });
    }

    // Cleanup OTP after successful verification and before creation
    otpStore.delete(cleanPhone);

    const studentId = username || 'STU-' + Date.now();
    const salt = password ? await bcrypt.genSalt(10) : null;
    const hashedPassword = (password && salt) ? await bcrypt.hash(password, salt) : undefined;

    const student = new Student({
      id: studentId,
      userId: studentId, // Map username to userId for backward compatibility
      username: username || studentId,
      name,
      email: normalizedEmail,
      phone: cleanPhone,
      password: hashedPassword,
      whatsAppNumber: cleanWA,
      alternateNumber: cleanAlt,
      class: studentClass || '11th',
      admission: {
        fullAddress: address || '',
        admissionDate: new Date()
      },
      state: state || '',
      district: district || '',
      gender: gender || '',
      dob: dob || '',
      enrolledCourses: [],
      status: 'active'
    });

    await student.save();

    // Send Registration Success Email
    if (student.email) {
      const { subject, html } = templates.registration(student.name);
      sendEmail({ to: student.email, subject, html }).catch(e => console.error('Registration email error:', e));
    }

    res.status(201).json({
      success: true,
      message: 'Registration successful',
      student
    });
  } catch (error) {
    console.error('Error registering student:', error);
    res.status(500).json({ error: 'Registration failed: ' + error.message });
  }
});

// --- PASSWORD RESET & MANAGEMENT ---

// Send OTP for password reset
app.post('/api/students/forgot-password/send-otp', otpLimiter, async (req, res) => {
  try {
    const { phone } = req.body;
    if (!phone) return res.status(400).json({ error: 'Phone number is required' });

    const cleanPhone = phone.replace(/\D/g, '');
    const student = await Student.findOne({ $or: [{ phone: cleanPhone }, { phone }] });
    
    if (!student) {
      return res.status(404).json({ error: 'No account found with this phone number' });
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    console.warn(`[RESET_OTP] Generated for ${cleanPhone}: ${otp}`);

    resetOtpStore.set(cleanPhone, {
      otp,
      createdAt: Date.now(),
      attempts: 0
    });

    // Auto-delete after 5 mins
    setTimeout(() => {
      const stored = resetOtpStore.get(cleanPhone);
      if (stored && stored.otp === otp) resetOtpStore.delete(cleanPhone);
    }, 5 * 60 * 1000);

    // In a real app, send actual SMS here. For now, returning OTP for development.
    res.json({ 
      success: true, 
      message: 'Reset OTP sent successfully'
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to send reset OTP' });
  }
});

// Verify reset OTP
app.post('/api/students/forgot-password/verify-otp', async (req, res) => {
  try {
    const { phone, otp } = req.body;
    const cleanPhone = phone.replace(/\D/g, '');
    const stored = resetOtpStore.get(cleanPhone);

    if (!stored || (Date.now() - stored.createdAt > 5 * 60 * 1000)) {
      return res.status(400).json({ error: 'OTP expired or not found' });
    }

    if (String(stored.otp) !== String(otp)) {
      return res.status(400).json({ error: 'Invalid OTP' });
    }

    // Success - keep it in store but marked as verified for the next step
    resetOtpStore.set(cleanPhone, { ...stored, verified: true });
    res.json({ success: true, message: 'OTP verified' });
  } catch (error) {
    res.status(500).json({ error: 'Verification failed' });
  }
});

// Reset password
app.post('/api/students/reset-password', async (req, res) => {
  try {
    const { phone, newPassword } = req.body;
    const cleanPhone = phone.replace(/\D/g, '');
    const stored = resetOtpStore.get(cleanPhone);

    if (!stored || !stored.verified) {
      return res.status(400).json({ error: 'Session expired or not verified' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    await Student.updateOne(
      { $or: [{ phone: cleanPhone }, { phone }] },
      { $set: { password: hashedPassword } }
    );

    resetOtpStore.delete(cleanPhone);
    res.json({ success: true, message: 'Password reset successful. Please login.' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to reset password' });
  }
});

// Change password (authenticated)
app.post('/api/students/change-password', authMiddleware, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const student = await Student.findOne({ _id: req.user._id || req.user.id });

    if (!student || !student.password) {
      return res.status(404).json({ error: 'User not found or password not set' });
    }

    const isMatch = await bcrypt.compare(currentPassword, student.password);
    if (!isMatch) {
      return res.status(400).json({ error: 'Incorrect current password' });
    }

    const salt = await bcrypt.genSalt(10);
    student.password = await bcrypt.hash(newPassword, salt);
    await student.save();

    res.json({ success: true, message: 'Password changed successfully' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to change password' });
  }
});

// --- REGISTRATION OTP ---

app.post('/api/students/signup/send-otp', otpLimiter, async (req, res) => {
  try {
    const { phone } = req.body;
    if (!phone) return res.status(400).json({ error: 'Phone number is required' });

    const cleanPhone = phone.replace(/\D/g, '');
    const student = await Student.findOne({ $or: [{ phone: cleanPhone }, { phone }] });
    
    if (student) {
      return res.status(400).json({ error: 'Account already exists. Please login.' });
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    console.warn(`[SIGNUP_OTP] Generated for ${cleanPhone}: ${otp}`);

    otpStore.set(cleanPhone, {
      otp,
      createdAt: Date.now(),
      attempts: 0,
      isSignup: true
    });

    res.json({ 
      success: true, 
      otp,
      message: 'Signup OTP sent successfully'
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to send signup OTP' });
  }
});

app.post('/api/students/signup/verify-otp', async (req, res) => {
  try {
    const { phone, otp } = req.body;
    const cleanPhone = phone.replace(/\D/g, '');
    const stored = otpStore.get(cleanPhone);

    if (!stored || !stored.isSignup || (Date.now() - stored.createdAt > 5 * 60 * 1000)) {
      return res.status(400).json({ error: 'OTP expired or not found' });
    }

    if (String(stored.otp) !== String(otp)) {
      return res.status(400).json({ error: 'Invalid OTP' });
    }

    otpStore.set(cleanPhone, { ...stored, verified: true });
    res.json({ success: true, message: 'OTP verified' });
  } catch (error) {
    res.status(500).json({ error: 'Verification failed' });
  }
});

app.post('/api/students/login-password', async (req, res) => {
  try {
    const { loginId, password } = req.body;
    if (!loginId || !password) {
      return res.status(400).json({ error: 'Login ID and Password required' });
    }

    // Goal 1: MULTI-IDENTIFIER LOGIN
    let loginQuery = {};
    if (loginId.includes('@')) {
      loginQuery = { email: loginId.toLowerCase().trim() };
    } else if (/^\d+$/.test(loginId)) {
      loginQuery = { phone: loginId.replace(/\D/g, '') };
    } else {
      // Check both username and userId for backward compatibility
      loginQuery = { $or: [{ username: loginId }, { userId: loginId }] };
    }

    const student = await Student.findOne(loginQuery);

    if (!student) {
      return res.status(401).json({ error: 'Student not found with this ID or Mobile Number' });
    }

    if (!student.password) {
      return res.status(401).json({ error: 'Password not set for this account. Please contact admin.' });
    }

    const isMatch = await bcrypt.compare(password, student.password);
    if (!isMatch) {
      return res.status(401).json({ error: 'Incorrect password' });
    }

    if (student.status === 'inactive') {
      return res.status(403).json({ error: 'Your account is currently inactive. Contact support.' });
    }

    const incomingDeviceId = req.body.deviceId;
    if (!incomingDeviceId) {
      return res.status(400).json({ error: 'Device ID is required for secure login' });
    }

    // STRICT DEVICE LOCK LOGIC
    if (!student.deviceId) {
      student.deviceId = incomingDeviceId;
      student.deviceLocked = true;
      student.pendingDeviceId = null;
      await student.save();
    } else {
      if (student.deviceLocked && student.deviceId !== incomingDeviceId) {
        student.pendingDeviceId = incomingDeviceId;
        await student.save();
        return res.status(403).json({ error: 'This account is locked to another device. Please contact admin.' });
      }
    }

    const { accessToken, refreshToken } = await generateTokens(student);

    res.json({
      success: true,
      student: {
        id: student.id,
        _id: student._id,
        name: student.name,
        email: student.email,
        phone: student.phone,
        userId: student.userId,
        status: student.status
      },
      accessToken,
      refreshToken,
      deviceId: incomingDeviceId
    });
  } catch (error) {
    console.error('Password Login error:', error);
    res.status(500).json({ error: 'Internal server error during login' });
  }
});

// Student & Auth security routes moved to ./routes/auth.routes.js

// Single-device session validation for students
app.post('/api/students/session/validate', async (req, res) => {
  try {
    const { studentId, sessionToken } = req.body || {};

    if (!studentId || !sessionToken) {
      return res.status(400).json({ error: 'studentId and sessionToken are required' });
    }

    const student = await db.collection('students').findOne({ id: studentId });

    if (!student || !student.sessionToken || student.sessionToken !== sessionToken) {
      return res.status(401).json({ valid: false, error: 'Session invalid or expired' });
    }

    return res.json({ valid: true });
  } catch (error) {
    console.error('Session validate error:', error);
    res.status(500).json({ error: 'Failed to validate session' });
  }
});

// Check if a student phone is already registered
app.post('/api/students/check-phone', publicLimiter, async (req, res) => {
  try {
    const { phone } = req.body || {};
    if (!phone) {
      return res.status(400).json({ error: 'Phone number is required' });
    }

    const cleanPhone = phone.replace(/\D/g, '');
    if (cleanPhone.length < 10) {
      return res.status(400).json({ error: 'Invalid phone number' });
    }

    const existingStudent = await db.collection('students').findOne({
      $or: [{ phone }, { phone: cleanPhone }]
    });

    return res.json({ exists: !!existingStudent });
  } catch (error) {
    console.error('Check phone error:', error);
    res.status(500).json({ error: 'Failed to check phone' });
  }
});

// Check if a student email is already registered
app.post('/api/students/check-email', publicLimiter, async (req, res) => {
  try {
    const { email } = req.body || {};
    const normalizedEmail = email ? email.toLowerCase().trim() : '';
    if (!normalizedEmail) {
      return res.status(400).json({ error: 'Email is required' });
    }
    const existingStudent = await db.collection('students').findOne({ email: normalizedEmail });

    return res.json({ exists: !!existingStudent });
  } catch (error) {
    console.error('Check email error:', error);
    res.status(500).json({ error: 'Failed to check email' });
  }
});




// Get student-specific live classes (only courses they are enrolled in)
// Note: Duplicate student live-classes route removed in favor of the more comprehensive version at line 1807.


// Enroll student in a course


// Get student's enrollment progress for a course


// All test result routes (student, admin, reevaluate, raw-insert) → moved to result.controller.js + result.routes.js (Phase 16)

// Student Downloads Routes
app.get('/api/students/:id/downloads', async (req, res) => {
  try {
    const downloads = await db.collection('downloads').find({ studentId: req.params.id }).toArray();
    res.json(downloads);
  } catch (error) {
    console.error('Error fetching downloads:', error);
    res.status(500).json({ error: 'Failed to fetch downloads' });
  }
});

app.post('/api/students/:id/downloads', async (req, res) => {
  try {
    const result = await db.collection('downloads').insertOne({
      ...req.body,
      studentId: req.params.id,
      downloadedAt: new Date()
    });
    res.status(201).json({ _id: result.insertedId, ...req.body });
  } catch (error) {
    console.error('Error saving download:', error);
    res.status(500).json({ error: 'Failed to save download' });
  }
});

app.delete('/api/students/:id/downloads/:downloadId', async (req, res) => {
  try {
    const { downloadId } = req.params;
    const result = await db.collection('downloads').deleteOne({
      $or: [
        { id: downloadId },
        { _id: global.ObjectId && global.ObjectId.isValid(downloadId) ? new global.ObjectId(downloadId) : null }
      ].filter(v => v.id || v._id),
      studentId: req.params.id
    });
    if (result.deletedCount === 0) {
      return res.status(404).json({ error: 'Download not found' });
    }
    res.json({ success: true, message: 'Download deleted' });
  } catch (error) {
    console.error('Error deleting download:', error);
    res.status(500).json({ error: 'Failed to delete download' });
  }
});

// Student Watch History Routes


// Reported Questions Routes


// Live Classes Routes




// Categories and Subcategories routes moved to server/routes/academic.routes.js

// Routes for Referral System


// Razorpay Order Creation
app.post('/api/razorpay/create-order', async (req, res) => {
  try {
    const { courseId, studentId, couponCode } = req.body;
    if (!courseId || !studentId) {
      return res.status(400).json({ error: 'courseId and studentId are required' });
    }

    // Get credentials from env or DB settings
    const settings = await db.collection('settings').findOne({});

    let keyId = process.env.RAZORPAY_KEY_ID;
    let keySecret = process.env.RAZORPAY_KEY_SECRET;

    // Fallback if env vars aren't set
    if (!keyId || keyId.trim() === '') keyId = settings?.razorpayKeyId;
    if (!keySecret || keySecret.trim() === '') keySecret = settings?.razorpayKeySecret;

    keyId = (keyId || '').toString().trim();
    keySecret = (keySecret || '').toString().trim();

    if (!keyId || !keySecret) {
      return res.status(500).json({ error: 'Razorpay keys missing from .env and settings collection.' });
    }

    const student = await db.collection('students').findOne({ id: studentId });
    if (!student) {
      return res.status(404).json({ error: 'Student not found' });
    }

    const course = await findCourse(courseId);
    if (!course) {
      return res.status(404).json({ error: 'Course not found' });
    }

    let coupon = null;
    if (couponCode) {
      coupon = await db.collection('coupons').findOne({ code: couponCode, status: 'active' });
    }

    const breakdown = calculatePriceBreakdown(course, coupon);

    if (breakdown.totalAmount <= 0) {
      return res.status(400).json({ error: 'This course is free or discounted to zero, use manual enrollment' });
    }

    const orderData = {
      amount: Math.round(breakdown.totalAmount * 100),
      currency: 'INR',
      receipt: `receipt_${Date.now()}`,
      notes: {
        courseId: course.id || course._id.toString(),
        studentId,
        couponCode: couponCode || '',
        basePrice: breakdown.basePrice,
        gstAmount: breakdown.gstAmount,
        discountAmount: breakdown.discountAmount
      }
    };

    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Basic ${auth}`
      },
      body: JSON.stringify(orderData)
    });

    const order = await response.json();
    if (!response.ok) {
      console.error('Razorpay order creation failed:', order);
      return res.status(500).json({ error: order.error?.description || 'Failed to create Razorpay order' });
    }

    res.json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId,
      breakdown
    });
  } catch (error) {
    console.error('Razorpay order error:', error);
    res.status(500).json({ error: 'Failed to create payment order' });
  }
});


// Razorpay Payment Verification
app.post('/api/razorpay/verify', async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, courseId, studentId, referralCode, couponCode } = req.body;

    // Get credentials (same logic as create-order)
    const settings = await db.collection('settings').findOne({});
    let keyId = (process.env.RAZORPAY_KEY_ID || settings?.razorpayKeyId || '').toString().trim();
    let keySecret = (process.env.RAZORPAY_KEY_SECRET || settings?.razorpayKeySecret || '').toString().trim();

    if (!keyId || !keySecret) {
      return res.status(500).json({ error: 'Razorpay credentials not configured' });
    }

    const crypto = await import('crypto');
    const generated_signature = crypto.createHmac('sha256', keySecret)
      .update(razorpay_order_id + '|' + razorpay_payment_id)
      .digest('hex');

    if (generated_signature !== razorpay_signature) {
      // Send Failure Email if studentId and courseId are present
      if (studentId && courseId) {
        try {
          const student = await db.collection('students').findOne({ id: studentId });
          const course = await findCourse(courseId);
          if (student && student.email && course) {
            const { subject, html } = templates.paymentFailed(student.name || 'Student', course.name || course.title, course.price, 'Invalid payment signature');
            sendEmail({ to: student.email, subject, html }).catch(e => console.error('Payment failure email error:', e));
          }
        } catch (e) { }
      }
      return res.status(400).json({ error: 'Payment verification failed - invalid signature' });
    }

    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const paymentRes = await fetch(`https://api.razorpay.com/v1/payments/${razorpay_payment_id}`, {
      headers: { 'Authorization': `Basic ${auth}` }
    });
    const paymentData = await paymentRes.json();

    if (!paymentRes.ok || paymentData.status !== 'captured') {
      console.error('Payment not captured:', paymentData);
      // Send Failure Email
      if (studentId && courseId) {
        try {
          const student = await db.collection('students').findOne({ id: studentId });
          const course = await findCourse(courseId);
          if (student && student.email && course) {
            const { subject, html } = templates.paymentFailed(student.name || 'Student', course.name || course.title, course.price, paymentData.error?.description || 'Payment was not captured');
            sendEmail({ to: student.email, subject, html }).catch(e => console.error('Payment failure email error:', e));
          }
        } catch (e) { }
      }
      return res.status(400).json({ error: 'Payment not captured or failed' });
    }

    let course = await findCourse(courseId);
    if (!course) {
      try {
        if (ObjectId.isValid(courseId)) {
          course = await db.collection('courses').findOne({ _id: new ObjectId(courseId) });
        }
      } catch (e) { }
    }

    if (!course) return res.status(404).json({ error: 'Course not found during fulfillment' });

    let coupon = null;
    if (couponCode) {
      coupon = await db.collection('coupons').findOne({ code: couponCode, status: 'active' });
    }

    const breakdown = calculatePriceBreakdown(course, coupon);

    const student = await db.collection('students').findOne({ id: studentId });
    if (!student) {
      return res.status(404).json({ error: 'Student not found' });
    }

    const actualCourseId = course.id || courseId;
    const actualAmount = paymentData.amount / 100;

    const purchase = {
      id: `purchase_${Date.now()}`,
      razorpayPaymentId: razorpay_payment_id,
      razorpayOrderId: razorpay_order_id,
      studentId,
      courseId: actualCourseId,
      courseName: course.name || course.title || courseId,
      amount: breakdown.totalAmount || actualAmount,
      basePrice: breakdown.basePrice,
      gstAmount: breakdown.gstAmount,
      gstPercentage: breakdown.gstPercentage,
      discountAmount: breakdown.discountAmount,
      couponCode: coupon?.code || '',
      paymentMethod: paymentData.method || 'razorpay',
      referralCode: referralCode || null,
      status: 'completed',
      createdAt: new Date()
    };

    await db.collection('purchases').insertOne(purchase);

    const enrolledCourses = student.enrolledCourses || [];
    if (!enrolledCourses.includes(actualCourseId)) {
      await db.collection('students').updateOne(
        { id: studentId },
        { $addToSet: { enrolledCourses: actualCourseId } }
      );
    }

    if (referralCode) {
      const referral = await db.collection('referrals').findOne({ referralCode });
      if (referral) {
        const referralSettings = await db.collection('referralSettings').findOne({}) || { commissionType: 'fixed', commissionValue: 50 };
        let earning = referralSettings.commissionValue || 50;
        if (referralSettings.commissionType === 'percentage') {
          earning = Math.round((purchase.amount * referralSettings.commissionValue) / 100);
        }
        const alreadyReferred = referral.referredStudents && referral.referredStudents.some(r => r.studentId === studentId);
        if (!alreadyReferred) {
          await db.collection('referrals').updateOne(
            { referralCode },
            {
              $push: { referredStudents: { studentId, studentName: student.name || 'Unknown', date: new Date(), earning, status: 'pending' } },
              $inc: { pendingEarnings: earning }
            }
          );
        }
      }
    }

    // Send Payment Success Email
    if (student.email) {
      const { subject, html } = templates.purchase(student.name || 'Student', purchase.courseName, purchase.amount);
      sendEmail({ to: student.email, subject, html }).catch(e => console.error('Payment email error:', e));
    }

    res.status(201).json({ success: true, purchase });
  } catch (error) {
    console.error('Razorpay verification error:', error);
    res.status(500).json({ error: 'Payment verification failed' });
  }
});

// Routes for Purchases
app.post('/api/purchases', async (req, res) => {
  try {
    const { studentId, courseId, amount, paymentMethod, referralCode } = req.body;
    if (!studentId || !courseId) {
      return res.status(400).json({ error: 'studentId and courseId are required' });
    }

    const student = await db.collection('students').findOne({ id: studentId });
    if (!student) {
      return res.status(404).json({ error: 'Student not found' });
    }

    let course = await findCourse(courseId);
    if (!course) {
      try {
        if (ObjectId.isValid(courseId)) {
          course = await db.collection('courses').findOne({ _id: new ObjectId(courseId) });
        }
      } catch (e) { }
    }
    const actualCourseId = course ? (course.id || courseId) : courseId;

    const purchase = {
      id: `purchase_${Date.now()}`,
      studentId,
      courseId: actualCourseId,
      courseName: course ? (course.name || course.title) : courseId,
      amount: amount || (course ? course.price : 0),
      paymentMethod: paymentMethod || 'online',
      referralCode: referralCode || null,
      status: 'completed',
      createdAt: new Date()
    };

    await db.collection('purchases').insertOne(purchase);

    const enrolledCourses = student.enrolledCourses || [];
    if (!enrolledCourses.includes(actualCourseId)) {
      await db.collection('students').updateOne(
        { id: studentId },
        { $addToSet: { enrolledCourses: actualCourseId } }
      );
    }

    if (referralCode) {
      const referral = await db.collection('referrals').findOne({ referralCode });
      if (referral) {
        const settings = await db.collection('referralSettings').findOne({}) || { commissionType: 'fixed', commissionValue: 50 };
        let earning = settings.commissionValue || 50;
        if (settings.commissionType === 'percentage') {
          earning = Math.round((purchase.amount * settings.commissionValue) / 100);
        }

        const alreadyReferred = referral.referredStudents && referral.referredStudents.some(r => r.studentId === studentId);
        if (!alreadyReferred) {
          const referredEntry = {
            studentId,
            studentName: student.name || 'Unknown',
            date: new Date(),
            earning,
            status: 'pending'
          };
          await db.collection('referrals').updateOne(
            { referralCode },
            {
              $push: { referredStudents: referredEntry },
              $inc: { pendingEarnings: earning }
            }
          );
        }
      }
    }

    res.status(201).json({ success: true, purchase });
  } catch (error) {
    console.error('Error recording purchase:', error);
    res.status(500).json({ error: 'Failed to record purchase' });
  }
});

app.get('/api/purchases/:studentId', async (req, res) => {
  try {
    const purchases = await db.collection('purchases').find({ studentId: req.params.studentId }).sort({ createdAt: -1 }).toArray();
    res.json(purchases);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch purchases' });
  }
});

app.get('/api/admin/purchases', async (req, res) => {
  try {
    const purchases = await db.collection('purchases').aggregate([
      {
        $lookup: {
          from: 'students',
          let: { sId: '$studentId' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $or: [
                    { $eq: ["$id", "$$sId"] },
                    { $eq: [{ $toString: "$_id" }, { $toString: "$$sId" }] }
                  ]
                }
              }
            }
          ],
          as: 'studentInfo'
        }
      },
      {
        $unwind: {
          path: '$studentInfo',
          preserveNullAndEmptyArrays: true
        }
      },
      {
        $sort: { createdAt: -1 }
      }
    ]).toArray();
    res.json(purchases);
  } catch (error) {
    console.error('Fetch purchases error:', error);
    res.status(500).json({ error: 'Failed to fetch all purchases' });
  }
});

app.get('/health', (req, res) => {
  res.json({ status: 'Server is running' });
});

// ============ CHAT SYSTEM ============

app.get('/api/chats/unread/admin', async (req, res) => {
  try {
    const result = await db.collection('chats').aggregate([
      { $group: { _id: null, total: { $sum: '$unreadAdmin' } } }
    ]).toArray();
    res.json({ unread: result[0]?.total || 0 });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch unread count' });
  }
});

app.get('/api/chats', async (req, res) => {
  try {
    const { studentId } = req.query;
    const query = studentId ? { studentId } : {};
    const chats = await db.collection('chats').find(query).sort({ updatedAt: -1 }).toArray();
    res.json(chats);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch chats' });
  }
});

app.post('/api/chats/start', async (req, res) => {
  try {
    const { studentId, studentName } = req.body;
    if (!studentId) {
      return res.status(400).json({ error: 'studentId is required' });
    }
    const existing = await db.collection('chats').findOne({ studentId });
    if (existing) {
      return res.json(existing);
    }
    const chatId = 'chat_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
    const chat = {
      id: chatId,
      studentId,
      studentName: studentName || 'Student',
      lastMessage: '',
      lastMessageBy: '',
      unreadAdmin: 0,
      unreadStudent: 0,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    await db.collection('chats').insertOne(chat);
    res.status(201).json(chat);
  } catch (error) {
    res.status(500).json({ error: 'Failed to start chat' });
  }
});

app.get('/api/chats/:chatId/messages', async (req, res) => {
  try {
    const messages = await db.collection('chatMessages')
      .find({ chatId: req.params.chatId })
      .sort({ createdAt: 1 })
      .toArray();
    res.json(messages);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch chat messages' });
  }
});

app.post('/api/chats/:chatId/messages', async (req, res) => {
  try {
    const { chatId } = req.params;
    const { senderId, senderName, senderType, message } = req.body;
    const msgId = 'msg_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
    const chatMessage = {
      id: msgId,
      chatId,
      senderId,
      senderName: senderName || 'Unknown',
      senderType,
      message,
      createdAt: new Date()
    };
    await db.collection('chatMessages').insertOne(chatMessage);

    const unreadField = senderType === 'student' ? 'unreadAdmin' : 'unreadStudent';
    await db.collection('chats').updateOne(
      { id: chatId },
      {
        $set: {
          lastMessage: message,
          lastMessageBy: senderType,
          updatedAt: new Date()
        },
        $inc: { [unreadField]: 1 }
      }
    );

    res.status(201).json(chatMessage);
  } catch (error) {
    res.status(500).json({ error: 'Failed to send message' });
  }
});

app.put('/api/chats/:chatId/read', async (req, res) => {
  try {
    const { readerType } = req.body;
    const unreadField = readerType === 'admin' ? 'unreadAdmin' : 'unreadStudent';
    await db.collection('chats').updateOne(
      { id: req.params.chatId },
      { $set: { [unreadField]: 0 } }
    );
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to mark as read' });
  }
});

// Live Chat API
app.get('/api/live-chat/:videoId/messages', async (req, res) => {
  try {
    const messages = await db.collection('liveChatMessages')
      .find({ videoId: req.params.videoId })
      .sort({ createdAt: 1 })
      .toArray();
    res.json(messages);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch messages' });
  }
});

app.post('/api/live-chat/:videoId/messages', async (req, res) => {
  try {
    const { videoId } = req.params;
    const { senderId, senderName, message } = req.body;
    const chatMessage = {
      videoId,
      senderId,
      senderName,
      message,
      createdAt: new Date()
    };
    await db.collection('liveChatMessages').insertOne(chatMessage);
    res.status(201).json(chatMessage);
  } catch (error) {
    res.status(500).json({ error: 'Failed to send message' });
  }
});

app.use((err, req, res, next) => {
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({
      success: false,
      error: `File too large. Check your size limits in .env`,
      code: 'FILE_TOO_LARGE'
    });
  }
  if (err.message && err.message.startsWith('INVALID_TYPE')) {
    return res.status(400).json({
      success: false,
      error: err.message.replace('INVALID_TYPE: ', ''),
      code: 'INVALID_FILE_TYPE'
    });
  }
  next(err);
});

// Admin Device Management Routes
app.post('/api/admin/approve-device', adminMiddleware, async (req, res) => {
  try {
    const { studentId } = req.body;
    const student = await Student.findById(studentId);
    if (!student) return res.status(404).json({ error: 'Student not found' });
    
    if (!student.pendingDeviceId) {
      return res.status(400).json({ error: 'No pending device request found' });
    }

    student.deviceId = student.pendingDeviceId;
    student.deviceLocked = true;
    student.pendingDeviceId = null;
    await student.save();
    
    res.json({ success: true, message: 'Device approved successfully' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to approve device' });
  }
});

app.post('/api/admin/reject-device', adminMiddleware, async (req, res) => {
  try {
    const { studentId } = req.body;
    const student = await Student.findById(studentId);
    if (!student) return res.status(404).json({ error: 'Student not found' });
    
    student.pendingDeviceId = null;
    await student.save();
    
    res.json({ success: true, message: 'Device request rejected' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to reject device' });
  }
});

app.post('/api/admin/reset-device', adminMiddleware, async (req, res) => {
  try {
    const { studentId } = req.body;
    const student = await Student.findById(studentId);
    if (!student) return res.status(404).json({ error: 'Student not found' });
    
    student.deviceId = null;
    student.pendingDeviceId = null;
    student.deviceLocked = true;
    
    // Also remove any active session traces to force a complete logout mapping.
    student.activeDeviceId = null;
    student.sessionToken = null;
    student.activeSessions = [];
    
    await student.save();
    
    res.json({ success: true, message: 'Device limit reset successfully' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to reset device' });
  }
});

async function startServer() {
  await connectDB();

  if (isProduction) {
    const distPath = path.join(__dirname, "dist", "index.html");
    if (fs.existsSync(distPath)) {
      app.get('*', (req, res) => {
        res.sendFile(distPath);
      });
    }
  }

  const httpServer = http.createServer(app);

  httpServer.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.log(`Port ${currentPort} is busy. Killing existing process on port ${currentPort}...`);
      // Use exec to kill whatever is on the port, then retry
      import('child_process').then(({ exec }) => {
        // Windows: use netstat + taskkill
        exec(`for /f "tokens=5" %a in ('netstat -ano ^| findstr :${currentPort} ^| findstr LISTENING') do taskkill /F /PID %a`, { shell: 'cmd' }, (err) => {
          if (err) {
            console.log(`Could not kill process on port ${currentPort}, err: ${err.message}`);
          } else {
            console.log(`Killed process on port ${currentPort}. Retrying...`);
          }
          setTimeout(() => {
            httpServer.listen(currentPort, '0.0.0.0', () => {
              console.log(`Server running on http://0.0.0.0:${currentPort}`);
            });
          }, 1000);
        });
      });
    } else {
      console.error(e);
    }
  });

  httpServer.listen(currentPort, '0.0.0.0', () => {
    console.log(`\n🚀 API Server running on http://localhost:${currentPort}`);
    console.log(`🔗 Proxy configured to handle /api requests from :5173 to :${currentPort}\n`);
    if (process.env.JWT_SECRET) {
      console.log('✅ JWT_SECRET loaded from environment.');
    } else {
      console.error('⚠️ WARNING: JWT_SECRET not found in .env. Using temporary secret (Will log out on restart).');
    }
  });
}

process.on('uncaughtException', (err) => {
  console.error('[FATAL] Uncaught Exception:', err);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[FATAL] Unhandled Rejection at:', promise, 'reason:', reason);
});

startServer();
