# Zinto production load test — report

**Target:** https://zinto.in (live) · **Date:** 2026-12-19 · **Window:** ~14:51–15:02 IST (low traffic)
**Scope:** public read paths only (no writes, no third-party cost). Authorized, owner-run.
**Tool:** k6 v2.4.0, run **on the VPS against `http://127.0.0.1:7000`** (loopback → measures the
application, removing the WAN/TLS/bandwidth variable). Resources sampled every 2 s by
[monitor-vps.sh](monitor-vps.sh); raw data in [results/monitor-20261219-092110.csv](results/monitor-20261219-092110.csv).

## Server
8 vCPU AMD EPYC 9354P · 31 GB RAM · 387 GB disk. Containers: `api`, `worker`, `scheduler`, `redis`
(512 MB). MongoDB external. **The `api` is a single Node process** (no cluster / no replicas in
[docker-compose.prod.yml](../backend/docker-compose.prod.yml)), and Mongoose pool is
`maxPoolSize=30` ([dbConfig.js](../backend/app/dbConfig/dbConfig.js)).

## Workload
Realistic customer journey per iteration: homepage 6-call fan-out → category → product detail
(4 calls) → store/search. ~12 API calls per journey. Ramp: 10 → 25 → 50 → 100 → 150 → 200 → 300
homepage journeys/s over ~10 min. Per-VU synthetic `X-Forwarded-For` to spread across the per-IP
rate-limiter buckets (see Finding 4).

## Result — the breaking point

| Load (journeys/s) | In-flight reqs | API mem | API CPU | Host CPU idle | State |
|---|---|---|---|---|---|
| 10–50  | 0 → ~500   | 175→460 MB | ≤124% | 67–99% | **healthy**, draining |
| 50–150 | 500 → ~2,300 | →720 MB | ~110–190% | 79–87% | **knee** — backlog grows |
| 150–300 | 2,300 → **25,400** | →**1,550 MB** | **drops to ~25%** | **back to 90%+** | **congestion collapse** |

**The knee is ~50–100 homepage journeys/s (≈ 600–1,200 req/s). Past it the system does not
degrade gracefully — it collapses.** In-flight requests climbed monotonically to 25,400 and never
stopped; throughput fell to near zero; `/health/ready` timed out; the container went `unhealthy`.
After the load generator was stopped the backlog **did not drain for 100+ s** — the API stayed
stuck until I restarted the container (recovered in ~21 s).

### Why it collapses — and what the bottleneck is *not*
At collapse the CPU is **idle** (api ~25%, host idle >90%), RAM has **16 GB free**, and this is
loopback so **bandwidth is not involved**. Nothing hardware-level is saturated. The requests are
**blocked waiting on a finite non-CPU resource** — the **MongoDB connection pool of 30**. Each
homepage fires `/api/experience/recommended-stores`, a geo-query + heavy `populate` returning
**2.4 MB** ([experienceController.js](../backend/app/controller/experienceController.js)). Beyond
~100 concurrent journeys, the 30 DB connections are all busy, every new request queues behind them,
the event loop accumulates tens of thousands of pending callbacks, and latency → ∞ while the CPU
does nothing. Classic congestion collapse.

## Findings (ranked)

**1. No backpressure / load-shedding → congestion collapse, no self-recovery.** *(highest impact)*
The API accepts unbounded concurrency and queues forever instead of shedding (503) when the DB pool
is exhausted. Result: a traffic spike past the knee takes the site fully down and it stays down
until a manual restart. A real flash-sale or a bot wave at ~1k req/s would do this.
*Fix:* cap in-flight work and shed early — e.g. a concurrency limiter in front of the heavy
handlers returning 503 + `Retry-After` when saturated; set Mongoose `waitQueueTimeoutMS` and a
per-request timeout so stuck requests fail fast instead of piling up; consider `toobusy-js` on the
event loop.

**2. `recommended-stores` is the dominant cost on the hottest path.** 2.4 MB raw / 874 KB gzip,
un-paginated, returned on every homepage load, with p95 already ~870 ms over WAN at light load.
It is both the DB-pool hog (finding above) and — for real users over the network — the bandwidth
driver: at the VPS NIC this one endpoint is what bounds user-facing homepage throughput.
*Fix:* paginate / trim fields / cache the serialized payload (there's already a `homepage` TTL in
[cacheService.js](../backend/app/services/cacheService.js) — this endpoint should use it), and lazy-load
the list below the fold.

**3. Single Node process uses at most ~2 of 8 cores.** Even before the DB-pool wall, JS/serialization
peaked ~190–270% CPU — i.e. 2 cores — leaving 6 idle. *Fix:* run the api under Node `cluster` or
multiple replicas behind Nginx `upstream` (already load-balance-ready), and raise `maxPoolSize`
accordingly. This multiplies capacity cheaply on this box.

