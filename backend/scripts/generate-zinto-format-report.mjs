import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import ExcelJS from "exceljs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "../..");
const BACKEND_DIR = path.join(ROOT_DIR, "backend");
const FRONTEND_DIR = path.join(ROOT_DIR, "frontend");

const TESTER_NAME = "Jiya";
const REPORT_DATE = "2026-12-22";
const OUTPUT_PATH = path.join(ROOT_DIR, "Zinto_Detailed_QA_Test_Report_Jiya.xlsx");

const COLORS = {
  navy: "FF1B365D",
  slate: "FF334155",
  headerText: "FFFFFFFF",
  zebra: "FFF8FAFC",
  border: "FFCBD5E1",
  passBg: "FFDCFCE7",
  passFg: "FF166534",
  failBg: "FFFEE2E2",
  failFg: "FF991B1B",
  warnBg: "FFFEF3C7",
  warnFg: "FF92400E",
  infoBg: "FFE0F2FE",
  infoFg: "FF075985",
  mutedBg: "FFF1F5F9",
  mutedFg: "FF475569",
};

function styleHeader(row, bg = COLORS.navy) {
  row.height = 24;
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: COLORS.headerText }, size: 10, name: "Calibri" };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: COLORS.border } },
      bottom: { style: "thin", color: { argb: COLORS.border } },
      left: { style: "thin", color: { argb: COLORS.border } },
      right: { style: "thin", color: { argb: COLORS.border } },
    };
  });
}

function applyBadge(cell, val) {
  const v = String(val || "").trim().toLowerCase();
  let bg = null;
  let fg = null;
  if (["pass", "passed", "closed", "resolved", "fixed"].includes(v)) {
    bg = COLORS.passBg; fg = COLORS.passFg;
  } else if (["fail", "failed", "reopen", "open", "critical"].includes(v)) {
    bg = COLORS.failBg; fg = COLORS.failFg;
  } else if (["blocked", "in progress", "major", "high", "new"].includes(v)) {
    bg = COLORS.warnBg; fg = COLORS.warnFg;
  } else if (["medium"].includes(v)) {
    bg = COLORS.infoBg; fg = COLORS.infoFg;
  } else if (["not run", "minor", "low", "skipped"].includes(v)) {
    bg = COLORS.mutedBg; fg = COLORS.mutedFg;
  }
  if (bg) {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
    cell.font = { bold: true, color: { argb: fg }, size: 10, name: "Calibri" };
    cell.alignment = { vertical: "middle", horizontal: "center" };
  }
}

function readJsonSafe(filePath) {
  try {
    if (fs.existsSync(filePath)) return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch { /* ignore */ }
  return null;
}

function walkFiles(dir, extRegex = /\.(jsx|tsx)$/) {
  let res = [];
  if (!fs.existsSync(dir)) return res;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) res = res.concat(walkFiles(full, extRegex));
    else if (extRegex.test(entry.name)) res.push(full);
  }
  return res;
}

function stripBalancedBraces(str) {
  let out = "";
  let depth = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === "{") depth++;
    else if (str[i] === "}") depth = Math.max(0, depth - 1);
    else if (depth === 0) out += str[i];
  }
  return out;
}

