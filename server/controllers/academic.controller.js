import { db } from '../config/db.js';
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Types;

// --- Categories ---

export const getCategories = async (req, res) => {
  try {
    const categories = await db.collection('categories').find({}).sort({ order: 1 }).toArray();
    res.json(categories);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch categories' });
  }
};

export const createCategory = async (req, res) => {
  try {
    const { _id, ...categoryData } = req.body;
    const result = await db.collection('categories').insertOne(categoryData);
    res.status(201).json({ _id: result.insertedId, ...categoryData });
  } catch (error) {
    console.error('Category creation error:', error);
    res.status(500).json({ error: 'Failed to create category', details: error.message });
  }
};

export const updateCategory = async (req, res) => {
  try {
    const id = req.params.id;
    const query = {
      $or: [
        { id: id },
        { _id: ObjectId.isValid(id) ? new ObjectId(id) : null }
      ].filter(v => v.id || v._id)
    };

    const { _id, ...updateData } = req.body;
    console.log(`Updating category ${id} with:`, updateData);

    const result = await db.collection('categories').updateOne(query, { $set: updateData });

    if (result.matchedCount === 0) {
      console.warn(`Category not found for update: ${id}`);
      return res.status(404).json({ error: 'Category not found' });
    }

    res.json({ success: true, message: 'Category updated' });
  } catch (error) {
    console.error('Category update error:', error);
    res.status(500).json({ error: 'Failed to update category', details: error.message });
  }
};

export const deleteCategory = async (req, res) => {
  try {
    let filter;
    try { 
      filter = { _id: new ObjectId(req.params.id) }; 
    } catch { 
      filter = { id: req.params.id }; 
    }
    const result = await db.collection('categories').deleteOne(filter);
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Category not found' });
    
    // Cleanup subcategories
    await db.collection('subcategories').deleteMany({ categoryId: req.params.id });
    
    res.json({ success: true, message: 'Category deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete category' });
  }
};

export const seedCategories = async (req, res) => {
  try {
    const count = await db.collection('categories').countDocuments();
    if (count > 0) return res.json({ message: 'Categories already seeded', count });

    const defaultCategories = [
      { id: 'neet', title: 'NEET', subtitle: 'Medical Entrance', icon: 'biotech', gradient: 'from-blue-600 to-indigo-700', description: 'Class 11th & 12th - Biology, Chemistry, Physics', tag: 'Most Popular', order: 1, isActive: true },
      { id: 'iit-jee', title: 'IIT-JEE', subtitle: 'Engineering Entrance', icon: 'engineering', gradient: 'from-orange-500 to-red-600', description: 'Physics, Chemistry, Mathematics', tag: 'Trending', order: 2, isActive: true },
      { id: 'nursing', title: 'Nursing CET', subtitle: 'Nursing & Paramedical', icon: 'local_hospital', gradient: 'from-teal-500 to-emerald-600', description: 'BSC, GNM, ANM-MPHW & More', tag: '', order: 3, isActive: true },
      { id: 'general', title: 'General Studies', subtitle: 'Class 9th & 10th', icon: 'menu_book', gradient: 'from-purple-500 to-violet-600', description: 'CBSE & HBSE Board', tag: '', order: 4, isActive: true }
    ];

    await db.collection('categories').insertMany(defaultCategories);

    const defaultSubcategories = [
      // NEET Subcategories
      { categoryId: 'neet', id: 'recorded_batch', title: 'Recorded Batch', icon: 'play_circle', color: 'from-[#303F9F] to-[#1A237E]', order: 1, isActive: true },
      { categoryId: 'neet', id: 'live_classroom', title: 'Live Classroom', icon: 'cast_for_education', color: 'from-[#D32F2F] to-[#B71C1C]', order: 2, isActive: true },
      { categoryId: 'neet', id: 'crash_course', title: 'Crash Course', icon: 'bolt', color: 'from-[#E65100] to-[#BF360C]', order: 3, isActive: true },
      { categoryId: 'neet', id: 'mock_test', title: 'Mock Test', icon: 'quiz', color: 'from-[#2E7D32] to-[#1B5E20]', order: 4, isActive: true },

      // IIT-JEE Subcategories
      { categoryId: 'iit-jee', id: 'recorded_batch', title: 'Recorded Batch', icon: 'play_circle', color: 'from-[#303F9F] to-[#1A237E]', order: 1, isActive: true },
      { categoryId: 'iit-jee', id: 'live_classroom', title: 'Live Classroom', icon: 'cast_for_education', color: 'from-[#D32F2F] to-[#B71C1C]', order: 2, isActive: true },
      { categoryId: 'iit-jee', id: 'crash_course', title: 'Crash Course', icon: 'bolt', color: 'from-[#E65100] to-[#BF360C]', order: 3, isActive: true },
      { categoryId: 'iit-jee', id: 'mock_test', title: 'Mock Test', icon: 'quiz', color: 'from-[#2E7D32] to-[#1B5E20]', order: 4, isActive: true },

      // 11th-12th Subcategories
      { categoryId: '11th-12th', id: 'recorded_batch', title: 'Recorded Batch', icon: 'play_circle', color: 'from-[#303F9F] to-[#1A237E]', order: 1, isActive: true },
      { categoryId: '11th-12th', id: 'live_classroom', title: 'Live Classroom', icon: 'cast_for_education', color: 'from-[#D32F2F] to-[#B71C1C]', order: 2, isActive: true },
      { categoryId: '11th-12th', id: 'crash_course', title: 'Crash Course', icon: 'bolt', color: 'from-[#E65100] to-[#BF360C]', order: 3, isActive: true },
      { categoryId: '11th-12th', id: 'mock_test', title: 'Mock Test', icon: 'quiz', color: 'from-[#2E7D32] to-[#1B5E20]', order: 4, isActive: true },

      // 9th-10th (foundation) Subcategories
      { categoryId: 'foundation', id: 'class-9th', title: 'Class 9th', icon: 'school', color: 'from-indigo-600 to-violet-700', order: 1, isActive: true },
      { categoryId: 'foundation', id: 'class-10th', title: 'Class 10th', icon: 'school', color: 'from-purple-600 to-fuchsia-700', order: 2, isActive: true },

      // Nursing CET Subcategories
      { categoryId: 'nursing-cet', id: 'bsc-cet-entrance', title: 'BSc CET Entrance', icon: 'local_hospital', color: 'from-teal-500 to-teal-600', order: 1, isActive: true },
      { categoryId: 'nursing-cet', id: 'nursing-officer', title: 'Nursing Officer', icon: 'medical_services', color: 'from-emerald-500 to-emerald-600', order: 2, isActive: true },
      { categoryId: 'nursing-cet', id: 'anm-mphw', title: 'ANM / MPHW', icon: 'emergency', color: 'from-teal-600 to-teal-700', order: 3, isActive: true },
      { categoryId: 'nursing-cet', id: 'gnm', title: 'GNM', icon: 'school', color: 'from-emerald-600 to-emerald-700', order: 4, isActive: true },
      { categoryId: 'nursing-cet', id: 'ebooks', title: 'E-Book', icon: 'menu_book', color: 'from-cyan-600 to-cyan-700', order: 5, isActive: true },
      { categoryId: 'nursing-cet', id: 'bsc-nursing', title: 'BSc Nursing', icon: 'diversity_1', color: 'from-teal-700 to-teal-800', order: 6, isActive: true },
      { categoryId: 'nursing-cet', id: 'mock-tests', title: 'Mock Test', icon: 'quiz', color: 'from-emerald-700 to-emerald-800', order: 7, isActive: true },
    ];

    await db.collection('subcategories').insertMany(defaultSubcategories);
    res.json({ message: 'Categories seeded successfully', categories: defaultCategories.length, subcategories: defaultSubcategories.length });
  } catch (error) {
    res.status(500).json({ error: 'Failed to seed categories' });
  }
};

