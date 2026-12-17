# AITU Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Safari userscript (run by the iOS "Userscripts" extension) that adds a full-screen dashboard to lms.astanait.edu.kz showing today's classes, attendance per course and grades per course.

**Architecture:** One file `aitu-dashboard.user.js`. Its top half is pure functions (HTML string → data, data → numbers/ICS/report), exported via `module.exports` when run under Node so they can be tested with `node:test` + jsdom. Its bottom half is the browser part: same-origin `fetch` to LMS pages, cache in `localStorage`, UI in a Shadow DOM overlay shown when `location.hash === '#aitu'`.

**Tech Stack:** Plain ES2020 JavaScript, no runtime deps. Dev: Node 22 `node:test`, `jsdom`, Playwright (preinstalled) for a smoke test against a fake LMS. GitHub Actions for tests.

**Spec:** `docs/superpowers/specs/2026-12-17-aitu-dashboard-design.md`

## Global Constraints

- Requests only to `https://lms.astanait.edu.kz` (same origin, `credentials: 'same-origin'`). No CDN, no external libs, no analytics.
- Max 3 concurrent LMS requests. Auto refresh no more often than every 10 minutes; the «Обновить» button bypasses that.
- UI text in Russian.
- Attendance threshold default 70, user-editable; stored in localStorage.
- Never show a number that failed to parse: per-course `error` field rendered as «не удалось прочитать».
- On non-dashboard LMS pages, only add a small floating «AITU» button.
- Metadata: `@match https://lms.astanait.edu.kz/*`, `@inject-into auto`, `@noframes`, `@updateURL`/`@downloadURL` = `https://raw.githubusercontent.com/kageninnnnn/aitu-dashboard/main/aitu-dashboard.user.js`. Bump `@version` on every release.
- No real LMS pages committed; fixtures are synthetic, built from mod_attendance and Moodle 4.5 renderer markup.

## Review Focus

1. LMS in Russian/Kazakh: dates like «Пн 15 дек 2026», «09:00 - 10:50», decimal commas «1,5 / 2» — must parse like English «Mon 15 Dec 2026 9:00AM - 10:50AM».
2. Session rows that are not ordinary: «Submit attendance» link (colspan 3), enrolment-start notice (colspan 3), `?` status — must not count as absences.
3. Logged-out session: any fetch redirected to `/login/` → «Войти в LMS» screen, cache kept.
4. Course with no attendance activity or two activities → course still listed in grades; attendance shows «нет журнала посещаемости» or merges both.
5. Grade report variants: hidden/`-` grades, category rows, missing `column-percentage` → no crash, total detected via `.courseitem`.

---

### Task 1: Scaffold + date/time/type helpers

**Files:**
- Create: `aitu-dashboard.user.js`, `package.json`, `test/helpers.test.js`, `test/setup.js`, `.gitignore`

**Interfaces:**
- Produces (exported from `aitu-dashboard.user.js`):
  - `parseSessionDateTime(text: string): {start: Date, end: Date|null} | null` — local time.
  - `classifySession(description: string): 'lecture'|'practice'|'lab'|'other'`
  - `parseNumber(text: string): number|null` — handles `,` decimals, `%`, `-`/`?` → null.
- `test/setup.js` exports `parseHTML(html): Document` using jsdom; the userscript uses global `DOMParser` and the setup assigns `global.DOMParser` from jsdom.

- [ ] **Step 1: Write failing tests** in `test/helpers.test.js`:
  - `parseSessionDateTime('Mon 15 Dec 2026 9:00AM - 10:50AM')` → start `2026-12-15 09:00`, end `10:50` (local).
  - `'Пн 15 дек 2026 09:00 - 10:50'` → same; `'Дс 15 жел 2026 14:00 - 15:50'` → 14:00–15:50 on 2026-12-15; `'Wed 3 Sep 2025 12:30PM'` → 12:30, end null; `'garbage'` → null.
  - `classifySession('Lecture 5')` → lecture; `'Практика'` → practice; `'Дәріс'` → lecture; `'Lab 2'` → lab; `'Regular class session'` → other.
  - `parseNumber('85,7%')` → 85.7; `'?'` → null; `'2.0'` → 2.
- [ ] **Step 2:** `npm test` → FAIL (module missing).
- [ ] **Step 3: Implement.** Month tokens: en (jan…dec), ru (янв, фев, мар, апр, ма[йя], июн, июл, авг, сен, окт, ноя, дек), kk (қаң, ақп, нау, сәу, мам, мау, шіл, там, қыр, қаз, қар, жел); match `(\d{1,2})\s+(<month>)\S*\s+(\d{4})` case-insensitive, then times `(\d{1,2})[:.](\d{2})\s*(AM|PM)?` (first = start, second = end). Keywords: lecture/лекц/дәріс → lecture; practice/practical/практ/seminar/семинар/tutorial → practice; lab/лаб → lab.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `add userscript scaffold and date helpers`.

