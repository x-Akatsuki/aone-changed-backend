import mongoose from 'mongoose';

export let db;

const MONGODB_URI = process.env.MONGODB_URI;

export const connectDB = async () => {
  try {
    await mongoose.connect(MONGODB_URI, {
      dbName: 'aonetarget',
      serverSelectionTimeoutMS: 30000 // Increased timeout to 30s to allow slow Atlas handshakes
    });

    db = mongoose.connection.db;
    console.log('MongoDB connected successfully with Mongoose');

    try {
      const existingIndexes = await db.collection('students').indexes();
      const existingNames = existingIndexes.map(i => i.name);
      if (!existingNames.includes('phone_1')) {
        await db.collection('students').createIndex({ phone: 1 }, { unique: true, sparse: true });
      }
      if (!existingNames.includes('sessionToken_1')) {
        await db.collection('students').createIndex({ sessionToken: 1 }, { sparse: true });
      }
      if (!existingNames.includes('id_1')) {
        await db.collection('students').createIndex({ id: 1 }, { sparse: true });
      }
      await db.collection('videos').createIndex({ courseId: 1 });
      await db.collection('videos').createIndex({ folderId: 1 });
      await db.collection('courses').createIndex({ id: 1 }, { sparse: true });
      await db.collection('packages').createIndex({ id: 1 }, { sparse: true });
      await db.collection('folders').createIndex({ courseId: 1, parentId: 1 });
      await db.collection('tests').createIndex({ courseId: 1 });
      await db.collection('tests').createIndex({ isSeries: 1 });
      await db.collection('tests').createIndex({ status: 1 });
      await db.collection('pdfs').createIndex({ courseId: 1 });

      // Performance optimization indexes
      await db.collection('questions').createIndex({ testId: 1 });
      await db.collection('questions').createIndex({ courseId: 1 });
      await db.collection('testResults').createIndex({ testId: 1 });
      await db.collection('testResults').createIndex({ studentId: 1 });
      await db.collection('enrollments').createIndex({ studentId: 1 });
      await db.collection('liveVideos').createIndex({ courseId: 1 });
      await db.collection('liveClasses').createIndex({ courseId: 1 });
      await db.collection('categories').createIndex({ isActive: 1 });
      await db.collection('banners').createIndex({ isActive: 1 });
      await db.collection('posts').createIndex({ status: 1 });

      // 🛡️ Phase 1 Security: Auth Attempts & Refresh Token Indexes
      await db.collection('auth_attempts').createIndex({ identifier: 1, ip: 1 }, { unique: true });
      await db.collection('auth_attempts').createIndex({ lockUntil: 1 }, { expireAfterSeconds: 0 }); // Auto-delete after lock expires
      await db.collection('refresh_tokens').createIndex({ tokenHash: 1 }, { unique: true });
      await db.collection('refresh_tokens').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // Auto-delete expired sessions
      await db.collection('password_resets').createIndex({ tokenHash: 1 }, { unique: true });
      await db.collection('password_resets').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });

      console.log('MongoDB indexes ensured');

      // Batch Sorting Migration
      try {
        console.log('Running sortingOrder migration...');
        const collections = ['courses', 'packages'];
        for (const collName of collections) {
          const records = await db.collection(collName).find({}).toArray();
          for (const record of records) {
            let needsUpdate = false;
            const updateObj = {};

            if (!record.settings) {
              updateObj['settings'] = { sortingOrder: 9999 };
              needsUpdate = true;
            } else {
              const currentOrder = record.settings.sortingOrder;
              if (currentOrder === undefined || currentOrder === null || currentOrder === "") {
                updateObj['settings.sortingOrder'] = 9999;
                needsUpdate = true;
              } else if (typeof currentOrder === 'string') {
                updateObj['settings.sortingOrder'] = parseFloat(currentOrder) || 9999;
                needsUpdate = true;
              }
            }

            if (needsUpdate) {
              await db.collection(collName).updateOne({ _id: record._id }, { $set: updateObj });
            }
          }
        }
        console.log('SortingOrder migration completed');
      } catch (migErr) {
        console.error('Migration error:', migErr);
      }

    } catch (indexErr) {
      console.warn('Index creation warning (non-fatal):', indexErr.message);
    }
  } catch (error) {
    if (error.name === 'MongooseServerSelectionError') {
      console.warn(`[Cluster Wait] Still connecting to MongoDB Atlas cluster...`);
    } else {
      console.error('MongoDB connection error:', error.message || error);
    }
    console.log('Retrying MongoDB connection in 5 seconds...');
    setTimeout(connectDB, 5000);
  }
};
