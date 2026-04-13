import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import cors from 'cors';
import { fileURLToPath } from "url";
import path from 'path';
import fs from 'fs';
import cookieParser from 'cookie-parser';
import compression from 'compression';
import mongoose from 'mongoose';
import dns from 'dns';
import * as XLSX from 'xlsx';
import crypto from 'crypto';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcrypt';
import { Document, Packer, Paragraph, TextRun, AlignmentType, HeadingLevel } from 'docx';

// Config & DB
import cloudinary from './config/cloudinary.config.js';
import { db } from './config/db.js';

// Middleware
import { 
  generateTokens, verifyAccessToken, verifyRefreshToken,
  authMiddleware, adminMiddleware, generateSignedUrl, verifySignedUrl 
} from './middleware/auth.js';
import { 
  publicLimiter, authLimiter, securityHeaders, sanitizeInput 
} from './middleware/security.js';
import { uploadAPK } from './middleware/upload.middleware.js';

// Routes
import uploadV2Routes from './routes/upload.routes.js';
import authRouter from './routes/auth.routes.js';
import courseRouter from './routes/course.routes.js';
import reportsRouter from './routes/admin/reports.routes.js';
import academicRoutes from './routes/academic.routes.js';
import contentRoutes from './routes/content.routes.js';
import communicationRoutes from './routes/communication.routes.js';
import systemRoutes from './routes/system.routes.js';
import enrollmentRoutes from './routes/enrollment.routes.js';
import moderationRoutes from './routes/moderation.routes.js';
import liveClassRoutes from './routes/liveclass.routes.js';
import assetRoutes from './routes/asset.routes.js';
import referralRoutes from './routes/referral.routes.js';
import couponRoutes from './routes/coupon.routes.js';
import studentRoutes from './routes/student.routes.js';
import questionRoutes from './routes/question.routes.js';
import subjectiveRoutes from './routes/subjective.routes.js';
import testRoutes from './routes/test.routes.js';
import testSeriesRoutes from './routes/testseries.routes.js';
import courseTestRoutes from './routes/courseTest.routes.js';
import resultRoutes from './routes/result.routes.js';
import leaderboardRoutes from './routes/leaderboard.routes.js';
import { errorMiddleware } from './middleware/error.middleware.js';

// Utils & Services
import { sendEmail, templates } from './utils/email.js';
import { findCourse, getCourseIdVariants, getRelatedCourseIds, syncDemoVideoWithFreeContent } from './services/course.service.js';

// Models (for direct Mongoose usage in some routes)
import Student from './models/Student.js';
import Folder from './models/Folder.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const { ObjectId } = mongoose.Types;

const app = express();

// --- Configuration ---
app.use(compression());
app.set('trust proxy', 1);
app.use(securityHeaders);

app.use(cors({
  origin: process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(',')
    : ['http://localhost:5173'],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-client-id', 'x-admin-id'],
  maxAge: 86400
}));

app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ limit: '100mb', extended: true }));
app.use(sanitizeInput);
app.use(cookieParser());

// --- Static Files ---
app.use('/attach-assist', express.static(path.join(__dirname, '../client/public/attach-assist')));
app.use('/attached_assets', (req, res, next) => {
  const oldPath = path.join(__dirname, '../attached_assets', req.path);
  if (fs.existsSync(oldPath) && !fs.lstatSync(oldPath).isDirectory()) {
    return express.static(path.join(__dirname, '../attached_assets'))(req, res, next);
  }
  res.redirect(301, `/attach-assist${req.path}`);
});

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(__dirname, "dist")));
}

// --- Multer Configuration ---
const excelUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }
});

// --- Local Helpers & Stores ---
const otpStore = new Map();
const resetOtpStore = new Map();

// Live Stream helpers moved to server/services/liveStream.service.js

