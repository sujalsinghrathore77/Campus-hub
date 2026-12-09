# Frozen student capture protocol

## M5 current protocol — lossless PNG works

Playwright Chromium captures native PNG directly. The JPEG-only limitation below is historical and superseded. `@playwright/test`1.65.2 and `@axe-core/playwright`4.14.1 are dev dependencies. Run `npx playwright install chromium`, `npm run build`, then `npm run test:e2e`; `npm run capture:demo` also produces standalone controls. CI installs Chromium with system dependencies.

`prepare-baseline.mjs` exports the preserved35a7383 client into a separate temporary directory and builds it using installed locked tooling (baseline source SHA and current lock SHA recorded in result JSON). This is a **new preserved-client baseline**, not a claim to reproduce its old dependency installation byte-for-byte. Source and asset fingerprints are retained. Original JPEG archives stay intact.

Each before/after capture uses a separate fresh browser context: native358×844 or390×844, DPR1, Asia/Kolkata, fixed clock1794718800000, fresh seeded demo records, locale en-US, fonts ready, scroll zero and the same slot date. No resizing a loaded document, JPEG conversion, masks or tolerance. PNG signature, dimensions, channel count, decoded pixels, element rectangles and computed fonts/scroll are checked. Home Registered/Applied is generated with the real confirmation/application flow at the same action clock in each phase; it is compared only with that same state.

All eight student screen pairs plus two Registered/Applied Home pairs have0 changed decoded pixels and equal geometry in the final M5 run. Home358 is independently recaptured in another fresh context in **each** phase; both noise floors are0. The old401-pixel JPEG/input-history variant is not present under this protocol; its earlier provenance and limitations remain below. No CSS pixel correction was made. Browser artifacts/JSON/PNG diffs live in parent `m5-account-admin/browser/freeze/`; the report records final commands and counts.

## Historical JPEG protocol / prior evidence

Home, Book, Pick a slot and Volunteer remain frozen in demo mode. Capture at 358×844 and 390×844, DPR 1. Do not edit CSS to hide differences.

1. Use an isolated QA origin and preserve exact demo storage, registrations/applications, selected role and booking date. Compare Registered with Registered and Applied with Applied. This milestone used unregistered/unapplied Asha and 30 November 2026 for the slot. Fix the QA clock before boot at 1794718800000 (15 November 2026, 10:30 IST); do not change the application clock in the shipped build. Record source, lockfile and emitted asset hashes.
2. Open a blank tab **and select it** before setting the viewport. Assert its actual width/height before navigation. Closing the last IAB tab resets the override; creating a core tab alone does not select it. Load each application route fresh at its target dimensions. Never resize a loaded page. Close the QA tab before changing the global viewport. Record browser input/scrollbar history as well as viewport.
3. Wait for the heading and `document.fonts.ready`; retain font status, DPR, computed fonts, all element rectangles and scroll offsets. Capture the settled viewport, not an intermediate resize frame. Keep invalid frames, explicitly excluded and labelled, rather than rescaling them.
4. Request lossless PNG directly from the browser, verify its signature and decoded dimensions. The available browser API here returns JPEG only and exposes no PNG format option. **Lossless PNG is BLOCKED.** JPEG controls are retained as JPEG; converting them to PNG would not recover lossless source pixels.
5. Capture same-build Home 358 twice to measure the noise floor. Compare decoded pixels exactly, with no mask/tolerance. Retain count, maximum channel delta, bounds, source frames and DOM geometry. A zero within-state noise floor is not proof against a different viewport or scrollbar history.

## Known viewport-history variants

Prior unchanged-build A/B captures reproduce loaded fonts, equal DOM geometry/computed styles and scroll zero for these edge variants. Viewport/render-capture history is demonstrated; compositor versus JPEG encoding is not separately identified.

| Capture | Pixels / max delta | Regions |
|---|---|---|
| Home 358 | 401 / 12 | Overall x32–327, y312–799: 106 poster corner pixels y312–319; 208 Srujana avatar/Follow edges y752–767; 87 Book SVG edge pixels x128–135, y784–799 |
| Book 390 | 107 / 9 | Book SVG edge x136–143, y784–799 |

Home mask SHA-256: `f53f78c77a0b7496a28368eb09afb66542e4d660d7fbabd72d879a88493dd008`. Earlier evidence is in the parent NAT/contention report and `nat-contention-milestone/ui/`. Changes outside those regions, or **any geometry change**, require fresh investigation. A matching region is not permission to ignore a new mask/count.

## M4 repeated controls

The first valid native before/after controls gave eight exact JPEG pairs and equal geometry. On final recapture after native keyboard testing, Pick a slot acquired an 11px horizontal scrollbar gutter: 84,215 changed pixels at 358 (bounds16,240–351,743) and 90,711 at 390 (16,240–383,743), with real geometry shifts below the strip. This was not treated as the old 401/107 signature.

Re-serving the preserved 35a7383 client under the same later browser/input history reproduced that exact gutter. Comparing this preserved build to the final release in the matching history gives **all eight pairs zero pixels and equal geometry**, with Home 358 repeated controls zero in both phases. No CSS or OS scrollbar setting was changed. This is evidence of an environment/input-history layout variant, not a new-source layout change; its lower-level browser mechanism remains unproven. All mismatched-history and invalid frames remain retained. See `m4-volunteering/ui-freeze-release.json`, `baseline-after-keyboard/`, `release-native/`, `ui-freeze-final.json` and the report.
