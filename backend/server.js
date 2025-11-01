const express = require('express');
const cors = require('cors');
const admin = require('firebase-admin');
const axios = require('axios');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// Initialize Firebase Admin
try {
  const serviceAccount = require('./serviceAccountKey.json');
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
  });
  console.log('✅ Firebase Admin initialized successfully');
} catch (error) {
  console.error('❌ Firebase Admin initialization failed:', error);
  process.exit(1);
}

const db = admin.firestore();

// TMDB API configuration
const TMDB_API_KEY = process.env.TMDB_API_KEY;
if (!TMDB_API_KEY) {
  console.error('❌ TMDB_API_KEY is missing in environment variables');
  process.exit(1);
}

const TMDB_BASE_URL = 'https://api.themoviedb.org/3';

// Simple authentication middleware
const verifyToken = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split('Bearer ')[1];
    if (!token) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    console.log('🔐 Verifying token...');
    const decodedToken = await admin.auth().verifyIdToken(token);
    req.user = decodedToken;
    console.log('✅ Token verified for user:', decodedToken.email);
    next();
  } catch (error) {
    console.error('❌ Token verification failed:', error.message);
    res.status(401).json({ error: 'Invalid token: ' + error.message });
  }
};

// Health check
app.get('/', (req, res) => {
  res.json({ 
    message: 'Movie Review API is running!',
    status: 'healthy',
    timestamp: new Date().toISOString()
  });
});

// Test route - check if reviews collection exists
app.get('/api/debug/firestore', async (req, res) => {
  try {
    console.log('🔍 Checking Firestore connection...');
    const reviewsRef = db.collection('reviews');
    const snapshot = await reviewsRef.limit(1).get();
    
    res.json({
      firestore: 'connected',
      reviewsCollection: 'exists',
      totalReviews: snapshot.size,
      message: 'Firestore is working correctly'
    });
  } catch (error) {
    console.error('❌ Firestore check failed:', error);
    res.status(500).json({
      error: 'Firestore connection failed',
      details: error.message
    });
  }
});

// ========== MOVIE ROUTES ==========

app.get('/api/movies/popular', async (req, res) => {
  try {
    console.log('🎬 Fetching popular movies...');
    const response = await axios.get(
      `${TMDB_BASE_URL}/movie/popular?api_key=${TMDB_API_KEY}&language=en-US&page=1`
    );
    res.json(response.data);
  } catch (error) {
    console.error('❌ Popular movies error:', error.message);
    res.status(500).json({ 
      error: 'Failed to fetch popular movies',
      details: error.message 
    });
  }
});

app.get('/api/movies/:id', async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`🎬 Fetching movie ${id}...`);
    
    const response = await axios.get(
      `${TMDB_BASE_URL}/movie/${id}?api_key=${TMDB_API_KEY}&language=en-US`
    );
    res.json(response.data);
  } catch (error) {
    console.error('❌ Movie details error:', error.message);
    res.status(500).json({ 
      error: 'Failed to fetch movie details',
      details: error.message 
    });
  }
});

// ========== REVIEW ROUTES ==========

// Get user's reviews - FIXED
app.get('/api/reviews/user', verifyToken, async (req, res) => {
  try {
    const userId = req.user.uid;
    console.log(`📝 Fetching reviews for user: ${userId}`);
    
    const reviewsRef = db.collection('reviews');
    const snapshot = await reviewsRef
      .where('userId', '==', userId)
      .get();

    const reviews = [];
    snapshot.forEach(doc => {
      const data = doc.data();
      // Handle Firestore timestamps safely
      const createdAt = data.createdAt ? 
        (data.createdAt.toDate ? data.createdAt.toDate().toISOString() : data.createdAt) : 
        new Date().toISOString();
      
      const updatedAt = data.updatedAt ? 
        (data.updatedAt.toDate ? data.updatedAt.toDate().toISOString() : data.updatedAt) : 
        new Date().toISOString();

      reviews.push({ 
        id: doc.id, 
        ...data,
        createdAt,
        updatedAt
      });
    });

    console.log(`✅ Found ${reviews.length} reviews for user`);
    res.json(reviews);
  } catch (error) {
    console.error('❌ User reviews error:', error);
    res.status(500).json({ 
      error: 'Failed to fetch user reviews: ' + error.message
    });
  }
});

// Get reviews for a specific movie - FIXED
app.get('/api/movies/:movieId/reviews', async (req, res) => {
  try {
    const { movieId } = req.params;
    console.log(`📝 Fetching reviews for movie: ${movieId}`);
    
    const reviewsRef = db.collection('reviews');
    const snapshot = await reviewsRef
      .where('movieId', '==', parseInt(movieId))
      .get();

    const reviews = [];
    snapshot.forEach(doc => {
      const data = doc.data();
      const createdAt = data.createdAt ? 
        (data.createdAt.toDate ? data.createdAt.toDate().toISOString() : data.createdAt) : 
        new Date().toISOString();
      
      const updatedAt = data.updatedAt ? 
        (data.updatedAt.toDate ? data.updatedAt.toDate().toISOString() : data.updatedAt) : 
        new Date().toISOString();

      reviews.push({ 
        id: doc.id, 
        ...data,
        createdAt,
        updatedAt
      });
    });

    console.log(`✅ Found ${reviews.length} reviews for movie ${movieId}`);
    res.json(reviews);
  } catch (error) {
    console.error('❌ Movie reviews error:', error);
    res.status(500).json({ 
      error: 'Failed to fetch reviews: ' + error.message
    });
  }
});

