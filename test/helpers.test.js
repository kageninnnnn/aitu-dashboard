'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { lib } = require('./setup');

function hm(d) { return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()]; }

test('parses English date with AM/PM range', () => {
  const r = lib.parseSessionDateTime('Mon 15 Dec 2026 9:00AM - 10:50AM');
  assert.deepEqual(hm(r.start), [2026, 12, 15, 9, 0]);
  assert.deepEqual(hm(r.end), [2026, 12, 15, 10, 50]);
});

test('parses PM times', () => {
  const r = lib.parseSessionDateTime('Tue 16 Dec 2026 1:00 PM - 2:50 PM');
  assert.deepEqual(hm(r.start), [2026, 12, 16, 13, 0]);
  assert.deepEqual(hm(r.end), [2026, 12, 16, 14, 50]);
});

test('parses 12 AM/PM edge cases', () => {
  const r = lib.parseSessionDateTime('Tue 16 Dec 2026 12:30PM - 12:10AM');
  assert.deepEqual(hm(r.start), [2026, 12, 16, 12, 30]);
  assert.equal(r.end.getHours(), 0);
});

test('parses Russian date with 24h range', () => {
  const r = lib.parseSessionDateTime('Пн 15 дек 2026 09:00 - 10:50');
  assert.deepEqual(hm(r.start), [2026, 12, 15, 9, 0]);
  assert.deepEqual(hm(r.end), [2026, 12, 15, 10, 50]);
});

test('parses Russian genitive month (мая)', () => {
  const r = lib.parseSessionDateTime('Пт 1 мая 2026 08:00');
  assert.deepEqual(hm(r.start), [2026, 5, 1, 8, 0]);
});

test('parses Kazakh date', () => {
  const r = lib.parseSessionDateTime('Дс 15 жел 2026 14:00 - 15:50');
  assert.deepEqual(hm(r.start), [2026, 12, 15, 14, 0]);
  assert.deepEqual(hm(r.end), [2026, 12, 15, 15, 50]);
});

test('start without end gives null end', () => {
  const r = lib.parseSessionDateTime('Wed 3 Sep 2025 12:30PM');
  assert.deepEqual(hm(r.start), [2025, 9, 3, 12, 30]);
  assert.equal(r.end, null);
});

test('garbage gives null', () => {
  assert.equal(lib.parseSessionDateTime('garbage'), null);
  assert.equal(lib.parseSessionDateTime(''), null);
});

test('classifies session types', () => {
  assert.equal(lib.classifySession('Lecture 5'), 'lecture');
  assert.equal(lib.classifySession('Практика'), 'practice');
  assert.equal(lib.classifySession('Дәріс'), 'lecture');
  assert.equal(lib.classifySession('Lab 2'), 'lab');
  assert.equal(lib.classifySession('Лекция'), 'lecture');
  assert.equal(lib.classifySession('Seminar'), 'practice');
  assert.equal(lib.classifySession('Regular class session'), 'other');
});

test('parses numbers', () => {
  assert.equal(lib.parseNumber('85,7%'), 85.7);
  assert.equal(lib.parseNumber('?'), null);
  assert.equal(lib.parseNumber('-'), null);
  assert.equal(lib.parseNumber('2.0'), 2);
  assert.equal(lib.parseNumber(' 100 % '), 100);
});

test('parses hour-only AM/PM times as shown by AITU LMS', () => {
  const a = lib.parseSessionDateTime('Mon 14 Dec 2026 10AM - 1PM');
  assert.deepEqual(hm(a.start), [2026, 12, 14, 10, 0]);
  assert.deepEqual(hm(a.end), [2026, 12, 14, 13, 0]);
  const b = lib.parseSessionDateTime('Tue 15 Dec 2026 9AM - 9:50AM');
  assert.deepEqual(hm(b.start), [2026, 12, 15, 9, 0]);
  assert.deepEqual(hm(b.end), [2026, 12, 15, 9, 50]);
  const c = lib.parseSessionDateTime('Sat 12 Dec 2026 12PM');
  assert.deepEqual(hm(c.start), [2026, 12, 12, 12, 0]);
  assert.equal(c.end, null);
  const d = lib.parseSessionDateTime('Wed 9 Dec 2026 4PM - 5:50PM');
  assert.deepEqual(hm(d.start), [2026, 12, 9, 16, 0]);
  assert.deepEqual(hm(d.end), [2026, 12, 9, 17, 50]);
});
