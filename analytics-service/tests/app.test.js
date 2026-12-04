const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');
const { parseUserAgent } = require('../src/uaParser');

function createMockClicksCollection() {
  const clicks = [];
  return {
    async insertOne(doc) {
      clicks.push({ ...doc });
      return { insertedId: clicks.length };
    },
    aggregate(pipeline) {
      const match = pipeline[0]?.$match || {};
      const filtered = match.code ? clicks.filter((c) => c.code === match.code) : [...clicks];
      const todayKey = new Date().toISOString().slice(0, 10);

      const groupCounts = (field) => {
        const map = new Map();
        for (const row of filtered) {
          const key = row[field];
          map.set(key, (map.get(key) || 0) + 1);
        }
        return [...map.entries()]
          .map(([name, count]) => ({ name, count }))
          .sort((a, b) => b.count - a.count);
      };

      const dailyMap = new Map();
      for (const row of filtered) {
        dailyMap.set(row.date, (dailyMap.get(row.date) || 0) + 1);
      }

      const result = {
        summary: filtered.length ? [{ totalClicks: filtered.length }] : [],
        today: filtered.filter((c) => c.date === todayKey).length
          ? [{ todayClicks: filtered.filter((c) => c.date === todayKey).length }]
          : [],
        browsers: groupCounts('browser'),
        operatingSystems: groupCounts('os'),
        devices: groupCounts('deviceType'),
        dailyClicks: [...dailyMap.entries()].map(([date, count]) => ({ date, count })),
        recentClicks: [...filtered].reverse().slice(0, 10),
      };

      return {
        async toArray() {
          return [result];
        },
      };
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

describe('analytics-service', () => {
  it('parses browser, OS, and device type from user-agent strings', () => {
    const winChrome = parseUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36'
    );
    assert.deepEqual(winChrome, { browser: 'Chrome', os: 'Windows', deviceType: 'Desktop' });

    const mobileSafari = parseUserAgent(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'
    );
    assert.deepEqual(mobileSafari, { browser: 'Safari', os: 'iOS', deviceType: 'Mobile' });
  });

  it('tracks clicks and returns aggregated stats by code', async () => {
    const collection = createMockClicksCollection();
    const app = createApp({
      getCollection: () => collection,
      ping: async () => true,
      dailyClickTarget: 50,
    });

    await withServer(app, async (baseUrl) => {
      const track1 = await fetch(`${baseUrl}/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: 'csi303',
          userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/121.0.0.0 Safari/537.36',
        }),
      });
      assert.equal(track1.status, 202);

      const track2 = await fetch(`${baseUrl}/track`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: 'csi303',
          userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Firefox/122.0',
        }),
      });
      assert.equal(track2.status, 202);

      const statsRes = await fetch(`${baseUrl}/stats/csi303`);
      assert.equal(statsRes.status, 200);
      const stats = await statsRes.json();
      assert.equal(stats.code, 'csi303');
      assert.equal(stats.totalClicks, 2);
      assert.equal(stats.todayClicks, 2);
      assert.equal(stats.dailyTarget, 50);
      assert.equal(stats.browserBreakdown.length, 2);
      assert.equal(stats.deviceBreakdown.length, 2);
    });
  });
});
