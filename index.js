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

  
   const db = client.db('safehome');
   const authDb = client.db('safehome_db');

   // Collections
   const propertiesCollection = db.collection('properties');
   const bookingsCollection = db.collection('bookings');
   const favoritesCollection = db.collection('favorites');
   const usersCollection = authDb.collection('user');

    // Test route
    app.get('/', (req, res) => {
      res.send('SafeHome Server Running!');
    });


    // ===== PROPERTY ROUTES =====
    
    // GET all approved properties (booked data removed)
    app.get('/properties', async (req, res) => {
      const approvedBookings = await bookingsCollection
        .find({ status: 'approved' }, { projection: { propertyId: 1 } })
        .toArray();

      const bookedIds = approvedBookings.map(b => new ObjectId(b.propertyId));

      const result = await propertiesCollection.find({
        status: 'approved',
        _id: { $nin: bookedIds }
      }).toArray();

      res.send(result);
    });

    // GET properties by owner email
    app.get('/properties/owner/:email', async (req, res) => {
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

    // GET bookings by owner email
    app.get('/bookings/owner/:email', async (req, res) => {
      const email = req.params.email;
      const properties = await propertiesCollection.find({ ownerEmail: email }).toArray();
      const propertyIds = properties.map(p => p._id.toString());
      const result = await bookingsCollection.find({ propertyId: { $in: propertyIds } }).toArray();
      res.send(result);
    });

    // GET bookings by user email
      app.get('/bookings/:email', async (req, res) => {
      const email = req.params.email;
      const result = await bookingsCollection.find({ tenantEmail: email }).toArray();
      res.send(result);
    });   


    // PATCH booking status
    app.patch('/bookings/:id', async (req, res) => {
      const id = req.params.id;
      const result = await bookingsCollection.updateOne(
        { _id: new ObjectId(id) },
        { $set: req.body }
      );
      res.send(result);
    });


    // POST add favorite
    app.post('/favorites', async (req, res) => {
    const favorite = req.body;
    favorite.createdAt = new Date();
    const result = await favoritesCollection.insertOne(favorite);
    res.send(result);
    });

    // GET favorites by email
    app.get('/favorites/:email', async (req, res) => {
    const email = req.params.email;
    const result = await favoritesCollection.find({ tenantEmail: email }).toArray();
    res.send(result);
    });

    // DELETE favorite
    app.delete('/favorites/:id', async (req, res) => {
    const result = await favoritesCollection.deleteOne({ _id: new ObjectId(req.params.id) });
    res.send(result);
    });


    // ===== ADMIN ROUTES =====

    // GET all users
    app.get('/users', async (req, res) => {
      const result = await usersCollection.find().toArray();
      res.send(result);
    });

    // PATCH user role
    app.patch('/users/:id', async (req, res) => {
      const result = await usersCollection.updateOne(
        { _id: new ObjectId(req.params.id) },
        { $set: { role: req.body.role } }
      );
      res.send(result);
    });

    // GET all properties (admin)
    app.get('/admin/properties', async (req, res) => {
      const result = await propertiesCollection.find().toArray();
      res.send(result);
    });

    // PATCH property status (approve/reject)
    app.patch('/admin/properties/:id', async (req, res) => {
      const result = await propertiesCollection.updateOne(
        { _id: new ObjectId(req.params.id) },
        { $set: req.body }
      );
      res.send(result);
    });

    // DELETE property
    app.delete('/properties/:id', async (req, res) => {
      const result = await propertiesCollection.deleteOne({ _id: new ObjectId(req.params.id) });
      res.send(result);
    });

    // GET all bookings (admin)
    app.get('/admin/bookings', async (req, res) => {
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