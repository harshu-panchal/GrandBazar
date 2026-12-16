# Zinto (`zinto.in`) — Full SEO Audit Report

**Audit Date:** 2026-12-16  
**Live Domain:** `https://zinto.in/` (Nginx 1.24.0 on Ubuntu)  
**Scope:** Live HTTP endpoint verification + full-project static codebase audit (`frontend/` React + Vite SPA, `backend/` Node.js/Express API & SEO services)  
**Overall SEO Health Score:** **41 / 100** (Critical live-infra & SSR defects confirmed)

---

## 1. Executive Verdict (Live + Codebase)

Live HTTP probing of `https://zinto.in/` confirms the root cause of indexing issues:

1. **Nginx serves `index.html` (`200 text/html`) for `/robots.txt`, `/sitemap.xml`, `/llms.txt`, and `Googlebot` requests**, while `/api/seo/health` reaches the Node backend and reports `botRequests: 0, rendered: 0, sitemap.lastBuildAt: null`. Only `/api/*` is currently proxied to the backend.
2. **Duplicate host (`www.zinto.in` vs `zinto.in`) & missing security headers**: `http://zinto.in/` 301-redirects to `https://zinto.in/`, but `https://www.zinto.in/` returns `200 OK` without redirecting to `zinto.in`. Live responses also lack `Strict-Transport-Security`, `X-Content-Type-Options`, `X-Frame-Options`, and `Referrer-Policy`.
3. **Bot SSR Infinite Redirect Loop & Broken JSON-LD** (`backend/app/services/seo/dynamicRendererService.js`): Once Nginx proxies bot traffic to the backend, `dynamicRendererService.js` currently returns `<div id="root">Loading...</div>` with `<script>window.location.replace(pathname)</script>` and `escapeHtml()`-corrupted JSON-LD (`&quot;`). Fix `dynamicRendererService.js` *before* enabling bot proxying in Nginx.
4. **SPA Metadata Leaks & Brand Mismatch**: `useSeoMeta` never cleans up `canonical`, `robots`, or `JSON-LD` on unmount, 35 of 42 customer pages never call it, `index.html` locks mobile zoom (`user-scalable=no`), and pages/backend still hardcode `Grand Bazar` instead of `Zinto`.

---

## 2. Coverage & Data Limitations

| Source / Check | Status | Notes |
|---|---|---|
| Frontend & Backend Codebase | Collected | Inspected routing, hosting configs, `SeoHead`, `useSeoMeta`, `dynamicRendererService`, `sitemapService`, `seoInfraController`, `publicSeoController` |
| Live Crawl / HTTP Headers | Unavailable | No live production URL provided; static codebase audit only |
| GSC / GA4 / CrUX / PSI | Unavailable | No Google API credentials or live URL |
| Playwright Screenshots | Unavailable | Python 3.11–3.14 runtime not installed on machine |

---

## 3. Weighted SEO Health Score Breakdown

| Category | Weight | Score | Weighted | Key Driver |
|---|---:|---:|---:|---|
| Technical SEO | 22% | 35 | 7.70 | Bot SSR redirect loop, hosting rewrite bypass, `useSeoMeta` leak |
| Content Quality | 23% | 55 | 12.65 | Empty SSR body (`Loading...`), Zinto vs Grand Bazar brand split |
| On-Page SEO | 20% | 48 | 9.60 | 35/42 pages lack `useSeoMeta`; 35/42 use `navigate()` instead of `<Link>` |
| Schema / Structured Data | 10% | 32 | 3.20 | `escapeHtml()` corrupts SSR JSON-LD; Product SSR schema missing `offers` |
| Performance (CWV) | 10% | 45 | 4.50 | Good chunking, but `user-scalable=no` + 4 full Google Font families |
| AI Search Readiness | 10% | 15 | 1.50 | Missing `/llms.txt`, AI bots excluded from bot middleware, empty SSR body |
| Images | 5% | 30 | 1.50 | 39/54 single-line `<img>` missing `alt`, 48/54 missing `loading=` |
| **Total** | **100%** | — | **40.65 (~41)** | **Needs Critical fixes before launch/indexing** |

---

## 4. Category Findings (Evidence-Backed)

### Technical SEO (35/100)
- **[Critical] Bot SSR redirect loop** — `backend/app/services/seo/dynamicRendererService.js#L152-L155` emits `<div id="root">Loading...</div><script>window.location.replace(...)</script>`. Remove the self-redirect and render semantic HTML body content.
- **[Critical] Hosting rewrite bypass** — `frontend/vercel.json#L14-L26` and `frontend/netlify.toml#L6-L9` catch all paths to `/index.html`, bypassing `backend/index.js#L218-L223` (`/robots.txt`, `/sitemap.xml`, `/sitemaps/:mapType-:page.xml`, `maybeServeSeoRender`). Add proxy rewrites to the backend origin.
- **[High] `useSeoMeta` head tag leak** — `frontend/src/core/seo/useSeoMeta.js#L50-L87` has no `useEffect` cleanup; navigating from `/product/...` to `/about` leaves stale `<link rel="canonical">` and `<script data-seo-jsonld="product-page">` in `<head>`.
- **[Medium] Private/utility routes lack `noindex`** — `/cart`, `/checkout`, `/orders`, `/profile`, `/wallet`, `/search`, `/pay/:token`, `/track/:token`, `/login`, `/signup` in `AppRouter.jsx` do not emit `noindex,nofollow`.

