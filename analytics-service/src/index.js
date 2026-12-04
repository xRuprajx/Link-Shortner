const { connectToDb, getClicksCollection, pingDb, closeDb, POOL_CONFIG } = require('./db');
const { createApp } = require('./app');

const PORT = Number(process.env.PORT) || 3002;

async function start() {
  await connectToDb();

  const app = createApp({
    getCollection: getClicksCollection,
    ping: pingDb,
    maxPoolSize: POOL_CONFIG.maxPoolSize,
  });

  const server = app.listen(PORT, () => {
    console.log(`[analytics-service] Listening on port ${PORT}`);
  });

  const shutdown = async (signal) => {
    console.log(`[analytics-service] Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await closeDb();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  console.error('[analytics-service] Fatal startup error:', err);
  process.exit(1);
});
