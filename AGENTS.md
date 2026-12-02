# oc-stats (opencode-statboard)

Dashboard for opencode token usage and cost statistics. Published as `opencode-statboard` on npm.

## Quick Start

```bash
npm install -g opencode-statboard
opencode-dashboard
# Open http://127.0.0.1:4868
```

## Architecture

- `server.js` — Node.js HTTP server (zero frameworks, pure `http` module)
- `attr-worker.js` — Stats worker (`worker_threads`). Runs the heavy scan off the request thread and posts back the serialized bundle + tool counts. `server.js` is `require`-able (it guards all side effects behind `require.main === module`) so the worker reuses the exact same scan code instead of a copy.
- `public/index.html` — Single-file frontend (vanilla JS/CSS/HTML, no build step). Report charts (`#speed-bars`, `#agent-bars`, `#session-bars`) render from `/api/report` data via `renderReportCharts`; `check-frontend-smoke.js` executes the page's real script against live API data with a stub DOM.
- `backups/` — Gzipped DB backups (auto-rotated, `OPENCODE_BACKUP_RETENTION`)

Runtime state lives OUTSIDE the package directory:

| State | Location |
|---|---|
| Attribution bundle cache | `~/.cache/opencode-statboard/attr-bundle-<sha1(db path)>.json` |
| DB backups | `<package>/backups/` (wiped by `npm i -g` — acceptable, they are re-creatable) |

One cache file per database path (sha1 of the lowercased path). Two servers pointed at different DBs used to overwrite each other's entry and never get a cache hit. The pre-2.8.4 in-package `.attr-bundle.json` is still read once and then migrated.

## Startup & latency (measured 2026-10-12 / 2026-10-16, live 3GB WAL DB)

The message table is ~1GB of JSON; scanning it with `json_extract` costs **43s**, fetching the raw `data` blob and calling `JSON.parse` once per row costs **~2.5s**. That scan is still synchronous `better-sqlite3`, so it runs in `attr-worker.js`:

| Stage | Before | After |
|---|---|---|
| Cold start to first data (cache present) | 28.5s | **0.56s** |
| Cold start, no cache (worker scan runs meanwhile) | 28.5s | 6–58s, UI responsive throughout, reports `loading` |
| Report request while a scan is in flight | blocked 3–58s | ~1ms |
| First switch to an unvisited scope | up to 6.3s | ~130ms, ~0ms after the frontend's idle prefetch |

Rules that keep it fast:

- **Nothing on the request path may run a full scan.** `toolCountsFor()` returns the worker/cached counts while a worker round is in flight; only if the worker is unavailable does it fall back to an inline scan.
- **The bundle cache lives in the user cache dir, not the package dir.** `npm install -g` replaces the package directory, so a cache stored next to `server.js` was deleted on every upgrade and each upgrade paid a full 30–60s scan before showing anything.
- **The bundle cache is keyed on the DB PATH only** (in the filename). Keying it on size/mtime looked safer, but the live DB grows on every message, so the fingerprint changed constantly and the "instant" cold start silently degraded back to a full rebuild on a busy machine.
- **Reports refuse to build without a bundle** (`refreshReport` returns `ready:false`), otherwise an all-zero report sits in the 10-minute cache and blanks the dashboard.
- **With no bundle at all**, `refresh()` keeps `state.loading = true` and `/api/stats` reports `ok:false`, so the UI shows "updating" instead of an all-zero payload it cannot tell apart from real numbers.
- The bundle is persisted with its tool counts, so a cold start paints complete numbers before the first worker round lands. `settleBundle` repaints and prewarms the default scope report.
- The frontend `warmOtherScopes()` fetches the scopes the user is NOT looking at, on idle, so a scope click is an in-memory swap.

### Two traps that cost real data

1. **`schema.*` must not be interpolated before the DB is opened.** `detectSchema()` runs inside `getDb()`, and `schema` starts at the V1-only defaults. A template literal like `` `... FROM ${schema.message} ...` `` is evaluated *before* `dbQuery()` opens the connection, so the query silently ran against the V1 tables and dropped every V2 row (V1+V2 total 784M input → 741M, i.e. 62,526 messages read as 28,817). `attributeUsage()` and `scanToolCounts()` now call `getDb()` first.
2. **Serializing the bundle must not mutate it.** `serializeBundle` used to swap each bucket's `sessions` Set for an array in place; arrays have no `.size`, so after the first disk save every provider/agent row lost its `sessions` count. Both `serializeBundle` and `reviveBundle` copy instead.

## Key Patterns

### Data Source

All data comes from `opencode.db` (read-only via `better-sqlite3` with WAL mode). The DB is opened once and health-checked before each query (`SELECT 1`); if the connection is stale, it re-opens automatically.

`detectSchema()` runs on every open and picks the table set:

