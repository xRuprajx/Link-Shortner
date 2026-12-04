const { MongoClient } = require('mongodb');

const MONGO_URI = process.env.MONGO_URI || 'mongodb://localhost:27017';
const DB_NAME = process.env.MONGO_DB_NAME || 'url_shortener';
const MAX_POOL_SIZE = Number(process.env.MONGO_MAX_POOL_SIZE) || 20;

const POOL_CONFIG = {
  maxPoolSize: MAX_POOL_SIZE,
  minPoolSize: 2,
  serverSelectionTimeoutMS: 5000,
  socketTimeoutMS: 10000,
};

let client = null;
let db = null;

async function connectToDb(retries = 10, delayMs = 3000) {
  if (db) return db;

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      client = new MongoClient(MONGO_URI, POOL_CONFIG);
      await client.connect();
      db = client.db(DB_NAME);

      const clicks = db.collection('clicks');
      await clicks.createIndex({ code: 1, timestamp: -1 });
      await clicks.createIndex({ date: 1, code: 1 });
      await clicks.createIndex({ timestamp: -1 });

      console.log(`[analytics-service] Connected to MongoDB (${DB_NAME}) with maxPoolSize=${MAX_POOL_SIZE}`);
      return db;
    } catch (err) {
      console.error(`[analytics-service] MongoDB connection attempt ${attempt}/${retries} failed: ${err.message}`);
      if (client) {
        await client.close().catch(() => {});
        client = null;
      }
      if (attempt === retries) throw err;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

function getClicksCollection() {
  if (!db) {
    throw new Error('Database not initialized');
  }
  return db.collection('clicks');
}

async function pingDb() {
  if (!db) return false;
  try {
    await db.command({ ping: 1 });
    return true;
  } catch {
    return false;
  }
}

async function closeDb() {
  if (client) {
    await client.close();
    client = null;
    db = null;
  }
}

module.exports = {
  POOL_CONFIG,
  connectToDb,
  getClicksCollection,
  pingDb,
  closeDb,
};
