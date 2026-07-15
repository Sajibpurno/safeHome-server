import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { MongoClient, ServerApiVersion, ObjectId } from 'mongodb';

dotenv.config();

const app = express();
const port = process.env.PORT || 5000;

// Middleware
app.use(cors({
  origin: ['http://localhost:3000'],
  credentials: true,
}));
app.use(express.json());``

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

    // Collections
    const db = client.db('safehome');
    const propertiesCollection = db.collection('properties');
    const bookingsCollection = db.collection('bookings');
    const usersCollection = db.collection('users');

    // Test route
    app.get('/', (req, res) => {
      res.send('SafeHome Server Running!');
    });

    // ===== PROPERTY ROUTES =====

    // GET all approved properties
    app.get('/properties', async (req, res) => {
      const result = await propertiesCollection.find({ status: 'approved' }).toArray();
      res.send(result);
    });

    // GET single property
    app.get('/properties/:id', async (req, res) => {
      const id = req.params.id;
      const result = await propertiesCollection.findOne({ _id: new ObjectId(id) });
      res.send(result);
    });

    // POST add property
    app.post('/properties', async (req, res) => {
      const property = req.body;
      property.status = 'pending';
      property.createdAt = new Date();
      const result = await propertiesCollection.insertOne(property);
      res.send(result);
    });

    // ===== BOOKING ROUTES =====

    // POST create booking
    app.post('/bookings', async (req, res) => {
      const booking = req.body;
      booking.status = 'pending';
      booking.createdAt = new Date();
      const result = await bookingsCollection.insertOne(booking);
      res.send(result);
    });

    // GET bookings by user email
    app.get('/bookings/:email', async (req, res) => {
      const email = req.params.email;
      const result = await bookingsCollection.find({ tenantEmail: email }).toArray();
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