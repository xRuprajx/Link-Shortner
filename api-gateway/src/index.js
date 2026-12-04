const { createApp } = require('./app');

const PORT = Number(process.env.PORT) || 3000;

const app = createApp();
const server = app.listen(PORT, () => {
  console.log(`[api-gateway] Listening on port ${PORT}`);
});

const shutdown = (signal) => {
  console.log(`[api-gateway] Received ${signal}, shutting down gracefully...`);
  server.close(() => {
    process.exit(0);
  });
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