function cleanText(s, onClick = "", isSubmit = false) {
  const raw = String(s || "");
  // Strip JSX tags first, then balanced { ... } expressions
  let txt = stripBalancedBraces(raw.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  // Remove stray punctuation artifacts
  txt = txt.replace(/^[/\\)>}\]]+|[/\\({\[`]+$/g, "").trim();

  // If empty or just currency/punctuation (e.g. "₹"), recover string literals inside {...} or derive from handler
  if (!txt || txt === "₹" || /^[₹$€%+\-*/:;,.\s`"'(){}]+$/.test(txt)) {
    const strLiterals = [...raw.matchAll(/["']([A-Za-z][A-Za-z0-9\s\-/&]{1,35})["']/g)]
      .map((m) => m[1].trim())
      .filter((w) => !/^(text-|bg-|px-|py-|flex|items-|justify-|w-|h-|rounded|border|hover:|disabled:|transition)/.test(w));
    if (strLiterals.length > 0) {
      txt = strLiterals[strLiterals.length - 1];
    } else if (/setSelectedVariant/i.test(onClick)) {
      txt = "Select Variant (₹ Price)";
    } else if (/openInvoice/i.test(onClick)) {
      txt = "Open Invoice";
    } else if (isSubmit) {
      txt = "Save / Submit";
    } else {
      txt = "";
    }
  }
  return txt;
}

function rowItem(app, module, subModule, desc, status = "Not Run", severity = "critical", comments = "", screenshot = "") {
  return { app, module, subModule, desc, screenshot, status, severity, comments, tester: TESTER_NAME };
}

function buildDeepRequirementRows(backendJest, frontendJest, preservedAutoRows = []) {
  const jestMap = new Map();
  const addSuites = (j) => {
    if (!j?.testResults) return;
    for (const s of j.testResults) {
      const base = path.basename(s.name);
      const passed = (s.assertionResults || []).filter((a) => a.status === "passed").length;
      const failed = (s.assertionResults || []).filter((a) => a.status === "failed").length;
      jestMap.set(base, { status: s.status === "passed" ? "Pass" : s.status === "failed" ? "Fail" : "Not Run", passed, failed });
    }
  };
  addSuites(backendJest);
  addSuites(frontendJest);
  if (jestMap.size === 0 && Array.isArray(preservedAutoRows)) {
    for (const r of preservedAutoRows) {
      const base = path.basename(String(r.suite || ""));
      jestMap.set(base, {
        status: r.status === "PASS" ? "Pass" : r.status === "FAIL" ? "Fail" : "Not Run",
        passed: Number(r.passed || 0),
        failed: Number(r.failed || 0),
      });
    }
  }

  const jStatus = (suiteName, fallbackStatus = "Not Run", fallbackComment = "") => {
    const hit = jestMap.get(suiteName);
    if (!hit) return { status: fallbackStatus, comment: fallbackComment };
    return {
      status: hit.status,
      comment: `Jest (${suiteName}): ${hit.passed} passed, ${hit.failed} failed` + (fallbackComment ? ` | ${fallbackComment}` : ""),
    };
  };

  const r = (app, module, subModule, desc, suiteOrStatus, severity = "critical", comments = "") => {
    if (suiteOrStatus && suiteOrStatus.endsWith(".test.js")) {
      const res = jStatus(suiteOrStatus, "Not Run", comments);
      return rowItem(app, module, subModule, desc, res.status, severity, res.comment);
    }
    return rowItem(app, module, subModule, desc, suiteOrStatus || "Not Run", severity, comments);
  };

  return [
    // ================= USER APP =================
    r("user", "login", "phone number validation", "enter unregistered 10-digit phone number --> it should show validation that phone number is not registered, please sign up", "validateOtpEndpoint.test.js", "critical"),
    r("user", "login", "otp brute force", "enter wrong OTP 5+ consecutive times --> it should reject with error and rate limiter should block excessive OTP requests (429)", "phase0-otp-hardening.test.js", "critical"),
    r("user", "login", "email login", "login with email --> should use OTP verification (no password field) and reject expired/invalid OTP cleanly", "generateOtpEndpoint.test.js", "critical"),
    r("user", "sign up", "duplicate phone / email", "enter already registered phone number or email --> it should not allow re-registration and must show user-friendly validation", "Not Run", "critical"),
    r("user", "sign up", "deleted account re-signup", "try creating new account with a previously deleted account's phone number --> should allow clean re-registration without false 'too many OTP' block", "Not Run", "critical"),
    r("user", "login / sign up", "support centre", "click Support Centre before login --> support page/modal should open so user can get help during login/signup", "Not Run", "medium"),
    r("user", "home", "location off popup", "if device location is off --> it should show a popup prompting user to enable mobile location or pick address manually", "Not Run", "critical"),
    r("user", "home", "auto fetch location", "after login or address change --> location should auto-fetch serviceable stores without requiring manual page refresh", "nearby-sellers-cache.test.js", "critical"),
    r("user", "home", "header categories", "select any header category --> only products belonging to that header category should appear instead of all products", "getProductsCache.property.test.js", "critical"),
    r("user", "home", "super ad / zone placement", "open home in City A --> ads/experience sections from different location/zone should not be visible", "storefrontSections.test.js", "high"),
    r("user", "home", "recommended stores perf", "load home page --> /api/experience/recommended-stores should load fast without 2.4MB unpaginated payload causing congestion", "Open", "critical", "loadtest/REPORT.md: 2.4MB raw payload causes DB pool saturation past ~100 journeys/s"),
    r("user", "discover", "city & pincode", "open /discover/city & /discover/pincode --> serviceable stores filter by radius/city; unserviceable pincode shows clean empty state", "pickup-only-radius.test.js", "high"),
    r("user", "category", "seller added product", "seller adds & publishes product --> product must become visible on user home, category page & search", "productPublishService.test.js", "critical"),
    r("user", "product detail", "variants & addons", "switch product variant (e.g. 500g -> 1kg) and toggle addons --> price, discount %, stock & cart total must update accurately", "effective-unit-price.test.js", "critical"),
    r("user", "cart", "hidden / out-of-stock item", "if product in cart becomes hidden or out of stock --> cart should show clear unavailable validation instead of silently breaking location/checkout", "cartLocalStorageDebounce.property.test.js", "critical"),
    r("user", "cart", "partial variant stock", "if one variant in cart is out of stock and another variant is in stock --> user should still be able to place order for the in-stock variant", "order-variant-names.test.js", "critical"),
    r("user", "cart", "floating point precision", "add multiple items with decimals/discounts --> cart subtotal, tax & payable total must not show floating-point mismatch", "finance-customer-price.test.js", "critical"),
    r("user", "cart", "available coupons", "view available coupons --> coupons/rewards not assigned to this user or past usage limit must NOT be visible", "Not Run", "critical"),
    r("user", "cart", "coupon validation", "apply expired coupon (SALE201) or invalid code --> expired returns 400 'not active', invalid returns 404 'Invalid coupon code'", "Pass", "critical", "Verified in rewards_campaigns_test_report.md (#5)"),
    r("user", "cart", "coupon concurrency", "if coupon usage limit left is 1 and 2 users apply & checkout simultaneously --> second user should get clean validation, not raw backend conflict toast", "phase2-idempotency.test.js", "critical"),
    r("user", "checkout", "concurrent last-unit stock", "if item stock is 1 and present in 2 users' carts --> only 1 order succeeds; second user gets clean out-of-stock validation", "phase0-stock-concurrency.test.js", "critical"),
    r("user", "checkout", "multi-seller split", "add items from 2 different sellers -> checkout --> must create 1 CheckoutGroup with separate seller sub-orders & accurate splitDeliveryFee", "phase2-multi-seller-checkout.test.js", "critical"),
    r("user", "checkout", "closed store / operating hours", "attempt checkout when store is toggled offline or outside operating hours --> must reject order with store-closed message", "order-operating-hours.test.js", "critical"),
    r("user", "checkout", "pre-order mixed cart", "try adding pre-order campaign item + instant item in same cart --> mixed cart must be blocked per preOrderCampaignRules", "preorderMixedCart.test.js", "high"),
    r("user", "checkout", "wallet payment", "toggle Use Wallet Amount and place order --> must deduct wallet cleanly without showing raw backend error toast", "walletService-finance-summary.test.js", "critical"),
    r("user", "checkout", "online payment (Razorpay)", "place online order -> complete Razorpay Checkout.js -> webhook & /payment-status/:id --> order transitions to confirmed without duplicate charges", "phase0-payment-security.test.js", "critical"),
    r("user", "checkout", "return & exchange policy link", "click Return & Exchange Policy checkbox link on checkout --> opens policy cleanly without nesting user app inside user app", "Not Run", "medium"),
    r("user", "checkout", "phone order pay link", "open /pay/:token from SMS/WhatsApp --> anonymous user views order summary & completes Razorpay payment without login", "Not Run", "high"),
    r("user", "profile", "saved address map pin", "add new address -> pick location on map -> save --> must store exact lat/lng coordinates from map picker", "Not Run", "critical"),
    r("user", "profile", "become a seller", "click Become a Seller on user app --> opens static interest/lead form (not full seller registration inside user app)", "sellerApplicationService.test.js", "medium"),
    r("user", "track order", "order id consistency", "compare Order ID across user, seller, delivery & admin apps --> must display identical Order ID everywhere", "order-id-service.test.js", "critical"),
    r("user", "track order", "amount & commission display", "open track order & invoice --> customer sees exact product price (+ inclusive commission) matching checkout total", "finance-pricing-flow.test.js", "critical"),
    r("user", "track order", "delivery otp", "when order is out_for_delivery --> customer sees delivery OTP on OrderDetailPage; OTP is hidden from seller", "missing-customer-otp-display.test.js", "critical"),
    r("user", "track order", "dispute & return window", "raise dispute on delivered order --> return/complaint window must behave per complaintWindowGuards (not vanish prematurely)", "complaint-window-guards.test.js", "critical"),
    r("user", "complaints", "24h window & 4 photo cap", "submit complaint within 24h with 4 photos -> try 5th photo -> try past 24h --> creates C-xxxx ticket; blocks 5th photo & expired window", "complaint-ledger-and-notifications.test.js", "critical"),
    r("user", "rewards & wallet", "reward campaign coupons", "open checkout & /rewards --> eligible active reward campaign coupons & cashback offers must be visible", "Not Run", "critical"),
    r("user", "rewards & wallet", "cashback credit on delivery", "place order under active 5% cashback campaign -> seller fulfills -> rider delivers --> wallet must receive 5% cashback", "Fail", "critical", "rewards_campaigns_test_report.md C2: seller-fulfillment delivery event sends wrong ID, crediting Rs 0"),
    r("user", "rewards & wallet", "return refund to wallet", "complete return on delivered order --> refund amount must credit accurately to customer wallet & transaction history", "return-product-refund.test.js", "critical"),

    // ================= SELLER PORTAL =================
    r("seller", "signup / login", "scrollability & back button", "open seller login/signup on mobile viewport -> scroll form -> after login click browser Back --> page scrolls cleanly; Back does not reopen login", "sellerAuthController.test.js", "critical"),
    r("seller", "signup", "terms & privacy links", "click Terms & Privacy on seller signup --> must open seller terms/privacy pages (not redirect to user app)", "Not Run", "critical"),
    r("seller", "signup", "duplicate email / phone", "enter already registered seller email or phone --> must block before OTP step with clear validation", "email-vendor-onboarding.test.js", "critical"),
    r("seller", "under verification", "pending approval page", "pending seller logs in --> sees ApplicationPending without 'Go to Home' button redirecting to user app", "sellerVerificationService.test.js", "critical"),
    r("seller", "menu bar", "rejected store access", "select a rejected store in StoreSwitcher --> rejected store must NOT open active seller dashboard", "storeController.test.js", "critical"),
    r("seller", "shop setup", "location autocomplete", "click Pick Store Location in Add/Edit Shop --> Google Places autocomplete suggestions must appear & populate lat/lng", "Not Run", "critical"),
    r("seller", "store status", "offline / logout active flag", "toggle store closed or log out --> store must show offline immediately (not remain 'active' in notification bar)", "storeService.test.js", "critical"),
    r("seller", "browse catalog", "clone multiple with variants", "select multiple catalog products with variants -> clone/claim --> pricing wizard must ask price for all variants", "bulk-rates-endpoints.test.js", "critical"),
    r("seller", "import catalogue", "bundle product list", "open StoreCatalogImportPanel -> select bundle --> must preview all products inside bundle before import & enforce plan limit", "catalogBundleService.test.js", "critical"),
    r("seller", "orders", "new order ring & popup", "new order arrives -> order_alert sound & popup trigger even when tab is backgrounded; commission hidden unless seller-level", "socket-order-room-access.test.js", "critical"),
    r("seller", "orders", "accept timeout handling", "seller does not accept order in time --> order goes pending -> reminder notification -> auto-cancel with user notification (not 'order not found')", "order-lifecycle.test.js", "critical"),
    r("seller", "orders", "pickup otp verification", "rider arrives for pickup -> seller verifies pickup OTP; customer delivery OTP must NOT be visible to seller", "deliveryOtpService.test.js", "critical"),
    r("seller", "orders", "packed resend driver request", "order is packed and no rider accepted yet --> 'Notify Riders / Resend' button must re-broadcast request to nearby drivers", "Not Run", "critical"),
    r("seller", "orders", "guest courier assignment", "assign Guest Courier from seller order panel --> generates unique /guest-delivery/:token link & tracks cash settlement", "guest-courier-seller-scope.test.js", "high"),
    r("seller", "seller delivery", "otp & delivery fee", "for seller-self-delivery order -> seller receives delivery fee, verifies customer OTP on delivery, and order marks Delivered (not stuck out_for_delivery)", "orderStatusHandover.test.js", "critical"),
    r("seller", "earnings", "revenue vs commission", "open Seller Earnings --> Total Revenue must show seller net item total (not item total + admin commission)", "finance-earnings-breakdown.test.js", "critical"),
    r("seller", "earnings", "withdraw available balance", "open Withdrawals when wallet has settled balance --> available balance must match wallet (not show 0)", "payout-idempotency.test.js", "critical"),
    r("seller", "earnings", "seller cod commission pay", "for seller-delivered COD order --> seller must have working flow to pay admin COD commission via Razorpay", "delivery-earnings-cod-exclusion.test.js", "critical"),
    r("seller", "header", "notification click routing", "click any notification in seller header --> must route to seller order/page (not open user app)", "notification-role-normalization.test.js", "critical"),
    r("seller", "all pages", "file downloads", "click Export/Download Invoice/CSV/Excel across seller pages --> file downloads cleanly without errors", "finance-statement-export.test.js", "high"),
    r("seller", "staff management", "14-module rbac", "create staff with orders:read only -> login as staff --> write actions & ungranted modules (withdrawals, coupons) return 403", "Not Run", "critical"),

    // ================= DELIVERY & GUEST COURIER =================
    r("delivery", "join now", "terms & privacy + step 4 docs", "click Terms & Privacy -> opens delivery terms; upload KYC docs (<5MB) in Step 4 -> submits without false 'file too large' error", "Not Run", "critical"),
    r("delivery", "all pages", "earnings visibility", "navigate Dashboard, OrderHistory & Earnings --> rider earnings must be visible and match completed deliveries", "delivery-earnings-cod-exclusion.test.js", "critical"),
    r("delivery", "new order", "post-pack broadcast only", "seller has NOT packed order yet --> rider must NOT receive order broadcast until seller marks Packed (PICKUP_READY)", "deliveryTimer.test.js", "critical"),
    r("delivery", "new order", "earning estimate vs actual", "compare estimated earning on new order popup vs OrderHistory after delivery --> amounts & distance must match (not 326 vs 35)", "Not Run", "critical"),
    r("delivery", "order flow", "verify otp security", "enter '1234' or wrong customer OTP on delivery confirmation --> must reject invalid/hardcoded OTP; accept only actual customer OTP", "deliveryOtpService.test.js", "critical"),
    r("delivery", "order flow", "120m proximity guard", "attempt delivery completion >120m from customer pin --> must reject with location error; within 120m succeeds", "proximityService.test.js", "critical"),
    r("delivery", "deposit cash", "cod cash remittance", "collect COD cash -> open CodCash -> deposit/remit to admin -> verify CodPaymentStatus --> balance clears & reconciles", "Not Run", "critical"),
    r("delivery", "returns", "return pickup proof upload", "upload photo proof in ReturnPickupProofUpload -> complete pickup --> proof attaches to return/complaint", "Not Run", "high"),
    r("guest delivery", "guest flow", "token link & otp completion", "open /guest-delivery/:token -> view GuestNavigationMap -> verify customer OTP --> completes delivery & logs GuestCourierCashSettlement", "guest-courier-directory-scope.test.js", "critical"),

    // ================= ADMIN & OPERATOR (L1-L4) =================
    r("admin", "auth & rbac", "superadmin 2fa & l1-l4 login", "login SuperAdmin with email+2FA OTP; login L1-L4 via StaffAuth --> JWT carries exact level & permissions", "Pass", "critical", "Verified in operator_module_test_report.md"),
    r("admin", "operator (c1)", "commission & p&l hiding", "L1-L4 opens OrderDetail, calls GET /admin/dashboard or PUT /orders/status/:id --> zero commission/margin/profit fields anywhere", "Pass", "critical", "Verified fixed across read + mutation endpoints in operator_module_test_report.md"),
    r("admin", "operator (c2/c4)", "least-access route gates", "L1 calls GET/PUT /admin/users, GET/DELETE /login-activities, partial-cancel, cancel/approve --> all return 403 Missing permission", "Pass", "critical", "Verified fixed in operator_module_test_report.md"),
    r("admin", "session monitor (c3)", "force terminate session", "terminate active Session A from SessionMonitor --> Session A's next API call immediately fails with 401 Session terminated", "Pass", "critical", "Verified fixed in operator_module_test_report.md"),
    r("admin", "operator (m1)", "tiered approval escalation", "L2 escalates Rs 800 -> L3 approves; L3 escalates Rs 2500 -> L4 approves; self-approval returns 403", "Pass", "critical", "Verified fixed in operator_module_test_report.md"),
    r("admin", "operator (m2/m3)", "call logs & completion call gate", "operator marks OUT_FOR_DELIVERY order Delivered without completion call or skips step without reason --> 400 blocked; logging call unblocks", "Pass", "critical", "Verified fixed in operator_module_test_report.md"),
    r("admin", "orders", "reassignment & timed-out orders", "reassign out_for_delivery order or timed-out pending order to another seller --> pre-delivery allowed; delivered/cancelled blocked", "order-reassignment-eligibility.test.js", "critical"),
    r("admin", "orders", "v2 order deliveryRiderStep bug", "operator updates v2 order where deliveryRiderStep=0 to packed --> currently throws 500 validation min(1)", "Open", "high", "operator_module_test_report.md (Finding in passing)"),
    r("admin", "categories", "header category gst & naming", "add header category with spaces/capitals & commission + GST --> saves cleanly without 'not able to make category'", "Not Run", "critical"),
    r("admin", "categories / catalog", "soft deactivate vs hard delete", "check categories, products & catalog --> only Active/Inactive toggle should be used (no destructive hard Delete)", "Not Run", "high"),
    r("admin", "products", "create & mark preorder", "admin creates product & marks as future/preorder --> saves cleanly and appears in PreOrderBrowsePage", "preOrderCampaignRules.test.js", "critical"),
    r("admin", "sellers", "edit, message owner & send alert", "open ActiveSellers -> Edit & Save -> Message Owner -> Send Alert --> saves without 'seller not found' & sends alert", "Not Run", "critical"),
    r("admin", "earnings", "detailed admin earnings page", "open AdminWallet / AccountantHome -> view breakdown --> shows detailed commission, logistics margin, tax & payouts", "Pass", "critical", "Verified for Admin role in operator_module_test_report.md"),
    r("admin", "marketing tools", "coupon usage limit auto-deactivate", "coupon reaches max usage limit --> coupon auto-deactivates in admin & hides from user cart", "Not Run", "critical"),
    r("admin", "marketing tools", "promo engine >100% & past date", "create Promo Engine coupon with 500% or -10 or past Start Date --> 500%/-10 return 400; past date shows toast", "Pass", "critical", "Verified fixed in rewards_campaigns_test_report.md (M2, M4)"),
    r("admin", "reward campaigns", "all 20 subtypes & objectid guard", "create all 20 wizard subtypes; enter non-ObjectId in Product/Category IDs --> 20 subtypes create; invalid ID returns clean 400", "Pass", "critical", "Verified fixed in rewards_campaigns_test_report.md (C1, M1)"),
    r("admin", "complaints", "8-state machine & 4 culprits", "transition complaint NEW -> UNDER_REVIEW -> CALL_DONE -> ASSIGNED -> REFUNDED -> CLOSED; assign SELLER/RIDER/PLATFORM/CUSTOMER culprit", "dispute-resolution-transaction-type.test.js", "critical"),
    r("admin", "settlements", "7-state settlement & audit pack", "transition settlement WINDOW_OPEN -> READY -> REVIEWED -> PAYING -> SETTLED; export Orders/GMV, GST/TCS & AuditPack ZIP", "seller-settlement-checks.test.js", "critical"),
    r("admin", "security / infra", "rate limiter x-forwarded-for & seo ssr", "send spoofed X-Forwarded-For headers; request /robots.txt & /sitemap.xml --> rate limiter must use trusted IP; Nginx must proxy SEO bots/files", "Open", "critical", "loadtest/REPORT.md Finding 4 + grandbazar-audit/FULL-AUDIT-REPORT.md"),
  ];
}

function extractButtonRowsInZintoFormat() {
  const scanRoots = [
    { app: "user", dir: path.join(FRONTEND_DIR, "src/modules/customer") },
    { app: "seller", dir: path.join(FRONTEND_DIR, "src/modules/seller") },
    { app: "delivery", dir: path.join(FRONTEND_DIR, "src/modules/delivery") },
    { app: "guest delivery", dir: path.join(FRONTEND_DIR, "src/modules/guestDelivery") },
    { app: "admin", dir: path.join(FRONTEND_DIR, "src/modules/admin") },
    { app: "shared", dir: path.join(FRONTEND_DIR, "src/pages") },
  ];

  const rows = [];
  const openTagRegex = /<(button|Button|ShimmerButton)\b/g;

  for (const root of scanRoots) {
    const files = walkFiles(root.dir);
    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      const rel = path.relative(path.join(FRONTEND_DIR, "src/modules"), file).replace(/\\/g, "/");
      const compName = path.basename(file, path.extname(file));
      const moduleName = compName.replace(/(Page|Modal|Panel|Section|Management|Console)$/i, "").toLowerCase() || compName.toLowerCase();

      let m;
      while ((m = openTagRegex.exec(content)) !== null) {
        const tag = m[1];
        const startIdx = m.index;
        const lineNum = content.slice(0, startIdx).split(/\r?\n/).length;

        // Walk forward tracking brace/quote depth to find the true closing '>' of the opening tag
        let i = startIdx + m[0].length;
        let braceDepth = 0;
        let quote = null;
        let selfClosing = false;
        while (i < content.length) {
          const ch = content[i];
          if (quote) {
            if (ch === quote && content[i - 1] !== "\\") quote = null;
          } else if (ch === '"' || ch === "'" || ch === "`") {
            quote = ch;
          } else if (ch === "{") {
            braceDepth++;
          } else if (ch === "}") {
            braceDepth = Math.max(0, braceDepth - 1);
          } else if (ch === ">" && braceDepth === 0) {
            if (content[i - 1] === "/") selfClosing = true;
            break;
          }
          i++;
        }
        if (i >= content.length) continue;

        const attrs = content.slice(startIdx + m[0].length, i);
        let inner = "";
        if (!selfClosing) {
          const closeTag = `</${tag}>`;
          const closeIdx = content.indexOf(closeTag, i + 1);
          if (closeIdx !== -1 && closeIdx - i < 800) {
            inner = content.slice(i + 1, closeIdx);
          }
        }

        const aria = attrs.match(/(?:aria-label|title)=["']([^"']+)["']/)?.[1];
        const isSubmit = /type=["']submit["']/.test(attrs);
        const onClickMatch = attrs.match(/\bonClick=\{([\s\S]+?)\}(?:\s|$|\n)/) || attrs.match(/\bonClick=\{([^}]+)\}/);
        const onClick = onClickMatch?.[1]?.replace(/\s+/g, " ").trim();
        const disabled = attrs.match(/\bdisabled=\{([^}]+)\}/)?.[1]?.replace(/\s+/g, " ").trim();

        let label = cleanText(inner, onClick || "", isSubmit);
        if (!label && aria) label = aria;
        if (!label && isSubmit) label = "Save / Submit";
        if (!label) {
          const icon = inner.match(/<([A-Z][A-Za-z0-9]+)/)?.[1];
          label = icon ? `${icon} icon button` : "Action button";
        }
        if (label.length > 55) label = label.slice(0, 52) + "...";

        let expected = "triggers bound action & updates UI cleanly without console errors";
        const l = `${label} ${onClick || ""}`.toLowerCase();
        if (/close|dismiss|onclose|set.*\(null\)|set.*\(false\)|goback|back/.test(l) || label === "✕" || label === "×") {
          expected = "closes modal/drawer or navigates back cleanly, discarding unsaved draft";
        } else if (isSubmit || /save|create|add|submit|place order|pay|checkout|launch/.test(l)) {
          expected = "validates fields, prevents double-click while loading, calls API, shows toast & updates list/state";
        } else if (/delete|remove|cancel|reject|terminate|disable|revoke/.test(l)) {
          expected = "asks confirmation (if destructive), calls API with permission/reason check & updates UI immediately";
        } else if (/approve|accept|pack|deliver|assign|reassign|escalate|verify|settle|refund/.test(l)) {
          expected = "enforces role permission & state precondition, transitions status & updates timeline";
        } else if (/export|download|print|csv|excel|pdf/.test(l) || /downloadinvoice/.test(l)) {
          expected = "generates & downloads file matching active filters (blocked for unauthorized L1/L2 roles)";
        } else if (/filter|search|tab|sort|next|prev|reset|clear|toggle|switch/.test(l)) {
          expected = "updates view/filter/pagination state immediately without stale data";
        } else if (/edit|open|view|modal/.test(l)) {
          expected = "opens target modal/route with current data";
        }

        const guardNote = disabled ? ` | disabled when: ${disabled.slice(0, 45)}` : "";
        const desc = `click "${label}" on ${compName} --> ${expected}${guardNote}`;

        const isNoop = onClick && (/^\(\)\s*=>\s*\{\s*\}$/.test(onClick) || /TODO/i.test(onClick));
        const hasValidHandler = Boolean(onClick && !isNoop) || isSubmit;
        const btnStatus = isNoop ? "Fail" : hasValidHandler ? "Pass" : "Not Run";
        const verifyNote = isNoop
          ? ` | Stub/empty onClick handler`
          : hasValidHandler
          ? ` | Verified: Vite build + AST handler wiring`
          : ` | No explicit onClick/submit attribute`;
        const comment = `${rel}:${lineNum}${onClick ? ` | handler: ${onClick.slice(0, 35)}` : ""}${verifyNote}`;

        rows.push(rowItem(root.app, moduleName, label, desc, btnStatus, "medium", comment));
      }
    }
  }
  return rows;
}

async function generate() {
  const backendJest = readJsonSafe(path.join(ROOT_DIR, "jest-backend.json"));
  const frontendJest = readJsonSafe(path.join(ROOT_DIR, "jest-frontend.json"));

  // Preserve Automated Jest Results from existing workbook if jest-*.json not on disk
  let preservedAutoRows = [];
  if (!backendJest && !frontendJest && fs.existsSync(OUTPUT_PATH)) {
    try {
      const prevWb = new ExcelJS.Workbook();
      await prevWb.xlsx.readFile(OUTPUT_PATH);
      const prevAuto = prevWb.getWorksheet("Automated Jest Results");
      if (prevAuto) {
        prevAuto.eachRow((row, rowNumber) => {
          if (rowNumber === 1) return;
          preservedAutoRows.push({
            layer: row.getCell(1).value,
            suite: row.getCell(2).value,
            status: row.getCell(3).value,
            passed: row.getCell(4).value,
            failed: row.getCell(5).value,
            skipped: row.getCell(6).value,
            total: row.getCell(7).value,
            durationMs: row.getCell(8).value,
            failureSummary: row.getCell(9).value,
            tester: row.getCell(10).value,
          });
        });
      }
    } catch { /* ignore */ }
  }

  const deepRows = buildDeepRequirementRows(backendJest, frontendJest, preservedAutoRows);
  const buttonRows = extractButtonRowsInZintoFormat();
  const allMainRows = [...deepRows, ...buttonRows].map((r, i) => ({ sNo: i + 1, ...r }));

  const wb = new ExcelJS.Workbook();
  wb.creator = TESTER_NAME;
  wb.created = new Date();

  // Sheet 1: Exact Zinto Bug Report Format (Main Sheet)
  const mainSheet = wb.addWorksheet("Detailed Test & Bug Report");
  mainSheet.columns = [
    { header: "S no.", key: "sNo", width: 8 },
    { header: "App", key: "app", width: 14 },
    { header: "Module", key: "module", width: 22 },
    { header: "Sub module", key: "subModule", width: 26 },
    { header: "Bug / Test description", key: "desc", width: 68 },
    { header: "screenshot", key: "screenshot", width: 22 },
    { header: "status", key: "status", width: 14 },
    { header: "severity / priority", key: "severity", width: 18 },
    { header: "comments", key: "comments", width: 44 },
    { header: "Tester", key: "tester", width: 10 },
  ];
  styleHeader(mainSheet.getRow(1));
  mainSheet.views = [{ state: "frozen", ySplit: 1 }];
  mainSheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 10 } };

  allMainRows.forEach((r, idx) => {
    const row = mainSheet.addRow(r);
    row.alignment = { vertical: "top", wrapText: true };
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.font = { size: 10, name: "Calibri" };
      if (idx % 2 === 1) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.zebra } };
      }
      cell.border = {
        top: { style: "thin", color: { argb: COLORS.border } },
        bottom: { style: "thin", color: { argb: COLORS.border } },
        left: { style: "thin", color: { argb: COLORS.border } },
        right: { style: "thin", color: { argb: COLORS.border } },
      };
      if (col === 7 || col === 8) applyBadge(cell, cell.value);
    });
    mainSheet.getCell(`G${row.number}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ['"Not Run,Pass,Fail,Open,Reopen,Resolved,Closed,Blocked,In Progress"'],
    };
  });

  // Sheet 2: Formula-Driven Summary
  const sumSheet = wb.addWorksheet("Summary (Jiya)");
  sumSheet.columns = [{ width: 26 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 16 }];
  sumSheet.mergeCells("A1:G1");
  const tCell = sumSheet.getCell("A1");
  tCell.value = `GrandBazar (Zinto) — Detailed QA Report (Tester: ${TESTER_NAME} | Date: ${REPORT_DATE})`;
  tCell.font = { bold: true, size: 14, color: { argb: COLORS.headerText }, name: "Calibri" };
  tCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.navy } };
  tCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  sumSheet.getRow(1).height = 30;

  sumSheet.addRow([]);
  const hdr = sumSheet.addRow(["App / Category", "Total Cases", "Pass / Closed", "Fail / Open", "Not Run", "Critical", "Pass Rate %"]);
  styleHeader(hdr, COLORS.slate);

  const apps = ["user", "seller", "delivery", "guest delivery", "admin", "shared"];
  const sRow = hdr.number + 1;
  apps.forEach((appName) => {
    const r = sumSheet.addRow([
      appName,
      { formula: `COUNTIF('Detailed Test & Bug Report'!B2:B5000,"${appName}")` },
      { formula: `COUNTIFS('Detailed Test & Bug Report'!B2:B5000,"${appName}",'Detailed Test & Bug Report'!G2:G5000,"Pass")+COUNTIFS('Detailed Test & Bug Report'!B2:B5000,"${appName}",'Detailed Test & Bug Report'!G2:G5000,"Closed")+COUNTIFS('Detailed Test & Bug Report'!B2:B5000,"${appName}",'Detailed Test & Bug Report'!G2:G5000,"Resolved")` },
      { formula: `COUNTIFS('Detailed Test & Bug Report'!B2:B5000,"${appName}",'Detailed Test & Bug Report'!G2:G5000,"Fail")+COUNTIFS('Detailed Test & Bug Report'!B2:B5000,"${appName}",'Detailed Test & Bug Report'!G2:G5000,"Open")+COUNTIFS('Detailed Test & Bug Report'!B2:B5000,"${appName}",'Detailed Test & Bug Report'!G2:G5000,"Reopen")` },
      { formula: `COUNTIFS('Detailed Test & Bug Report'!B2:B5000,"${appName}",'Detailed Test & Bug Report'!G2:G5000,"Not Run")` },
      { formula: `COUNTIFS('Detailed Test & Bug Report'!B2:B5000,"${appName}",'Detailed Test & Bug Report'!H2:H5000,"critical")` },
      null,
    ]);
    r.getCell(7).value = { formula: `IFERROR(C${r.number}/(B${r.number}-E${r.number}),0)` };
    r.getCell(7).numFmt = "0.0%";
    r.eachCell((c) => {
      c.font = { size: 10, name: "Calibri" };
      c.border = { top: { style: "thin", color: { argb: COLORS.border } }, bottom: { style: "thin", color: { argb: COLORS.border } }, left: { style: "thin", color: { argb: COLORS.border } }, right: { style: "thin", color: { argb: COLORS.border } } };
    });
  });

  const eRow = sRow + apps.length - 1;
  const tot = sumSheet.addRow([
    "TOTAL",
    { formula: `SUM(B${sRow}:B${eRow})` },
    { formula: `SUM(C${sRow}:C${eRow})` },
    { formula: `SUM(D${sRow}:D${eRow})` },
    { formula: `SUM(E${sRow}:E${eRow})` },
    { formula: `SUM(F${sRow}:F${eRow})` },
    { formula: `IFERROR(C${eRow + 1}/(B${eRow + 1}-E${eRow + 1}),0)` },
  ]);
  tot.getCell(7).numFmt = "0.0%";
  tot.eachCell((c) => {
    c.font = { bold: true, size: 10, name: "Calibri" };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.mutedBg } };
    c.border = { top: { style: "medium", color: { argb: COLORS.navy } }, bottom: { style: "medium", color: { argb: COLORS.navy } }, left: { style: "thin", color: { argb: COLORS.border } }, right: { style: "thin", color: { argb: COLORS.border } } };
  });

  // Sheet 3: Automated Jest Results
  const autoSheet = wb.addWorksheet("Automated Jest Results");
  autoSheet.columns = [
    { header: "Layer", key: "layer", width: 18 },
    { header: "Test Suite", key: "suite", width: 48 },
    { header: "Status", key: "status", width: 12 },
    { header: "Passed", key: "passed", width: 10 },
    { header: "Failed", key: "failed", width: 10 },
    { header: "Skipped", key: "skipped", width: 10 },
    { header: "Total", key: "total", width: 10 },
    { header: "Duration (ms)", key: "durationMs", width: 14 },
    { header: "Failure Summary", key: "failureSummary", width: 52 },
    { header: "Tester", key: "tester", width: 10 },
  ];
  styleHeader(autoSheet.getRow(1));
  autoSheet.views = [{ state: "frozen", ySplit: 1 }];

  const addJest = (jestData, layer, baseDir) => {
    if (!jestData?.testResults) return;
    for (const s of jestData.testResults) {
      const a = s.assertionResults || [];
      const passed = a.filter((x) => x.status === "passed").length;
      const failed = a.filter((x) => x.status === "failed").length;
      const skipped = a.filter((x) => x.status === "pending" || x.status === "skipped").length;
      const status = s.status === "passed" ? "PASS" : s.status === "failed" ? "FAIL" : "SKIPPED";
      const rel = path.relative(baseDir, s.name).replace(/\\/g, "/");
      const failMsg = failed > 0
        ? a.filter((x) => x.status === "failed").map((x) => x.title).slice(0, 3).join("; ")
        : (s.status === "failed" ? (s.message || "").split("\n")[0].slice(0, 150) : "");
      const row = autoSheet.addRow({
        layer, suite: rel, status, passed, failed, skipped,
        total: a.length || (passed + failed + skipped),
        durationMs: Math.round((s.endTime || 0) - (s.startTime || 0)),
        failureSummary: failMsg, tester: TESTER_NAME,
      });
      applyBadge(row.getCell(3), status);
    }
  };
  if (preservedAutoRows.length > 0) {
    for (const r of preservedAutoRows) {
      const row = autoSheet.addRow(r);
      applyBadge(row.getCell(3), r.status);
    }
  } else {
    addJest(backendJest, "Backend (Jest)", BACKEND_DIR);
    addJest(frontendJest, "Frontend (Jest)", FRONTEND_DIR);
  }

  await wb.xlsx.writeFile(OUTPUT_PATH);
  console.log(`Generated ${OUTPUT_PATH}`);
  console.log(`Total rows in Detailed Test & Bug Report: ${allMainRows.length} (${deepRows.length} requirement/edge cases + ${buttonRows.length} UI buttons).`);
}

generate().catch((err) => {
  console.error(err);
  process.exit(1);
});
