# GrandBazar / Zinto — SEO Action Plan

## Quick Wins (Days 1–7)

| Priority | Task | Surface | Effort | Unblocks / Depends On | Verify / Falsify Check | Leading Indicator |
|---|---|---|---|---|---|---|
| **Critical** | Fix `dynamicRendererService.js` JSON-LD serialization (`\u003c` instead of `escapeHtml`) & remove `window.location.replace()` | Codebase/CMS | Low | Unblocks valid SSR schema & bot rendering | `curl -A Googlebot` returns valid JSON-LD (`JSON.parse` passes) and no self-redirect | `x-render-mode: bot` with 0 WRS redirect errors |
| **Critical** | Proxy `/robots.txt`, `/sitemap.xml`, `/sitemaps/*`, `/llms.txt` in `vercel.json` / `netlify.toml` to backend | Hosting/DNS | Low | Unblocks crawler discovery & sitemaps | `curl -I https://<domain>/sitemap.xml` returns `200 application/xml` | Sitemap fetched in GSC without HTML soft-404 |
| **High** | Remove `maximum-scale=1.0, user-scalable=no` from `frontend/index.html` & unify brand name (`Zinto` vs `Grand Bazar`) | Codebase/CMS | Low | Improves mobile usability & brand consistency | Lighthouse Accessibility passes viewport check; single brand across `index.html` and pages | Mobile usability pass in Lighthouse |
| **High** | Add cleanup function to `useSeoMeta.js` and add `noindex,nofollow` on private/auth/cart/search routes | Codebase/CMS | Low | Prevents canonical/JSON-LD leakage across routes | Navigate `/product/...` -> `/about` -> `/cart` and inspect `<head>` | Zero stale canonicals in DOM |
| **Medium** | Publish `/llms.txt` and add AI crawler rules in `getRobotsTxt()` | Codebase/CMS | Low | Improves AI search readiness | `curl /llms.txt` returns `200 text/plain` | AI bot hits logged in `seoRenderMiddleware` |

## Strategic Investments (Weeks 2–8)

| Priority | Task | Surface | Effort | Unblocks / Depends On | Verify / Falsify Check | Leading Indicator |
|---|---|---|---|---|---|---|
| **High** | Render semantic HTML body (`<h1>`, copy, price, store info, links) in `dynamicRendererService.js` | Codebase/CMS | Medium | Depends on hosting proxy fix | `curl -A Googlebot /product/...` contains `<h1>` and product text | Indexed product/store pages rise in GSC |
| **High** | Add `useSeoMeta` to all remaining public pages (`/about`, `/categories`, `/stores`, `/terms`, `/privacy`, `/preorder`, `/become-a-seller`) | Codebase/CMS | Medium | Depends on `useSeoMeta` cleanup fix | Every public route in `AppRouter.jsx` has unique title, description, canonical | 100% unique titles in crawl |
| **High** | Replace `<button onClick={() => navigate(...)}>` with `<Link to="...">` on catalog, store, and `/discover/*` cards | Codebase/CMS | Medium | Enables internal link graph discovery | Inspect DOM for `<a href="/store/...">` and `<a href="/product/...">` | Internal link count per page > 10 |
| **Medium** | Audit and fix 39 `<img>` tags missing `alt` and 48 missing `loading="lazy"` in `frontend/src/modules/customer/` | Codebase/CMS | Medium | Improves accessibility & CWV/LCP | Static scan shows 0 content `<img>` missing `alt` | Reduced CLS & improved Image SEO score |
| **Medium** | Subset Google Fonts in `frontend/index.html` (trim unused families/weights) | Codebase/CMS | Medium | Improves LCP | DevTools font transfer size reduced | Faster FCP/LCP in Lighthouse |

## 30-Day Recheck Protocol
- **Target Date:** 2027-01-15
- **Checks:**
  1. Re-run `curl -A Googlebot` on `/`, `/product/<slugAndId>`, `/store/<slugAndId>`, `/robots.txt`, `/sitemap.xml`, `/llms.txt`.
  2. Run Lighthouse on `/` and a product page (verify viewport zoom, LCP, Accessibility, SEO = 90+).
  3. Check Google Search Console Index Coverage & Rich Results (Product, Store) once deployed to production domain.
