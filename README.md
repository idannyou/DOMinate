# DOMinate

A local-first daily planner for routines, travel, and progress pictures. Each calendar date has its own checklist. Open **Today**, choose **Use template → 75 Hard**, and tap a checkbox to complete a task. The camera button opens that task’s pictures. Everything is saved in the current browser.

## Using the planner

- **Today** has a week selector, task editor, completion count, and quick templates. A fresh planner opens with an empty day. The bundled 75 Hard and Morning reset templates are applied only when selected.
- **Calendar** shows assigned work and actual activity. Select a day to see its checklist and activity below the grid. Tap the month heading to jump directly to a date. A task assigned to Monday and completed on Tuesday contributes to Monday’s checklist progress and Tuesday’s activity.
  Choose **Photos** to browse pictures by their task’s assigned date, newest day first. Tap a thumbnail to see it full screen. Swipe or use the arrows to browse, or open the checklist for that day. The added time uses your selected time zone.
- **Templates** lets you create, rename, edit, reorder, duplicate, and delete reusable checklists. Each application appends independent tasks. Applying a template to a day that already has some of its tasks adds only the missing ones, so a template never duplicates its tasks on a day. Its button then reads **Add 1 missing task** or **Added to day ✓**. Individual tasks and entire days can also be copied to another date.
- **Settings** has time zones, list and board layouts, picture review, storage estimates, storage protection status, and backups. The header clock also opens the searchable zone picker. Select **Use device time** to follow the device again.

Type into **Add a task** below the checklist and press Enter. The field stays open so you can add the next one. The sliders button next to it opens the full editor with notes, category, and carry-forward. Tap a task’s title to rename it in place. Enter saves, Escape cancels. Every completion, deletion, and move shows an **Undo** button for a few seconds. Ctrl+Z or ⌘+Z does the same outside text fields. Finished tasks gather under **Completed**, which you can collapse.

On a touch screen, swipe a task right to complete it. Swipe left to reveal **Move** and **Delete**, or long-press a task and drag it to reorder. With a mouse, drag a task to reorder it. Each gesture has a button equivalent: the checkbox, **••• → Move to another day**, **••• → Delete task**, the **Move up** and **Move down** buttons in the same menu, and Alt+↑/↓ on a focused task.

Use a task’s **•••** button to start, edit, copy, move, reorder, delete, or inspect its history. Completion takes one tap, including for an unstarted task. Reopening clears its current start and completion times and keeps earlier events.

A template can repeat. Open it and choose **Every day**, **Selected weekdays**, or **Fixed-length challenge**, with a start date and an optional end date. When a scheduled day begins in your planner’s time zone, its tasks are added once. Days missed while the planner was closed are not backfilled, and tasks you delete are not recreated automatically. Manual tasks and past days are never changed.

A challenge runs every day or on selected weekdays for a number of days or weeks, such as 75 Hard or a nine-week Mon/Wed/Fri running plan. Each scheduled day is a session. Challenges that run every day count days, and the others count sessions. **If a day is missed** chooses between **Keep going** and **Offer to start over**, which restarts the same length from today with Undo. While a challenge is near the selected day, Today shows its card with the current day, days left, the last seven sessions, and **Show all** for the full overview, runs, missed days, and the first and latest pictures. Tap a session to open that day. Finishing the last session celebrates the challenge, and finishing every session stamps **DOMINATED**.

Challenge tasks keep a link to their template step, so renaming, moving, or editing them keeps them in the challenge. Their badge reads **75 Hard · Day 23 of 75**, and **•••** shows which challenge they belong to. If you delete one by accident, use **Undo**, or later tap **Add back** on the challenge card or **Use template** on that day. Only the missing steps return, in template order.

