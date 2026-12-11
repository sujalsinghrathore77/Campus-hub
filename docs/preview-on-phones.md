# Preview College on phones

Connect the computer and phones to the same private hotspot, then run `npm run preview:lan` from the app directory using the project's Node version. Scan the terminal QR for that hotspot or open its printed URL. Anyone who can reach the server can act as any fixture account and reset the college. Keep router forwarding, public tunnels and internet sharing of this server off.

Choose **Preview as → Club lead · Isha** on one device and **Student · Asha** on another. The accounts use separate sessions on the same isolated SQLite database. Use the preview bar to switch roles. For a computer-only session use `npm run preview:local`. Both commands opt in to `CAMPUS_PREVIEW_IDENTITIES=1`. Ordinary shared mode uses its existing sign-in.

On iPhone use Safari's Share → Add to Home Screen. On Android use the browser menu → Add to home screen or Create shortcut. The computer must remain running and reachable at the same address.

Use **Preview as → Reset preview data** and confirm, or run `npm run preview:reset` locally. If you set `CAMPUS_PREVIEW_PORT`, use the same setting for reset. Reset rebuilds only Preview College and signs all preview devices out. By default Ctrl+C discards the in-memory database. To keep edits and poster files across restarts, launch with `CAMPUS_PREVIEW_DB_FILE=.local-data/demo-day.sqlite npm run preview:lan` and reuse that file. Restarting always ends the fixture sessions. Device-local demo records in each browser are separate.
