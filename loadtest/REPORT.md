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
| Cheap endpoint (product detail) p95 | n/a (down) | ~170 ms |

### Corrected capacity (clean stepped knee test)
The "~96 journeys/s" an overload run reports is **misleading** — 90%+ of those were 503 sheds counted
as completed iterations. A clean stepped test (hold each rate 30–45 s) shows the true picture:
- **~5 heavy browse-journeys/s is the comfortable knee** (p90 ~215 ms, 0% shed). By 10 j/s p90 is 3 s.
- **Homepage endpoints stay fast** even at 10 j/s (recommended-stores 126 ms cached, product-detail 46 ms).
- **The limiter is the deep-browse endpoints** — `product/:id/similar` (10.8 s), `seller/public/:id`
  (10.3 s), `product/:id/other-sellers` (8 s), `products/trending` (6 s), `public/discover` (4.4 s),
  `reviews/product` (4 s), product/category lists (~2.5 s) at 10 j/s. These are **uncached DB-heavy
  geo queries** that saturate the 30-connection pool and single JS thread under concurrency.
- Rough user translation: **~150–300 concurrent active shoppers** doing full browsing; more for
  homepage-only. The shedder keeps it from collapsing above that.

**Next cheap win (finding 2b):** extend the geo-bucket caching Fix 2 applied to recommended-stores
to these deep-browse endpoints. That, plus finding 3 (more cores, needs the Atlas upgrade), is what
raises the real ceiling.

---

# Follow-up 2: deep-browse caching deployed + re-tested

**Deployed:** a reusable response-cache middleware `app/middleware/responseCache.js`
(`cachePublicResponse`) wired onto the slow public GET routes: `products` list, `products/trending`,
`products/:id/similar`, `products/:id/other-sellers`, `reviews/product/:id`, `seller/public/:id`,
and the SEO `public/products|stores|categories|discover` routes. It caches the full 2xx JSON
envelope in Redis, keyed by path + query with lat/lng bucketed to ~5km; **only anonymous GETs**
(no Authorization header) are cached, so logged-in/personalized responses always run live. Verified
live: each endpoint goes MISS→HIT, logged-in requests bypass.

**Measured effect (warm cache = steady-state production):**
| journeys/s | p95 | p90 | median | notes |
|---|---|---|---|---|
| 20 | **92 ms** | 56 ms | 14 ms | clean, 230 req/s, 0 shed |
| 25 | 7.6 s | 5.6 s | 45 ms | tail explodes |
| 40 | 35 s | 18 s | 53 ms | overloaded, shedding |

**The comfortable knee moved from ~5 → ~20 journeys/s (~4×).** Cold-cache runs show high-variance
tails (a cache-miss stampede at step start) — in continuous production the cache stays warm, so the
20 j/s figure is the representative one. Rough translation: **~500–800 concurrent active shoppers**
doing full browsing (was ~150–300).

**Why it still caps at ~20–25 j/s:** `GET /products/:id` (product detail, on every journey) was
left uncached (it's fast single-shot at ~46 ms), plus cache-miss traffic — both still hit the
30-connection Mongo pool, which saturates under concurrency and blows up the tail. The remaining
levers are: cache product-detail too (short TTL for stock/price freshness), and finding 3
(multi-core + bigger pool, still gated on the Atlas 500-connection tier).

---

# Follow-up 3: product-detail cached too — marginal, bottleneck now elsewhere

Added `cachePublicResponse({ ttlSeconds: 90 })` to `GET /products/:id` (anonymous only; buyers are
logged-in and bypass; the base doc was already cached ~300 s internally so no new staleness).
Verified MISS→HIT + bypass live.

**It barely moved the knee** (still ~20 j/s; clean warm 25 j/s = median 41 ms but **p90 4.1 s**, 0%
shed, 0 dropped). Product detail was never the bottleneck — it was already fast. The real remaining
limiter is now **payload size, not DB**: the homepage's `recommended-stores` ships **2.4 MB**, and
even though it's cached (no DB query), every cache HIT must still pull 2.4 MB out of Redis and
re-serialize it to the client **on the single JS thread**. At ~20+ homepage loads/s that is tens of
MB/s of JSON work on one core, which blocks the event loop and produces the multi-second tail while
the median stays ~40 ms.

**Caching cannot fix this — the cost is serialization, not the query.** The two effective levers now:
1. **Trim `recommended-stores`** (and the other list payloads): drop `banners`, `storeVideo`,
   `description` etc. from the list response, send only what the card renders. Needs a small
   frontend check. Likely the single biggest remaining win — cuts both the tail and bandwidth.
2. **Finding 3** (multi-core) so serialization isn't stuck on one thread — gated on the Atlas tier.

Net of all caching work: comfortable knee ~5 → ~20 journeys/s (~4×), graceful shedding + self-recovery
above that. Further gains require trimming payloads and/or more cores, not more caching.

# Follow-up 4: recommended-stores payload trimmed

`getRecommendedStoresForUser` now selects only what the card renders
(`shopName slug category banners logoUrl avgRating` + `_id`) and sends just `banners[0]`.

**Payload: 2.40 MB → 1.94 MB raw (−19%), 894 KB → 725 KB gzipped.** Smaller than hoped: the dropped
fields (address, description, storeVideo, location…) were only 1–71 bytes each. The weight is the
inline base64 images the card does need: `logoUrl` ≈185 KB + one banner per store, × 9 stores.
Field trimming has hit its floor.

Same stepped knee test (loopback, XFF-spoofed), before vs after the trim:

| offered j/s | before: done j/s / p95 | after: done j/s / p95 | after non-2xx |
|---|---|---|---|
| 5  | 2.4 / 12.1 s *(cold cache)* | 4.0 / 48 ms | 0.1% |
| 15 | 11.8 / 44 ms | 11.9 / 32 ms | 0.1% |
| 30 | 16.5 / 9.8 s | **22.3 / 2.7 s** | 0.0% |
| 50 | 21.0 / 38 s | 24.4 / 22 s | 2.3% |
| 70 | 15.5 / 40 s | **23.9 / 37 s** | 3.6% |

- Comfortable knee (sub-50 ms p95) is still **~15–20 journeys/s**; 30 j/s is now degraded-but-usable
  (p95 2.7 s) instead of bad (9.8 s).
- Peak throughput up ~15% (21 → ~24 j/s) and it **no longer falls off past the knee** (70 j/s held 23.9
  instead of dropping to 15.5): the shedder holds it there.

**Deploy gotcha:** recommended-stores is cached in Redis under `cache:experience:recommendedStores:<lat>:<lng>`
(600 s TTL) with no payload-shape version in the key, so the old 2.4 MB entry kept being served after
the rebuild until I deleted it. Any deploy that changes this payload either flushes those keys or
waits 10 minutes for them to expire.

**Next lever (not done):** move store logos/banners out of MongoDB into object storage and return
URLs. That turns ~1.9 MB of JSON per homepage into a few KB, gets the browser caching the images, and
takes the work off the single JS thread. It needs a data migration plus upload-path changes, so it is
a project of its own, not a tweak.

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
