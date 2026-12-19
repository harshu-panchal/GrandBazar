#!/usr/bin/env bash
# Safe stepped knee-finder (post deep-browse caching). Capped rates so it never runs the box into
# the ground like the first attempt. Each rate held 30s with generous VUs; gap + recovery wait between.
set -u
cd /root/loadtest
OUT="knee2-$(date +%Y%m%d-%H%M%S)"; echo "$OUT" > CURRENT_KNEE2
echo "rate_jps,completed_jps,offered_reqps,p95_ms,p90_ms,med_ms,non2xx_pct,dropped" > "$OUT.csv"
for R in 5 15 30 50 70; do
  VUS=$((R*15+200))
  STAGES="[{\"target\":$R,\"duration\":\"30s\"}]" START_RATE="$R" PRE_VUS="$VUS" MAX_VUS=2500 \
    SPOOF_XFF=1 BASE=http://127.0.0.1:7000 \
    k6 run --summary-export="$OUT-$R.json" public-read.js >/dev/null 2>&1
  python3 - "$OUT-$R.json" "$R" >> "$OUT.csv" <<'PY'
import sys, json
m = json.load(open(sys.argv[1]))["metrics"]; R = sys.argv[2]
g = lambda n, k: (m.get(n, {}) or {}).get(k) or 0
print(f"{R},{round(g('iterations','rate'),1)},{round(g('http_reqs','rate'),0)},"
      f"{round(g('http_req_duration','p(95)'),0)},{round(g('http_req_duration','p(90)'),0)},"
      f"{round(g('http_req_duration','med'),0)},{round(g('non_2xx','value')*100,1)},{int(g('dropped_iterations','count'))}")
PY
  # let the box fully drain before the next step so results don't compound
  for _ in $(seq 1 10); do
    [ "$(curl -s http://127.0.0.1:7000/metrics | awk '/^http_requests_in_flight/{print $2}')" = "0" ] && break
    sleep 2
  done
  sleep 3
done
echo "DONE" >> "$OUT.csv"
