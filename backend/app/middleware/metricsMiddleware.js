/**
 * Metrics Collection Middleware
 * 
 * Automatically tracks HTTP request metrics for Prometheus monitoring.
 * 
 * @module middleware/metricsMiddleware
 */

import { setGauge } from '../services/metrics.js';

// Track in-flight requests
let inFlightRequests = 0;

/**
 * Middleware to track in-flight HTTP requests
 */
export function trackInFlightRequests(req, res, next) {
  // Skip health and metrics endpoints
  if (req.path.startsWith('/health') || req.path.startsWith('/metrics')) {
    return next();
  }
  
  // Increment in-flight counter
  inFlightRequests++;
  setGauge('http_requests_in_flight', inFlightRequests);

  // Decrement exactly once. 'finish' fires on a sent response; 'close' covers connections the
  // client aborted before the response completed (common under load and with bots). Listening only
  // to 'finish' leaked the counter on every aborted request, ratcheting it up until it never fell —
  // which, via the load shedder that reads this gauge, would 503 all traffic until a restart.
  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    inFlightRequests--;
    setGauge('http_requests_in_flight', inFlightRequests);
  };
  res.on('finish', settle);
  res.on('close', settle);

  next();
}

/**
 * Get current in-flight request count
 * @returns {number}
 */
export function getInFlightRequestCount() {
  return inFlightRequests;
}
