const express = require('express');
const cors = require('cors');
const proxy = require('express-http-proxy');
const { createApiKeyAuth, createRateLimiter } = require('./middleware');

function createProxyMiddleware(targetUrl, serviceName) {
  return proxy(targetUrl, {
    proxyReqPathResolver: (req) => req.originalUrl,
    proxyReqOptDecorator: (proxyReqOpts, srcReq) => {
      proxyReqOpts.headers['x-forwarded-host'] = srcReq.get('host') || 'localhost:3000';
      proxyReqOpts.headers['x-forwarded-proto'] = srcReq.protocol || 'http';
      return proxyReqOpts;
    },
    proxyErrorHandler: (err, res, next) => {
      if (res.headersSent) return next(err);
      console.error(`[api-gateway] Upstream error (${serviceName}): ${err.message}`);
      return res.status(502).json({
        error: `Bad Gateway: ${serviceName} is currently unavailable.`,
        details: err.message,
      });
    },
  });
}

function createApp({
  linkServiceUrl = process.env.LINK_SERVICE_URL || 'http://localhost:3001',
  analyticsServiceUrl = process.env.ANALYTICS_SERVICE_URL || 'http://localhost:3002',
  apiKey = process.env.API_KEY || 'csi303-secret-key',
  rateLimitWindowMs = Number(process.env.RATE_LIMIT_WINDOW_MS) || 60_000,
  rateLimitMax = Number(process.env.RATE_LIMIT_MAX) || 100,
} = {}) {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    cors({
      origin: '*',
      methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'x-api-key', 'Authorization'],
    })
  );

  // Request logger
  app.use((req, _res, next) => {
    console.log(`[api-gateway] ${req.method} ${req.originalUrl}`);
    next();
  });

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'api-gateway',
      upstream: {
        linkService: linkServiceUrl,
        analyticsService: analyticsServiceUrl,
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/', (_req, res) => {
    res.json({
      name: 'CSI303 URL Shortener & Link Analytics API Gateway',
      version: '1.0.0',
      routes: {
        shorten: 'POST /shorten (protected)',
        links: 'GET /links, DELETE /links/:code (protected)',
        stats: 'GET /stats/:code (protected)',
        redirect: 'GET /:code (public)',
        health: 'GET /health (public)',
      },
    });
  });

  app.get('/favicon.ico', (_req, res) => res.status(204).end());

  app.use(createRateLimiter({ windowMs: rateLimitWindowMs, max: rateLimitMax }));
  app.use(createApiKeyAuth(apiKey));

  const analyticsProxy = createProxyMiddleware(analyticsServiceUrl, 'analytics-service');
  const linkProxy = createProxyMiddleware(linkServiceUrl, 'link-service');

  // Route /stats/* and /stats to analytics-service
  app.use('/stats', analyticsProxy);

  // Route /shorten and /links/* to link-service
  app.use('/shorten', linkProxy);
  app.use('/links', linkProxy);

  // Route /:code redirects to link-service
  app.get('/:code', linkProxy);

  return app;
}

module.exports = { createApp };
