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
})();