### Content Quality (55/100)
- **[High] Brand conflict (`Zinto` vs `Grand Bazar`)** — `frontend/index.html#L17` uses `Zinto - Fresh Grocery Delivery`, `SeoHead.jsx#L15` falls back to `settings.appName || 'App'`, while `Home.jsx`, `StoreDetailPage.jsx`, `CategoryProductsPage.jsx`, `DiscoverCityPage.jsx`, and `dynamicRendererService.js` hardcode `Grand Bazar`.
- **[High] Empty SSR body** — `dynamicRendererService.js#L153` serves `Loading...` to bots with no visible headings, descriptions, prices, or internal links.

### On-Page SEO (48/100)
- **[High] 35 of 42 customer pages lack `useSeoMeta`** — Only 7 pages (`Home`, `CategoryProductsPage`, `ProductDetailPage`, `StoreDetailPage`, `OffersPage`, `DiscoverCityPage`, `DiscoverPincodePage`) set per-route metadata. Public pages (`/about`, `/terms`, `/privacy`, `/return-policy`, `/categories`, `/stores`, `/shop-by-store`, `/preorder`, `/become-a-seller`, `/support`) inherit stale tags.
- **[High] Imperative navigation hides internal links** — 35 of 42 customer pages call `navigate(...)` (e.g., `DiscoverCityPage.jsx#L55` `<button onClick={() => navigate(...)}>`) instead of `<Link to="...">`, preventing crawlers from discovering store/product URLs via HTML links.
- **[Medium] Base `index.html` lacks default meta description & OG tags** — `frontend/index.html` has no `<meta name="description">`, `og:*`, or `twitter:*` fallback tags.

### Schema / Structured Data (32/100)
- **[Critical] `escapeHtml()` breaks SSR JSON-LD** — `backend/app/services/seo/dynamicRendererService.js#L150` escapes `"` to `&quot;` inside `<script type="application/ld+json">`, producing invalid JSON.
- **[Medium] Incomplete Product schema** — `dynamicRendererService.js#L43-L48` omits `image` and `offers`; `ProductDetailPage.jsx#L59` passes `brand` as a plain string instead of `{"@type": "Brand", "name": ...}`.

### Performance (CWV) (45/100)
- **[High] Pinch-to-zoom disabled** — `frontend/index.html#L8` includes `maximum-scale=1.0, user-scalable=no`, which hurts mobile accessibility and Lighthouse scores.
- **[Medium] Heavy Google Fonts payload** — `frontend/index.html#L14-L16` loads 4 variable font families (`Fredoka`, `Nunito`, `Outfit`, `Plus Jakarta Sans`) with full weight ranges (`200..1000`).
- **What works:** `AppRouter.jsx` lazy-loads pages/modules and `vite.config.js` splits heavy vendor chunks (`vendor-mui`, `vendor-firebase`, `vendor-charts`, `vendor-tesseract`, `vendor-maps`, `vendor-lottie`).

### AI Search Readiness (15/100)
- **[High] AI crawlers omitted from bot middleware** — `backend/app/middleware/seoRenderMiddleware.js#L4-L16` does not include `OAI-SearchBot`, `ChatGPT-User`, `ClaudeBot`, or `PerplexityBot`.
- **[Medium] Missing `/llms.txt` & AI policy** — Neither `frontend/public/` nor `backend/` serves `/llms.txt`, and `getRobotsTxt()` (`seoInfraController.js#L11-L25`) has no explicit AI crawler directives.

### Images (30/100)
- **[High] Missing `alt` and `loading="lazy"`** — Across 54 single-line `<img>` tags in `frontend/src/modules/customer/`, 39 lack `alt=` and 48 lack `loading=`.

---

## 5. Ready-to-Paste Fix Kit

Generated in `grandbazar-audit/fixes/`:
- `01-organization-schema.jsonld` (with `TO CONFIRM` placeholders for unverified brand/domain details)
- `02-robots-and-llms.txt`
- `03-dynamic-renderer-fix.md`
- `04-titles-and-descriptions.csv`
- `README.md`

---

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Built by agricidaniel. Join the AI Marketing Hub community
🆓 Free  → https://www.skool.com/ai-marketing-hub
⚡ Pro   → https://www.skool.com/ai-marketing-hub-pro
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
