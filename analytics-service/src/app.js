const express = require('express');
const cors = require('cors');
const { parseUserAgent } = require('./uaParser');

function formatDateKey(dateInput) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput || Date.now());
  const validDate = Number.isNaN(date.getTime()) ? new Date() : date;
  return {
    timestamp: validDate,
    date: validDate.toISOString().slice(0, 10),
  };
}

function buildStatsPipeline(matchStage, todayKey) {
  return [
    { $match: matchStage },
    {
      $facet: {
        summary: [{ $count: 'totalClicks' }],
        today: [{ $match: { date: todayKey } }, { $count: 'todayClicks' }],
        browsers: [
          { $group: { _id: '$browser', count: { $sum: 1 } } },
          { $sort: { count: -1, _id: 1 } },
          { $project: { _id: 0, name: '$_id', count: 1 } },
        ],
        operatingSystems: [
          { $group: { _id: '$os', count: { $sum: 1 } } },
          { $sort: { count: -1, _id: 1 } },
          { $project: { _id: 0, name: '$_id', count: 1 } },
        ],
        devices: [
          { $group: { _id: '$deviceType', count: { $sum: 1 } } },
          { $sort: { count: -1, _id: 1 } },
          { $project: { _id: 0, name: '$_id', count: 1 } },
        ],
        dailyClicks: [
          { $group: { _id: '$date', count: { $sum: 1 } } },
          { $sort: { _id: -1 } },
          { $limit: 14 },
          { $sort: { _id: 1 } },
          { $project: { _id: 0, date: '$_id', count: 1 } },
        ],
        recentClicks: [
          { $sort: { timestamp: -1 } },
          { $limit: 10 },
          {
            $project: {
              _id: 0,
              code: 1,
              browser: 1,
              os: 1,
              deviceType: 1,
              referer: 1,
              timestamp: 1,
            },
          },
        ],
      },
    },
  ];
}

function createApp({
  getCollection,
  ping,
  dailyClickTarget = Number(process.env.DAILY_CLICK_TARGET) || 100,
  maxPoolSize = Number(process.env.MONGO_MAX_POOL_SIZE) || 20,
}) {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get('/health', async (_req, res) => {
    const connected = await ping();
    const statusCode = connected ? 200 : 503;
    res.status(statusCode).json({
      status: connected ? 'ok' : 'degraded',
      service: 'analytics-service',
      db: connected ? 'connected' : 'disconnected',
      maxPoolSize,
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/track', async (req, res) => {
    try {
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
      if (!code) {
        return res.status(400).json({ error: 'Missing required field: code' });
      }

      const userAgent = req.body?.userAgent || req.headers['user-agent'] || 'Unknown';
      const { browser, os, deviceType } = parseUserAgent(userAgent);
      const { timestamp, date } = formatDateKey(req.body?.timestamp);

      const event = {
        code,
        originalUrl: typeof req.body?.originalUrl === 'string' ? req.body.originalUrl : '',
        browser,
        os,
        deviceType,
        userAgent: String(userAgent).slice(0, 512),
        ip: typeof req.body?.ip === 'string' ? req.body.ip : 'unknown',
        referer: typeof req.body?.referer === 'string' ? req.body.referer : 'direct',
        timestamp,
        date,
      };

      const collection = getCollection();
      await collection.insertOne(event);

      return res.status(202).json({
        tracked: true,
        code: event.code,
        browser: event.browser,
        os: event.os,
        deviceType: event.deviceType,
        date: event.date,
      });
    } catch (err) {
      console.error('[analytics-service] POST /track error:', err);
      return res.status(500).json({ error: 'Internal server error recording click.' });
    }
  });

  async function handleStats(req, res) {
    try {
      const code = req.params.code || 'all';
      const matchStage = code === 'all' ? {} : { code };
      const todayKey = new Date().toISOString().slice(0, 10);

      const collection = getCollection();
      const [result] = await collection.aggregate(buildStatsPipeline(matchStage, todayKey)).toArray();

      const totalClicks = result?.summary?.[0]?.totalClicks || 0;
      const todayClicks = result?.today?.[0]?.todayClicks || 0;

      return res.json({
        code,
        totalClicks,
        todayClicks,
        todayDate: todayKey,
        dailyTarget: dailyClickTarget,
        browserBreakdown: result?.browsers || [],
        osBreakdown: result?.operatingSystems || [],
        deviceBreakdown: result?.devices || [],
        dailyClicks: result?.dailyClicks || [],
        recentClicks: result?.recentClicks || [],
      });
    } catch (err) {
      console.error('[analytics-service] GET /stats error:', err);
      return res.status(500).json({ error: 'Internal server error aggregating analytics.' });
    }
  }

  app.get('/stats', handleStats);
  app.get('/stats/:code', handleStats);

  return app;
}

module.exports = {
  createApp,
  buildStatsPipeline,
  formatDateKey,
};
