# Compatibility retirement and constrained-pool evidence

Acceptance recorded 8 December 2026. Existing read/write p95/p99 thresholds in scale.md remain unchanged. The first pool-exhaustion run was exploratory and found eight generic 500s; that error mapping was fixed. Final repetition must meet the thresholds below. Pool/soak settings are a **proposed constrained staging model**, not a claim that hosted deployment already exists.

| Check | Acceptance |
|---|---|
| Per-endpoint bounded reads, large fixture | ≤100 prepared queries, ≤1,500 returned rows/request, no individual list result >200, no production loadSnapshot caller; scope/target + LIMIT on list SQL |
| Constrained pool | 4 Node processes ×2 client connections; shared PgBouncer transaction pool max5 server connections; application acquisition250ms; pooler wait2s; query5s; client7s |
| Exhaustion | all20 induced failures typed503 UNAVAILABLE + request ID, settle≤3s, successful recovery after releasing blockers; no unbounded wait |
| HTTP burst | 5,000 distinct students admitted at the HTTP gateway within10s; zero overbooking/duplicates, retries keep original keys; final200 registered/4,800 waitlisted within60s. Initial success target≥99%; failures and retries reported separately, never hidden |
| Sustained model | 30 minutes at20 offered requests/s;80% reads/20% writes; four processes, one recycled/minute; no missed scheduled request or unexpected error; read p95≤250ms/write p95≤500ms locally; final5-minute p95 ≤2×first5-minute p95 (report warmup/overlapping work) |
| Memory | each process RSS≤256MiB; long-lived gateway growth after minute5≤32MiB or20% (whichever larger). Recycling means this does not prove absence of leaks in a30-minute-lived app process |
| UI | same clock/build/state/viewport; Home358 same-build pair first; report every changed pixel, compare prior401 against measured noise floor |

Synthetic benchmark binds only loopback. Signed synthetic cookies are verified by test servers; server records derive college/roles. The server maps5,000 students into50 synthetic NATs (100students/NAT), rather than accepting client-controlled identity/IP headers. This distributed-IP model does not prove throughput behind one campus NAT under the current600/IP/min policy; that tradeoff remains an explicit deployment decision. No email/push, real account or hosted data is used. Enforced host settings, processes, percentiles, errors, retries, scheduling drift, memory samples and shutdowns are recorded in `../retirement-milestone/`.

The replacement soak starts after the burst. Local verification work may share the machine; that interference is reported, not discarded. Failed startup runs are retained separately. The prior scale report measured adapter calls at pool50; these constrained HTTP measurements are not a direct hardware-isolated comparison with those cached adapter figures.

## Recorded result

Final `soak.json` records1800.08seconds,36001all-200responses and0missed schedules. Conservative drift bound1.20×, app RSS145.36MiB and gateway later growth1.83MiB meet the stated drift/memory limits for this model. Client windows are mixed-operation; separate client read/write p95 was not retained and is unverified. Handler logs record read/write p95 47.35/20.35ms. Seven UI pairs match; Home358401pixels exceeds the0noise floor, so the pixel-identical freeze gate remains open. See the report for the first failed burst and lost raw startup streams; a transcription is distinguished from original logs.
