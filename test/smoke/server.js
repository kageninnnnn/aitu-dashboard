'use strict';
// Fake LMS for the smoke test: serves fixtures at the real LMS paths.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const fx = (n) => fs.readFileSync(path.join(__dirname, '..', 'fixtures', n), 'utf8');

const MY = `<!DOCTYPE html><html><head><title>Dashboard</title>
<script>var M = {}; M.cfg = {"wwwroot":"","sesskey":"abc123XYZ"};</script></head>
<body><h1>Moodle dashboard</h1><p id="moodle-content">Original LMS page</p></body></html>`;

const AJAX = JSON.stringify([{ error: false, data: { courses: [
  { id: 101, fullname: 'Algorithms and Data Structures' },
  { id: 202, fullname: 'Philosophy' },
], nextoffset: 2 } }]);

function start({ loggedIn = true, loginRedirect = '/login/index.php' } = {}) {
  const routes = {
    '/my/': MY,
    '/lib/ajax/service.php': AJAX,
    '/grade/report/overview/index.php': fx('grades-overview.html'),
    '/mod/attendance/index.php?id=101': fx('attendance-index.html').replace(/104000/g, '103273'),
    '/mod/attendance/index.php?id=202': '<html><body>There are no Attendance</body></html>',
    '/mod/attendance/view.php?id=103273': fx('attendance-en.html'),
    '/grade/report/user/index.php?id=101': fx('grades-user.html'),
    '/login/index.php': '<html><body><form id="login">login</form></body></html>',
  };
  const server = http.createServer((req, res) => {
    if (!loggedIn && !req.url.startsWith('/login/')) {
      res.writeHead(303, { Location: loginRedirect });
      return res.end();
    }
    const key = Object.keys(routes).find((k) => req.url.startsWith(k));
    if (!key) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': key.includes('ajax') ? 'application/json' : 'text/html; charset=utf-8' });
    res.end(routes[key]);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

module.exports = { start };
