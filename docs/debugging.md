# Running and debugging

From the app checkout:

```sh
npm install
npm run dev -- --port 5180
npm run typecheck
npm test
npm run build
```

Use Node 20.19+ or 22.12+. No environment variables or external credentials are needed. Open `http://127.0.0.1:5180/`. Static hosting must fall back to `index.html` for deep routes. Keep browser QA mutations on `http://localhost:5180` with labelled QA records; it has separate data from the normal preview and hosted site. Automated tests use memory storage and a separately named fake IndexedDB database.

## Where to investigate

| Symptom | First check |
| --- | --- |
| Page unreachable | Vite is running, printed port is 5180, hostname resolves, port is not already occupied. Restart the dev process, never reset browser data to fix connectivity. |
| Saved data needs attention | `services/persistence/communityStorage.ts`, `legacyStorage.ts`, `validation.ts`, `migrations.ts`. Retry first. Preserve/export the original localStorage string before any manual repair; the app offers no destructive reset action. |
| Save fails or quota is full | `browserStorage.ts`, IndexedDB storage availability and browser quota. The form remains editable; retry the same action after resolving storage. Do not show success before the write resolves. |
| Form changed in another tab | `communityService.saveDraft`, expected event revision. Preserve the visible unsaved text, then load the latest saved version and reconcile. |
| Image missing after a shared link | `PosterImage.tsx` and IndexedDB on that origin. Custom records and blobs do not cross devices/origins. The bundled historical image is always available. |
| Upload rejected | `posters.ts`: MIME, magic bytes, 8 MB, decode, 40 million pixels. Existing asset stays usable after failure; alt text is required before adding a poster to a published post. |
| Wrong count / full event / waitlist | `features/events/eventQueries.ts`, service register/cancel/promote. Distinguish labelled seeded aggregates from local personal records. Check controlled test time and exact closing instant. |
| Access denied | Current simulated user and seeded membership, then managed-operation checks. Hiding a button is not permission enforcement. Production requires backend enforcement. |
| Wrong event time | IST parsing/formatting in event queries and `PostDetailsStep.tsx`; avoid the operating system timezone. |
| Screen render failed | `app/ErrorBoundary.tsx`; Retry remounts the screen without deleting state. Development console provides a safe code/path. |
| UI state not refreshing | Provider storage/custom-event listeners and 30-second refresh. Full reload can resolve development HMR problems; never clear saved data as a routine fix. |

## Error contract and development failure checks

`AppError` contains `code`, safe `message`, and `{feature, operation}` context. Codes: `VALIDATION`, `PERMISSION`, `CONFLICT`, `NOT_FOUND`, `STORAGE_READ`, `STORAGE_WRITE`, `STORAGE_CORRUPT`, `UNEXPECTED`. Development diagnostics log only the code and code-path identifiers, including schema field names when helpful. They do not print entered text, storage contents, registration records, contact details or underlying browser exception messages.

In the Vite development build, open **Local demo → Development diagnostics**:

1. **Fail next save** arms one in-memory write failure. Edit a draft, save, confirm the error and retained text, then retry successfully. Reload clears the simulation.
2. **Fail next read** exercises the retry state. Loaded screens stay mounted with a last-loaded-data banner. Retry restores normal operation.
3. **Test screen recovery** triggers a labelled render failure. The application boundary offers Retry without resetting and Home. The test does not change saved bytes.

These controls are excluded from the production UI. Normal validation/conflict failures may deliberately create diagnostic console entries in development. Distinguish those expected failures from uncaught errors; compare timestamps after a clean reload.

## Test map

- `features/bookings/bookingCalendar.test.ts`: generated dates, IST/day boundaries, window, elapsed time, full/partial availability, next-slot search and storage failures.
- `features/bookings/bookingService.test.ts`: original persistence, scoped conflicts, adjacent ranges and formatting.
- `services/communityService.test.ts`: publishing, permissions, registration/window/capacity/waitlist transitions, moderation, notifications, consent and preserved history.
- `features/events/eventQueries.test.ts`: strict IST date/time parsing and exact event-end boundaries.
- `services/persistence/reliability.test.ts`: record shapes, duplicate records, non-destructive migrations, denied reads/writes and stable error codes.
- `services/persistence/posters.test.ts`: uploads, decode/pixel/signature limits, blob/reference persistence, unavailable IndexedDB and damaged asset recovery.

`CHECKLIST.md` distinguishes this audit's evidence from earlier browser journeys. Native OS sharing delivery, real authentication, cross-device capacity and external delivery are not claimed by these tests. Attendance and staff approval flows remain deferred.

Booking UI and configuration details: [booking.md](booking.md). For stale/unavailable timetable reports, inspect `SlotScreen.tsx` key/cancellation guards and `loadAvailability`; the development-only Fail next availability load control exercises this error without changing saved records.
