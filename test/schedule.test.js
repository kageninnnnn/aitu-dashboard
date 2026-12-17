'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { lib } = require('./setup');

// Synthetic term: Mon 7 Dec 2026 – Sat 13 Feb 2027; course 0 practice Mon 11:00 (2h), lecture Tue 14:00 (2h).
function rawSchedule() {
  const k = [];
  for (let w = 0; w < 10; w++) {
    const mon = new Date(2026, 11, 7 + w * 7);
    const tue = new Date(2026, 11, 8 + w * 7);
    const f = (d, hh) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}${hh}`;
    k.push([0, f(mon, '1100'), 110, 'P', 2]);
    k.push([0, f(tue, '1400'), 110, 'L', 2]);
  }
  k.push([1, '202612171000', 110, 'P', 2]);
  return {
    v: 1, s: '2026-12-07', e: '2027-02-13',
    h: ['2026-12-16', '2027-01-04'],
    c: [['Information Security Risk Management & Compliance', 'ISRMC53'], ['Philosophy', 'PHIL51']],
    k,
  };
}

test('schedule round-trips through base64url encoding', () => {
  const enc = lib.encodeSchedule(rawSchedule());
  assert.match(enc, /^[A-Za-z0-9_-]+$/);
  const s = lib.decodeSchedule(enc);
  assert.equal(s.courses.length, 2);
  assert.equal(s.courses[0].code, 'ISRMC53');
  assert.equal(s.classes.length, 20); // 21 minus the Mon 4 Jan holiday
  const c = s.classes[0];
  assert.equal(c.course, 0);
  assert.equal(c.type, 'practice');
  assert.equal(c.hours, 2);
  assert.equal(c.start.getHours(), 11);
  assert.equal(c.end.getHours(), 12);
  assert.equal(c.end.getMinutes(), 50);
  assert.equal(s.termStart.getDate(), 7);
  assert.equal(s.termEnd.getMonth(), 1);
});

test('decodeSchedule drops classes on holidays', () => {
  const s = lib.decodeSchedule(lib.encodeSchedule(rawSchedule()));
  // 2027-01-04 is a Monday in week 5 → that practice is gone
  assert.equal(s.classes.filter((c) => c.start.getFullYear() === 2027 && c.start.getMonth() === 0 && c.start.getDate() === 4).length, 0);
});

test('decodeSchedule rejects garbage', () => {
  assert.throws(() => lib.decodeSchedule('!!!'), /bad schedule/);
  assert.throws(() => lib.decodeSchedule(lib.encodeSchedule({ v: 2 })), /bad schedule/);
});

test('week of term', () => {
  const s = lib.decodeSchedule(lib.encodeSchedule(rawSchedule()));
  assert.equal(lib.termWeek(s, new Date(2026, 11, 17, 12)), 2);
  assert.equal(lib.termWeek(s, new Date(2026, 11, 7, 0, 1)), 1);
  assert.equal(lib.termWeek(s, new Date(2027, 1, 13, 12)), 10);
  assert.equal(lib.termWeeks(s), 10);
});

test('matches Moodle course names to schedule courses', () => {
  const s = lib.decodeSchedule(lib.encodeSchedule(rawSchedule()));
  assert.equal(lib.matchCourse('Information Security Risk Management and Compliance', s.courses), 0);
  assert.equal(lib.matchCourse('ISRMC53 | Risk management (2026-2027)', s.courses), 0);
  assert.equal(lib.matchCourse('PHILOSOPHY [EN]', s.courses), 1);
  assert.equal(lib.matchCourse('Physical Education', s.courses), -1);
});

function sess(y, mo, d, h, points, max) {
  return { start: new Date(y, mo, d, h), end: null, description: '', type: 'other',
    status: points === null ? null : 'x', points, maxPoints: max, taken: points !== null };
}

test('term stats count future classes from the schedule, in pairs', () => {
  const s = lib.decodeSchedule(lib.encodeSchedule(rawSchedule()));
  const planned = lib.plannedFor(s, 0, 'Risk Management');
  const now = new Date(2026, 11, 17, 12); // after Mon 14 + Tue 15 of week 2
  // Moodle: 4 sessions so far (one per pair), one absence
  const sessions = [sess(2026, 11, 7, 11, 2, 2), sess(2026, 11, 8, 14, 2, 2), sess(2026, 11, 14, 11, 0, 2), sess(2026, 11, 15, 14, 2, 2)];
  const st = lib.termStats(sessions, planned, 70, now, s.termStart);
  assert.equal(st.unit, 'class');
  assert.equal(st.remaining, 15); // 20 pairs − 4 past − holiday Mon 4 Jan
  assert.equal(st.percent, 75);
  // P=6 M=8 R=15 m=2: projected (6+30)/(8+30)=94.7 ; allowed floor((36-0.7*38)/2)=floor(4.7)=4
  assert.equal(st.projected, 94.7);
  assert.equal(st.allowedMisses, 4);
  assert.equal(st.absences, 1);
});

test('term stats switch to hours when Moodle has a session per hour', () => {
  const s = lib.decodeSchedule(lib.encodeSchedule(rawSchedule()));
  const planned = lib.plannedFor(s, 0, 'Risk Management');
  const now = new Date(2026, 11, 17, 12);
  const sessions = [];
  [[7, 11], [7, 12], [8, 14], [8, 15], [14, 11], [14, 12], [15, 14], [15, 15]].forEach(([d, h]) => sessions.push(sess(2026, 11, d, h, 1, 1)));
  const st = lib.termStats(sessions, planned, 70, now, s.termStart);
  assert.equal(st.unit, 'hour');
  assert.equal(st.remaining, 30);
});

test('projected below threshold gives zero allowed misses', () => {
  const s = lib.decodeSchedule(lib.encodeSchedule(rawSchedule()));
  const planned = lib.plannedFor(s, 0, 'x');
  const now = new Date(2027, 1, 12, 12); // only Mon 8 Feb + Tue 9 Feb passed; nothing left in week 10 except none
  const sessions = Array.from({ length: 18 }, (_, i) => sess(2026, 11, 7 + i, 11, 0, 2));
  const st = lib.termStats(sessions, planned, 70, now, s.termStart);
  assert.equal(st.remaining, 0);
  assert.equal(st.allowedMisses, 0);
  assert.equal(st.projected, 0);
});

test('a class already marked today is not counted as remaining', () => {
  const s = lib.decodeSchedule(lib.encodeSchedule(rawSchedule()));
  const planned = lib.plannedFor(s, 0, 'x');
  const now = new Date(2026, 11, 14, 11, 30); // Monday practice in progress and already marked
  const sessions = [sess(2026, 11, 7, 11, 2, 2), sess(2026, 11, 8, 14, 2, 2), sess(2026, 11, 14, 11, 2, 2)];
  const st = lib.termStats(sessions, planned, 70, now, s.termStart);
  assert.equal(st.remaining, 16); // 19 non-holiday pairs − 3 done
});

test('Moodle course named Lecture only uses lecture classes', () => {
  const s = lib.decodeSchedule(lib.encodeSchedule(rawSchedule()));
  assert.equal(lib.plannedFor(s, 0, 'Risk Management (Lecture)').every((c) => c.type === 'lecture'), true);
  assert.equal(lib.plannedFor(s, 0, 'Risk Management (Lecture)').length, 10);
});

test('today from schedule merges Moodle marks', () => {
  const s = lib.decodeSchedule(lib.encodeSchedule(rawSchedule()));
  const courses = [
    { id: 1, name: 'Philosophy', attendance: { sessions: [sess(2026, 11, 17, 10, 2, 2)] } },
    { id: 2, name: 'Information Security Risk Management & Compliance', attendance: null },
  ];
  const today = lib.todayFromSchedule(s, courses, new Date(2026, 11, 17, 12));
  assert.equal(today.length, 1);
  assert.equal(today[0].courseName, 'Philosophy');
  assert.equal(today[0].type, 'practice');
  assert.equal(today[0].status, 'x');
  assert.equal(today[0].points, 2);
  const tomorrow = lib.todayFromSchedule(s, courses, new Date(2026, 11, 14, 8));
  assert.equal(tomorrow[0].courseName, 'Information Security Risk Management & Compliance');
  assert.equal(tomorrow[0].status, null);
});

test('term stats report totals: past, attended, missed, remaining', () => {
  const s = lib.decodeSchedule(lib.encodeSchedule(rawSchedule()));
  const planned = lib.plannedFor(s, 0, 'x');
  const now = new Date(2026, 11, 17, 12);
  const sessions = [sess(2026, 11, 7, 11, 2, 2), sess(2026, 11, 8, 14, 1, 2), sess(2026, 11, 14, 11, 0, 2), sess(2026, 11, 15, 14, 2, 2)];
  const st = lib.termStats(sessions, planned, 70, now, s.termStart, null, s.holidays);
  assert.equal(st.past, 4);
  assert.equal(st.attended, 3); // late (1/2) still counts as attended
  assert.equal(st.absences, 1);
  assert.equal(st.remaining, 15);
  assert.equal(st.total, 19);
});

test('pre-created future Moodle sessions win when there are more of them, holidays excluded', () => {
  const s = lib.decodeSchedule(lib.encodeSchedule(rawSchedule()));
  const planned = lib.plannedFor(s, 0, 'x');
  const now = new Date(2026, 11, 17, 12);
  const sessions = [sess(2026, 11, 7, 11, 2, 2), sess(2026, 11, 8, 14, 2, 2), sess(2026, 11, 14, 11, 2, 2), sess(2026, 11, 15, 14, 2, 2)];
  for (let i = 0; i < 20; i++) sessions.push(sess(2026, 11, 18 + i, 9, null, 2)); // Dec 18 .. Jan 6, includes holiday Jan 4
  sessions.push(sess(2027, 0, 4, 9, null, 2)); // on a holiday → ignored
  const st = lib.termStats(sessions, planned, 70, now, s.termStart, null, s.holidays);
  assert.equal(st.remaining, 19); // 20 pre-created minus Jan 4; calendar alone would give 15
});
