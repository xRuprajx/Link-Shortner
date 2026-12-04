const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');

function createMockCollection() {
  const docs = [];
  return {
    async insertOne(doc) {
      if (docs.some((d) => d.code === doc.code)) {
        const err = new Error('Duplicate key');
        err.code = 11000;
        throw err;
      }
      docs.push({ ...doc });
      return { insertedId: doc.code };
    },
    async findOne(query) {
      return docs.find((d) => d.code === query.code) || null;
    },
    find(filter = {}) {
      let matched = [...docs];
      if (filter.$or) {
        const regex = new RegExp(filter.$or[0].code.$regex, 'i');
        matched = matched.filter(
          (d) => regex.test(d.code) || regex.test(d.originalUrl) || regex.test(d.title || '')
        );
      }
      return {
        sort() {
          return this;
        },
        limit(n) {
          matched = matched.slice(0, n);
          return this;
        },
        async toArray() {
          return matched;
        },
      };
    },
    async countDocuments() {
      return docs.length;
    },
    async deleteOne(query) {
      const idx = docs.findIndex((d) => d.code === query.code);
      if (idx === -1) return { deletedCount: 0 };
      docs.splice(idx, 1);
      return { deletedCount: 1 };
    },
  };
}

async function withServer(app, fn) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

describe('link-service', () => {
  it('returns health status 200 when connected and 503 when disconnected', async () => {
    let healthy = true;
    const app = createApp({
      getCollection: () => createMockCollection(),
      ping: async () => healthy,
    });

    await withServer(app, async (baseUrl) => {
      const okRes = await fetch(`${baseUrl}/health`);
      assert.equal(okRes.status, 200);
      const okBody = await okRes.json();
      assert.equal(okBody.status, 'ok');
      assert.equal(okBody.maxPoolSize, 20);

      healthy = false;
      const failRes = await fetch(`${baseUrl}/health`);
      assert.equal(failRes.status, 503);
    });
  });

  it('shortens URLs, lists links, redirects with 302 + async analytics track, and deletes links', async () => {
    const collection = createMockCollection();
    const trackedEvents = [];
    const app = createApp({
      getCollection: () => collection,
      ping: async () => true,
      analyticsUrl: 'http://analytics.local:3002',
      fetchImpl: async (url, opts) => {
        trackedEvents.push({ url, body: JSON.parse(opts.body) });
        return { ok: true, status: 202 };
      },
    });

    await withServer(app, async (baseUrl) => {
      // Invalid URL rejected
      const badRes = await fetch(`${baseUrl}/shorten`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'ftp://invalid.local' }),
      });
      assert.equal(badRes.status, 400);

      // Create custom link
      const createRes = await fetch(`${baseUrl}/shorten`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://nodejs.org/en', customCode: 'node-home' }),
      });
      assert.equal(createRes.status, 201);
      const created = await createRes.json();
      assert.equal(created.code, 'node-home');

      // Duplicate customCode returns 409
      const dupRes = await fetch(`${baseUrl}/shorten`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://nodejs.org', customCode: 'node-home' }),
      });
      assert.equal(dupRes.status, 409);

      // List links
      const listRes = await fetch(`${baseUrl}/links`);
      assert.equal(listRes.status, 200);
      const listBody = await listRes.json();
      assert.equal(listBody.total, 1);

      // 302 redirect & async track
      const redirectRes = await fetch(`${baseUrl}/node-home`, { redirect: 'manual' });
      assert.equal(redirectRes.status, 302);
      assert.equal(redirectRes.headers.get('location'), 'https://nodejs.org/en');

      // Allow microtask queue to flush async fetch
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(trackedEvents.length, 1);
      assert.equal(trackedEvents[0].url, 'http://analytics.local:3002/track');
      assert.equal(trackedEvents[0].body.code, 'node-home');

      // Delete link
      const delRes = await fetch(`${baseUrl}/links/node-home`, { method: 'DELETE' });
      assert.equal(delRes.status, 200);

      const missingRes = await fetch(`${baseUrl}/node-home`, { redirect: 'manual' });
      assert.equal(missingRes.status, 404);
    });
  });
});