- **OpenCode V2** — sessions in `session_v2`, messages in `session_message`, tool parts embedded in `session_message.data.content[]` (part objects use `name`, e.g. `{"type":"tool","name":"shell",...}`). Model IDs are nested (`data.model.id` / `data.model.providerID`). Message rows have a `type` column (`user`/`assistant` plus non-chat `idle`/`synthetic`/`compaction`/...), filtered to `user`/`assistant` to keep V1 counting semantics.
- **OpenCode V1 (fallback)** — `session`, `message`, `part` tables; `data.modelID`/`data.providerID` top-level; tool parts in `part` (`{"type":"tool","tool":"bash",...}`).

**V1+V2 merge — never switch.** The V2 migration is lossy, so the schema expressions combine both eras (verified 2026-09 against the live DB):

- `session` → per-field `MAX(v2, v1)` over shared rows + V1-only rows. **455/734 migrated sessions lost their lifetime totals (−196M input tokens)**: V2 recomputed totals from surviving messages, dropping pruned compaction history (fully-pruned sessions went to 0; V1's frozen totals are authoritative). MAX, never SUM — shared rows are the same lifetime counter. No shared session continued after the freeze, so MAX is exact. Result: all-time input is ~467M (V1 439.96M + 29 post-upgrade sessions), not 270M.
- `message` → `session_message(user/assistant)` ∪ V1 rows whose ids are not in `session_message` (30 rows, 4.3M input, never migrated; their sessions all exist in `session_v2`).
- tools → embedded content (already covers migrated V1 parts — dedup by id is impossible because migration rewrote `prt_` ids to `call_`) ∪ `part` rows whose `message_id` is absent from `session_message` (the double-count-safe remainder, currently 1 part).

On a V1-only database every expression collapses to the plain V1 tables.

### Hybrid Attribution (`attributeUsage`)

Token/cost attribution uses a hybrid model:
1. **Message-level** — Each assistant message's `tokens` and `cost` from `message.data` JSON are attributed to its `time_created` local day
2. **Session residual** — `session.tokens_* - sum(message.tokens_*)` is spread across the session's full local-day span, weighted by per-day message volume
3. **Speed (message-level only)** — Per-model `speed` (output tok/s) = Σ completed-assistant-message `tokens.output` ÷ Σ(`time.completed - time.created`). Session residuals carry no duration and are excluded; models without usable durations report `null` (shown as —). Tracked in the same message scan, no extra query.
4. **Per-message authority** — When a session's message sums exceed its session-table counters (V2 migration artifact: 455 sessions were recomputed from surviving messages and dropped pruned history; one session reports 52M input where the table says 7.3M), the measured message values win. Overview therefore reads the attribution totals, not `SUM(session.tokens_*)`, so Overview and Report(All) cannot disagree.
5. **Period scope (report)** — `attributeUsage(start, end, periodStartMs)` slices EVERY total into `*Period` buckets alongside the all-time ones (one scan serves both views; `getAttrAll()` passes `periodStartMs = 0`). Report providers/agents/sessions are built from those period buckets — message tokens under the MESSAGE's model/agent, residual under the SESSION's — so every table column sums exactly to the summary card. `savedTotal` is Σ provider `saved`, never `lifetime market − period cost`.
6. **Speed / active / wall** — `speed` (output tok/s) and `activeMs` come from in-period message durations; `wallMs` is the per-session span **on the message clock** (`MIN(time_created)`→`MAX(time.completed)`), NOT `session.time_updated − time_created`: subagent/fork sessions are written with both timestamps in the same millisecond, so session-table spans report ~0 wall for hours of real work. Wall includes idle; active is model-running time only, so `wall >= active` always holds (asserted in `check-report-verify.js`).
7. **Savings estimate (pricing.js, shared with checks)** — Market value at paid rates from the local opencode catalog (`~/.cache/opencode/models.json`, USD/1M). Free models map to a paid basis in order: exact provider/model → strip `-free`/`-contributor-free`, same provider → same base under `opencode` → same base anywhere (sorted) → `proxy:opencode/deepseek-v4-flash` fallback. Reasoning bills at the output rate (verified: `tokens.output` does NOT include reasoning — 8,764 messages have reasoning > output). Pricing is per MESSAGE model, so real paid usage is no longer filed under the session's free-model label. `pricedAs` records the entry used per row.

This ensures multi-day sessions (e.g. a session created Monday, updated Thursday) don't dump all tokens onto Thursday.

### API Endpoints

| Endpoint | Description | Cache TTL |
|----------|-------------|-----------|
| `GET /api/stats?days=7` | Overview + trend data | 60s (trend) |
| `GET /api/report?days=1\|7\|30\|-1` | Usage report (Daily/Weekly/Monthly/All) | 10min |
| `.attr-bundle.json` | Persisted attribution bundle (internal, not an endpoint) | 5min (`ATTR_TTL`) |
| `GET /api/backup` | Manual backup trigger | — |
| `GET /api/backups` | List backups | — |
| `GET /api/vacuum` | DB vacuum (skips if freelist <64MB) | — |
| `GET /api/db-info` | DB file sizes + pragma | — |

### Environment Variables

- `OC_PORT` — Listening port (default 4868, auto-fallbacks +5)
- `OPENCODE_DATA` — Custom path to `opencode.db`
- `OPENCODE_BACKUP_RETENTION` — Max backup dirs (default 3)
- `OPENROUTER_KEY_IGNORE` — Comma separated key labels to skip in the quota panel (default `PRIMARY`)

## Verification

After any change, run:
```bash
node check-stats-verify.js
node check-trend-verify.js 7
node check-report-verify.js
```

Checks time-travel via API `generatedAt`, so live chat (sessions mutating mid-check) can still cause drift. For exact verification while chatting, run both server and checks against a frozen snapshot:

```bash
# 1. snapshot the live DB (SQLite backup API = consistent even on a live WAL DB;
#    a raw file copy can tear)
node -e "const D=require('better-sqlite3'),p=require('path'),f=require('fs');const s=p.join(process.env.USERPROFILE,'.local/share/opencode/opencode.db');const d=p.join(f.mkdtempSync(p.join(f.realpathSync(require('os').tmpdir()),'oc-snap-')),'opencode.db');new D(s,{readonly:true}).backup(d).then(()=>console.log(d))"

# 2. server reads the snapshot:   OPENCODE_DATA=<snapdir> node server.js
# 3. checks read the snapshot:    OC_STATS_SNAP_DB=<snapdir>\opencode.db node check-stats-verify.js
```

`check-lib.js` honors `OC_STATS_SNAP_DB`; `server.js` honors `OPENCODE_DATA` (both expect a directory containing `opencode.db`).

## Publishing

Publishing is automated via GitHub Actions + npm **trusted publishing (OIDC)** — no npm token involved. Workflow: `.github/workflows/publish.yml`, triggered by pushing a `v*` tag.

One-time setup on npmjs.com → `opencode-statboard` → Settings → **Trusted Publisher** → GitHub Actions:

| Field | Value |
|-------|-------|
| Organization or user | `thumb2086` |
| Repository | `opencode-usage-dashboard` |
| Workflow filename | `publish.yml` (exact, with extension) |
| Environment name | leave empty |
| Allowed actions | enable **both** `npm stage publish` **and** `npm publish` (configs made after Sep 2026 default to stage-only, which rejects `npm publish`) |

Release flow:

```bash
npm version patch --no-git-tag-version
git commit -am "vX.Y.Z"
git tag vX.Y.Z
git push --follow-tags    # tag push runs publish.yml → npm publish (OIDC)
npm install -g opencode-statboard   # after the Actions run is green
```

- The workflow fails fast if the tag doesn't match `package.json` version.
- `repository.url` must exactly match the GitHub repo (npm requirement for OIDC publishes) — `npm pkg fix` keeps it normalized.
- Provenance attestations are generated automatically for public repos; no `--provenance` flag.
- Requires npm CLI ≥ 11.5.1 / Node ≥ 22.14 (CI uses Node 24).
- The old `NPM_TOKEN` flow is retired (token revoked 2026-09); revoke leftover tokens on npmjs.com.

## Known Constraints

- `better-sqlite3` is a native addon; must match Node.js ABI
- `attributeUsage` does a full DB scan (~62k messages, ~1GB JSON) — always in the worker thread; the result is memoized for `ATTR_TTL` and persisted to `.attr-bundle.json`
- `check-frontend-smoke.js` compares the rendered DOM against the report for the scope the page is showing; it is scope-aware and pre-fetches every scope the page can visit, because a stub that answers every `/api/report` with one scope makes the "repainted for new scope" checks meaningless
- The smoke harness must not capture `/api/stats` before the payload is real: it polls until `ok && trendReady && input > 0 && tools.length`, because a server that just booted (or one mid-rebuild) answers with zeros and no trend, and every DOM assertion would then compare against an empty page
- Trend buckets are sliced from the same `getAttrAll()` attribution the report uses — never a separate windowed call (windowed calls inflate in-window days via residual growth; fixed 2026-09-29 after measuring +0.25–1.7M input/day). Remaining panel differences are cache ages only (trend ≤60s, report ≤10min, both timestamps shown)
- V2 tool counts use `json_each` over `session_message` content (~1.5s full scan), cached 5min via `toolsCache` (the 15s refresh serves cache; verification accepts api<=expected so staleness never fails checks); legacy V1 DBs scan `part` instead
- OpenCode V2 writes `cost = 0` for free/subscription providers, so $ totals only reflect paid (per-token billed) usage — same field, not a schema issue
- `gzip` compression on all `/api/` responses (>512B, level 1 for speed)
- Backup is deferred 30s after startup — heavy disk I/O (500MB copy+compress) during startup causes Windows to terminate the process
- Backup file ops are async (`fs.promises.copyFile`/`rm`): with the DB now ~2.7GB, synchronous copy+`rmSync` cleanup starved the event loop during the daily auto-backup and the process was terminated mid-cleanup (no log output, exit 1)
