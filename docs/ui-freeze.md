> Historical Milestone A freeze record. The later explicit demo-review request authorises the compact original sample cards, smaller demo label, fresh-session seeding and bare-URL redirect described in `docs/demo-review.md`. Other student design tokens and the working calendar remain in use.

# Student UI freeze

Milestone A freezes the existing demo Home, Book a space, Pick a slot and Volunteer hub. No application source, styles, copy, behaviour, assets or migrations are changed in this milestone. The supplied Faculty/HOD, Resource admin and Super admin images are references for Milestone B, not replacements for these student screens.

## Baseline protocol

Before editing documentation or product code, capture `/demo/`, `/demo/book`, `/demo/book/main-auditorium/slot` and `/demo/volunteer` at CSS viewports **358×844** and **390×844**. Check both the DOM viewport and decoded screenshot dimensions. Use the original Asha demo account without switching roles or changing saved records. Slot evidence selects **14 November 2026**, 4–8 PM, using the UI, to keep the schedule date identical between captures. Main content starts at scrollTop 0.

Capture through the browser's supported screenshot API after a settled accessibility observation. Fonts must be loaded. The raw screenshot method initially produced stale resized frames; those provisional files were replaced before any source edit. The final baseline files have verified matching CSS and image dimensions. This capture correction did not change the app.

After Milestone A documentation work, repeat the same navigation, viewport, account, date, scroll position and capture procedure. Decode the JPEG screenshots and compare every RGBA pixel without a tolerance or masks. Report changed pixels, dimensions and bounding box for every pair. JPEG screenshots are not lossless framebuffer captures; zero decoded-pixel differences still proves the captured files match. Store raw images and metadata beside the report, preserving the baseline images.

Evidence is under the workspace's `outputs/milestone-a/`: `baseline/`, `after/`, `capture-metadata.json`, `pixel-diff.json`, command logs and `REPORT.md`. Also hash the tracked product files before/after documentation work. Do not claim a pixel check from a source diff alone.

## Existing tokens extracted from code

Source: `src/styles/base.css`, with existing extensions in `src/styles/community.css`. These are recorded for reuse; no CSS refactor or new token values are introduced.

| Existing token/rule | Exact value |
| --- | --- |
| Font | Bundled `DM Sans`, `system-ui`, `sans-serif`; variable font weight 100–1000 |
| Root text | 12px; `font-synthesis: none` |
| Background `--bg` | `#f4f3ef` |
| Text `--ink` | `#101216` |
| Secondary text `--muted` | `#5f6470` |
| Primary `--primary` | `#3730c9` |
| Pale indigo `--pale-indigo` | `#e6e4fb` |
| Lime `--lime` | `#c8f169` |
| Borders `--line` | `#e7e5de` |
| Desktop canvas | `#e9e8e3` |
| Base card radius `--radius` | 18px |
| Base spacing `--space` | 12px |
| Page inset `--page` | 18px; existing 14px override only below 340px |
| Buttons | 13px radius; 14px/700 text; 41px minimum height in the original general rule; existing feature overrides remain |
| Pills | 99px radius |
| Heading 1 | 24px/700, line-height 1.15, letter-spacing -0.46px |
| Heading 3 | 13px/700, line-height 1.3 |
| Focus ring | 3px solid `#7069ef`, 3px offset |
| Student desktop surface | 358px wide; height `min(774px, calc(100dvh - 48px))` |
| Student mobile surface | Existing breakpoint below 600px: 100vw × 100dvh |
| Bottom navigation | Existing 77px height plus safe-area inset; white background, line border |
| Status backgrounds | Existing green `#ddf3e4`, amber `#ffe9b8`, red `#fbd9d9` |

Icon usage remains the existing Lucide components. No icon or typography substitution is authorised. Existing hard-coded feature spacing and radii remain unchanged rather than being normalised to a new scale.

## Proposed visual changes — not applied

- The disabled **Event ended** action retains the primary-button colour and can look active. A separate disabled visual treatment could be reviewed later; no styling or behaviour was changed.
- Some existing general buttons use a 41px minimum height and icon controls use 40px. A review against the requested 44px target standard may require a separately approved student UI change. No sizing was changed under this freeze.
- Book's request card is initially below the fold. At 390×844, scrolling to the end made it fully visible with **11px clearance** above the navigation (`card.bottom=756`, `nav.top=767`). No overlap fix is indicated by this check, and none was applied. Evidence: `book-scroll-390.jpg` and `book-scroll-evidence.json`.

Future milestone work must repeat these comparisons and report any difference before accepting changes. The freeze includes product behaviour, not only stylesheet bytes.