### Task 2: Attendance parsing and stats

**Files:**
- Modify: `aitu-dashboard.user.js`
- Create: `test/fixtures/attendance-en.html`, `test/fixtures/attendance-ru.html`, `test/fixtures/attendance-index.html`, `test/attendance.test.js`

**Interfaces:**
- Produces:
  - `parseAttendancePage(html: string): {sessions: Session[], summary: {taken: number|null, percentTaken: number|null, maxPossiblePercent: number|null} }` throws `Error('attendance table not found')` if no `table.generaltable.attwidth`.
  - `Session = {start: Date, end: Date|null, description: string, type, status: string|null, points: number|null, maxPoints: number|null, taken: boolean}`
  - `parseAttendanceIndex(html: string): number[]` — cmids from links `mod/attendance/view.php?id=N`.
  - `attendanceStats(sessions: Session[], thresholdPct: number, now: Date): {percent: number|null, taken: number, absences: number, remaining: number, allowedMisses: number|null}`.

Fixture markup follows mod_attendance `construct_user_sessions_log`: headers Date/Description/Status/Points/Remarks, cells with `colclasses` `datecol, desccol, statuscol, pointscol, remarkscol`; summary `table.attlist` rows in fixed order (taken, points taken, % taken, total, points all, % all, max points, max %). Include rows: Present `2 / 2`, Absent `0 / 2`, Late `1 / 2`, future `? / 2`, a «Submit attendance» colspan-3 row, an enrolment-start colspan-3 row.

- [ ] **Step 1: Write failing tests:** en fixture → 6 sessions, 3 taken; summary.percentTaken 50; ru fixture with `1,5 / 2` → points 1.5; columns located by `td` class (`datecol` etc.), falling back to header text order. `attendanceStats` on 3 taken (2+0+1 of 6) + 7 future of max 2, threshold 70 → percent 50, remaining 7, allowedMisses `floor((3 + 14 - 0.7*20)/2)` = 1. With 0 future → allowedMisses null. Colspan rows → `taken:false, status:null`, not counted as absences. Index fixture → `[103273, 104000]`.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implement.** `percent` = summary value when given, else `100*points/maxTaken`. `allowedMisses = max(0, floor((P + R*m − t·(M + R*m)) / m))` where P = earned points, M = max of taken, R = future untaken count, m = their average max points, t = threshold/100.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `parse attendance pages`.

### Task 3: Grades parsing

**Files:**
- Modify: `aitu-dashboard.user.js`
- Create: `test/fixtures/grades-overview.html`, `test/fixtures/grades-user.html`, `test/grades.test.js`

**Interfaces:**
- Produces:
  - `parseGradesOverview(html): {courseId: number, name: string, grade: string}[]` — `table#overview-grade`, id from link `?id=` (`/course/user.php` or `/grade/report/user/index.php`).
  - `parseUserGrades(html): {items: {name, grade, range, percentage, isTotal, isCategory}[], total: {grade, percentage}|null}` — `table.user-grade`; name from `.rowtitle` else cell text; `isTotal` when itemname contains `.courseitem`; category rows (`th.category`) kept with `isCategory: true`.

- [ ] **Step 1: Failing tests:** overview fixture with 3 courses (one hidden `-`) → 3 rows, ids parsed from both link styles; user fixture with Midterm `85.00`, Endterm `-`, category row, course total `78.50` / `78.50 %` → total `{grade:'78.50', percentage:'78.50 %'}`; fixture without `column-percentage` → percentage `''`, no throw.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `parse grade reports`.

### Task 4: Data loader (fetch, discovery, cache, login detection)

**Files:**
- Modify: `aitu-dashboard.user.js`
- Create: `test/loader.test.js`

**Interfaces:**
- Consumes: Task 2–3 parsers.
- Produces:
  - `class NotLoggedIn extends Error`
  - `extractSesskey(html): string|null` — `"sesskey":"…"` in `M.cfg` or `sesskey=…` in a logout link.
  - `async loadDashboard({fetchText, now, threshold, cache}): Dashboard` where `fetchText(path) → Promise<{url, text}>` (browser impl wraps `fetch` and throws `NotLoggedIn` when the final URL contains `/login/`).
  - `Dashboard = {updatedAt: string, courses: {id, name, attendance: {stats, sessions, error}|null, grade: string|null}[], today: (Session & {courseName})[]}`
  - `async loadCourseGrades(fetchText, courseId)` — lazy, for expanding a course.
  - `limit(n)` concurrency helper.

