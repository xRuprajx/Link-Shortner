const BROWSER_RULES = [
  { name: 'Edge', test: /EdgA?\/|Edge\//i },
  { name: 'Opera', test: /OPR\/|Opera/i },
  { name: 'Chrome', test: /Chrome\/|CriOS\//i },
  { name: 'Firefox', test: /Firefox\/|FxiOS\//i },
  { name: 'Safari', test: /Safari\//i },
  { name: 'CLI / Bot', test: /curl\/|wget|postman|insomnia|python-requests|axios|node-fetch|bot|crawler|spider/i },
];

const OS_RULES = [
  { name: 'Windows', test: /Windows NT/i },
  { name: 'Android', test: /Android/i },
  { name: 'iOS', test: /iPhone|iPad|iPod/i },
  { name: 'macOS', test: /Macintosh|Mac OS X/i },
  { name: 'Linux', test: /Linux|X11/i },
];

function parseUserAgent(ua = '') {
  const userAgent = typeof ua === 'string' ? ua : '';

  const matchedBrowser = BROWSER_RULES.find((rule) => rule.test.test(userAgent));
  const browser = matchedBrowser ? matchedBrowser.name : 'Other';

  const matchedOs = OS_RULES.find((rule) => rule.test.test(userAgent));
  const os = matchedOs ? matchedOs.name : 'Other';

  let deviceType = 'Desktop';
  if (/curl\/|wget|postman|insomnia|python-requests|axios|node-fetch|bot|crawler|spider/i.test(userAgent)) {
    deviceType = 'Bot / API';
  } else if (/iPad|Tablet|PlayBook|Silk/i.test(userAgent)) {
    deviceType = 'Tablet';
  } else if (/Mobile|iPhone|iPod|Android.*Mobile/i.test(userAgent)) {
    deviceType = 'Mobile';
  }

  return { browser, os, deviceType };
}

module.exports = { parseUserAgent };
