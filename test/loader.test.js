'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { lib } = require('./setup');

const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');
const NOW = new Date(2026, 11, 1, 8, 0); // Mon 1 Dec 2026 08:00, before the 9:00 lecture

const ajaxOk = JSON.stringify([{ error: false, data: { courses: [
  { id: 101, fullname: 'Algorithms and Data Structures' },
  { id: 202, fullname: 'Philosophy' },
], nextoffset: 2 } }]);

function fakeFetch(routes, log) {
  return async (p, opts) => {
    if (log) log.push({ p, opts });
    const key = Object.keys(routes).find((k) => p.startsWith(k));
    if (!key) throw new Error('404 ' + p);
    const v = routes[key];
    if (v instanceof Error) throw v;
    return typeof v === 'string' ? { url: 'https://lms.astanait.edu.kz' + p, text: v } : v;
  };
}

function baseRoutes() {
  return {
    '/my/': fx('attendance-en.html'), // any page with M.cfg sesskey
    '/lib/ajax/service.php': ajaxOk,
    '/grade/report/overview/index.php': fx('grades-overview.html'),
    '/mod/attendance/index.php?id=101': fx('attendance-index.html').replace(/104000/g, '103273'),
    '/mod/attendance/index.php?id=202': '<html><body><div class="alert">There are no Attendance</div></body></html>',
    '/mod/attendance/view.php?id=103273': fx('attendance-en.html'),
  };
}

test('extracts sesskey from M.cfg or logout link', () => {
  assert.equal(lib.extractSesskey('<script>M.cfg = {"sesskey":"Ab12"}</script>'), 'Ab12');
  assert.equal(lib.extractSesskey('<a href="/login/logout.php?sesskey=Zz9">x</a>'), 'Zz9');
  assert.equal(lib.extractSesskey('<html></html>'), null);
});

test('loads courses, attendance, grades and today', async () => {
  const log = [];
  const cache = { cmids: {} };
  const d = await lib.loadDashboard({ fetchText: fakeFetch(baseRoutes(), log), now: NOW, threshold: 70, cache });
  assert.equal(d.courses.length, 2);
  const algo = d.courses.find((c) => c.id === 101);
  const phil = d.courses.find((c) => c.id === 202);
  assert.equal(algo.name, 'Algorithms and Data Structures');
  assert.equal(algo.grade, '78.50');
  assert.equal(algo.attendance.stats.percent, 50);
  assert.equal(algo.attendance.sessions.length, 6);
  assert.equal(phil.attendance, null);
  assert.equal(phil.grade, '91.20');
  assert.equal(d.today.length, 1);
  assert.equal(d.today[0].courseName, 'Algorithms and Data Structures');
  assert.equal(d.today[0].description, 'Lecture 1 Intro');
  const ajax = log.find((l) => l.p.startsWith('/lib/ajax/service.php'));
  assert.match(ajax.p, /sesskey=abc123XYZ/);
  assert.equal(ajax.opts.method, 'POST');
  assert.equal(JSON.parse(ajax.opts.body)[0].args.classification, 'inprogress');
  assert.deepEqual(cache.cmids[101].ids, [103273]);
});

test('today is sorted by start and only contains today', async () => {
  const routes = baseRoutes();
  routes['/mod/attendance/index.php?id=202'] = '<a href="view.php?id=5555">a</a>';
  routes['/mod/attendance/view.php?id=5555'] = fx('attendance-en.html').replace('9:00AM - 10:50AM', '7:00AM - 7:50AM');
  const d = await lib.loadDashboard({ fetchText: fakeFetch(routes), now: NOW, threshold: 70, cache: { cmids: {} } });
  assert.equal(d.today.length, 2);
  assert.equal(d.today[0].courseName, 'Philosophy');
  assert.equal(d.today[0].start.getHours(), 7);
  assert.equal(d.today[1].start.getHours(), 9);
});

test('a broken course page sets error but other courses load', async () => {
  const routes = baseRoutes();
  routes['/mod/attendance/index.php?id=202'] = '<a href="view.php?id=6666">a</a>';
  routes['/mod/attendance/view.php?id=6666'] = '<html><body>garbage</body></html>';
  const d = await lib.loadDashboard({ fetchText: fakeFetch(routes), now: NOW, threshold: 70, cache: { cmids: {} } });
  const phil = d.courses.find((c) => c.id === 202);
  assert.match(phil.attendance.error, /attendance table not found/);
  assert.equal(d.courses.find((c) => c.id === 101).attendance.stats.percent, 50);
});

test('redirect to login rejects with NotLoggedIn', async () => {
  const routes = baseRoutes();
  routes['/my/'] = { url: 'https://lms.astanait.edu.kz/login/index.php', text: '<form id="login"></form>' };
  await assert.rejects(
    lib.loadDashboard({ fetchText: fakeFetch(routes), now: NOW, threshold: 70, cache: { cmids: {} } }),
    (e) => e instanceof lib.NotLoggedIn,
  );
});

test('falls back to overview course list when AJAX fails', async () => {
  const routes = baseRoutes();
  routes['/lib/ajax/service.php'] = JSON.stringify([{ error: true, exception: { message: 'nope' } }]);
  routes['/mod/attendance/index.php?id=303'] = '<html></html>';
  const d = await lib.loadDashboard({ fetchText: fakeFetch(routes), now: NOW, threshold: 70, cache: { cmids: {} } });
  assert.deepEqual(d.courses.map((c) => c.id).sort(), [101, 202, 303]);
});

test('uses fresh cached cmids without fetching index', async () => {
  const log = [];
  const cache = { cmids: { 101: { ids: [103273], at: NOW.getTime() - 1000 }, 202: { ids: [], at: NOW.getTime() - 1000 } } };
  await lib.loadDashboard({ fetchText: fakeFetch(baseRoutes(), log), now: NOW, threshold: 70, cache });
  assert.equal(log.filter((l) => l.p.startsWith('/mod/attendance/index.php')).length, 0);
});

test('reports each fetched page to onPage', async () => {
  const pages = [];
  await lib.loadDashboard({ fetchText: fakeFetch(baseRoutes()), now: NOW, threshold: 70, cache: { cmids: {} },
    onPage: (p, html) => pages.push([p, html.length > 0]) });
  assert.ok(pages.some(([p]) => p.startsWith('/mod/attendance/view.php')));
  assert.ok(pages.some(([p]) => p.startsWith('/grade/report/overview')));
});

test('loadCourseGrades parses user report', async () => {
  const f = fakeFetch({ '/grade/report/user/index.php?id=101': fx('grades-user.html') });
  const r = await lib.loadCourseGrades(f, 101);
  assert.equal(r.total.grade, '78.50');
});

test('limit never runs more than n at once', async () => {
  const run = lib.limit(3);
  let active = 0, peak = 0;
  const job = () => run(async () => {
    active++; peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
  });
  await Promise.all(Array.from({ length: 10 }, job));
  assert.equal(peak, 3);
});

test('reviveDashboard turns JSON dates back into Dates', async () => {
  const d = await lib.loadDashboard({ fetchText: fakeFetch(baseRoutes()), now: NOW, threshold: 70, cache: { cmids: {} } });
  const back = lib.reviveDashboard(JSON.parse(JSON.stringify(d)));
  assert.ok(back.today[0].start instanceof Date);
  assert.ok(back.courses[0].attendance.sessions[0].start instanceof Date);
  assert.equal(back.today[0].start.getTime(), d.today[0].start.getTime());
});