// Get user's specific review for a movie - FIXED 404
app.get('/api/reviews/movie/:movieId/user', verifyToken, async (req, res) => {
  try {
    const { movieId } = req.params;
    const userId = req.user.uid;
    console.log(`🔍 Checking user review for movie: ${movieId}`);
    
    const reviewsRef = db.collection('reviews');
    const snapshot = await reviewsRef
      .where('movieId', '==', parseInt(movieId))
      .where('userId', '==', userId)
      .limit(1)
      .get();

    if (snapshot.empty) {
      console.log(`ℹ️ No review found - this is normal for new users`);
      return res.status(200).json(null); // Return null instead of 404
    }

    const doc = snapshot.docs[0];
    const data = doc.data();
    const createdAt = data.createdAt ? 
      (data.createdAt.toDate ? data.createdAt.toDate().toISOString() : data.createdAt) : 
      new Date().toISOString();
    
    const updatedAt = data.updatedAt ? 
      (data.updatedAt.toDate ? data.updatedAt.toDate().toISOString() : data.updatedAt) : 
      new Date().toISOString();

    console.log(`✅ Found user review`);
    res.json({ 
      id: doc.id, 
      ...data,
      createdAt,
      updatedAt
    });
  } catch (error) {
    console.error('❌ User review error:', error);
    res.status(500).json({ 
      error: 'Failed to fetch user review: ' + error.message
    });
  }
});

// Create a new review
app.post('/api/reviews', verifyToken, async (req, res) => {
  try {
    const { movieId, rating, comment, movieTitle } = req.body;
    const userId = req.user.uid;
    const userEmail = req.user.email;
    
    console.log(`📤 Creating review for movie: ${movieId}`);
    
    // Validation
    if (!movieId || !rating || !comment) {
      return res.status(400).json({ error: 'All fields are required' });
    }

    // Create review
    const review = {
      movieId: parseInt(movieId),
      userId,
      userName: userEmail.split('@')[0],
      userEmail,
      rating: parseInt(rating),
      comment: comment.trim(),
      movieTitle: movieTitle || `Movie ${movieId}`,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    const docRef = await db.collection('reviews').add(review);
    
    console.log(`✅ Review created with ID: ${docRef.id}`);
    res.status(201).json({ 
      id: docRef.id, 
      ...review,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
    
  } catch (error) {
    console.error('❌ Create review error:', error);
    res.status(500).json({ 
      error: 'Failed to create review: ' + error.message
    });
  }
});

// Update review
app.put('/api/reviews/:reviewId', verifyToken, async (req, res) => {
  try {
    const { reviewId } = req.params;
    const { rating, comment } = req.body;
    const userId = req.user.uid;

    console.log(`✏️ Updating review: ${reviewId}`);

    // Check if review exists
    const reviewRef = db.collection('reviews').doc(reviewId);
    const reviewDoc = await reviewRef.get();

    if (!reviewDoc.exists) {
      return res.status(404).json({ error: 'Review not found' });
    }

    if (reviewDoc.data().userId !== userId) {
      return res.status(403).json({ error: 'Not authorized' });
    }

    // Update review
    await reviewRef.update({
      rating: parseInt(rating),
      comment: comment.trim(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });

    const updatedDoc = await reviewRef.get();
    const updatedData = updatedDoc.data();
    
    res.json({ 
      id: reviewId,
      ...updatedData,
      updatedAt: new Date().toISOString()
    });
    
  } catch (error) {
    console.error('❌ Update review error:', error);
    res.status(500).json({ 
      error: 'Failed to update review: ' + error.message
    });
  }
});

// Delete review
app.delete('/api/reviews/:reviewId', verifyToken, async (req, res) => {
  try {
    const { reviewId } = req.params;
    const userId = req.user.uid;

    console.log(`🗑️ Deleting review: ${reviewId}`);

    // Check if review exists
    const reviewRef = db.collection('reviews').doc(reviewId);
    const reviewDoc = await reviewRef.get();

    if (!reviewDoc.exists) {
      return res.status(404).json({ error: 'Review not found' });
    }

    if (reviewDoc.data().userId !== userId) {
      return res.status(403).json({ error: 'Not authorized' });
    }

    await reviewRef.delete();
    
    console.log('✅ Review deleted successfully');
    res.json({ 
      message: 'Review deleted successfully',
      id: reviewId 
    });
    
  } catch (error) {
    console.error('❌ Delete review error:', error);
    res.status(500).json({ 
      error: 'Failed to delete review: ' + error.message
    });
  }
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ 
    error: 'Route not found: ' + req.method + ' ' + req.url
  });
});

// Start server
app.listen(PORT, () => {
  console.log(`🚀 Movie Review API Server running on http://localhost:${PORT}`);
  console.log(`📍 Health Check: http://localhost:${PORT}/`);
  console.log(`🔍 Debug: http://localhost:${PORT}/api/debug/firestore`);
});