Flow: GET `/my/` → sesskey → POST `/lib/ajax/service.php?sesskey=…&info=core_course_get_enrolled_courses_by_timeline_classification` body `[{"index":0,"methodname":"core_course_get_enrolled_courses_by_timeline_classification","args":{"offset":0,"limit":0,"classification":"inprogress","sort":"fullname","customfieldname":"","customfieldvalue":""}}]`; on failure fall back to `parseGradesOverview` course list. GET `/grade/report/overview/index.php` for totals. Per course (limit 3): cmids from cache (`cmidCache`, 7 days) or `/mod/attendance/index.php?id=`; then `/mod/attendance/view.php?id=<cmid>&view=5`; several cmids → merged sessions. Per-course failure → `attendance.error = message`, others continue. `today` = sessions whose start is on `now`'s local date, sorted by start.

- [ ] **Step 1: Failing tests** with a fake `fetchText` mapping paths → fixtures: two courses, one with attendance, one whose index has no cmid → `attendance: null`; a course whose view page is garbage → `attendance.error` set, the other course fine; today list contains only sessions on `now`'s date sorted; a fetch returning url `/login/index.php` → `loadDashboard` rejects with `NotLoggedIn`; AJAX failure → courses come from overview; `limit(3)` never runs >3 at once.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `load dashboard data from LMS`.

### Task 5: Calendar export and diagnostics report

**Files:**
- Modify: `aitu-dashboard.user.js`
- Create: `test/export.test.js`

**Interfaces:**
- Produces:
  - `buildICS(sessions: (Session & {courseName})[], now: Date, days = 7): string` — VCALENDAR with one VEVENT per session starting within `days`; `UID:` `aitu-<start epoch>-<hash(courseName)>@aitu-dashboard`; `DTSTART/DTEND` in UTC `Z`; `SUMMARY: <courseName> — <Лекция|Практика|Лаба|Занятие>`; `BEGIN:VALARM … TRIGGER:-PT15M`. CRLF line endings, text escaped (`,` `;` `\n`).
  - `pageSkeleton(html: string, label: string): string` — per table: class, header texts, row count, first 2 body rows with letters → `a`, digits → `9`.

- [ ] **Step 1: Failing tests:** 3 sessions (yesterday, tomorrow, +10 days) → exactly 1 VEVENT, contains `TRIGGER:-PT15M` and CRLF; comma in course name escaped. Skeleton of attendance fixture contains `attwidth`, header `Status`, and none of the fixture's description words.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `add calendar export and diagnostics`.

### Task 6: Browser UI

**Files:**
- Modify: `aitu-dashboard.user.js`
- Create: `test/smoke/server.js`, `test/smoke/smoke.test.js`

**Interfaces:**
- Consumes: `loadDashboard`, `loadCourseGrades`, `buildICS`, `pageSkeleton`.
- Produces: `init()` — runs only when `typeof window !== 'undefined' && location.hostname` is the LMS host or `window.__AITU_TEST_HOST__` matches.

Behaviour: not `#aitu` → fixed «AITU» button bottom-right linking to `/my/#aitu`. `#aitu` → host div with Shadow DOM covering the page, `hashchange` toggles. Render cached dashboard instantly (`localStorage['aitu.dashboard']`) with «обновлено в HH:MM», refresh if older than 10 min. Tabs: «Сегодня» (time, course, type badge, status), «Аттенданс» (course, percent coloured red < threshold, amber < threshold+10, «можно пропустить ещё N», tap → session list), «Оценки» (course + total, tap → `loadCourseGrades`). Header: «Обновить», «⚙» (threshold input, «Добавить пары в Календарь» → `location.href = 'data:text/calendar;charset=utf-8,' + encodeURIComponent(ics)`, «Отчёт для разработчика» → `navigator.clipboard.writeText` of skeletons collected during last load, «Закрыть»). `NotLoggedIn` → «Войти в LMS» link to `/login/index.php`. Light/dark via `prefers-color-scheme`.

- [ ] **Step 1: Failing smoke test:** `server.js` serves fixtures at LMS paths on localhost (with `/my/` containing `M.cfg` sesskey and an AJAX endpoint returning two courses); Playwright loads `/my/#aitu` with the userscript injected (`addInitScript` setting `__AITU_TEST_HOST__`, then script), asserts tab «Сегодня» shows a session, «Аттенданс» shows `50%`, «Оценки» shows `78.50`; without hash only the «AITU» button exists.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS (`npm run smoke`), take one screenshot at iPhone 11 viewport for the report.
- [ ] **Step 5:** Commit `add dashboard UI`.

### Task 7: README, CI, release

**Files:**
- Modify: `README.md`
- Create: `.github/workflows/test.yml`

- [ ] **Step 1:** README in Russian: what it is, install steps 1–4 from the spec (with the raw link), how to add to Home Screen, how to send the diagnostics report, privacy note.
- [ ] **Step 2:** Workflow: on push/PR, ubuntu-latest, Node 22, `npm ci`, `npm test`.
- [ ] **Step 3:** `npm test` locally → PASS; set `@version 0.1.0`.
- [ ] **Step 4:** Commit `add README and CI`, push `main`.
