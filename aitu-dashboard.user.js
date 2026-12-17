// ==UserScript==
// @name         AITU Dashboard
// @namespace    https://github.com/kageninnnnn/aitu-dashboard
// @version      0.1.0
// @description  Пары на сегодня, аттенданс и оценки из lms.astanait.edu.kz на одном экране
// @match        https://lms.astanait.edu.kz/*
// @run-at       document-end
// @inject-into  auto
// @noframes
// @updateURL    https://raw.githubusercontent.com/kageninnnnn/aitu-dashboard/main/aitu-dashboard.user.js
// @downloadURL  https://raw.githubusercontent.com/kageninnnnn/aitu-dashboard/main/aitu-dashboard.user.js
// ==/UserScript==

(function () {
  'use strict';

  // ---------------------------------------------------------------------------
  // Pure helpers (tested under Node)
  // ---------------------------------------------------------------------------

  const MONTHS = [
    ['jan', 'янв', 'қаң'],
    ['feb', 'фев', 'ақп'],
    ['mar', 'мар', 'нау'],
    ['apr', 'апр', 'сәу'],
    ['may', 'май', 'мая', 'мам'],
    ['jun', 'июн', 'мау'],
    ['jul', 'июл', 'шіл'],
    ['aug', 'авг', 'там'],
    ['sep', 'сен', 'қыр'],
    ['oct', 'окт', 'қаз'],
    ['nov', 'ноя', 'қар'],
    ['dec', 'дек', 'жел'],
  ];

  function monthIndex(token) {
    const t = token.toLowerCase();
    for (let i = 0; i < MONTHS.length; i++) {
      if (MONTHS[i].some((p) => t.startsWith(p))) return i;
    }
    return -1;
  }

  function toHours(h, m, ampm) {
    let hours = Number(h);
    if (ampm) {
      const pm = /^p/i.test(ampm);
      if (hours === 12) hours = pm ? 12 : 0;
      else if (pm) hours += 12;
    }
    return [hours, Number(m)];
  }

  /** "Mon 15 Dec 2026 9:00AM - 10:50AM" / "Пн 15 дек 2026 09:00 - 10:50" → local Dates. */
  function parseSessionDateTime(text) {
    if (!text) return null;
    const s = String(text).replace(/\s+/g, ' ');
    const dm = /(\d{1,2})\s+([^\s\d.,]+)\.?,?\s+(\d{4})/u.exec(s);
    if (!dm) return null;
    const month = monthIndex(dm[2]);
    if (month < 0) return null;
    const day = Number(dm[1]);
    const year = Number(dm[3]);
    const rest = s.slice(dm.index + dm[0].length);
    const re = /(\d{1,2})[:.](\d{2})\s*([AaPp]\.?[Mm]\.?)?/g;
    const times = [];
    let m;
    while ((m = re.exec(rest)) && times.length < 2) times.push(toHours(m[1], m[2], m[3]));
    const make = (t) => new Date(year, month, day, t ? t[0] : 0, t ? t[1] : 0);
    return { start: make(times[0]), end: times[1] ? make(times[1]) : null };
  }

  function classifySession(description) {
    const d = String(description || '').toLowerCase();
    if (/lecture|лекц|дәріс/.test(d)) return 'lecture';
    if (/lab|лаб/.test(d)) return 'lab';
    if (/practi|практ|seminar|семинар|tutorial/.test(d)) return 'practice';
    return 'other';
  }

  /** First number in text; handles "85,7%", returns null for "?", "-", "". */
  function parseNumber(text) {
    const m = /-?\d+(?:[.,]\d+)?/.exec(String(text || ''));
    return m ? Number(m[0].replace(',', '.')) : null;
  }

  function parseDoc(html) {
    return new DOMParser().parseFromString(html, 'text/html');
  }

  function cellText(el) {
    return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
  }

  const round1 = (x) => Math.round(x * 10) / 10;

  // ---------------------------------------------------------------------------
  // Attendance (mod_attendance view.php?id=CMID&view=5, student view)
  // ---------------------------------------------------------------------------

  const ATT_COLS = ['datecol', 'desccol', 'statuscol', 'pointscol', 'remarkscol'];

  function attendanceColumns(table) {
    const headRow = table.querySelector('thead tr') || table.querySelector('tr');
    const ths = headRow ? Array.from(headRow.querySelectorAll('th')) : [];
    const idx = {};
    ths.forEach((th, i) => {
      ATT_COLS.forEach((c) => { if (th.classList.contains(c)) idx[c] = i; });
    });
    if (idx.datecol === undefined || idx.statuscol === undefined) {
      // No column classes: Date, Description, [custom fields...], Status, Points, Remarks.
      const n = ths.length;
      return { datecol: 0, desccol: 1, statuscol: n - 3, pointscol: n - 2, remarkscol: n - 1 };
    }
    return idx;
  }

  function statusText(cell) {
    if (!cell) return null;
    const c = cell.cloneNode(true);
    c.querySelectorAll('a').forEach((a) => a.remove());
    const t = cellText(c);
    return !t || t === '?' ? null : t;
  }

  function parsePoints(text) {
    const parts = String(text || '').split('/');
    return {
      points: parseNumber(parts[0]),
      maxPoints: parts.length > 1 ? parseNumber(parts[1]) : null,
    };
  }

  function parseAttendancePage(html) {
    const doc = parseDoc(html);
    const table = doc.querySelector('table.attwidth');
    if (!table) throw new Error('attendance table not found');
    const col = attendanceColumns(table);
    const rows = Array.from(table.querySelectorAll('tbody tr'));
    const sessions = [];
    let unparsed = 0;
    for (const row of rows) {
      const cells = Array.from(row.querySelectorAll('td'));
      if (!cells.length) continue;
      const dt = parseSessionDateTime(cellText(cells[col.datecol]));
      if (!dt) { unparsed++; continue; }
      const description = cellText(cells[col.desccol]);
      const special = cells.some((c) => c.colSpan >= 3);
      let status = null;
      let pts = { points: null, maxPoints: null };
      if (!special) {
        status = statusText(cells[col.statuscol]);
        pts = parsePoints(cellText(cells[col.pointscol]));
      }
      sessions.push({
        start: dt.start,
        end: dt.end,
        description,
        type: classifySession(description),
        status,
        points: pts.points,
        maxPoints: pts.maxPoints,
        taken: pts.points !== null,
      });
    }
    if (rows.length && !sessions.length && unparsed) throw new Error('session dates not recognised');

    const summary = { taken: null, percentTaken: null, maxPossiblePercent: null };
    const att = doc.querySelector('table.attlist');
    if (att) {
      const vals = Array.from(att.querySelectorAll('tr')).map((r) => cellText(r.querySelectorAll('td')[1]));
      summary.taken = parseNumber(vals[0]);
      summary.percentTaken = parseNumber(vals[2]);
      summary.maxPossiblePercent = vals.length >= 8 ? parseNumber(vals[7]) : null;
    }
    return { sessions, summary };
  }

  function parseAttendanceIndex(html) {
    const doc = parseDoc(html);
    const ids = [];
    doc.querySelectorAll('a[href]').forEach((a) => {
      const m = /(?:^|mod\/attendance\/)view\.php\?id=(\d+)/.exec(a.getAttribute('href'));
      if (m && !ids.includes(Number(m[1]))) ids.push(Number(m[1]));
    });
    return ids;
  }

  function attendanceStats(sessions, thresholdPct, now, summary) {
    const taken = sessions.filter((s) => s.taken);
    const P = taken.reduce((a, s) => a + s.points, 0);
    const M = taken.reduce((a, s) => a + (s.maxPoints ?? s.points), 0);
    const future = sessions.filter((s) => !s.taken && s.start > now);
    const maxes = future.map((s) => s.maxPoints).filter((x) => x !== null);
    const takenMaxes = taken.map((s) => s.maxPoints).filter((x) => x !== null);
    const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const m = maxes.length ? avg(maxes) : takenMaxes.length ? avg(takenMaxes) : 1;
    const R = future.length;
    const t = thresholdPct / 100;
    const fromSummary = summary && summary.percentTaken !== null && summary.percentTaken !== undefined;
    return {
      percent: fromSummary ? summary.percentTaken : M > 0 ? round1((100 * P) / M) : null,
      taken: taken.length,
      absences: taken.filter((s) => s.points === 0).length,
      remaining: R,
      allowedMisses: R === 0 ? null : Math.max(0, Math.floor((P + R * m - t * (M + R * m)) / m + 1e-9)),
    };
  }

  // ---------------------------------------------------------------------------
  // Grades (grade/report/overview, grade/report/user)
  // ---------------------------------------------------------------------------

  function parseGradesOverview(html) {
    const doc = parseDoc(html);
    const table = doc.querySelector('table#overview-grade');
    if (!table) return [];
    const out = [];
    table.querySelectorAll('tbody tr').forEach((row) => {
      const a = row.querySelector('td a[href]');
      if (!a) return;
      const m = /[?&]id=(\d+)/.exec(a.getAttribute('href'));
      if (!m) return;
      const cells = row.querySelectorAll('td');
      out.push({ courseId: Number(m[1]), name: cellText(a), grade: cellText(cells[1]) });
    });
    return out;
  }

  function parseUserGrades(html) {
    const doc = parseDoc(html);
    const table = doc.querySelector('table.user-grade');
    if (!table) throw new Error('grade table not found');
    const items = [];
    table.querySelectorAll('tr').forEach((row) => {
      const nameCell = row.querySelector('.column-itemname');
      if (!nameCell || nameCell.classList.contains('header')) return;
      const title = nameCell.querySelector('.rowtitle') || nameCell.querySelector('.category-name') || nameCell;
      const col = (c) => cellText(row.querySelector('.column-' + c));
      items.push({
        name: cellText(title),
        grade: col('grade'),
        range: col('range'),
        percentage: col('percentage'),
        isTotal: !!nameCell.querySelector('.courseitem'),
        isCategory: nameCell.classList.contains('category'),
      });
    });
    const totals = items.filter((i) => i.isTotal);
    const last = totals[totals.length - 1];
    return { items, total: last ? { grade: last.grade, percentage: last.percentage } : null };
  }

  // ---------------------------------------------------------------------------
  // Loader: walks LMS pages with the user's own session
  // ---------------------------------------------------------------------------

  class NotLoggedIn extends Error {
    constructor() {
      super('not logged in');
      this.name = 'NotLoggedIn';
    }
  }

  const CMID_TTL = 7 * 24 * 3600 * 1000;
  const COURSES_METHOD = 'core_course_get_enrolled_courses_by_timeline_classification';

  function extractSesskey(html) {
    const m = /"sesskey"\s*:\s*"([^"]+)"/.exec(html) || /sesskey=([A-Za-z0-9]+)/.exec(html);
    return m ? m[1] : null;
  }

  function limit(n) {
    let active = 0;
    const queue = [];
    const next = () => {
      if (active >= n || !queue.length) return;
      active++;
      const { fn, resolve, reject } = queue.shift();
      Promise.resolve().then(fn).then(resolve, reject).finally(() => { active--; next(); });
    };
    return (fn) => new Promise((resolve, reject) => { queue.push({ fn, resolve, reject }); next(); });
  }

  function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  }

  function makeGetter(fetchText, onPage) {
    return async (path, opts) => {
      const res = await fetchText(path, opts);
      if (/\/login\/(index\.php)?/.test(res.url || '')) throw new NotLoggedIn();
      if (onPage) onPage(path, res.text);
      return res.text;
    };
  }

  async function loadCourseList(get, sesskey) {
    if (!sesskey) return null;
    try {
      const body = JSON.stringify([{ index: 0, methodname: COURSES_METHOD, args: {
        offset: 0, limit: 0, classification: 'inprogress', sort: 'fullname', customfieldname: '', customfieldvalue: '',
      } }]);
      const text = await get(`/lib/ajax/service.php?sesskey=${encodeURIComponent(sesskey)}&info=${COURSES_METHOD}`, {
        method: 'POST', body, headers: { 'Content-Type': 'application/json' },
      });
      const r = JSON.parse(text)[0];
      if (!r || r.error || !r.data || !Array.isArray(r.data.courses)) return null;
      return r.data.courses.map((c) => ({ id: Number(c.id), name: c.fullname || c.shortname || String(c.id) }));
    } catch (e) {
      if (e instanceof NotLoggedIn) throw e;
      return null;
    }
  }

  async function loadAttendance(get, course, cache, now, threshold) {
    const cached = cache.cmids[course.id];
    let ids;
    if (cached && now.getTime() - cached.at < CMID_TTL) {
      ids = cached.ids;
    } else {
      ids = parseAttendanceIndex(await get(`/mod/attendance/index.php?id=${course.id}`));
      cache.cmids[course.id] = { ids, at: now.getTime() };
    }
    if (!ids.length) return null;
    let sessions = [];
    let summary = null;
    for (const cmid of ids) {
      const page = parseAttendancePage(await get(`/mod/attendance/view.php?id=${cmid}&view=5`));
      sessions = sessions.concat(page.sessions);
      summary = ids.length === 1 ? page.summary : null;
    }
    sessions.sort((a, b) => a.start - b.start);
    return { sessions, summary, stats: attendanceStats(sessions, threshold, now, summary), error: null };
  }

  async function loadDashboard({ fetchText, now = new Date(), threshold = 70, cache = { cmids: {} }, onPage }) {
    if (!cache.cmids) cache.cmids = {};
    const get = makeGetter(fetchText, onPage);
    const sesskey = extractSesskey(await get('/my/'));
    let courses = await loadCourseList(get, sesskey);

    let overview = [];
    try {
      overview = parseGradesOverview(await get('/grade/report/overview/index.php'));
    } catch (e) {
      if (e instanceof NotLoggedIn) throw e;
    }
    if (!courses) courses = overview.map((o) => ({ id: o.courseId, name: o.name }));
    const grades = new Map(overview.map((o) => [o.courseId, o.grade]));

    const run = limit(3);
    const result = await Promise.all(courses.map((c) => run(async () => {
      let attendance;
      try {
        attendance = await loadAttendance(get, c, cache, now, threshold);
      } catch (e) {
        if (e instanceof NotLoggedIn) throw e;
        attendance = { sessions: [], summary: null, stats: null, error: e.message || String(e) };
      }
      return { id: c.id, name: c.name, grade: grades.has(c.id) ? grades.get(c.id) : null, attendance };
    })));
    result.sort((a, b) => a.name.localeCompare(b.name));

    const today = [];
    for (const c of result) {
      if (!c.attendance) continue;
      for (const s of c.attendance.sessions) {
        if (sameDay(s.start, now)) today.push(Object.assign({}, s, { courseId: c.id, courseName: c.name }));
      }
    }
    today.sort((a, b) => a.start - b.start);
    return { updatedAt: now.toISOString(), courses: result, today };
  }

  async function loadCourseGrades(fetchText, courseId) {
    const get = makeGetter(fetchText);
    return parseUserGrades(await get(`/grade/report/user/index.php?id=${courseId}`));
  }

  function reviveSession(s) {
    return Object.assign({}, s, { start: new Date(s.start), end: s.end ? new Date(s.end) : null });
  }

  function reviveDashboard(d) {
    return {
      updatedAt: d.updatedAt,
      today: (d.today || []).map(reviveSession),
      courses: (d.courses || []).map((c) => Object.assign({}, c, {
        attendance: c.attendance ? Object.assign({}, c.attendance, {
          sessions: (c.attendance.sessions || []).map(reviveSession),
        }) : null,
      })),
    };
  }

  // ---------------------------------------------------------------------------
  // Calendar export and diagnostics report
  // ---------------------------------------------------------------------------

  const TYPE_LABEL = { lecture: 'Лекция', practice: 'Практика', lab: 'Лаба', other: 'Занятие' };

  function hash36(str) {
    let h = 5381;
    for (const ch of String(str)) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0;
    return h.toString(36);
  }

  const icsDate = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const icsText = (t) => String(t).replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\n/g, '\\n');

  function buildICS(sessions, now, days = 7) {
    const until = now.getTime() + days * 86400000;
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//aitu-dashboard//RU', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
    for (const s of sessions) {
      const t = s.start.getTime();
      if (t < now.getTime() || t >= until) continue;
      const end = s.end || new Date(t + 50 * 60000);
      lines.push(
        'BEGIN:VEVENT',
        `UID:aitu-${Math.floor(t / 1000)}-${hash36(s.courseName)}@aitu-dashboard`,
        `DTSTAMP:${icsDate(now)}`,
        `DTSTART:${icsDate(s.start)}`,
        `DTEND:${icsDate(end)}`,
        `SUMMARY:${icsText(s.courseName)} — ${TYPE_LABEL[s.type] || TYPE_LABEL.other}`,
        `DESCRIPTION:${icsText(s.description || '')}`,
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        'DESCRIPTION:Скоро пара',
        'TRIGGER:-PT15M',
        'END:VALARM',
        'END:VEVENT',
      );
    }
    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
  }

  const mask = (t) => t.replace(/\p{Lu}/gu, 'A').replace(/\p{Ll}/gu, 'a').replace(/\d/g, '9');

  function pageSkeleton(html, label) {
    const doc = parseDoc(String(html));
    const tables = Array.from(doc.querySelectorAll('table'));
    const out = [`== ${label.replace(/\d{3,}/g, 'N')}`, `tables: ${tables.length}`];
    for (const t of tables) {
      const rows = Array.from(t.querySelectorAll('tr'));
      const body = rows.filter((r) => r.querySelector('td'));
      out.push(`-- table id="${t.id}" class="${t.className}" rows: ${body.length}`);
      const head = rows.find((r) => !r.querySelector('td') && r.querySelector('th'));
      if (head) {
        out.push('header: ' + Array.from(head.querySelectorAll('th'))
          .map((c) => `[${c.className}]${cellText(c)}`).join(' | '));
      }
      body.slice(0, 2).forEach((r) => {
        out.push('row: ' + Array.from(r.children)
          .map((c) => `${c.tagName.toLowerCase()}[${c.className}]${c.colSpan > 1 ? `{${c.colSpan}}` : ''}${mask(cellText(c))}`)
          .join(' | '));
      });
    }
    return out.join('\n');
  }

  // ---------------------------------------------------------------------------
  // Browser UI
  // ---------------------------------------------------------------------------

  const LMS_HOST = 'lms.astanait.edu.kz';
  const VERSION = '0.1.0';
  const KEY_DATA = 'aitu.dashboard';
  const KEY_CACHE = 'aitu.cache';
  const KEY_THRESHOLD = 'aitu.threshold';
  const AUTO_REFRESH_MS = 10 * 60 * 1000;

  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
  const dayLabel = (d) => `${WD[d.getDay()]} ${pad(d.getDate())}.${pad(d.getMonth() + 1)}`;

  function readJSON(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage full or blocked */ }
  }

  async function browserFetch(path, opts) {
    let res;
    try {
      res = await fetch(path, Object.assign({ credentials: 'same-origin' }, opts || {}));
    } catch (e) {
      // An expired session redirects to the Microsoft login page on another origin; fetch then
      // fails with a bare network error. While the phone is online, treat that as "logged out".
      if (navigator.onLine !== false) throw new NotLoggedIn();
      throw e;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} ${path}`);
    return { url: res.url, text: await res.text() };
  }

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .app { position: fixed; inset: 0; display: flex; flex-direction: column; z-index: 2147483000;
      font: 16px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f2f2f7; color: #111; -webkit-text-size-adjust: 100%; }
    header { display: flex; align-items: center; gap: 8px; padding: calc(env(safe-area-inset-top) + 10px) 16px 10px;
      background: #fff; border-bottom: 1px solid #ddd; }
    header h1 { font-size: 20px; margin: 0; flex: 1; }
    header small { display: block; font-size: 12px; font-weight: 400; color: #888; }
    button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; }
    .icon { font-size: 18px; padding: 6px 10px; border-radius: 8px; background: #e9e9ef; }
    main { flex: 1; overflow-y: auto; -webkit-overflow-scrolling: touch; padding: 12px 12px 24px; }
    nav { display: flex; background: #fff; border-top: 1px solid #ddd; padding-bottom: env(safe-area-inset-bottom); }
    nav button { flex: 1; padding: 12px 0; font-size: 15px; color: #888; }
    nav button.on { color: #0a64d6; font-weight: 600; }
    .card { background: #fff; border-radius: 12px; padding: 12px 14px; margin-bottom: 10px; }
    .row { display: flex; align-items: center; gap: 10px; }
    .grow { flex: 1; min-width: 0; }
    .muted { color: #888; font-size: 13px; }
    .time { font-variant-numeric: tabular-nums; font-weight: 600; min-width: 92px; }
    .badge { font-size: 12px; padding: 2px 8px; border-radius: 10px; background: #e9e9ef; white-space: nowrap; }
    .lecture { background: #dbeafe; color: #1e40af; } .practice { background: #dcfce7; color: #166534; }
    .lab { background: #fef3c7; color: #92400e; }
    .pct { font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; }
    .ok { color: #15803d; } .warn { color: #b45309; } .bad { color: #dc2626; }
    .err { color: #dc2626; font-size: 14px; }
    .name { font-weight: 600; overflow-wrap: anywhere; }
    .list { margin-top: 10px; border-top: 1px solid #eee; padding-top: 6px; font-size: 14px; }
    .list div { display: flex; gap: 8px; padding: 4px 0; }
    .list .cat { font-weight: 600; color: #555; margin-top: 6px; }
    .list .total { font-weight: 700; border-top: 1px solid #eee; }
    .center { text-align: center; padding: 40px 16px; color: #666; }
    .btn { display: block; width: 100%; text-align: center; padding: 12px; border-radius: 10px;
      background: #0a64d6; color: #fff; text-decoration: none; margin-top: 10px; font-weight: 600; }
    .btn.secondary { background: #e9e9ef; color: #111; }
    input[type=number] { font: inherit; width: 80px; padding: 6px; border-radius: 8px; border: 1px solid #ccc; }
    textarea { width: 100%; height: 200px; font: 12px monospace; }
    @media (prefers-color-scheme: dark) {
      .app { background: #000; color: #eee; } header, nav, .card { background: #1c1c1e; border-color: #333; }
      .icon, .badge, .btn.secondary { background: #2c2c2e; color: #eee; } .list, .list .total { border-color: #333; }
      .lecture { background: #1e3a8a; color: #dbeafe; } .practice { background: #14532d; color: #dcfce7; }
      .lab { background: #78350f; color: #fef3c7; } input, textarea { background: #2c2c2e; color: #eee; border-color: #444; }
    }`;

  function init() {
    if (window.__aituInit) return;
    window.__aituInit = true;
    if (/^\/login\//.test(location.pathname)) return;

    const state = {
      tab: 'today',
      settings: false,
      data: null,
      loading: false,
      error: null,
      notLoggedIn: false,
      open: {},
      grades: {},
      report: [],
      reportText: null,
      threshold: Number(readJSON(KEY_THRESHOLD, 70)) || 70,
    };
    const cached = readJSON(KEY_DATA, null);
    if (cached) {
      try { state.data = reviveDashboard(cached); } catch (e) { state.data = null; }
    }

    let host = null;
    let root = null;
    let fab = null;
    let savedOverflow = '';

    function showFab(show) {
      if (show && !fab) {
        fab = document.createElement('a');
        fab.id = 'aitu-fab';
        fab.href = '/my/#aitu';
        fab.textContent = 'AITU';
        fab.setAttribute('style', 'position:fixed;right:14px;bottom:calc(env(safe-area-inset-bottom) + 14px);' +
          'z-index:2147483000;background:#0a64d6;color:#fff;font:600 14px -apple-system,sans-serif;' +
          'padding:10px 14px;border-radius:22px;text-decoration:none;box-shadow:0 2px 8px rgba(0,0,0,.3);');
        document.body.appendChild(fab);
      } else if (!show && fab) {
        fab.remove();
        fab = null;
      }
    }

    function openPanel() {
      showFab(false);
      if (!host) {
        host = document.createElement('div');
        host.id = 'aitu-root';
        root = host.attachShadow({ mode: 'open' });
        root.addEventListener('click', onClick);
        root.addEventListener('change', onChange);
        document.body.appendChild(host);
        savedOverflow = document.documentElement.style.overflow;
        document.documentElement.style.overflow = 'hidden';
      }
      render();
      const age = state.data ? Date.now() - new Date(state.data.updatedAt).getTime() : Infinity;
      if (age > AUTO_REFRESH_MS) refresh();
    }

    function closePanel() {
      if (host) {
        host.remove();
        host = null;
        root = null;
        document.documentElement.style.overflow = savedOverflow;
      }
      showFab(true);
    }

    function route() {
      if (location.hash === '#aitu') openPanel();
      else closePanel();
    }

    async function refresh() {
      if (state.loading) return;
      state.loading = true;
      state.error = null;
      render();
      const report = [];
      const cache = readJSON(KEY_CACHE, { cmids: {} });
      try {
        const data = await loadDashboard({
          fetchText: browserFetch,
          now: new Date(),
          threshold: state.threshold,
          cache,
          onPage: (p, html) => report.push(pageSkeleton(html, p)),
        });
        state.data = data;
        state.notLoggedIn = false;
        state.grades = {};
        writeJSON(KEY_DATA, data);
        writeJSON(KEY_CACHE, cache);
        data.courses.forEach((c) => {
          if (c.attendance && c.attendance.error) report.push(`!! ${c.name.replace(/\S/g, 'a')}: ${c.attendance.error}`);
        });
      } catch (e) {
        if (e instanceof NotLoggedIn) state.notLoggedIn = true;
        else state.error = e.message || String(e);
        report.push(`!! load failed: ${e.name}: ${e.message}`);
      }
      state.report = report;
      state.loading = false;
      render();
    }

    async function openGrades(id) {
      const g = state.grades[id];
      if (g && !g.error) {
        g.open = !g.open;
        return render();
      }
      state.grades[id] = { open: true, loading: true };
      render();
      try {
        state.grades[id] = { open: true, result: await loadCourseGrades(browserFetch, id) };
      } catch (e) {
        if (e instanceof NotLoggedIn) state.notLoggedIn = true;
        state.grades[id] = { open: true, error: e.message || String(e) };
      }
      render();
    }

    function allSessions() {
      const out = [];
      if (!state.data) return out;
      state.data.courses.forEach((c) => {
        if (c.attendance) c.attendance.sessions.forEach((s) => out.push(Object.assign({}, s, { courseName: c.name })));
      });
      return out;
    }

    function exportCalendar() {
      const ics = buildICS(allSessions(), new Date());
      const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'aitu-pary.ics';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 60000);
    }

    async function copyReport() {
      const text = [`AITU Dashboard ${VERSION}`, navigator.userAgent, new Date().toISOString()]
        .concat(state.report.length ? state.report : ['(нет данных: сначала нажми «Обновить»)'])
        .join('\n\n');
      state.reportText = text;
      try {
        await navigator.clipboard.writeText(text);
        state.reportCopied = true;
      } catch (e) {
        state.reportCopied = false;
      }
      render();
    }

    function onClick(ev) {
      const el = ev.target.closest('[data-a]');
      if (!el) return;
      const a = el.dataset.a;
      const id = el.dataset.id;
      if (a === 'tab') { state.tab = id; state.settings = false; }
      else if (a === 'refresh') return refresh();
      else if (a === 'settings') state.settings = !state.settings;
      else if (a === 'close') { history.pushState(null, '', location.pathname + location.search); return route(); }
      else if (a === 'att') state.open[id] = !state.open[id];
      else if (a === 'grades') return openGrades(Number(id));
      else if (a === 'ics') return exportCalendar();
      else if (a === 'report') return copyReport();
      else return;
      render();
    }

    function onChange(ev) {
      if (ev.target.name === 'threshold') {
        const v = Math.min(100, Math.max(0, Number(ev.target.value) || 0));
        state.threshold = v;
        writeJSON(KEY_THRESHOLD, v);
        render();
      }
    }

    function statsFor(c) {
      return attendanceStats(c.attendance.sessions, state.threshold, new Date(), c.attendance.summary);
    }

    function pctClass(p) {
      if (p === null) return '';
      if (p < state.threshold) return 'bad';
      if (p < state.threshold + 10) return 'warn';
      return 'ok';
    }

    function viewToday() {
      const d = state.data;
      const now = new Date();
      const today = allSessions().filter((s) => sameDay(s.start, now)).sort((a, b) => a.start - b.start);
      const upcoming = d ? allSessions().filter((s) => s.start > now && !sameDay(s.start, now))
        .sort((a, b) => a.start - b.start) : [];
      const item = (s) => {
        const time = hhmm(s.start) + (s.end ? '–' + hhmm(s.end) : '');
        let status = s.status ? esc(s.status) : (s.end || s.start) < now ? 'не отмечено' : 'впереди';
        if (s.taken && s.points !== null) status += ` · ${s.points}/${s.maxPoints}`;
        return `<div class="card row"><div class="time">${time}</div><div class="grow">
          <div class="name">${esc(s.courseName)}</div><div class="muted">${esc(s.description)}</div>
          <div class="muted">${status}</div></div><span class="badge ${s.type}">${TYPE_LABEL[s.type]}</span></div>`;
      };
      let html = `<div class="muted" style="margin:0 4px 8px">Сегодня, ${dayLabel(now)}</div>`;
      html += today.length ? today.map(item).join('') : '<div class="card">Сегодня пар нет</div>';
      if (!today.length && upcoming.length) {
        const nextDay = upcoming.filter((s) => sameDay(s.start, upcoming[0].start));
        html += `<div class="muted" style="margin:14px 4px 8px">Ближайшие: ${dayLabel(upcoming[0].start)}</div>`;
        html += nextDay.map(item).join('');
      }
      return html;
    }

    function viewAttendance() {
      return state.data.courses.map((c) => {
        const head = `<div class="name grow">${esc(c.name)}</div>`;
        if (!c.attendance) return `<div class="card">${head}<div class="muted">нет журнала посещаемости</div></div>`;
        if (c.attendance.error) {
          return `<div class="card">${head}<div class="err">не удалось прочитать (${esc(c.attendance.error)})</div></div>`;
        }
        const st = statsFor(c);
        const pct = st.percent === null ? '—' : `${st.percent}%`;
        let note = `пропусков: ${st.absences} из ${st.taken}`;
        note += st.allowedMisses === null ? ' · будущих занятий нет' : ` · можно пропустить ещё ${st.allowedMisses} из ${st.remaining}`;
        let list = '';
        if (state.open[c.id]) {
          list = '<div class="list">' + c.attendance.sessions.map((s) => `<div><span class="time">${dayLabel(s.start)} ${hhmm(s.start)}</span>
            <span class="grow">${esc(s.description)}</span><span>${s.status ? esc(s.status) : '—'}</span></div>`).join('') + '</div>';
        }
        return `<div class="card" data-a="att" data-id="${c.id}"><div class="row">${head}
          <div class="pct ${pctClass(st.percent)}">${pct}</div></div><div class="muted">${note}</div>${list}</div>`;
      }).join('') + `<div class="muted" style="margin:4px">Порог: ${state.threshold}% (меняется в ⚙)</div>`;
    }

    function viewGrades() {
      return state.data.courses.map((c) => {
        const g = state.grades[c.id];
        let list = '';
        if (g && g.open) {
          if (g.loading) list = '<div class="list muted">Загружаю…</div>';
          else if (g.error) list = `<div class="list err">не удалось прочитать (${esc(g.error)})</div>`;
          else {
            list = '<div class="list">' + g.result.items.map((i) => {
              const cls = i.isTotal ? 'total' : i.isCategory ? 'cat' : '';
              const val = i.isCategory ? '' : `${esc(i.grade)}${i.percentage && i.percentage !== '-' ? ` <span class="muted">(${esc(i.percentage)})</span>` : ''}`;
              return `<div class="${cls}"><span class="grow">${esc(i.name)}</span><span>${val}</span></div>`;
            }).join('') + '</div>';
          }
        }
        return `<div class="card" data-a="grades" data-id="${c.id}"><div class="row"><div class="name grow">${esc(c.name)}</div>
          <div class="pct">${esc(c.grade ?? '—')}</div></div>${list}</div>`;
      }).join('') + '<div class="muted" style="margin:4px">Итог — как его считает Moodle. Нажми на предмет, чтобы раскрыть.</div>';
    }

    function viewSettings() {
      const rep = state.reportText !== null
        ? `<div class="muted" style="margin-top:8px">${state.reportCopied ? 'Скопировано. Вставь в чат.' : 'Не удалось скопировать автоматически — выдели текст ниже и скопируй.'}</div>
           <textarea readonly>${esc(state.reportText)}</textarea>` : '';
      return `<div class="card"><label class="row"><span class="grow">Порог аттенданса, %</span>
          <input type="number" name="threshold" min="0" max="100" value="${state.threshold}"></label></div>
        <div class="card"><button class="btn" data-a="ics">Добавить пары в Календарь</button>
          <div class="muted" style="margin-top:6px">Пары на 7 дней вперёд с напоминанием за 15 минут. Повторное добавление может создать дубли.</div></div>
        <div class="card"><button class="btn secondary" data-a="report">Отчёт для разработчика</button>
          <div class="muted" style="margin-top:6px">Копирует структуру страниц LMS без твоих данных — пришли его, если что-то показывается неправильно.</div>${rep}</div>
        <div class="card"><button class="btn secondary" data-a="close">Закрыть панель</button></div>
        <div class="muted" style="margin:4px">AITU Dashboard ${VERSION}</div>`;
    }

    function render() {
      if (!root) return;
      let body;
      const loginBanner = '<div class="card">Сессия LMS закончилась, ниже прошлые данные.'
        + '<a class="btn" href="/login/index.php">Войти в LMS</a></div>';
      if (state.settings) body = viewSettings();
      else if (state.notLoggedIn && state.data) {
        body = loginBanner + (state.tab === 'today' ? viewToday() : state.tab === 'att' ? viewAttendance() : viewGrades());
      } else if (state.notLoggedIn) {
        body = `<div class="center">Сессия LMS закончилась.<a class="btn" href="/login/index.php">Войти в LMS</a>
          <div class="muted" style="margin-top:10px">После входа снова открой иконку AITU.</div></div>`;
      } else if (!state.data) {
        body = state.error
          ? `<div class="center err">Не получилось загрузить: ${esc(state.error)}<br>Проверь интернет или войди в LMS заново.
             <a class="btn" href="/login/index.php">Войти в LMS</a><button class="btn secondary" data-a="refresh">Повторить</button></div>`
          : '<div class="center">Загружаю данные из LMS…</div>';
      } else {
        body = (state.error ? `<div class="card err">Не удалось обновить: ${esc(state.error)}. Показаны прошлые данные.</div>` : '')
          + (state.tab === 'today' ? viewToday() : state.tab === 'att' ? viewAttendance() : viewGrades());
      }
      const upd = state.loading ? 'обновляю…' : state.data ? `обновлено в ${hhmm(new Date(state.data.updatedAt))}` : '';
      const tab = (id, label) => `<button data-a="tab" data-id="${id}" class="${state.tab === id && !state.settings ? 'on' : ''}">${label}</button>`;
      root.innerHTML = `<style>${CSS}</style><div class="app">
        <header><h1>AITU<small>${upd}</small></h1>
          <button class="icon" data-a="refresh" aria-label="Обновить">↻</button>
          <button class="icon" data-a="settings" aria-label="Настройки">⚙</button></header>
        <main>${body}</main>
        <nav>${tab('today', 'Сегодня')}${tab('att', 'Аттенданс')}${tab('grades', 'Оценки')}</nav></div>`;
    }

    window.addEventListener('hashchange', route);
    window.addEventListener('pageshow', route);
    route();
  }

  function shouldRun() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return false;
    const h = location.hostname;
    return h === LMS_HOST || (!!window.__AITU_TEST_HOST__ && window.__AITU_TEST_HOST__ === h);
  }

  // ---------------------------------------------------------------------------
  // Exports / entry
  // ---------------------------------------------------------------------------

  const api = {
    parseSessionDateTime,
    classifySession,
    parseNumber,
    parseAttendancePage,
    parseAttendanceIndex,
    attendanceStats,
    parseGradesOverview,
    parseUserGrades,
    NotLoggedIn,
    extractSesskey,
    limit,
    loadDashboard,
    loadCourseGrades,
    reviveDashboard,
    buildICS,
    pageSkeleton,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  if (shouldRun()) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }
})();
