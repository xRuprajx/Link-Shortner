const crypto = require('crypto');
const express = require('express');
const cors = require('cors');

const BASE62_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const RESERVED_CODES = new Set(['shorten', 'links', 'health', 'stats', 'favicon.ico', 'api']);
const CUSTOM_CODE_REGEX = /^[a-zA-Z0-9_-]{3,24}$/;

function generateShortCode(length = 6) {
  const bytes = crypto.randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += BASE62_ALPHABET[bytes[i] % BASE62_ALPHABET.length];
  }
  return code;
}

function isValidHttpUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function buildShortUrl(req, code, publicBaseUrl) {
  if (publicBaseUrl) {
    return `${publicBaseUrl.replace(/\/+$/, '')}/${code}`;
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000';
  return `${proto}://${host}/${code}`;
}

function dispatchAnalyticsClick({ analyticsUrl, fetchImpl, payload }) {
  const target = `${analyticsUrl.replace(/\/+$/, '')}/track`;
  const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout
    ? AbortSignal.timeout(2500)
    : undefined;

  // Fire-and-forget async tracking so redirect latency is unaffected
  Promise.resolve(
    fetchImpl(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    })
  )
    .then((res) => {
      if (!res.ok) {
        console.warn(`[link-service] Analytics service responded ${res.status} for code=${payload.code}`);
      }
    })
    .catch((err) => {
      console.warn(`[link-service] Failed to send click event for code=${payload.code}: ${err.message}`);
    });
}

function createApp({
  getCollection,
  ping,
  analyticsUrl = process.env.ANALYTICS_SERVICE_URL || 'http://localhost:3002',
  publicBaseUrl = process.env.PUBLIC_BASE_URL || '',
  maxPoolSize = Number(process.env.MONGO_MAX_POOL_SIZE) || 20,
  fetchImpl = global.fetch,
}) {
  const app = express();
  app.set('trust proxy', true);
  app.use(cors());
  app.use(express.json());

  app.get('/health', async (_req, res) => {
    const connected = await ping();
    const statusCode = connected ? 200 : 503;
    res.status(statusCode).json({
      status: connected ? 'ok' : 'degraded',
      service: 'link-service',
      db: connected ? 'connected' : 'disconnected',
      maxPoolSize,
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/shorten', async (req, res) => {
    try {
      const rawUrl = req.body?.url || req.body?.originalUrl;
      const customCode = req.body?.customCode?.trim();
      const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 120) : '';

      if (!isValidHttpUrl(rawUrl)) {
        return res.status(400).json({
          error: 'Invalid URL. Please provide a valid http:// or https:// URL.',
        });
      }

      const originalUrl = rawUrl.trim();
      const collection = getCollection();

      if (customCode) {
        if (!CUSTOM_CODE_REGEX.test(customCode) || RESERVED_CODES.has(customCode.toLowerCase())) {
          return res.status(400).json({
            error: 'Custom code must be 3-24 characters (letters, numbers, - or _) and not reserved.',
          });
        }
        const doc = {
          code: customCode,
          originalUrl,
          title,
          isCustom: true,
          createdAt: new Date(),
        };
        try {
          await collection.insertOne(doc);
        } catch (err) {
          if (err.code === 11000) {
            return res.status(409).json({ error: `Short code "${customCode}" is already in use.` });
          }
          throw err;
        }
        return res.status(201).json({
          code: doc.code,
          originalUrl: doc.originalUrl,
          title: doc.title,
          shortUrl: buildShortUrl(req, doc.code, publicBaseUrl),
          createdAt: doc.createdAt,
        });
      }

      // Generate unique random short code with collision retries
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = generateShortCode(6);
        if (RESERVED_CODES.has(code.toLowerCase())) continue;

        const doc = {
          code,
          originalUrl,
          title,
          isCustom: false,
          createdAt: new Date(),
        };
        try {
          await collection.insertOne(doc);
          return res.status(201).json({
            code: doc.code,
            originalUrl: doc.originalUrl,
            title: doc.title,
            shortUrl: buildShortUrl(req, doc.code, publicBaseUrl),
            createdAt: doc.createdAt,
          });
        } catch (err) {
          if (err.code !== 11000) throw err;
        }
      }

      return res.status(500).json({ error: 'Unable to allocate unique short code. Please retry.' });
    } catch (err) {
      console.error('[link-service] POST /shorten error:', err);
      return res.status(500).json({ error: 'Internal server error creating short link.' });
    }
  });

  app.get('/links', async (req, res) => {
    try {
      const collection = getCollection();
      const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

      const filter = search
        ? {
            $or: [
              { code: { $regex: search, $options: 'i' } },
              { originalUrl: { $regex: search, $options: 'i' } },
              { title: { $regex: search, $options: 'i' } },
            ],
          }
        : {};

      const [docs, total] = await Promise.all([
        collection.find(filter, { projection: { _id: 0 } }).sort({ createdAt: -1 }).limit(limit).toArray(),
        collection.countDocuments(filter),
      ]);

      const links = docs.map((doc) => ({
        ...doc,
        shortUrl: buildShortUrl(req, doc.code, publicBaseUrl),
      }));

      return res.json({ links, total });
    } catch (err) {
      console.error('[link-service] GET /links error:', err);
      return res.status(500).json({ error: 'Internal server error fetching links.' });
    }
  });

  app.delete('/links/:code', async (req, res) => {
    try {
      const { code } = req.params;
      const collection = getCollection();
      const result = await collection.deleteOne({ code });

      if (result.deletedCount === 0) {
        return res.status(404).json({ error: 'Short link not found.', code });
      }

      return res.json({ deleted: true, code });
    } catch (err) {
      console.error('[link-service] DELETE /links/:code error:', err);
      return res.status(500).json({ error: 'Internal server error deleting link.' });
    }
  });

  app.get('/:code', async (req, res) => {
    try {
      const { code } = req.params;
      const collection = getCollection();
      const link = await collection.findOne({ code });

      if (!link) {
        return res.status(404).json({ error: 'Short link not found.', code });
      }

      dispatchAnalyticsClick({
        analyticsUrl,
        fetchImpl,
        payload: {
          code: link.code,
          originalUrl: link.originalUrl,
          userAgent: req.headers['user-agent'] || 'Unknown',
          ip: req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip || 'unknown',
          referer: req.headers.referer || req.headers.referrer || 'direct',
          timestamp: new Date().toISOString(),
        },
      });

      return res.redirect(302, link.originalUrl);
    } catch (err) {
      console.error('[link-service] GET /:code error:', err);
      return res.status(500).json({ error: 'Internal server error during redirect.' });
    }
  });

  return app;
}

module.exports = {
  createApp,
  generateShortCode,
  isValidHttpUrl,
};
