// k6 load test — public read paths for zinto.in (authorized, owner-run).
// Models a real customer's homepage fan-out + browse journey against public GET endpoints.
// No writes, no third-party cost.
//
// Run from the VPS against the container for TRUE app capacity (no network cap):
//   BASE=http://127.0.0.1:7000 k6 run public-read.js
// Run from a workstation for user-facing capacity (network-bound):
//   BASE=https://zinto.in k6 run public-read.js
//
// Per-VU synthetic X-Forwarded-For spreads the test across the per-IP limiter buckets
// so the test measures the application, not the limiter. Flagged as a finding to fix
// (the limiter trusts a client-supplied header); see the report.
import http from "k6/http";
import { check, sleep, group } from "k6";
import { Trend, Rate, Counter } from "k6/metrics";
import { SharedArray } from "k6/data";
import { scenario } from "k6/execution";

const BASE = __ENV.BASE || "https://zinto.in";
const LAT = __ENV.LAT || "22.7196";
const LNG = __ENV.LNG || "75.8577";
const SPOOF_XFF = (__ENV.SPOOF_XFF || "1") === "1";
const CITY = __ENV.CITY || "indore";

const lines = (f) => open(f).split("\n").map((s) => s.replace(/\r/g, "").trim()).filter(Boolean);
// product_ids.txt = product _ids that actually resolve at the test coords (built from the live list API).
const productIds = new SharedArray("productIds", () => lines("./data/product_ids.txt"));
const productSlugs = new SharedArray("productSlugs", () => lines("./data/products.txt"));
const stores = new SharedArray("stores", () => lines("./data/stores.txt"));
const categories = new SharedArray("categories", () => lines("./data/categories.txt"));

const idOf = (slug) => (slug.match(/[a-f0-9]{24}$/) || [""])[0];

// Per-endpoint latency so the report can name which call is the bottleneck.
// k6 requires all metrics declared in init context, so enumerate the endpoints up front.
const EP_NAMES = [
  "experience", "hero", "recommended_stores", "categories", "products_list", "offer_sections",
  "category_seo", "products_in_cat", "product_detail", "product_similar",
  "product_other_sellers", "product_reviews", "store_public", "trending", "discover",
];
const T = {};
const errByEp = {};
for (const n of EP_NAMES) { T[n] = new Trend(`ep_${n}`, true); errByEp[n] = new Counter(`err_${n}`); }
function trend(name) { return T[name]; }
function errCtr(name) { return errByEp[name]; }
const homepageLoad = new Trend("journey_homepage_ms", true);
const nonOk = new Rate("non_2xx");

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function getp(name, path, params) {
  const headers = {};
  if (SPOOF_XFF) {
    // Spread VUs across limiter buckets; VU + iteration keeps it stable-ish per VU.
    { const ip = `203.0.${(scenario.iterationInInstance % 250) + 1}.${(__VU % 250) + 1}`; headers["X-Forwarded-For"] = ip; headers["X-Real-IP"] = ip; }
  }
  const res = http.get(`${BASE}${path}`, { headers, tags: { ep: name }, ...(params || {}) });
  trend(name).add(res.timings.duration);
  const ok = res.status >= 200 && res.status < 300;
  nonOk.add(!ok);
  if (!ok) errCtr(name).add(1);
  check(res, { [`${name} 2xx`]: () => ok }, { ep: name });
  return res;
}

export const options = {
  discardResponseBodies: false,
  thresholds: {
    non_2xx: ["rate<0.05"],                 // abort-worthy error budget: 5%
    "http_req_duration{ep:homepage_fanout}": ["p(95)<2000"],
    http_req_failed: ["rate<0.05"],
  },
  scenarios: {
    // Ramp arrival rate = "N homepage journeys started per second", independent of latency.
    browse: {
      executor: "ramping-arrival-rate",
      startRate: Number(__ENV.START_RATE || 5),
      timeUnit: "1s",
      preAllocatedVUs: Number(__ENV.PRE_VUS || 50),
      maxVUs: Number(__ENV.MAX_VUS || 2000),
      stages: JSON.parse(__ENV.STAGES || JSON.stringify([
        { target: 10, duration: "30s" },
        { target: 25, duration: "1m" },
        { target: 50, duration: "1m" },
        { target: 100, duration: "1m" },
        { target: 200, duration: "1m" },
        { target: 400, duration: "2m" },
        { target: 0, duration: "30s" },
      ])),
    },
  },
};

export default function () {
  // 1) Homepage fan-out — the 6 calls a real first paint fires in parallel.
  group("homepage", () => {
    const t0 = Date.now();
    const reqs = [
      ["experience", "GET", `${BASE}/api/experience?pageType=home&lat=${LAT}&lng=${LNG}`],
      ["hero", "GET", `${BASE}/api/experience/hero?pageType=home`],
      ["recommended_stores", "GET", `${BASE}/api/experience/recommended-stores?lat=${LAT}&lng=${LNG}`],
      ["categories", "GET", `${BASE}/api/categories`],
      ["products_list", "GET", `${BASE}/api/products?page=1&limit=20&lat=${LAT}&lng=${LNG}`],
      ["offer_sections", "GET", `${BASE}/api/offer-sections?lat=${LAT}&lng=${LNG}`],
    ];
    const headers = {};
    if (SPOOF_XFF) { const ip = `203.0.${(scenario.iterationInInstance % 250) + 1}.${(__VU % 250) + 1}`; headers["X-Forwarded-For"] = ip; headers["X-Real-IP"] = ip; }
    const responses = http.batch(reqs.map(([name, method, url]) => ({ method, url, params: { headers, tags: { ep: name } } })));
    responses.forEach((res, i) => {
      const name = reqs[i][0];
      trend(name).add(res.timings.duration);
      const ok = res.status >= 200 && res.status < 300;
      nonOk.add(!ok);
      if (!ok) errCtr(name).add(1);
      check(res, { [`${name} 2xx`]: () => ok }, { ep: name, fanout: "homepage_fanout" });
    });
    homepageLoad.add(Date.now() - t0);
  });

  sleep(Math.random() * 2 + 1); // think time: user reads the page

  // 2) Category browse
  group("category", () => {
    const c = pick(categories);
    getp("category_seo", `/api/public/categories/${c}`);
    getp("products_in_cat", `/api/products?page=1&limit=20&lat=${LAT}&lng=${LNG}`);
  });

  sleep(Math.random() * 1.5 + 0.5);

  // 3) Product detail (heaviest DB fan-out per page)
  group("product", () => {
    const id = pick(productIds); // verified to resolve at the test coords
    getp("product_detail", `/api/products/${id}?lat=${LAT}&lng=${LNG}`);
    getp("product_similar", `/api/products/${id}/similar?lat=${LAT}&lng=${LNG}`);
    getp("product_other_sellers", `/api/products/${id}/other-sellers?lat=${LAT}&lng=${LNG}`);
    getp("product_reviews", `/api/reviews/product/${id}`);
  });

  sleep(Math.random() * 1.5 + 0.5);

  // 4) Store detail + search (lower frequency)
  if (Math.random() < 0.5) {
    group("store_search", () => {
      const s = pick(stores);
      getp("store_public", `/api/seller/public/${idOf(s)}?lat=${LAT}&lng=${LNG}`);
      getp("trending", `/api/products/trending?lat=${LAT}&lng=${LNG}`);
      getp("discover", `/api/public/discover/${CITY}`);
    });
  }

  sleep(Math.random() * 2 + 1);
}
