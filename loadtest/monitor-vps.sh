#!/usr/bin/env bash
# Run ON the zinto.in VPS during a k6 test. Samples host + container + Redis + Mongo-pool
# every INTERVAL seconds to a CSV so each saturation point can be attributed to a resource.
# Usage:  REDIS_PASSWORD=... bash monitor-vps.sh 2 > /root/loadtest-$(date +%s).csv
set -euo pipefail
INTERVAL="${1:-2}"
API_CID="$(docker ps --filter name=api --format '{{.ID}}' | head -1 || true)"

echo "ts,load1,cpu_idle,mem_used_mb,mem_free_mb,net_rx_mbps,net_tx_mbps,api_cpu_pct,api_mem_mb,redis_mem_mb,redis_clients,api_inflight,evloop_p99_ms"
NIC="$(ip route | awk '/default/{print $5; exit}')"
prev_rx=$(cat /sys/class/net/$NIC/statistics/rx_bytes); prev_tx=$(cat /sys/class/net/$NIC/statistics/tx_bytes)

while true; do
  sleep "$INTERVAL"
  ts=$(date +%s)
  load1=$(awk '{print $1}' /proc/loadavg)
  cpu_idle=$(top -bn1 | awk -F',' '/Cpu\(s\)/{for(i=1;i<=NF;i++) if($i ~ /id/){gsub(/[^0-9.]/,"",$i); print $i}}')
  mem_used=$(free -m | awk '/Mem:/{print $3}'); mem_free=$(free -m | awk '/Mem:/{print $4}')
  rx=$(cat /sys/class/net/$NIC/statistics/rx_bytes); tx=$(cat /sys/class/net/$NIC/statistics/tx_bytes)
  rx_mbps=$(awk "BEGIN{printf \"%.1f\", ($rx-$prev_rx)*8/1000000/$INTERVAL}")
  tx_mbps=$(awk "BEGIN{printf \"%.1f\", ($tx-$prev_tx)*8/1000000/$INTERVAL}")
  prev_rx=$rx; prev_tx=$tx
  if [ -n "$API_CID" ]; then
    stats=$(docker stats --no-stream --format '{{.CPUPerc}},{{.MemUsage}}' "$API_CID" 2>/dev/null || echo ",")
    api_cpu=$(echo "$stats" | cut -d, -f1 | tr -d '%')
    api_mem=$(echo "$stats" | cut -d, -f2 | awk '{print $1}' | sed 's/MiB//;s/GiB/*1024/' | bc 2>/dev/null || echo "")
  else api_cpu=""; api_mem=""; fi
  redis_mem=$(redis-cli -a "${REDIS_PASSWORD:-}" --no-auth-warning INFO memory 2>/dev/null | awk -F: '/used_memory:/{printf "%.0f", $2/1048576}' || echo "")
  redis_cli=$(redis-cli -a "${REDIS_PASSWORD:-}" --no-auth-warning INFO clients 2>/dev/null | awk -F: '/connected_clients/{gsub(/\r/,"",$2); print $2}' || echo "")
  inflight=$(curl -s http://127.0.0.1:7000/metrics 2>/dev/null | awk '/^http_requests_in_flight/{print $2}' || echo "")
  evloop=$(curl -s http://127.0.0.1:7000/metrics 2>/dev/null | awk '/event_loop.*p99|eventloop.*p99/{print $2; exit}' || echo "")
  echo "$ts,$load1,$cpu_idle,$mem_used,$mem_free,$rx_mbps,$tx_mbps,$api_cpu,$api_mem,$redis_mem,$redis_cli,$inflight,$evloop"
done