Finishing every task on a day counts toward your streak, which appears next to the progress bar with your longest streak. Days without tasks are rest days and do not break it, and today stays open until it ends. The first time you finish a day, the planner celebrates with confetti and a **DOMINATED** stamp. Revisiting a finished day does not celebrate again. Turn celebrations off in **Settings → Streaks and celebrations**. With reduced motion enabled in the operating system, all actions still work without the decorative motion.

Tasks stay on the day you plan them for unless you turn on **Carry forward** in **Add task** or **••• → Edit task**. At midnight in your planner’s time zone, unfinished opted-in tasks move to the new day. If the planner was closed, they catch up when you return. The checklist shows **Carried from** with the original planned date and **Started** with the actual start time if you used **Start task**. Notes, pictures, and history stay with the same task. Completing a task or switching off carry-forward keeps it on its current date. Copies and template tasks start with carry-forward off.

## Run and deploy

Serve the repository root as static files. For local development, run the following in this directory and open `http://localhost:8000/`.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

For GitHub Pages, choose **Settings → Pages → Deploy from a branch**, select the branch containing these files and **/(root)**, then save. The project URL is `https://idannyou.github.io/DOMinate/`. The application, manifest, icons, and worker all resolve relative to the project directory. Deploying requires no package installation, bundling, environment variables, or credentials. [GitHub Pages publishing instructions](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

Use HTTPS or localhost. Opening the HTML as a filesystem URL bypasses the origin and service-worker environment the planner needs. After the first online load finishes caching, the planner shows **Ready to use offline**. From then on, opening the URL without a connection loads the app, and all core workflows work offline. Use the browser’s install or Add to Home Screen action where available.

While the planner is online it looks for a newer copy when it opens, when you return to the page, when the connection comes back, and about every 30 minutes. A failed download keeps the current copy. Tasks, templates, pictures, and settings stay in this browser. Only the cached app files are replaced. An open planner reloads into the new copy once nothing would be interrupted: no save or upload in progress, no open dialog, no unsent text, and no pending Undo. A hidden planner reloads right away, then shows **Updated to the latest version**.

## Architecture

| Files | Responsibility |
| --- | --- |
| `index.html`, `css/to_do.css`, `js/ui.js` | Accessible controls, native dialogs and fallback, responsive layout, feedback, and shared DOM helpers |
| `js/app.js`, `js/calendar.js` | Active screen, selected day, local clock, progress and streak, month and week grids, and calendar activity |
| `js/challenges.js` | Challenge cards, the session strip, adaptive overview grids, missing-task and missed-day prompts, and challenge picture thumbnails |
| `js/checklist.js`, `js/gestures.js` | Keyed checklist rows updated in place, inline add and rename, the Completed group, layout animations, and Pointer Events swipe and drag |
| `js/task-actions.js`, `js/effects.js` | Completion, deletion, moves, and reordering with undo, plus confetti, the stamp, counters, and haptics, all skipped under reduced motion |
| `js/model.js`, `js/editors.js` | Task transitions, independent copies, templates, repeat schedules, streaks, editors, validation, and legacy migration |
| `js/timezone.js`, `js/zone-list.js` | IANA zone detection, city search, calendar arithmetic, selected-zone date and time formatting |
| `js/storage.js` | Versioned structured data, JSON parsing, serialized writes, cross-tab coordination, and storage errors |
| `js/media-storage.js`, `js/image-processing.js`, `js/pictures.js`, `js/photo-timeline.js` | Image processing, binary storage, reference updates, thumbnail galleries, and recovery |
| `js/backup.js`, `js/settings.js` | Backup inspection, staged restoration, storage estimates, picture management, and preferences |
| `manifest.webmanifest`, `sw.js` | Install metadata, scoped static asset cache, offline navigation, update checks, and a write coordinator for browsers without Web Locks |
| `css/font-awesome/fonts/fontawesome-webfont.woff2` | Icon font. The page draws private-use characters; the Font Awesome stylesheet is not loaded |
| `images/fluent-emoji/`, `images/stationery.gif` | Stickers kept only so tasks migrated from the old board can still show them |

The planner is a set of native ES modules and DOM APIs. User-entered content is rendered as text. Nothing in the page loads a DOM library, a board script, or a CSS framework. [Icon font license](css/font-awesome/LICENSE) · [Sticker license](images/fluent-emoji/LICENSE)

### Dates and history

`assignedDate` is a civil date such as `2026-12-03`. On the first carry, `originalDate` records the previous assignment. Subsequent carries advance only `assignedDate`; browsing future dates does not move tasks. Existing version-2 tasks and backups without `carryForward` are treated as opted out. Event times are UTC ISO strings. Formatting uses `Intl.DateTimeFormat` with the selected zone, including its daylight-saving rules. Date-only week and month navigation uses UTC calendar arithmetic. The app enumerates supported zones where possible, checks its bundled fallback list against the browser, and accepts valid IANA aliases entered directly.

The current clock updates at minute boundaries, on returning to the page, and after a zone change. A screen following today follows the new local date. A deliberately selected historical or future checklist stays on its assigned date.

### Structured storage

The localStorage key `dominate.planner.v2` contains one validated JSON document.

| Field | Contents |
| --- | --- |
| `version` | Structured schema version, currently 2 |
| `tasks` | ID, title, notes, category, assigned date, status, source template ID and template step ID, UTC timestamps, ordered history, attachment IDs, and any supported legacy sticker |
| `templates` | ID, name, an ordered array of task steps with a stable ID, title, notes, and category, and an optional `repeat` schedule |
| `applied` | Template ID and day pairs used to prevent duplicate applications |
| `prefs` | Selected view, layout, and IANA zone. A null zone follows the device. Optional `celebrations: false` and `hideCompleted: true` |
| `migrationDate` | Day used for undated legacy cards, or null for a fresh planner |
| `cleanup` | Explicitly retired picture IDs awaiting physical removal |

A `repeat` object has a `start` day, an `end` day or null, the weekdays it runs on (0 is Sunday), an optional `challenge: true`, an optional `restart: true` for **Offer to start over**, and `last`, the most recent day it was checked. A challenge's sessions are its scheduled days from `start` to `end`. A template task's `templateItemId` names the step it came from. A step counts as present on a day when a task of that template has its ID, or for older unlinked tasks, its title. The task's day is its `originalDate` if it was carried, otherwise its `assignedDate`. Applying, generating, and adding back insert only the missing steps. Generation runs under the write lock together with carry-forward, so two tabs cannot add the same tasks twice. A day's manual order is the order of its tasks in `tasks`. Streaks and challenge progress are calculated from tasks and never stored. Days and challenges that already celebrated are kept under the separate key `dominate.celebrated.v1`. On read, older documents and backups get deterministic step IDs, and their template tasks are linked to steps by title. Documents without the new optional fields otherwise load unchanged.

Task status is `todo`, `started`, or `completed`. History entries have an event type of `started`, `completed`, or `reopened` and an `at` time. Copies receive a new ID and creation time, empty history and attachments, and a fresh to-do state. The browser’s atomic `setItem` commits each validated structured update. Writers reread the latest state under a shared Web Lock. Other tabs refresh from storage events. Engines without Web Locks use the scoped service worker to serialize saves.

### Pictures and recovery

IndexedDB database **dominate-media**, version **1**, contains an **attachments** object store keyed by `id`, with a nonunique `taskId` index. Each record includes the owner task ID, compressed Blob, thumbnail Blob, MIME type, width, height, compressed byte count, and UTC creation time.

The library picker accepts multiple files. The separate camera input requests environment-facing capture when the platform supports it. The browser decodes orientation, then canvas scales the longest edge to at most 1600 pixels and flattens transparency onto white. Re-encoding strips source metadata, including GPS. The encoder prefers WebP at 0.85 quality, falls back to JPEG, and tries 0.74 quality above 300 KiB. Simple images can be smaller than 100 KiB and detailed images can exceed 300 KiB. Thumbnails use a 240-pixel longest edge. Unsupported HEIC and damaged files produce a visible error. Individual source files are limited to 48 MiB.

Task and settings galleries display up to 24 pictures per page. They load thumbnails near the visible area, fetch the full Blob on selection, and release object URLs when the gallery or viewer closes.

- **Attach** waits for the IndexedDB transaction to complete before saving the reference. A failed reference write triggers a compensating delete. Each file in a multi-file selection commits separately.
- **Remove** saves the reference removal and a cleanup entry together, then deletes the picture. Deleting a task with pictures asks for confirmation, then keeps its pictures during the 12-second undo window. They are queued for cleanup once the window closes or the page is hidden. Interrupted cleanup resumes on a later open.
- **Recover** through Settings → Review pictures. Unlinked records are retained for review. Recovery rechecks ownership and cleanup state while holding the write lock. A missing original task can be recreated as a recovered-pictures task. Missing picture links can be removed explicitly.
- **Blocked storage** leaves the text planner usable when IndexedDB is unavailable. Settings offers a clearly marked text-only backup in that case. If structured storage itself is unreadable, the recovery screen offers the original saved text and a backup restore.

### Backup and restoration

**Export backup** creates a version-1 JSON file with a `DOMinate` format identifier, structured state, and picture records. Binary data is encoded into Base64 for the file only. The exporter processes pictures one at a time, includes recoverable unlinked pictures, and reports missing references before producing a full backup.

On import, the app verifies the version, schema, IDs, ownership, references, image signatures, decoded dimensions, and thumbnails before asking to replace the current planner. New pictures are staged under fresh IDs. A single localStorage write switches the planner to the restored references after all new pictures have committed. Retired files are then cleaned up. A failed staging or reference write keeps the old planner live. A sudden interruption can leave unlinked staged pictures available for review.

Backups contain readable personal data and pictures. Store the file privately. Transfer the file manually and restore it in the destination browser. The limit is 64 MiB per JSON backup. JSON import needs memory for the complete document, and restore needs temporary space for both picture collections. Large collections should be backed up before approaching the limit.

### Migration

On the first open with an existing `dominate.task-board.v1` board, DOMinate validates the legacy task array and saves the new state under its own key. It retains practical IDs, titles, notes, categories, completion states, the board/list preference, and supported bundled GIFs. Tasks without assigned dates use the device-zone date of migration, shown in Settings. Unknown creation and completion times stay null, and migration adds no invented history. The old localStorage key remains available. Historical location data stays in that original copy.

### Storage and browser limits

Data belongs to this browser profile and origin. Browser cleanup, private browsing, device storage pressure, or operating-system cleanup can remove it. Settings shows actual stored picture and thumbnail bytes and, where available, an origin-wide usage and capacity estimate. On every open, the planner asks the browser to protect its data from automatic cleanup if it isn't protected yet. The browser decides whether to grant it. Chrome and Safari decide silently, and Firefox may ask once. Until protection is granted, Settings shows **Request storage protection** to ask again. Storage estimates and protection are separate from a saved backup.

The application targets current iPhone Safari, Android Chrome, Samsung Internet, mobile Firefox, and desktop browsers with native ES modules, Intl, and localStorage. Picture functionality additionally needs IndexedDB and a supported image decoder. Camera capture, HEIC decoding, install controls, storage estimates, and persistence vary by platform. Browsers lacking both Web Locks and working service workers cannot coordinate safe writes.

For a shell update, change the cache version in `sw.js` with the asset changes. Whenever the planner opens, returns to the foreground, or reconnects, it checks for a new version, and it checks every 30 minutes while open. Installation stages the complete new shell, so a failed download keeps the current version. The new worker then takes over immediately and removes obsolete DOMinate shell caches scoped to this deployment. Open planners reload into the new version once nothing would be interrupted: no save or upload in progress, no open dialog, no unsent text, and no pending Undo. A hidden planner reloads right away. After the reload, the planner shows **Updated to the latest version**. This update path only touches Cache Storage. Tasks, templates, and pictures stay in localStorage and IndexedDB, and each new version reads older saved data. Older code rejects newer data instead of overwriting it.

## Verification

Run the native-browser acceptance suite with Node 22+ and a locally installed Chromium browser. On macOS it locates Google Chrome in Applications. Elsewhere it uses `chromium` or the executable specified by `CHROME_BIN`. The test runner starts a temporary loopback server and disposable profiles, drives browser APIs through the DevTools protocol, and removes its test profiles afterward. The runtime has no Node dependency.

```sh
node tests/browser.mjs
```

The following checks ran in desktop Chrome 159 using the `/DOMinate/` subdirectory.

| Acceptance scenarios | Checks performed |
| --- | --- |
| Tasks and templates, 1–9 | Legacy migration, template editor and reorder controls, two-tap application, optional start, one-tap completion, reopen history, fresh IDs on a second day, independent snapshots, day and individual copies, duplicate prevention, duplication, and deletion |
| Time zones, 10–15 | Device default, Dubai city search, New York and Dubai date boundaries, spring and autumn DST, selected-zone midnight on page return, stable assigned dates, cross-day activity, preference on reload, and fallback zone enumeration |
| Pictures and storage, 16–30 | Simulated multiple native file selections, camera input configuration, binary records, resize dimensions, synthetic EXIF rotation and metadata removal, previews and enlarged viewing, missing links, invalid files, failed writes in both stores, interrupted upload recovery, deferred deletion, unavailable IndexedDB, two-tab writes, and paged lazy rendering with 220 pictures |
| Backup and restore, 31–35 | Full export and restore into a clean browser context, restored ownership, image hashes, and byte counts, corrupted JSON/images, incompatible versions, interrupted staging, and rollback on insufficient storage |
| Mobile and offline, 36–42 | All four views at 320, 375, 390, 430, 768, and 1366 pixels, keyboard form submission and Escape, reduced-motion mode, manifest inspection, the one-time offline-ready notice, offline reload and edits, offline picture upload and export, a worker version upgrade preserving both data stores, and an open planner that waits for a dialog to close, then reloads into the new version with identical data |
| Daily flow, 43–48 | Inline add with Enter, blank input ignored, in-place rename with Escape and Enter, Alt+arrow and menu reordering, completion and deletion undo with clean history, Ctrl+Z, the collapsible Completed group, moving to tomorrow, and picture cleanup deferred until the undo window closes |
| Gestures, 49–52 | Emulated touch input for swipe-right completion, vertical scrolling over tasks without side effects, swipe-left Delete followed by undo, closing an open row, long-press drag, mouse drag without a rename, and no confetti under reduced motion |
| Repeats and streaks, 53–57 | Daily, weekday, and 75-day challenge templates in the Dubai zone, no backfill or duplicates, deleted tasks staying deleted, challenge day labels and end, streak and longest-streak rules with rest days, one celebration per day, the celebrations setting, legacy documents without the new fields, and splitting the original 75 Hard workout step only when it is unedited |
| Challenges and template reuse, 58–59 | Challenge cards, strip, and overview grids for daily, weekday, and short challenges, step IDs kept across task renames and template edits, legacy title linking, deleting a challenge task and adding it back in place, adding only missing template tasks without duplicates, the missed-day prompt with start over and undo, more than two challenges, and the perfect-finish stamp |

Quota failures were injected at browser storage API boundaries. Phone file selections used generated images. Actual camera capture, EXIF orientation across phone camera models, platform HEIC support, real storage pressure, VoiceOver/TalkBack, virtual keyboards, and installation from iOS or Android system UI still require physical-device verification. The automated checks used a local replica of the Pages path. They do not constitute a live deployment test.
