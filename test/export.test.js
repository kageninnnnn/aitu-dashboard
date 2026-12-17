'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { lib } = require('./setup');

const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');
const NOW = new Date(2026, 11, 10, 12, 0);

function s(dayOffset, name, type) {
  const start = new Date(2026, 11, 10 + dayOffset, 9, 0);
  return { start, end: new Date(start.getTime() + 110 * 60000), description: 'x', type, courseName: name };
}

test('ICS has one event within 7 days with a 15 minute alarm', () => {
  const ics = lib.buildICS([s(-1, 'Old', 'lecture'), s(1, 'Algo', 'lecture'), s(10, 'Far', 'practice')], NOW);
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 1);
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /TRIGGER:-PT15M\r\n/);
  assert.match(ics, /SUMMARY:Algo — Лекция\r\n/);
  assert.match(ics, /UID:aitu-\d+-[a-z0-9]+@aitu-dashboard\r\n/);
  const start = new Date(2026, 11, 11, 9, 0);
  const z = start.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  assert.match(ics, new RegExp('DTSTART:' + z + '\\r\\n'));
  assert.match(ics, /END:VCALENDAR\r\n$/);
});

test('ICS escapes commas and semicolons in text', () => {
  const ics = lib.buildICS([s(1, 'Math, Calculus; I', 'practice')], NOW);
  assert.match(ics, /SUMMARY:Math\\, Calculus\\; I — Практика/);
});

test('ICS without end uses 50 minute default', () => {
  const ev = s(1, 'A', 'other');
  ev.end = null;
  const ics = lib.buildICS([ev], NOW);
  const end = new Date(ev.start.getTime() + 50 * 60000).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  assert.match(ics, new RegExp('DTEND:' + end));
  assert.match(ics, /SUMMARY:A — Занятие/);
});

test('skeleton keeps structure and masks personal text', () => {
  const sk = lib.pageSkeleton(fx('attendance-en.html'), '/mod/attendance/view.php?id=1&view=5');
  assert.match(sk, /attwidth/);
  assert.match(sk, /Status/);
  assert.doesNotMatch(sk, /Intro|Arrays|Pointers|sick/);
  assert.match(sk, /Aaa 9 Aaa 9999/);
  assert.match(sk, /rows: 6/);
});

test('skeleton of JSON or table-less page does not throw', () => {
  assert.match(lib.pageSkeleton('{"a":1}', '/lib/ajax'), /tables: 0/);
});
