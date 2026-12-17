'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { start } = require('./server');

const SCRIPT = fs.readFileSync(path.join(__dirname, '..', '..', 'aitu-dashboard.user.js'), 'utf8');
const NOW = new Date(2026, 11, 1, 8, 0); // Mon 1 Dec 2026 08:00

async function open(server, hash, { shot } = {}) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 414, height: 896 }, deviceScaleFactor: shot ? 2 : 1 });
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(`window.__AITU_TEST_HOST__ = '127.0.0.1';\n${SCRIPT}`);
  const base = `http://127.0.0.1:${server.address().port}`;
  await page.goto(`${base}/my/${hash}`);
  return { browser, page };
}

test('dashboard shows today, attendance and grades', async () => {
  const server = await start();
  const { browser, page } = await open(server, '#aitu', { shot: true });
  try {
    const panel = page.locator('#aitu-root');
    await panel.getByText('Lecture 1 Intro').waitFor({ timeout: 5000 });
    assert.ok(await panel.getByText('Algorithms and Data Structures').first().isVisible());
    assert.ok(await panel.getByText('09:00–10:50').isVisible());
    if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, 'today.png') });

    await panel.getByRole('button', { name: 'Аттенданс' }).click();
    await panel.getByText('50%').waitFor();
    assert.ok(await panel.getByText('нет журнала посещаемости').isVisible());
    if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, 'attendance.png') });

    await panel.getByRole('button', { name: 'Оценки' }).click();
    await panel.getByText('91.20').waitFor();
    await panel.getByText('Algorithms and Data Structures').click();
    await panel.getByText('Register Midterm').waitFor();
    if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, 'grades.png') });
  } finally {
    await browser.close();
    server.close();
  }
});

test('without #aitu only the floating button is added', async () => {
  const server = await start();
  const { browser, page } = await open(server, '');
  try {
    await page.locator('#aitu-fab').waitFor({ timeout: 5000 });
    assert.ok(await page.getByText('Original LMS page').isVisible());
    assert.equal(await page.locator('#aitu-root').count(), 0);
    await page.locator('#aitu-fab').click();
    await page.locator('#aitu-root').getByText('Lecture 1 Intro').waitFor({ timeout: 5000 });
  } finally {
    await browser.close();
    server.close();
  }
});

test('logged out shows login prompt', async () => {
  const server = await start({ loggedIn: false });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  try {
    // Page itself must load: serve the dashboard from a logged-in server, but data requests hit a logged-out one.
    await page.addInitScript(`window.__AITU_TEST_HOST__ = '127.0.0.1';\n${SCRIPT}`);
    await page.route('**/my/', (route, req) => req.resourceType() === 'document'
      ? route.fulfill({ contentType: 'text/html', body: '<html><body>LMS</body></html>' })
      : route.continue());
    await page.goto(`http://127.0.0.1:${server.address().port}/my/#aitu`);
    await page.locator('#aitu-root').getByText('Войти в LMS').waitFor({ timeout: 5000 });
  } finally {
    await browser.close();
    server.close();
  }
});

const http = require('node:http');

function cachedDashboard() {
  const start = new Date(2026, 11, 1, 9, 0);
  return {
    updatedAt: new Date(2026, 10, 30, 20, 0).toISOString(),
    today: [],
    courses: [{ id: 101, name: 'Algorithms and Data Structures', grade: '78.50', attendance: {
      sessions: [{ start: start.toISOString(), end: new Date(2026, 11, 1, 10, 50).toISOString(), description: 'Lecture 1 Intro',
        type: 'lecture', status: null, points: null, maxPoints: 2, taken: false }],
      summary: null, stats: null, error: null } }],
  };
}

