# Zinto load test (authorized, owner-run)

Load-test suite for **zinto.in**, built against the live architecture:
Nginx (host) → `127.0.0.1:7000` Docker `api` + `worker` + `scheduler` + `redis` (512 MB),
MongoDB external. Tool: **k6** (already installed).

Scope of this suite: **public read paths only** — no writes, no third-party cost.

## Files
- `public-read.js` — k6 scenario: homepage fan-out + category/product/store browse journey.
- `data/product_ids.txt` — product `_id`s that resolve at the test coords (built from the live list API).
- `data/{products,stores,categories}.txt` — slugs from the sitemaps (SEO/bot paths).
- `monitor-vps.sh` — run **on the VPS** during the test; samples host/container/Redis to CSV.

## Why two vantage points
- **From the VPS → `BASE=http://127.0.0.1:7000`**: no TLS, no WAN. Measures the *application's* true
  capacity (CPU, event loop, Mongo pool, Redis). This is the limit test.
- **From a workstation → `BASE=https://zinto.in`**: includes TLS + the network path. Measures the
  *user-facing* ceiling. On a typical home/office link this saturates the uplink long before the
  server does, because the homepage ships ~874 KB gzip (`/api/experience/recommended-stores`).

## Rate limiter note
The app rate-limits 240 req/min per IP on `/api` and reads the client-supplied `X-Forwarded-For`
first-hop as the identity, so the test sets a synthetic per-VU `X-Forwarded-For` (`SPOOF_XFF=1`,
default) to spread across buckets and measure the app, not the limiter. **This same behavior is a
real vulnerability — the limiter trusts an unverified client header — and is called out in the
report as a fix, independent of the load test.** To test with the limiter intact: `SPOOF_XFF=0`.

## Run — limit test (on the VPS)
```bash
# terminal A (monitor)
REDIS_PASSWORD='<from .env.production>' bash monitor-vps.sh 2 > /root/lt-$(date +%s).csv

# terminal B (load) — ramps 5 → 400 homepage journeys/s over ~7 min, aborts on >5% errors or p95>2s
BASE=http://127.0.0.1:7000 k6 run \
  --out json=/root/lt-$(date +%s).json \
  public-read.js
```
Tune ramp without editing the file:
```bash
STAGES='[{"target":50,"duration":"1m"},{"target":200,"duration":"2m"},{"target":500,"duration":"2m"},{"target":0,"duration":"30s"}]' \
MAX_VUS=4000 PRE_VUS=500 BASE=http://127.0.0.1:7000 k6 run public-read.js
```

## Run — user-facing ceiling (from workstation)
```bash
BASE=https://zinto.in k6 run public-read.js
```

## Env knobs
`BASE`, `LAT`, `LNG`, `CITY`, `SPOOF_XFF` (0/1), `START_RATE`, `PRE_VUS`, `MAX_VUS`, `STAGES` (JSON).

## Thresholds (abort budget)
`non_2xx < 5%`, `http_req_failed < 5%`, homepage fan-out `p95 < 2000ms`.
k6 exits non-zero when breached, marking the knee.
