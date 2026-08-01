const dns = require('dns');
dns.setServers(['8.8.8.8', '8.8.4.4']);  

import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import jwt from 'jsonwebtoken';
import { MongoClient, ServerApiVersion, ObjectId } from 'mongodb';
import Stripe from 'stripe';

dotenv.config();

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);


const app = express();
const port = process.env.PORT || 5000;

app.use(cors({
  origin: ['http://localhost:3000'],
  credentials: true,
}));
app.use(express.json());

// JWT Middleware
const verifyToken = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).send({ message: 'Unauthorized' });
  jwt.verify(token, process.env.JWT_SECRET, (err, decoded) => {
    if (err) return res.status(403).send({ message: 'Forbidden' });
    req.user = decoded;
    next();
  });
};

const verifyAdmin = (req, res, next) => {
  if (req.user?.role !== 'admin') return res.status(403).send({ message: 'Forbidden' });
  next();
};

const verifyOwner = (req, res, next) => {
  if (req.user?.role !== 'Owner' && req.user?.role !== 'admin')
    return res.status(403).send({ message: 'Forbidden' });
  next();
};

// POST create payment intent
app.post('/create-payment-intent', verifyToken, async (req, res) => {
  const { amount } = req.body;
  const paymentIntent = await stripe.paymentIntents.create({
    amount: amount * 100, // cents
    currency: 'usd',
  });
  res.send({ clientSecret: paymentIntent.client_secret });
});

// MongoDB
const uri = process.env.MONGODB_URI;
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});

async function run() {
  try {
    await client.connect();
    console.log("Connected to MongoDB!");

    const db = client.db('safehome');
    const authDb = client.db('safehome_db');

    const propertiesCollection = db.collection('properties');
    const bookingsCollection = db.collection('bookings');
    const favoritesCollection = db.collection('favorites');
    const usersCollection = authDb.collection('user');

    // Test route
    app.get('/', (req, res) => {
      res.send('SafeHome Server Running!');
    });

    // POST generate JWT token
    app.post('/jwt', (req, res) => {
      const user = req.body;
      const token = jwt.sign(user, process.env.JWT_SECRET, { expiresIn: '7d' });
      res.send({ token });
    });

    // ===== PROPERTY ROUTES =====

    // GET all approved properties with pagination
    app.get('/properties', async (req, res) => {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 6;
      const skip = (page - 1) * limit;

      const approvedBookings = await bookingsCollection
        .find({ status: 'approved' }, { projection: { propertyId: 1 } })
        .toArray();
      const bookedIds = approvedBookings.map(b => new ObjectId(b.propertyId));

      const total = await propertiesCollection.countDocuments({
        status: 'approved',
        _id: { $nin: bookedIds }
      });

      const result = await propertiesCollection.find({
        status: 'approved',
        _id: { $nin: bookedIds }
      }).skip(skip).limit(limit).toArray();

      res.send({
        properties: result,
        total,
        page,
        totalPages: Math.ceil(total / limit)
      });
    });

    // GET properties by owner email
    app.get('/properties/owner/:email', verifyToken, verifyOwner, async (req, res) => {
      const email = req.params.email;
      const result = await propertiesCollection.find({ ownerEmail: email }).toArray();
      res.send(result);
    });

    // GET single property
    app.get('/properties/:id', async (req, res) => {
      const id = req.params.id;
      const result = await propertiesCollection.findOne({ _id: new ObjectId(id) });
      res.send(result);
    });

    // POST add property
    app.post('/properties', verifyToken, verifyOwner, async (req, res) => {
      const property = req.body;
      property.status = 'pending';
      property.createdAt = new Date();
      const result = await propertiesCollection.insertOne(property);
      res.send(result);
    });

    // DELETE property
    app.delete('/properties/:id', verifyToken, async (req, res) => {
      const result = await propertiesCollection.deleteOne({ _id: new ObjectId(req.params.id) });
      res.send(result);
    });

    // ===== BOOKING ROUTES =====

    // POST create booking
    app.post('/bookings', verifyToken, async (req, res) => {
      const booking = req.body;
      booking.status = 'pending';
      booking.createdAt = new Date();
      const result = await bookingsCollection.insertOne(booking);
      res.send(result);
    });

    // GET bookings by owner email
    app.get('/bookings/owner/:email', verifyToken, verifyOwner, async (req, res) => {
      const email = req.params.email;
      const properties = await propertiesCollection.find({ ownerEmail: email }).toArray();
      const propertyIds = properties.map(p => p._id.toString());
      const result = await bookingsCollection.find({ propertyId: { $in: propertyIds } }).toArray();
      res.send(result);
    });

    // GET bookings by user email
    app.get('/bookings/:email', verifyToken, async (req, res) => {
      const email = req.params.email;
      const result = await bookingsCollection.find({ tenantEmail: email }).toArray();
      res.send(result);
    });

    // PATCH booking status
    app.patch('/bookings/:id', verifyToken, async (req, res) => {
      const id = req.params.id;
      const result = await bookingsCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: req.body }
      );
      res.send(result);
    });

    // ===== FAVORITE ROUTES =====

    // POST add favorite
    app.post('/favorites', verifyToken, async (req, res) => {
      const favorite = req.body;
      favorite.createdAt = new Date();
      const result = await favoritesCollection.insertOne(favorite);
      res.send(result);
    });

    // GET favorites by email
    app.get('/favorites/:email', verifyToken, async (req, res) => {
      const email = req.params.email;
      const result = await favoritesCollection.find({ tenantEmail: email }).toArray();
      res.send(result);
    });

    // DELETE favorite
    app.delete('/favorites/:id', verifyToken, async (req, res) => {
      const result = await favoritesCollection.deleteOne({ _id: new ObjectId(req.params.id) });
      res.send(result);
    });

    // ===== ADMIN ROUTES =====

    // GET all users
    app.get('/users', verifyToken, verifyAdmin, async (req, res) => {
      const result = await usersCollection.find().toArray();
      res.send(result);
    });

    // PATCH user role
    app.patch('/users/:id', verifyToken, verifyAdmin, async (req, res) => {
      const result = await usersCollection.updateOne(
        { _id: new ObjectId(req.params.id) },
        { $set: { role: req.body.role } }
      );
      res.send(result);
    });

    // GET all properties (admin) with pagination
    app.get('/admin/properties', verifyToken, verifyAdmin, async (req, res) => {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 10;
      const skip = (page - 1) * limit;    
      const total = await propertiesCollection.countDocuments();
      const result = await propertiesCollection.find().skip(skip).limit(limit).toArray();
      res.send({ properties: result, total, totalPages: Math.ceil(total / limit) });
    });

    // PATCH property status (approve/reject)
    app.patch('/admin/properties/:id', verifyToken, verifyAdmin, async (req, res) => {
      const result = await propertiesCollection.updateOne(
        { _id: new ObjectId(req.params.id) },
        { $set: req.body }
      );
      res.send(result);
    });

    // GET all bookings (admin)
    app.get('/admin/bookings', verifyToken, verifyAdmin, async (req, res) => {
      const result = await bookingsCollection.find().toArray();
      res.send(result);
    });

  } finally {
    // await client.close();
  }
}

run().catch(console.dir);

app.listen(port, () => {
  console.log(`SafeHome server running on port ${port}`);
});