async function openWithCache(server) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.clock.setFixedTime(NOW);
  const cache = JSON.stringify(JSON.stringify(cachedDashboard()));
  await page.addInitScript(`localStorage.setItem('aitu.dashboard', ${cache});
    window.__AITU_TEST_HOST__ = '127.0.0.1';\n${SCRIPT}`);
  await page.route('**/my/', (route, req) => req.resourceType() === 'document'
    ? route.fulfill({ contentType: 'text/html', body: '<html><body>LMS</body></html>' })
    : route.continue());
  await page.goto(`http://127.0.0.1:${server.address().port}/my/#aitu`);
  return { browser, page };
}

test('cached data from yesterday still shows today\'s classes when refresh fails', async () => {
  const server = await start({ loggedIn: false });
  const { browser, page } = await openWithCache(server);
  try {
    const panel = page.locator('#aitu-root');
    await panel.getByText('Войти в LMS').waitFor({ timeout: 5000 });
    assert.ok(await panel.getByText('Lecture 1 Intro').isVisible());
  } finally {
    await browser.close();
    server.close();
  }
});

test('redirect to Microsoft login (cross-origin) shows login prompt over cached data', async () => {
  const other = await new Promise((resolve) => {
    const s = http.createServer((req, res) => res.end('<html>microsoft</html>'));
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  const server = await start({ loggedIn: false, loginRedirect: `http://localhost:${other.address().port}/oauth2/authorize` });
  const { browser, page } = await openWithCache(server);
  try {
    const panel = page.locator('#aitu-root');
    await panel.getByText('Войти в LMS').waitFor({ timeout: 5000 });
    assert.ok(await panel.getByText('Lecture 1 Intro').isVisible());
  } finally {
    await browser.close();
    server.close();
    other.close();
  }
});

const lib = require('../../aitu-dashboard.user.js');

function syntheticSchedule() {
  const k = [];
  const f = (d, hhmm) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}${hhmm}`;
  for (let w = 0; w < 10; w++) {
    k.push([0, f(new Date(2026, 11, 1 + w * 7), '0900'), 110, 'L', 2]);
    k.push([0, f(new Date(2026, 11, 4 + w * 7), '1400'), 110, 'P', 2]);
  }
  return lib.encodeSchedule({ v: 1, s: '2026-11-30', e: '2027-02-06', h: ['2027-01-01'],
    c: [['Algorithms and Data Structures', 'ADS']], k });
}

test('import link stores schedule; today and attendance use it', async () => {
  const server = await start();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 414, height: 896 }, deviceScaleFactor: process.env.SHOT ? 2 : 1 });
  try {
    await page.clock.setFixedTime(new Date(2026, 11, 4, 12, 0)); // Fri, week 1
    await page.addInitScript(`window.__AITU_TEST_HOST__ = '127.0.0.1';\n${SCRIPT}`);
    await page.goto(`http://127.0.0.1:${server.address().port}/my/#aitu-import=${syntheticSchedule()}`);
    const panel = page.locator('#aitu-root');
    await panel.getByText('Расписание загружено').waitFor({ timeout: 5000 });
    assert.equal(new URL(page.url()).hash, '#aitu');
    await panel.getByText('14:00–15:50').waitFor({ timeout: 5000 });
    assert.ok(await panel.getByText('неделя 1 из 10').isVisible());
    if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, 'sched-today.png') });
    await panel.getByRole('button', { name: 'Аттенданс' }).click();
    await panel.getByText('если ходить на всё').waitFor({ timeout: 5000 });
    assert.ok(await panel.getByText(/можно пропустить ещё \d+/).first().isVisible());
    assert.ok(await panel.getByText(/За 10 недель: \d+ (занятий|ак\. часов)/).first().isVisible());
    assert.ok(await panel.getByText(/был на \d+, пропустил \d+/).first().isVisible());
    if (process.env.SHOT) await page.screenshot({ path: path.join(process.env.SHOT, 'sched-att.png') });
    // schedule survives reload
    await page.goto(`http://127.0.0.1:${server.address().port}/my/#aitu`);
    await panel.getByText('неделя 1 из 10').waitFor({ timeout: 5000 });
  } finally {
    await browser.close();
    server.close();
  }
});
