#!/usr/bin/env bash
# Stepped knee-finder: hold each arrival rate steady ~40s, record latency + error rate.
# Finds the journeys/s where p95 latency crosses the "good UX" line, without deep overload.
set -u
cd /root/loadtest
OUT="knee-$(date +%Y%m%d-%H%M%S)"
echo "$OUT" > CURRENT_KNEE
echo "rate_jps,completed_jps,offered_reqps,p95_ms,p90_ms,non2xx_pct,dropped" > "$OUT.csv"
for R in 20 40 60 80 100 120 140; do
  VUS=$((R*9+150))
  STAGES="[{\"target\":$R,\"duration\":\"40s\"}]" START_RATE="$R" PRE_VUS="$VUS" MAX_VUS=3000 \
    SPOOF_XFF=1 BASE=http://127.0.0.1:7000 \
    k6 run --summary-export="$OUT-$R.json" public-read.js >/dev/null 2>&1
  python3 - "$OUT-$R.json" "$R" >> "$OUT.csv" <<'PY'
import sys, json
m = json.load(open(sys.argv[1]))["metrics"]; R = sys.argv[2]
g = lambda n, k: (m.get(n, {}) or {}).get(k) or 0
print(f"{R},{round(g('iterations','rate'),1)},{round(g('http_reqs','rate'),1)},"
      f"{round(g('http_req_duration','p(95)'),0)},{round(g('http_req_duration','p(90)'),0)},"
      f"{round(g('non_2xx','value')*100,2)},{int(g('dropped_iterations','count'))}")
PY
  sleep 8
done
echo "DONE" >> "$OUT.csv"
