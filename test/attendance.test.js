'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { lib } = require('./setup');

const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');

test('parses English attendance page sessions', () => {
  const { sessions } = lib.parseAttendancePage(fx('attendance-en.html'));
  assert.equal(sessions.length, 6);
  assert.equal(sessions.filter((s) => s.taken).length, 3);
  const [first, absent, late, future, submit, enrol] = sessions;
  assert.equal(first.description, 'Lecture 1 Intro');
  assert.equal(first.type, 'lecture');
  assert.equal(first.status, 'Present');
  assert.equal(first.points, 2);
  assert.equal(first.maxPoints, 2);
  assert.equal(first.start.getHours(), 9);
  assert.equal(first.end.getMinutes(), 50);
  assert.equal(absent.points, 0);
  assert.equal(absent.type, 'practice');
  assert.equal(late.points, 1);
  assert.equal(future.taken, false);
  assert.equal(future.status, null);
  assert.equal(future.maxPoints, 2);
  assert.equal(submit.taken, false);
  assert.equal(submit.status, null);
  assert.equal(enrol.taken, false);
  assert.equal(enrol.status, null);
});

test('parses attendance summary table', () => {
  const { summary } = lib.parseAttendancePage(fx('attendance-en.html'));
  assert.equal(summary.taken, 3);
  assert.equal(summary.percentTaken, 50);
  assert.equal(summary.maxPossiblePercent, 70);
});

test('parses Russian page by header order with decimal commas', () => {
  const { sessions, summary } = lib.parseAttendancePage(fx('attendance-ru.html'));
  assert.equal(sessions.length, 2);
  assert.equal(sessions[0].points, 1.5);
  assert.equal(sessions[0].status, 'Опоздал');
  assert.equal(sessions[0].type, 'lecture');
  assert.equal(sessions[1].start.getHours(), 14);
  assert.equal(summary.percentTaken, 87.5);
  assert.equal(summary.maxPossiblePercent, null);
});

test('throws when attendance table is missing', () => {
  assert.throws(() => lib.parseAttendancePage('<html><body>nope</body></html>'), /attendance table not found/);
});

test('extracts attendance cmids from index page', () => {
  assert.deepEqual(lib.parseAttendanceIndex(fx('attendance-index.html')), [103273, 104000]);
});

function sess(day, points, max, taken) {
  return { start: new Date(2026, 11, day, 9, 0), end: null, description: '', type: 'other',
    status: taken ? 'x' : null, points, maxPoints: max, taken };
}

test('computes stats and allowed misses', () => {
  const now = new Date(2026, 11, 10, 12, 0);
  const sessions = [sess(1, 2, 2, true), sess(2, 0, 2, true), sess(3, 1, 2, true)];
  for (let d = 11; d < 18; d++) sessions.push(sess(d, null, 2, false));
  const st = lib.attendanceStats(sessions, 70, now);
  assert.equal(st.percent, 50);
  assert.equal(st.taken, 3);
  assert.equal(st.absences, 1);
  assert.equal(st.remaining, 7);
  assert.equal(st.allowedMisses, 1);
});

test('allowed misses is null with no future sessions', () => {
  const now = new Date(2026, 11, 10, 12, 0);
  const st = lib.attendanceStats([sess(1, 2, 2, true)], 70, now);
  assert.equal(st.allowedMisses, null);
  assert.equal(st.percent, 100);
});

test('allowed misses never negative', () => {
  const now = new Date(2026, 11, 10, 12, 0);
  const sessions = [sess(1, 0, 2, true), sess(2, 0, 2, true), sess(20, null, 2, false)];
  assert.equal(lib.attendanceStats(sessions, 70, now).allowedMisses, 0);
});

test('summary percent overrides computed percent', () => {
  const now = new Date(2026, 11, 10, 12, 0);
  const st = lib.attendanceStats([sess(1, 2, 2, true)], 70, now, { percentTaken: 93.3 });
  assert.equal(st.percent, 93.3);
});

test('untaken past sessions are not counted as absences or remaining', () => {
  const now = new Date(2026, 11, 10, 12, 0);
  const { sessions } = lib.parseAttendancePage(fx('attendance-en.html'));
  const st = lib.attendanceStats(sessions, 70, new Date(2026, 11, 10, 12, 0));
  assert.equal(st.absences, 1);
  assert.equal(st.remaining, 2);
  void now;
});

test('no taken sessions gives null percent', () => {
  const now = new Date(2026, 11, 10, 12, 0);
  const st = lib.attendanceStats([sess(20, null, 2, false)], 70, now);
  assert.equal(st.percent, null);
});