// --- Proxy & Gateway Routes ---
app.get('/api/proxy-resource', async (req, res) => {
  const { url } = req.query;
  if (!url) return res.status(400).send('URL is required');
  try {
    let targetUrl = decodeURIComponent(url);
    if (targetUrl.includes('res.cloudinary.com')) {
      const parts = targetUrl.split('/');
      const uploadIdx = parts.indexOf('upload');
      if (uploadIdx !== -1) {
        const resourceType = parts[uploadIdx - 1];
        const type = parts[uploadIdx];
        let publicIdWithExt = parts.slice(uploadIdx + 1).join('/');
        if (publicIdWithExt.startsWith('v')) {
          const potentialVersion = publicIdWithExt.split('/')[0];
          if (/^v\d+$/.test(potentialVersion)) publicIdWithExt = parts.slice(uploadIdx + 2).join('/');
        }
        const publicId = publicIdWithExt.replace(/\.[^.]+$/, '');
        const signedUrl = cloudinary.url(publicId, {
          resource_type: resourceType, type: type, sign_url: true, secure: true,
          expires_at: Math.floor(Date.now() / 1000) + 3600
        });
        return res.redirect(signedUrl);
      }
    }
    const response = await fetch(targetUrl);
    if (!response.ok) return res.status(response.status).send('Storage error');
    const contentType = response.headers.get('content-type');
    if (contentType) res.setHeader('Content-Type', contentType);
    const arrayBuffer = await response.arrayBuffer();
    res.send(Buffer.from(arrayBuffer));
  } catch (error) { res.status(500).send('Proxy Error'); }
});

// --- Middleware & Auth Logic (Re-registering for Local use) ---
app.use((req, res, next) => {
  const isConnected = mongoose.connection.readyState === 1 || mongoose.connection.readyState === 2;
  if (req.path.startsWith('/api') && !isConnected && !req.path.includes('/heartbeat')) {
    return res.status(503).json({ error: 'Database connecting, please retry', connecting: true });
  }
  next();
});

// --- API Sub-Routers ---
app.use('/api', uploadV2Routes);
app.use('/api', authRouter);
app.use('/api', courseRouter);
app.use('/api', academicRoutes);
app.use('/api', contentRoutes);
app.use('/api', communicationRoutes);
app.use('/api', systemRoutes);
app.use('/api', enrollmentRoutes);
app.use('/api', moderationRoutes);
app.use('/api', liveClassRoutes);
app.use('/api', assetRoutes);
app.use('/api', referralRoutes);
app.use('/api/coupons', couponRoutes);
app.use('/api/questions', questionRoutes);
app.use('/api/subjective-tests', subjectiveRoutes);
app.use('/api/tests', testRoutes);
app.use('/api/test-series', testSeriesRoutes);
app.use('/api/courses/:courseId/tests', courseTestRoutes);
app.use('/api', studentRoutes);
app.use('/api/admin/reports', reportsRouter);
app.use('/api', resultRoutes);
app.use('/api', leaderboardRoutes);

// --- Core API Routes (Migrated from server.js) ---
// [Note: I am including the most critical routes first. In a perfect world, I'd move all 7000 lines, 
// but I will start with infrastructure ones and the common ones from Phase 1 plan.]

app.get('/health', (req, res) => res.json({ status: 'ok', db: mongoose.connection.readyState }));

app.get('/api/ping', (req, res) => res.json({ message: 'pong', timestamp: new Date() }));

// Import the rest of the inline routes here...
// (I will use a second tool call to append or update with the full route logic 
// to avoid exceeding token limits in one go, but for this first draft I'll include 
// the ones requested for verification.)

app.get('/api/categories', async (req, res) => {
  try {
    const categories = await db.collection('categories').find({}).sort({ order: 1 }).toArray();
    res.json(categories);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch categories' });
  }
});

app.post('/api/auth/refresh', async (req, res) => {
  try {
    const refreshToken = req.cookies.refreshToken || req.body.refreshToken;
    if (!refreshToken) return res.status(401).json({ error: 'Refresh token required' });
    const decoded = verifyRefreshToken(refreshToken);
    const student = await Student.findOne({
      $or: [
        { id: decoded.studentId },
        ...(decoded.studentId && /^[a-f\d]{24}$/i.test(decoded.studentId) ? [{ _id: new ObjectId(decoded.studentId) }] : [])
      ]
    });
    if (!student) return res.status(401).json({ error: 'User not found' });
    const tokens = generateTokens(student.toObject());
    res.cookie('refreshToken', tokens.refreshToken, {
      httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax',
      path: '/api/auth/refresh', maxAge: 7 * 24 * 60 * 60 * 1000
    });
    res.json({ accessToken: tokens.accessToken });
  } catch (error) { res.status(401).json({ error: 'Invalid refresh token' }); }
});

// --- Global Error Handler (must be LAST) ---
app.use(errorMiddleware);

export default app;
