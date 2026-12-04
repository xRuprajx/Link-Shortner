const rateLimit = require('express-rate-limit');

const PROTECTED_PREFIXES = ['/shorten', '/links', '/stats'];

function isProtectedPath(path) {
  return PROTECTED_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`)
  );
}

function extractApiKey(req) {
  const headerKey = req.headers['x-api-key'];
  if (typeof headerKey === 'string' && headerKey.trim()) {
    return headerKey.trim();
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return '';
}

function createApiKeyAuth(expectedKey) {
  return (req, res, next) => {
    if (req.method === 'OPTIONS') return next();

    const requiresAuth = isProtectedPath(req.path) || req.method !== 'GET';
    if (!requiresAuth) {
      return next();
    }

    const providedKey = extractApiKey(req);
    if (!providedKey || providedKey !== expectedKey) {
      return res.status(401).json({
        error: 'Unauthorized: missing or invalid API key.',
        hint: 'Pass a valid x-api-key header.',
      });
    }

    return next();
  };
}

function createRateLimiter({
  windowMs = Number(process.env.RATE_LIMIT_WINDOW_MS) || 60_000,
  max = Number(process.env.RATE_LIMIT_MAX) || 100,
} = {}) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.path === '/health' || req.method === 'OPTIONS',
    keyGenerator: (req) => extractApiKey(req) || req.ip || 'anonymous',
    handler: (_req, res) => {
      res.status(429).json({
        error: 'Too many requests. Rate limit exceeded.',
        windowMs,
        maxRequests: max,
      });
    },
  });
}

module.exports = {
  isProtectedPath,
  extractApiKey,
  createApiKeyAuth,
  createRateLimiter,
};