// --- Subcategories ---

export const getSubcategories = async (req, res) => {
  try {
    const { categoryId } = req.query;
    const query = categoryId ? { categoryId } : {};
    const subcategories = await db.collection('subcategories').find(query).sort({ order: 1 }).toArray();
    res.json(subcategories);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch subcategories' });
  }
};

export const createSubcategory = async (req, res) => {
  try {
    const result = await db.collection('subcategories').insertOne(req.body);
    res.status(201).json({ _id: result.insertedId, ...req.body });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create subcategory' });
  }
};

export const updateSubcategory = async (req, res) => {
  try {
    let filter;
    try { 
      filter = { _id: new ObjectId(req.params.id) }; 
    } catch { 
      filter = { id: req.params.id }; 
    }
    const { _id, ...updateData } = req.body;
    const result = await db.collection('subcategories').updateOne(filter, { $set: updateData });
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Subcategory not found' });
    res.json({ success: true, message: 'Subcategory updated' });
  } catch (error) {
    console.error('Subcategory update error:', error);
    res.status(500).json({ error: 'Failed to update subcategory' });
  }
};

export const deleteSubcategory = async (req, res) => {
  try {
    let filter;
    try { 
      filter = { _id: new ObjectId(req.params.id) }; 
    } catch { 
      filter = { id: req.params.id }; 
    }
    const result = await db.collection('subcategories').deleteOne(filter);
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Subcategory not found' });
    res.json({ success: true, message: 'Subcategory deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete subcategory' });
  }
};

// --- Subjects ---

export const getSubjects = async (req, res) => {
  try {
    const subjects = await db.collection('subjects').find({}).toArray();
    res.json(subjects);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch subjects' });
  }
};

export const createSubject = async (req, res) => {
  try {
    const result = await db.collection('subjects').insertOne(req.body);
    res.status(201).json({ _id: result.insertedId, ...req.body });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create subject' });
  }
};

export const updateSubject = async (req, res) => {
  try {
    const { _id, ...updateData } = req.body;
    const result = await db.collection('subjects').updateOne({ id: req.params.id }, { $set: updateData });
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Subject not found' });
    res.json({ success: true, message: 'Subject updated' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update subject' });
  }
};

export const deleteSubject = async (req, res) => {
  try {
    const result = await db.collection('subjects').deleteOne({ id: req.params.id });
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Subject not found' });
    res.json({ success: true, message: 'Subject deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete subject' });
  }
};

// --- Topics ---

export const getTopics = async (req, res) => {
  try {
    const topics = await db.collection('topics').find({}).toArray();
    res.json(topics);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch topics' });
  }
};

export const createTopic = async (req, res) => {
  try {
    const result = await db.collection('topics').insertOne(req.body);
    res.status(201).json({ _id: result.insertedId, ...req.body });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create topic' });
  }
};

export const updateTopic = async (req, res) => {
  try {
    const { _id, ...updateData } = req.body;
    const result = await db.collection('topics').updateOne({ id: req.params.id }, { $set: updateData });
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Topic not found' });
    res.json({ success: true, message: 'Topic updated' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update topic' });
  }
};

export const deleteTopic = async (req, res) => {
  try {
    const result = await db.collection('topics').deleteOne({ id: req.params.id });
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Topic not found' });
    res.json({ success: true, message: 'Topic deleted' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete topic' });
  }
};
