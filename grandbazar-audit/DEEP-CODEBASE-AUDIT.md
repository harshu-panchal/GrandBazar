# Zinto (`zinto.in`) — Deep Codebase & SEO Audit

**Audit Date:** 2026-12-16  
**Scope:** Full-stack codebase (`frontend/`, `backend/`, deployment configs, dependencies, tests) + live HTTP probe of `https://zinto.in/`

---

## Executive Summary — Top 10 Critical & High-Impact Findings

| # | Severity | Area | Finding | Location |
|---|---|---|---|---|
| 1 | **Critical** | Security / Backend | **Wide-open CORS with credentials:** `parseAllowedOrigins()` is computed, then ignored; `origin: true` + `credentials: true` is set on both Express CORS and Socket.IO, allowing any origin to make credentialed cross-origin requests. | [backend/index.js](file:///D:/AppZeto/GrandBazar/backend/index.js#L138-L143), [L243-L246](file:///D:/AppZeto/GrandBazar/backend/index.js#L243-L246) |
| 2 | **Critical** | Live Infra / SEO | **Nginx bypasses backend SEO routes:** `zinto.in/robots.txt`, `/sitemap.xml`, `/llms.txt`, and `Googlebot` requests all receive `index.html` (`200 text/html`), while `/api/seo/health` reaches Node and reports `botRequests: 0`, `lastBuildAt: null`. Also `www.zinto.in` returns `200 OK` instead of 301-redirecting to `zinto.in`. | Live `zinto.in` probe; [05-nginx-zinto.conf.md](file:///D:/AppZeto/GrandBazar/grandbazar-audit/fixes/05-nginx-zinto.conf.md) |
| 3 | **Critical** | Backend Routing / SEO | **`app.get("/")` shadows bot SSR:** Registered before `app.use(maybeServeSeoRender)`, so bots hitting `/` on the backend get `{ message: "Quick Commerce API" }` JSON instead of rendered HTML. | [backend/index.js](file:///D:/AppZeto/GrandBazar/backend/index.js#L185-L198), [L223](file:///D:/AppZeto/GrandBazar/backend/index.js#L223) |
| 4 | **Critical** | Frontend / Sitemap | **Category sitemap URLs fail on frontend:** `sitemapService.js` emits `/category/${slug}-${id}`, but `CategoryProductsPage.jsx` (`isMatch`) only matches `item._id`, `item.slug`, or `item.name` and does not extract the ObjectId from `${slug}-${id}`. | [sitemapService.js](file:///D:/AppZeto/GrandBazar/backend/app/services/seo/sitemapService.js#L70), [CategoryProductsPage.jsx](file:///D:/AppZeto/GrandBazar/frontend/src/modules/customer/pages/CategoryProductsPage.jsx#L94-L100) |
| 5 | **Critical** | Security / Backend | **ReDoS & regex injection in Discover API:** `citySlug` is interpolated raw into `new RegExp(...)` without escaping, enabling catastrophic backtracking or 500 `SyntaxError` on `[` / `(`. | [publicSeoController.js](file:///D:/AppZeto/GrandBazar/backend/app/controller/publicSeoController.js#L143), [L177](file:///D:/AppZeto/GrandBazar/backend/app/controller/publicSeoController.js#L177) |
| 6 | **High** | Backend / Sitemap | **Unfiltered products in sitemap:** `Product.find({ status: "active" })` omits `approvalStatus: "approved"`, `isPublished: true`, and `isHidden: false`, exposing pending/rejected/hidden products. | [sitemapService.js](file:///D:/AppZeto/GrandBazar/backend/app/services/seo/sitemapService.js#L52) |
| 7 | **High** | Backend / Performance | **Uncached full-collection sitemap queries & unbounded bot cache:** Every `/sitemap.xml` or `/sitemaps/*.xml` hit queries all Products, Stores, and Categories with no `Cache-Control` or memory cache; `seoRenderMiddleware` uses an unbounded `Map` keyed by `Accept-Language`. | [seoInfraController.js](file:///D:/AppZeto/GrandBazar/backend/app/controller/seoInfraController.js#L44-L49), [seoRenderMiddleware.js](file:///D:/AppZeto/GrandBazar/backend/app/middleware/seoRenderMiddleware.js#L22) |
| 8 | **High** | Frontend / SEO | **Missing `<h1>` on `Home.jsx` & 5 other pages; 34 pages lack `useSeoMeta`:** `Home.jsx`, `CategoriesPage`, `SearchPage`, `CartPage`, `CustomerAuth`, `PublicTrackingPage` have 0 `<h1>`s (`StoresPage` has 2 simultaneous `<h1>`s); 17 public pages lack `useSeoMeta`, 21 private pages lack `noindex`. | [Home.jsx](file:///D:/AppZeto/GrandBazar/frontend/src/modules/customer/pages/Home.jsx), [StoresPage.jsx](file:///D:/AppZeto/GrandBazar/frontend/src/modules/customer/pages/StoresPage.jsx#L278-L304) |
| 9 | **High** | Frontend / Crawling | **Internal links hidden behind `navigate()` & broken Footer links:** `MainLocationHeader.jsx`, `Home.jsx`, and `ProductCard.jsx` use `onClick={() => navigate(...)}` instead of `<Link>`, and `Footer.jsx` points all 5 category links to `/category/Grocery`. | [MainLocationHeader.jsx](file:///D:/AppZeto/GrandBazar/frontend/src/modules/customer/components/layout/MainLocationHeader.jsx), [ProductCard.jsx](file:///D:/AppZeto/GrandBazar/frontend/src/modules/customer/components/shared/ProductCard.jsx#L232-L243), [Footer.jsx](file:///D:/AppZeto/GrandBazar/frontend/src/modules/customer/components/layout/Footer.jsx#L71-L75) |
| 10 | **High** | Frontend / Bundle | **Unused fonts & heavy bundle bloat:** 3 of 4 Google Fonts (`Fredoka`, `Nunito`, `Plus Jakarta Sans`) are unused (only `Outfit` is used); `@mui/icons-material` pulls `vendor-mui` into `Home.jsx`; `lottie-react` is statically imported in 9 customer files; `tesseract.js` / `@mui/material` / `@emotion/*` have 0 imports. | [index.html](file:///D:/AppZeto/GrandBazar/frontend/index.html#L20), [frontend/package.json](file:///D:/AppZeto/GrandBazar/frontend/package.json#L23-L53) |

---

## 1. Backend Deep Dive (`backend/`)

### Security & Middleware (`backend/index.js`, `rateLimiter.js`)
- **CORS (`backend/index.js:138-143, 243-246`):** `allowedOrigins` is parsed from `CORS_ALLOWED_ORIGINS` / `FRONTEND_URL` and then **never used** (`origin: true, credentials: true`).
- **Rate Limiter (`backend/index.js:170`, `rateLimiter.js:23-29`):** `globalApiRateLimiter` runs before `/ready`, `/robots.txt`, `/sitemap.xml`, `/sitemaps/*`, and `maybeServeSeoRender`, and `getClientIp()` trusts `x-forwarded-for` unconditionally.
- **Public `/api/seo/health` (`backend/index.js:221`):** Unauthenticated endpoint exposing internal renderer stats and cache counts.
- **Unvalidated Sitemap Page (`seoInfraController.js:81`):** Non-numeric `:page` produces `NaN` and returns `200 OK` empty `<urlset/>` instead of `400`/`404`.

### SEO Services & Models
- **Static pages missing from `sitemap.xml` & `maybeServeSeoRender`:** `/`, `/about`, `/terms`, `/privacy`, `/return-policy`, `/stores`, `/categories`, `/offers`, `/become-a-seller` are absent from `sitemapService.js` and `isPublicSeoPath()`.
- **Offers route mismatch:** `dynamicRendererService.js:26` and `publicSeoController.js:117` handle `/offers/:slugAndId`, which does not exist in `AppRouter.jsx` (only `/offers` exists).
- **Incomplete SSR Schema:**
  - `dynamicRendererService.js` `Product` JSON-LD lacks `image`, `sku`, `brand`, `offers`, `aggregateRating`; `Store` JSON-LD lacks `description`, `image`, `address`, `geo`, `aggregateRating`, `openingHoursSpecification`; `CollectionPage` lacks `description`, `image`, `url`.
  - No `301` canonical redirect when `parsed.slug !== entity.slug`.
- **City slug edge case (`sitemapService.js:78`):** `.replace(/[^a-z0-9]+/g, "-")` does not strip leading/trailing `-`.
- **Brand conflict (`dynamicRendererService.js`):** Lines `43–121` hardcode `"Grand Bazar"`, while lines `129–133` use `"Zinto"`.

---

## 2. Frontend Deep Dive (`frontend/src/`)

### Page Coverage, Headings & Schema
- **Public pages missing `useSeoMeta` (13+):** `AboutPage`, `BecomeSellerForm`, `CategoriesPage`, `ContactPage` (routed in `modules/customer/routes/index.jsx:57`, missing from `AppRouter.jsx`), `PreOrderBrowsePage`, `PreOrderDetailPage`, `PrivacyPage`, `ReturnPolicyPage`, `ShopByStorePage`, `StoresPage`, `SupportPage`, `TermsPage` (+ `SearchPage` `/search`).
- **Private/transactional pages missing `noindex,nofollow` (21):** `CustomerAuth`, `CartPage`, `CheckoutPage`, `PaymentStatusPage`, `PhoneOrderPayPage`, `PublicTrackingPage`, `SearchPage`, and all 14 `ProtectedRoute` account pages (`AddressesPage`, `ChatPage`, `EditProfilePage`, `FavoriteStoresPage`, `MyReviewsPage`, `NotificationsPage`, `OrderDetailPage`, `OrdersPage`, `OrderTransactionsPage`, `ProfilePage`, `ReferAndEarnPage`, `RewardsPage`, `SettingsPage`, `WalletPage`, `WishlistPage`).
- **Heading hierarchy:**
  - **0 `<h1>`s:** `Home.jsx`, `CategoriesPage.jsx`, `CartPage.jsx`, `CustomerAuth.jsx`, `PublicTrackingPage.jsx`, `SearchPage.jsx`.
  - **2 simultaneous `<h1>`s:** `StoresPage.jsx` (lines 278 & 304).
- **Schema bugs:**
  - `ProductDetailPage.jsx:59-64`: `brand` is a plain string instead of `{"@type": "Brand", "name": ...}`, `price` falls back to `0`, empty `sku`/`description` emit `""`, and `aggregateRating` is omitted despite reviews being fetched.
  - `StoreDetailPage.jsx:116-149`: `PostalAddress` omits `streetAddress` and emits `""` for missing fields; `image` emits `[]` if no banners; hardcodes `"Grand Bazar"`.
- **Brand conflict:** `"Grand Bazar"` remains hardcoded in `Home.jsx`, `StoreDetailPage.jsx`, `CategoryProductsPage.jsx`, `OffersPage.jsx`, `DiscoverCityPage.jsx`, `DiscoverPincodePage.jsx`, and `InvoiceModal.jsx`.

### Internal Linking, Images & Performance
- **Internal links:** `MainLocationHeader.jsx` (logo, stores, wishlist, checkout, profile), `Home.jsx`, and `ProductCard.jsx` use `onClick={() => navigate(...)}` instead of `<Link>`. `Footer.jsx:71-75` links all 5 category links to `/category/Grocery`.
- **Images:** `MainLocationHeader.jsx:317-322, 449` puts `loading="lazy"` on the above-the-fold header logo; `ProductCard.jsx`, `MainLocationHeader.jsx`, and `Footer.jsx` omit `width`/`height` attributes.
- **Bundle & Performance:**
  - Unused deps in `frontend/package.json`: `@mui/material`, `@emotion/react`, `@emotion/styled`, `tesseract.js`, `tailwindcss-animate` (0 imports in `src/`).
  - `@mui/icons-material` used in `Home.jsx`, `MainLocationHeader.jsx`, `homeConstants.js` pulls `vendor-mui` into the landing page alongside `lucide-react` and `react-icons`.
  - Static `lottie-react` in 9 customer files; static `jspdf` + `html2canvas` in Admin/Seller; 9 auth pages eagerly imported in `AppRouter.jsx:19-27`.
  - 3 unused Google Fonts (`Fredoka`, `Nunito`, `Plus Jakarta Sans`) in `frontend/index.html`.

---

## 3. Repository Hygiene, Deployment & Dependencies

- **Tracked binary/debug clutter in git:**
  - Root: `operator_module.pdf` (3.9 MB), `operator_module_test_report.md`, `rewards_campaigns_test_report.md`, `zinto-*.html`.
  - `frontend/`: `build_err*.txt`, `build_log.txt`, `err_catalog*.txt`, `esbuild_out.js`, `lint.json`, `out_*.txt`, `vite_build_raw*.txt`.
  - `backend/`: `yarn.cjs` (5.3 MB) + `yarn.lock` (unused since `Dockerfile` uses `npm ci`), `out.txt`, `out_sellerId_ref.txt`, 6 ad-hoc scripts (`check_orders.js`, `check_sig.js`, `fix_all_deps.cjs`, `fix_coupon.js`, `fix_deps2.cjs`, `inspect_stores.js`).
- **Deployment drift:** `vercel.json`, `netlify.toml`, and `_headers` coexist in `frontend/` while live `zinto.in` runs Nginx (so `_headers` cache rules don't apply unless configured in Nginx). `docker-compose.yml`, `render.yaml`, and `k8s/deployment.yaml` diverge on `ENABLE_PAYOUT_BATCH_JOB`, `ENABLE_SIGNED_UPLOADS`, and `FRONTEND_URL`.
- **Broken/missing scripts & unused backend deps:**
  - `frontend/package.json` `lint:language` & `report:language` reference missing `frontend/scripts/`.
  - `backend/package.json` has 26 packages pinned to `"latest"`, no `lint` script, and unused/redundant `node-fetch`, `@babel/preset-env`, `@types/jest`, `crypto`, `mongodb`.
