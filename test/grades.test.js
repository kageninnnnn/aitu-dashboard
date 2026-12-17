'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { lib } = require('./setup');

const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');

test('parses grades overview with both link styles', () => {
  const rows = lib.parseGradesOverview(fx('grades-overview.html'));
  assert.deepEqual(rows, [
    { courseId: 101, name: 'Algorithms and Data Structures', grade: '78.50' },
    { courseId: 202, name: 'Philosophy', grade: '91.20' },
    { courseId: 303, name: 'Physical Education', grade: '-' },
  ]);
});

test('overview without table returns empty list', () => {
  assert.deepEqual(lib.parseGradesOverview('<html><body></body></html>'), []);
});

test('parses user grade report items and total', () => {
  const r = lib.parseUserGrades(fx('grades-user.html'));
  assert.deepEqual(r.total, { grade: '78.50', percentage: '78.50 %' });
  const names = r.items.map((i) => i.name);
  assert.deepEqual(names, ['Algorithms and Data Structures', 'Register Midterm', 'Register Endterm', 'Quiz 1', 'Course total']);
  assert.equal(r.items[0].isCategory, true);
  assert.equal(r.items[1].grade, '85.00');
  assert.equal(r.items[1].range, '0–100');
  assert.equal(r.items[1].percentage, '85.00 %');
  assert.equal(r.items[2].grade, '-');
  assert.equal(r.items[4].isTotal, true);
  assert.equal(r.items[1].isTotal, false);
});

test('user report without percentage column does not throw', () => {
  const r = lib.parseUserGrades(fx('grades-user-nopct.html'));
  assert.equal(r.items[0].name, 'Lab 1');
  assert.equal(r.items[0].percentage, '');
  assert.deepEqual(r.total, { grade: '10.00', percentage: '' });
});

test('user report missing table throws', () => {
  assert.throws(() => lib.parseUserGrades('<html></html>'), /grade table not found/);
});
