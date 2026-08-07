import dns from 'dns'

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
  origin: "*",
  credentials: true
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
    // await client.connect();
    console.log("Connected to MongoDB!");

    const db = client.db('safehome');
    const authDb = client.db('safehome_db');

    const propertiesCollection = db.collection('properties');
    const bookingsCollection = db.collection('bookings');
    const favoritesCollection = db.collection('favorites');
    const usersCollection = authDb.collection('user');

    app.get('/', (req, res) => res.send('SafeHome Server Running!'));

    app.post('/jwt', (req, res) => {
      const token = jwt.sign(req.body, process.env.JWT_SECRET, { expiresIn: '7d' });
      res.send({ token });
    });

    // ===== PROPERTY ROUTES =====

    app.get('/properties', async (req, res) => {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 6;
      const skip = (page - 1) * limit;

      const approvedBookings = await bookingsCollection
        .find({ status: 'approved' }, { projection: { propertyId: 1 } })
        .toArray();
      const bookedIds = approvedBookings.map(b => new ObjectId(b.propertyId));

      const total = await propertiesCollection.countDocuments({
        status: 'approved', _id: { $nin: bookedIds }
      });

      const result = await propertiesCollection.find({
        status: 'approved', _id: { $nin: bookedIds }
      }).sort({ createdAt: -1 }) // ← add করো
        .skip(skip)
        .limit(limit)
        .toArray(); //for get recent post on top

      res.send({ properties: result, total, page, totalPages: Math.ceil(total / limit) });
    });

    app.get('/properties/owner/:email', verifyToken, verifyOwner, async (req, res) => {
      const result = await propertiesCollection.find({ ownerEmail: req.params.email }).toArray();
      res.send(result);
    });

    app.get('/properties/:id', async (req, res) => {
      const result = await propertiesCollection.findOne({ _id: new ObjectId(req.params.id) });
      res.send(result);
    });

    app.post('/properties', verifyToken, verifyOwner, async (req, res) => {
      const property = { ...req.body, status: 'pending', createdAt: new Date() };
      const result = await propertiesCollection.insertOne(property);
      res.send(result);
    });

    app.delete('/properties/:id', verifyToken, async (req, res) => {
      const result = await propertiesCollection.deleteOne({ _id: new ObjectId(req.params.id) });
      res.send(result);
    });

    // PATCH update property by owner
    app.patch('/properties/:id', verifyToken, verifyOwner, async (req, res) => {
      const result = await propertiesCollection.updateOne(
        { _id: new ObjectId(req.params.id) },
        { $set: req.body }
      );
      res.send(result);
    });

    // ===== BOOKING ROUTES =====

    app.post('/bookings', verifyToken, async (req, res) => {
      const booking = { ...req.body, status: 'pending', createdAt: new Date() };
      const result = await bookingsCollection.insertOne(booking);
      res.send(result);
    });

    // GET owner monthly earnings
    app.get('/bookings/owner-earnings/:email', verifyToken, verifyOwner, async (req, res) => {
      const email = req.params.email;
      const properties = await propertiesCollection.find({ ownerEmail: email }).toArray();
      const propertyIds = properties.map(p => p._id.toString());

      const bookings = await bookingsCollection.find({
        propertyId: { $in: propertyIds },
        status: 'approved'
      }).toArray();

      const monthly = {};
      bookings.forEach(b => {
        const key = new Date(b.createdAt).toLocaleString('en', { month: 'short' });
        monthly[key] = (monthly[key] || 0) + Number(b.rent);
      });

      const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      const chartData = months.map(m => ({ month: m, earnings: monthly[m] || 0 }));

      res.send({
        totalEarnings: bookings.reduce((sum, b) => sum + Number(b.rent), 0),
        totalBookings: bookings.length,
        totalProperties: properties.length,
        chartData,
      });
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
      const result = await bookingsCollection.find({ tenantEmail: req.params.email }).toArray();
      res.send(result);
    });

    app.patch('/bookings/:id', verifyToken, async (req, res) => {
      const result = await bookingsCollection.updateOne(
        { _id: new ObjectId(req.params.id) },
        { $set: req.body }
      );
      res.send(result);
    });

    // ===== FAVORITE ROUTES =====

    app.post('/favorites', verifyToken, async (req, res) => {
      const favorite = { ...req.body, createdAt: new Date() };
      const result = await favoritesCollection.insertOne(favorite);
      res.send(result);
    });

    app.get('/favorites/:email', verifyToken, async (req, res) => {
      const result = await favoritesCollection.find({ tenantEmail: req.params.email }).toArray();
      res.send(result);
    });

    app.delete('/favorites/:id', verifyToken, async (req, res) => {
      const result = await favoritesCollection.deleteOne({ _id: new ObjectId(req.params.id) });
      res.send(result);
    });

    // ===== ADMIN ROUTES =====

    app.get('/users', verifyToken, verifyAdmin, async (req, res) => {
      const result = await usersCollection.find().toArray();
      res.send(result);
    });

    app.patch('/users/:id', verifyToken, verifyAdmin, async (req, res) => {
      const result = await usersCollection.updateOne(
        { _id: new ObjectId(req.params.id) },
        { $set: { role: req.body.role } }
      );
      res.send(result);
    });

   app.get('/admin/properties', verifyToken, verifyAdmin, async (req, res) => {
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 10;
      const skip = (page - 1) * limit;
      const total = await propertiesCollection.countDocuments();
      const result = await propertiesCollection
        .find()
        .sort({ createdAt: -1 })  // ← এটা add করো
        .skip(skip)
        .limit(limit)
        .toArray();
      res.send({ properties: result, total, totalPages: Math.ceil(total / limit) });
    });

    app.patch('/admin/properties/:id', verifyToken, verifyAdmin, async (req, res) => {
      const result = await propertiesCollection.updateOne(
        { _id: new ObjectId(req.params.id) },
        { $set: req.body }
      );
      res.send(result);
    });

    app.get('/admin/bookings', verifyToken, verifyAdmin, async (req, res) => {
      const result = await bookingsCollection.find().toArray();
      res.send(result);
    });

    // GET admin monthly earnings
    app.get('/admin/earnings', verifyToken, verifyAdmin, async (req, res) => {
      const bookings = await bookingsCollection.find({ paymentStatus: 'paid' }).toArray();

      const monthly = {};
      bookings.forEach(b => {
        const key = new Date(b.createdAt).toLocaleString('en', { month: 'short' });
        monthly[key] = (monthly[key] || 0) + Number(b.rent);
      });

      const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      const chartData = months.map(m => ({ month: m, earnings: monthly[m] || 0 }));

      res.send({
        totalEarnings: bookings.reduce((sum, b) => sum + Number(b.rent), 0),
        chartData,
      });
    });

  } finally {
    // await client.close();
  }
}

run().catch(console.dir);

app.listen(port, () => {
  console.log(`SafeHome server running on port ${port}`);
});