**4. Rate limiter is bypassable (security, independent of load).** [rateLimiter.js](../backend/app/middleware/rateLimiter.js#L23-L29)
trusts the client-supplied first `X-Forwarded-For` hop as the identity. Verified live: each spoofed
IP gets a fresh 240/min bucket. This defeats the OTP, auth, payment and admin-bootstrap limiters
and poisons abuse telemetry. *Fix:* derive the client IP from the trusted proxy hop (`trust proxy`
is already configured) rather than the raw header; k6 was only able to flood past the limiter
because of this.

## What was NOT the limit
Host CPU, host RAM, disk, Redis (stayed 0–1 ms throughout), and — on loopback — bandwidth. For
**external** users the VPS egress bandwidth is a separate, lower ceiling driven almost entirely by
finding 2.

## Blast radius / honesty
This test took the live API down for ~2–3 minutes during the 150–300 j/s stages and required a
container restart to recover. Window was low-traffic; any users on the site during that window saw
timeouts. No data was written; no third-party cost. The X-Forwarded-For spoofing changed nothing on
the server. Remaining artifacts on the VPS: `/root/loadtest/` (k6 script, data, this run's CSV) and
`/usr/local/bin/k6` — remove if unwanted.

## Re-run
See [README.md](README.md). Limit run: `BASE=http://127.0.0.1:7000 k6 run public-read.js` on the VPS
with `monitor-vps.sh` alongside.

---

# Follow-up: fixes deployed + re-tested (same day)

Three of the four findings were fixed and deployed to the live VPS (working-tree deploy + container
rebuild); the same ramp was re-run to measure the effect. A fourth change (an in-flight counter leak)
surfaced *during* re-testing and was also fixed.

## What was deployed
1. **Backpressure / load shedding** (finding 1) — `securityMiddlewares.js` `createLoadShedder`, wired
   in `index.js`; `dbConfig.js` `waitQueueTimeoutMS=10s`. Sheds 503 + Retry-After past a concurrency cap.
2. **Cache recommended-stores** (finding 2) — `experienceController.js`: anonymous homepage loads now
   served from a ~5 km geo-bucketed Redis cache instead of recomputing the 2.4 MB query every time.
3. **Rate-limiter identity** (finding 4) — `rateLimiter.js` `getClientIp` now trusts the Nginx-set
   `X-Real-IP`, not the spoofable `X-Forwarded-For` first hop. Verified: spoofed XFF now shares one bucket.
4. **In-flight counter leak** (found during re-test) — `metricsMiddleware.js` now decrements on
   `'close'` as well as `'finish'`. Previously, client-aborted connections leaked the counter; combined
   with the new shedder this had ratcheted the gauge to the cap and **503'd all traffic until restart**.
   Caught and fixed live.

**Not deployed: finding 3 (clustering).** Blocked — MongoDB Atlas is on a **500-connection cap and was
already at 325 used / 175 available while idle**. Adding a pool per worker process would exhaust it and
cause a worse outage. Clustering needs an Atlas tier upgrade first.

## Before vs after (same ~4× overload ramp, loopback)
| | Before (no fixes) | After (fixes, cap=300) |
|---|---|---|
| In-flight at overload | **25,400 and climbing** | **capped at ~300** |
| API memory | 1.5 GB runaway | ~850 MB bounded |
| Behavior past capacity | total collapse | graceful 503 + Retry-After |
| Self-recovery after load | ❌ needed restart | ✅ drains to 0, 200s resume |
| Journeys/s completed | ~0 at collapse | ~96/s, rest shed cleanly |
| Cheap endpoint (product detail) p95 | n/a (down) | ~170 ms |

## Tuning note
`LOAD_SHED_MAX_IN_FLIGHT` was set to **300** in `.env.production` (changeable with an api restart, no
rebuild). At 1000 the accepted-request p95 was 21 s; at 300 it was 12.9 s (p90 4.2 s) with higher
throughput. The residual multi-second tail on *heavy* endpoints under extreme overload is the
single-JS-thread limit — the thing finding 3 (more cores) would remove once the Atlas tier allows it.

## Deploy state / cleanup
The VPS was deployed by copying files into `/root/GrandBazar/backend` and rebuilding — so its git
working tree is **dirty** and the normal `vps-deploy.sh` (which does `git pull --ff-only`) will refuse
until these changes are committed to the repo and the tree reconciled. Next step: commit the 6 changed
files, push, then on the VPS `git stash && git pull` (or `git checkout . && git pull`) and redeploy
normally so the running code matches the repo.
