const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createApp } = require('../src/app');

function startMockUpstream(routes) {
  const app = express();
  app.use(express.json());
  for (const [method, path, handler] of routes) {
    app[method](path, handler);
  }
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}` });
    });
  });
}

describe('api-gateway', () => {
  it('enforces API key auth, rate limiting, and proxies routes to link and analytics services', async () => {
    const linkMock = await startMockUpstream([
      ['post', '/shorten', (req, res) => res.status(201).json({ code: 'abc123', url: req.body.url })],
      ['get', '/links', (_req, res) => res.json({ links: [{ code: 'abc123' }], total: 1 })],
      ['get', '/:code', (req, res) => res.redirect(302, `https://example.com/${req.params.code}`)],
    ]);

    const analyticsMock = await startMockUpstream([
      ['get', '/stats/:code', (req, res) => res.json({ code: req.params.code, totalClicks: 7 })],
    ]);

    const gatewayApp = createApp({
      linkServiceUrl: linkMock.url,
      analyticsServiceUrl: analyticsMock.url,
      apiKey: 'test-key-123',
      rateLimitWindowMs: 60_000,
      rateLimitMax: 5,
    });

    const gatewayServer = await new Promise((resolve) => {
      const s = gatewayApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    const gatewayUrl = `http://127.0.0.1:${gatewayServer.address().port}`;

    try {
      // Health check is public
      const healthRes = await fetch(`${gatewayUrl}/health`);
      assert.equal(healthRes.status, 200);

      // Missing API key on protected route returns 401
      const unauthRes = await fetch(`${gatewayUrl}/links`);
      assert.equal(unauthRes.status, 401);

      // Public redirect /:code works without API key
      const redirectRes = await fetch(`${gatewayUrl}/abc123`, { redirect: 'manual' });
      assert.equal(redirectRes.status, 302);
      assert.equal(redirectRes.headers.get('location'), 'https://example.com/abc123');

      // Authorized POST /shorten proxies to link-service
      const shortenRes = await fetch(`${gatewayUrl}/shorten`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': 'test-key-123' },
        body: JSON.stringify({ url: 'https://example.com' }),
      });
      assert.equal(shortenRes.status, 201);
      const shortenBody = await shortenRes.json();
      assert.equal(shortenBody.code, 'abc123');

      // Authorized GET /stats/:code proxies to analytics-service (request #2 for test-key-123)
      const statsRes = await fetch(`${gatewayUrl}/stats/abc123`, {
        headers: { 'x-api-key': 'test-key-123' },
      });
      assert.equal(statsRes.status, 200);
      const statsBody = await statsRes.json();
      assert.equal(statsBody.totalClicks, 7);

      // Exhaust remaining 3 requests for test-key-123 (rateLimitMax = 5), then 6th returns 429
      for (let i = 0; i < 3; i++) {
        const okRes = await fetch(`${gatewayUrl}/stats/abc123`, {
          headers: { 'x-api-key': 'test-key-123' },
        });
        assert.equal(okRes.status, 200);
      }
      const limitedRes = await fetch(`${gatewayUrl}/stats/abc123`, {
        headers: { 'x-api-key': 'test-key-123' },
      });
      assert.equal(limitedRes.status, 429);
    } finally {
      await new Promise((r) => gatewayServer.close(r));
      await new Promise((r) => linkMock.server.close(r));
      await new Promise((r) => analyticsMock.server.close(r));
    }
  });
});
