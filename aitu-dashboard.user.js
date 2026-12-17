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

  // ---------------------------------------------------------------------------
  // Exports / entry
  // ---------------------------------------------------------------------------

  const api = {
    parseSessionDateTime,
    classifySession,
    parseNumber,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
