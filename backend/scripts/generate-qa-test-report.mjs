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
const OUTPUT_PATH = path.join(ROOT_DIR, "GrandBazar_QA_Test_Report_Jiya_v2.xlsx");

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

function styleHeaderRow(row, bg = COLORS.navy) {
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

function applyBadgeStyle(cell, val) {
  const v = String(val || "").toUpperCase();
  let bg = null;
  let fg = null;
  if (v === "PASS" || v === "PASSED" || v === "FIXED" || v === "VERIFIED") {
    bg = COLORS.passBg; fg = COLORS.passFg;
  } else if (v === "FAIL" || v === "FAILED" || v === "CRITICAL" || v === "OPEN" || v === "P0") {
    bg = COLORS.failBg; fg = COLORS.failFg;
  } else if (v === "BLOCKED" || v === "MAJOR" || v === "IN PROGRESS" || v === "P1") {
    bg = COLORS.warnBg; fg = COLORS.warnFg;
  } else if (v === "MEDIUM" || v === "P2" || v === "SKIPPED") {
    bg = COLORS.infoBg; fg = COLORS.infoFg;
  } else if (v === "NOT RUN" || v === "MINOR" || v === "P3") {
    bg = COLORS.mutedBg; fg = COLORS.mutedFg;
  }
  if (bg) {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
    cell.font = { bold: true, color: { argb: fg }, size: 10, name: "Calibri" };
    cell.alignment = { vertical: "middle", horizontal: "center" };
  }
}

function configureSheet(sheet, columns, rows, { statusColKey = "status", badgeKeys = ["status", "priority", "severity"] } = {}) {
  sheet.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width || 18 }));
  styleHeaderRow(sheet.getRow(1));
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  if (columns.length > 0) {
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: columns.length },
    };
  }

  rows.forEach((r, idx) => {
    const row = sheet.addRow(r);
    row.alignment = { vertical: "top", wrapText: true };
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const colKey = columns[colNumber - 1]?.key;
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
      if (badgeKeys.includes(colKey)) {
        applyBadgeStyle(cell, cell.value);
      }
    });
  });

  if (statusColKey) {
    const statusIdx = columns.findIndex((c) => c.key === statusColKey);
    if (statusIdx !== -1 && rows.length > 0) {
      const colLetter = sheet.getColumn(statusIdx + 1).letter;
      for (let r = 2; r <= rows.length + 1; r++) {
        sheet.getCell(`${colLetter}${r}`).dataValidation = {
          type: "list",
          allowBlank: true,
          formulae: ['"Pass,Fail,Blocked,In Progress,Not Run"'],
        };
      }
    }
  }
}

function readJsonSafe(filePath) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, "utf8"));
    }
  } catch {
    // ignore
  }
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

function buildComponentRouteMap() {
  const map = new Map();
  const routeFiles = [
    { prefix: "", file: path.join(FRONTEND_DIR, "src/core/routes/AppRouter.jsx") },
    { prefix: "", file: path.join(FRONTEND_DIR, "src/modules/customer/routes/index.jsx") },
    { prefix: "/seller", file: path.join(FRONTEND_DIR, "src/modules/seller/routes/index.jsx") },
    { prefix: "/delivery", file: path.join(FRONTEND_DIR, "src/modules/delivery/routes/index.jsx") },
    { prefix: "/admin", file: path.join(FRONTEND_DIR, "src/modules/admin/routes/index.jsx") },
  ];

  for (const rf of routeFiles) {
    if (!fs.existsSync(rf.file)) continue;
    const text = fs.readFileSync(rf.file, "utf8");
    // Match <Route path="..." element={<Comp .../>} />
    const jsxRouteRegex = /<Route\s+[^>]*path=["']([^"']+)["'][^>]*element=\{<([A-Z][A-Za-z0-9_]*)/g;
    let m;
    while ((m = jsxRouteRegex.exec(text)) !== null) {
      const fullRoute = `${rf.prefix}${m[1].startsWith("/") ? m[1] : "/" + m[1]}`.replace(/\/+/g, "/");
      if (!map.has(m[2])) map.set(m[2], fullRoute);
    }
    // Match object-style routes: path: 'foo', element: ... <Comp
    const objRouteRegex = /path:\s*['"]([^'"]+)['"][\s\S]{0,220}?<([A-Z][A-Za-z0-9_]*)/g;
    while ((m = objRouteRegex.exec(text)) !== null) {
      const fullRoute = `${rf.prefix}${m[1].startsWith("/") ? m[1] : "/" + m[1]}`.replace(/\/+/g, "/");
      if (!map.has(m[2])) map.set(m[2], fullRoute);
    }
  }
  return map;
}

function cleanLabel(raw) {
  return raw
    .replace(/\{[^}]*\}/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 70);
}

function inferButtonAction(label, handler, fileContent) {
  const ctx = `${label} ${handler}`.toLowerCase();
  if (/submit|save|create|add|launch|publish|confirm|place order|checkout|pay/.test(ctx)) {
    return {
      actionType: "Submit / Mutation",
      expected: "Validates inputs client-side, disables button / shows loading spinner during request, calls API, shows success toast & updates state/list",
      edge: "Double-click prevented while submitting; invalid/empty required fields blocked with inline error or toast; API 4xx/5xx handled gracefully",
    };
  }
  if (/delete|remove|terminate|cancel|reject|revoke|disable|suspend/.test(ctx)) {
    return {
      actionType: "Destructive / State-Change",
      expected: "Prompts confirmation if destructive, executes API call, updates UI/list immediately, logs audit/reason if required",
      edge: "Unauthorized role receives 403; cancelling confirmation modal leaves data unchanged; missing mandatory reason blocked",
    };
  }
  if (/approve|verify|accept|pack|deliver|handover|assign|reassign|escalate|settle|refund/.test(ctx)) {
    return {
      actionType: "Workflow / Approval",
      expected: "Enforces role/permission & workflow preconditions, transitions entity status, broadcasts socket/notification update",
      edge: "Invalid state transition or missing permission/OTP/call-log returns 400/403/409 without corrupting state",
    };
  }
  if (/export|download|print|invoice|pdf|csv|excel/.test(ctx)) {
    return {
      actionType: "Export / Download",
      expected: "Generates & downloads file (CSV/XLSX/PDF/ZIP) reflecting current filters and authorized fields only",
      edge: "Empty dataset handled cleanly; operator L1/L2 blocked from restricted bulk/commission exports",
    };
  }
  if (/call|phone|whatsapp|chat|message|notify/.test(ctx)) {
    return {
      actionType: "Communication / Log",
      expected: "Initiates call/chat/notification action, logs record with operator/user attribution, updates UI timeline",
      edge: "PII/phone masking respected outside authorized click; empty message or offline socket handled",
    };
  }
  if (/filter|search|tab|sort|page|next|prev|reset|clear|toggle|switch/.test(ctx)) {
    return {
      actionType: "Filter / Navigation / Toggle",
      expected: "Updates view state, query params, or pagination immediately without full page reload or stale data",
      edge: "Empty search/filter shows graceful EmptyState; rapid toggling debounced/deduped",
    };
  }
  if (/edit|update|open|view|detail|modal|close|back/.test(ctx)) {
    return {
      actionType: "Modal / Navigation / Edit",
      expected: "Opens target modal/drawer/route with pre-populated entity data or closes cleanly without side effects",
      edge: "Closing unsaved modal discards draft cleanly; missing entity ID shows fallback/NotFound",
    };
  }
  return {
    actionType: "UI Control",
    expected: "Triggers bound handler accurately and updates component state without console errors",
    edge: "Rapid repeated clicks do not cause duplicate API calls or uncaught exceptions",
  };
}

function extractAllFrontendButtons() {
  const routeMap = buildComponentRouteMap();
  const scanRoots = [
    { mod: "Customer App", dir: path.join(FRONTEND_DIR, "src/modules/customer") },
    { mod: "Seller Portal", dir: path.join(FRONTEND_DIR, "src/modules/seller") },
    { mod: "Delivery App", dir: path.join(FRONTEND_DIR, "src/modules/delivery") },
    { mod: "Guest Delivery", dir: path.join(FRONTEND_DIR, "src/modules/guestDelivery") },
    { mod: "Admin & Operator", dir: path.join(FRONTEND_DIR, "src/modules/admin") },
    { mod: "Shared / Auth", dir: path.join(FRONTEND_DIR, "src/pages") },
    { mod: "Shared Components", dir: path.join(FRONTEND_DIR, "src/shared/components") },
  ];

  const rows = [];
  let idx = 1;
  // Match <button ...>...</button> or <Button ...>...</Button> or <ShimmerButton ...>...</ShimmerButton>
  const btnRegex = /<(button|Button|ShimmerButton)\b([^>]*)>([\s\S]{0,400}?)<\/\1>/g;

  for (const root of scanRoots) {
    const files = walkFiles(root.dir);
    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      const relPath = path.relative(path.join(FRONTEND_DIR, "src"), file).replace(/\\/g, "/");
      const compName = path.basename(file, path.extname(file));
      const route = routeMap.get(compName) || (relPath.includes("/components/") ? "(Embedded Component)" : "(Sub-route / Modal)");

      let m;
      while ((m = btnRegex.exec(content)) !== null) {
        const attrs = m[2] || "";
        const inner = m[3] || "";
        const lineNum = content.slice(0, m.index).split(/\r?\n/).length;

        const ariaMatch = attrs.match(/(?:aria-label|title)=["']([^"']+)["']/);
        const typeMatch = attrs.match(/type=["']([^"']+)["']/);
        const onClickMatch = attrs.match(/onClick=\{([^}]+)\}/);
        const disabledMatch = attrs.match(/disabled=\{([^}]+)\}/);

        let label = cleanLabel(inner);
        if (!label && ariaMatch) label = ariaMatch[1];
        if (!label && typeMatch?.[1] === "submit") label = "Form Submit Button";
        if (!label) {
          const iconMatch = inner.match(/<([A-Z][A-Za-z0-9]+)/);
          label = iconMatch ? `[Icon: ${iconMatch[1]}]` : "[Icon / Action Button]";
        }

        const handler = onClickMatch
          ? onClickMatch[1].replace(/\s+/g, " ").trim().slice(0, 60)
          : (typeMatch?.[1] === "submit" ? "form onSubmit" : "inline / prop handler");

        const inferred = inferButtonAction(label, handler, content);

        rows.push({
          tcId: `BTN-${String(idx++).padStart(4, "0")}`,
          module: root.mod,
          component: `${compName} (${relPath}:${lineNum})`,
          route,
          buttonLabel: label,
          handler,
          actionType: inferred.actionType,
          disabledGuard: disabledMatch ? disabledMatch[1].replace(/\s+/g, " ").trim().slice(0, 50) : "None declared",
          expected: inferred.expected,
          edgeCase: inferred.edge,
          actual: "",
          status: "Not Run",
          tester: TESTER_NAME,
        });
      }
    }
  }
  return rows;
}

function extractBackendRoutes() {
  const routeFiles = [];
  const routesDir = path.join(BACKEND_DIR, "app", "routes");
  if (fs.existsSync(routesDir)) {
    for (const f of fs.readdirSync(routesDir)) {
      if (f.endsWith(".js") && f !== "index.js") {
        routeFiles.push({ file: `app/routes/${f}`, fullPath: path.join(routesDir, f) });
      }
    }
  }
  const modulesDir = path.join(BACKEND_DIR, "app", "modules");
  if (fs.existsSync(modulesDir)) {
    for (const mod of fs.readdirSync(modulesDir)) {
      const modPath = path.join(modulesDir, mod);
      if (fs.statSync(modPath).isDirectory()) {
        for (const f of fs.readdirSync(modPath)) {
          if (f.endsWith("routes.js")) {
            routeFiles.push({ file: `app/modules/${mod}/${f}`, fullPath: path.join(modPath, f) });
          }
        }
      }
    }
  }

  const endpoints = [];
  const methodRegex = /\b([a-zA-Z0-9_]+)\.(get|post|put|patch|delete)\(\s*(['"`])([^'"`]+)\3/g;

  for (const rf of routeFiles) {
    const content = fs.readFileSync(rf.fullPath, "utf8");
    const lines = content.split(/\r?\n/);
    let match;
    while ((match = methodRegex.exec(content)) !== null) {
      const varName = match[1];
      if (["axios", "app", "console", "logger", "redis", "mongoose"].includes(varName)) continue;
      const method = match[2].toUpperCase();
      const routePath = match[4];
      const lineNum = content.slice(0, match.index).split(/\r?\n/).length;
      const snippet = lines.slice(Math.max(0, lineNum - 1), Math.min(lines.length, lineNum + 5)).join(" ");
      const middlewares = [];
      if (/verifyToken|authMiddleware/i.test(snippet)) middlewares.push("verifyToken");
      if (/optionalVerifyToken/i.test(snippet)) middlewares.push("optionalVerifyToken");
      if (/allowRoles\([^)]+\)/.test(snippet)) middlewares.push(snippet.match(/allowRoles\([^)]+\)/)[0]);
      if (/checkAdminPermission\([^)]+\)/.test(snippet)) middlewares.push(snippet.match(/checkAdminPermission\([^)]+\)/)[0]);
      if (/checkAnyAdminPermission\([^)]+\)/.test(snippet)) middlewares.push("checkAnyAdminPermission(...)");
      if (/allowSuperAdminOnly/.test(snippet)) middlewares.push("allowSuperAdminOnly");
      if (/RateLimit|rateLimiter/i.test(snippet)) middlewares.push("rateLimited");

      endpoints.push({
        file: rf.file,
        method,
        path: routePath,
        line: lineNum,
        auth: middlewares.length ? middlewares.join(", ") : "Public / Unspecified",
      });
    }
  }
  return { routeFiles, endpoints };
}

function listFiles(dir, ext = ".js") {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(ext)).sort();
}

function tc(id, module, feature, priority, type, preconditions, steps, testData, expected, status = "Not Run", actual = "", defectId = "") {
  return { tcId: id, module, feature, priority, type, preconditions, steps, testData, expected, actual, status, tester: TESTER_NAME, date: REPORT_DATE, defectId };
}

const TEST_CASE_COLUMNS = [
  { header: "TC ID", key: "tcId", width: 14 },
  { header: "Module", key: "module", width: 22 },
  { header: "Sub-Module / Feature", key: "feature", width: 32 },
  { header: "Priority", key: "priority", width: 10 },
  { header: "Test Type", key: "type", width: 14 },
  { header: "Preconditions", key: "preconditions", width: 28 },
  { header: "Test Steps", key: "steps", width: 44 },
  { header: "Test Data", key: "testData", width: 26 },
  { header: "Expected Result", key: "expected", width: 40 },
  { header: "Actual Result", key: "actual", width: 32 },
  { header: "Status", key: "status", width: 14 },
  { header: "Tester", key: "tester", width: 12 },
  { header: "Execution Date", key: "date", width: 14 },
  { header: "Evidence / Defect ID", key: "defectId", width: 18 },
];

function buildCustomerDeepCases() {
  return [
    tc("CUST-001", "Auth & Session", "Phone OTP Login, Token Storage & Refresh", "P0", "Functional",
      "Unauthenticated on /login", "1. Enter 10-digit phone -> Request OTP\n2. Enter valid OTP -> Verify\n3. Reload browser & check authStorage",
      "Phone: 6268423925, Valid OTP", "JWT stored, user redirected to Home, session persists across reload"),
    tc("CUST-002", "Auth & Session", "OTP Brute-Force & Expiry Lockout", "P0", "Security",
      "OTP generated", "1. Submit wrong OTP 5 consecutive times\n2. Request new OTP past rate limit",
      "OTP: 000000", "400/401 on wrong OTP; rate limiter blocks excessive requests with 429"),
    tc("CUST-003", "Location & Discovery", "GPS Pin, Pincode & City Serviceability", "P0", "Functional",
      "LocationContext active", "1. Select serviceable pincode on /discover/pincode\n2. Switch to unserviceable pincode\n3. Open /discover/city",
      "Serviceable vs non-serviceable pincode", "Stores filter by radius & city; unserviceable area shows clear unavailable message"),
    tc("CUST-004", "Storefront & Search", "Home Sections, Trending Search & Category Drilldown", "P0", "Functional",
      "Active storefrontLayout & experienceSections", "1. Load Home\n2. Tap Category tile -> CategoryProductsPage\n3. Search SKU/brand in SearchPage",
      "Query: 'milk', Category ID", "Experience sections render in configured order; search results & trending snapshots load"),
    tc("CUST-005", "Product & Variants", "Variant Switch, Addon Mapping & Effective Unit Price", "P1", "Functional",
      "Product with variants + productAddonMapping", "1. Open ProductDetailPage\n2. Switch variant (500g -> 1kg)\n3. Select addons\n4. Click Add to Cart",
      "Variant + 2 Addons", "Displayed price, discount %, and cart line-item total match effectiveUnitPrice"),
    tc("CUST-006", "Cart & Coupons", "Cart Quantity, Debounced Sync & Coupon Validation", "P0", "Functional",
      "Items in cart", "1. Increment/decrement qty rapidly (verify debounce)\n2. Apply valid coupon\n3. Apply expired (SALE201) & fake coupon",
      "Qty 1->3, SALE201, INVALID", "Debounced cart sync avoids race conditions; SALE201 returns 400, fake returns 404",
      "Pass", "Verified in rewards_campaigns_test_report.md (#5)"),
    tc("CUST-007", "Checkout", "Multi-Seller Split CheckoutGroup & Delivery Fee Split", "P0", "E2E",
      "Cart has items from 2 sellers", "1. Open CheckoutPage\n2. Verify per-seller subtotal & splitDeliveryFee\n3. Place COD/Online order",
      "2 stores in 1 cart", "Creates 1 CheckoutGroup + 2 seller Orders with accurate split delivery fees"),
    tc("CUST-008", "Checkout", "Stock Concurrency & Closed-Store Order Guard", "P0", "Edge",
      "Product stock=1 or store closed", "1. Fire 2 concurrent checkout requests for last unit\n2. Attempt checkout for closed store",
      "Qty=1 concurrent / closed store", "Atomic stock decrement allows only 1 order; closed store rejected per operating hours"),
    tc("CUST-009", "Pre-Order", "Pre-Order Browse, Mixed Cart Block & Release Window", "P1", "Functional",
      "Active preOrderCampaign", "1. Open /pre-orders & PreOrderDetailPage\n2. Try mixing pre-order + instant item in cart\n3. Place pre-order",
      "Pre-order + instant item", "Mixed cart blocked per preorderMixedCart rules; pre-order enters PREORDER_HOLD"),
    tc("CUST-010", "Payments", "Razorpay Order Creation, Signature Verify & Webhook", "P0", "E2E",
      "Online payment selected", "1. Click Pay -> Razorpay Checkout.js\n2. Complete test payment\n3. Verify /payment-status/:id & webhook idempotency",
      "Razorpay test card/UPI", "Signature verified, PaymentWebhookEvent deduped, order transitions to confirmed"),
    tc("CUST-011", "Payments", "Anonymous Phone-Order Pay-by-Link (/pay/:token)", "P1", "E2E",
      "Admin/Seller phone order created", "1. Open /pay/:token in incognito\n2. Complete Razorpay payment",
      "Valid payLinkToken", "Resolves order without customer login and marks payment PAID"),
    tc("CUST-012", "Order Lifecycle", "Customer Cancel Request, Reschedule & Extra Payment", "P0", "Functional",
      "Order in SELLER_PENDING / AWAITING_EXTRA_PAYMENT", "1. Request cancellation\n2. Test extra payment approval/rejection on adjusted order",
      "Cancel reason", "Pending cancel triggers approval workflow; extra payment link resolves AWAITING_EXTRA_PAYMENT"),
    tc("CUST-013", "Tracking & Chat", "Live Socket Tracking, Delivery OTP & Order Chat", "P0", "E2E",
      "Order OUT_FOR_DELIVERY", "1. Open OrderDetailPage -> verify DeliveryOtpDisplay\n2. Open PublicTrackingPage\n3. Send message in OrderDeliveryChatModal",
      "Active order ID", "OTP displayed only to owner; rider GPS & chat messages stream in real time"),
    tc("CUST-014", "Complaints & Returns", "24h Complaint Window, 4-Photo Cap & Reason Validation", "P0", "Functional",
      "Order DELIVERED within 24h vs >24h", "1. Submit complaint within 24h with 4 photos & reason\n2. Try uploading 5th photo\n3. Try submitting past window",
      "4 vs 5 photos; >24h order", "Ticket C-xxxx created & settlement held; 5th photo & expired window rejected"),
    tc("CUST-015", "Rewards & Wallet", "Rewards Center, Referral Credit & Cashback Delivery Trigger", "P0", "E2E",
      "Active 5% cashback campaign", "1. Open /rewards & /wallet\n2. Place order -> seller fulfills -> rider delivers\n3. Check wallet credit",
      "5% cashback campaign", "Expected 5% credited to customer wallet on delivery",
      "Fail", "rewards_campaigns_test_report.md C2: seller-fulfillment delivery event sends wrong ID, crediting Rs 0", "BUG-REW-002"),
    tc("CUST-016", "Profile & Engagement", "Addresses, Wishlist, Favorite Stores, Reviews, Support Tickets", "P2", "Functional",
      "Customer logged in", "1. CRUD AddressesPage\n2. Toggle Wishlist & FavoriteStores\n3. Submit Review & Support Ticket",
      "Valid address, 5-star review", "All actions persist to DB and render on reload"),
  ];
}

function buildSellerDeepCases() {
  return [
    tc("SELL-001", "Onboarding", "Seller Signup, KYC Upload & Pending Approval Gate", "P0", "Functional",
      "New seller account", "1. Register via /seller/auth\n2. Verify /seller/pending-approval blocks dashboard\n3. Approve via Admin",
      "Valid GST/PAN/FSSAI", "Blocked until admin approves; post-approval routes to ChooseBusinessModel"),
    tc("SELL-002", "Business Model", "Commission vs Subscription Plan & Expiry", "P0", "Functional",
      "Approved seller", "1. Choose Subscription model\n2. Pay plan via Razorpay\n3. Verify SellerSubscriptionPaymentStatus",
      "Monthly subscription plan", "Subscription activated; subscriptionExpiryJob handles expiry transitions"),
    tc("SELL-003", "Store & Scheduling", "ShopStatusToggle, Operating Hours & Storefront", "P0", "Functional",
      "Seller logged in", "1. Toggle shop offline via ShopStatusToggle\n2. Set weekly slots in SchedulingSettingsPage\n3. Configure Storefront",
      "Offline toggle + schedule", "Offline/outside-hours store rejects customer checkout immediately"),
    tc("SELL-004", "Catalog & Pricing", "BrowseCatalog, CatalogPricingWizard & Commission Price", "P0", "Functional",
      "Master catalog items exist", "1. Select catalog product\n2. Set MRP, salePrice & stock in CatalogPricingWizard\n3. Claim product",
      "MRP=100, Sale=80, Stock=10", "Product created with commission-inclusive customerPrice"),
    tc("SELL-005", "Catalog & Bundles", "StoreCatalogImportPanel, AddProduct & StockManagement", "P1", "Functional",
      "Bundle available", "1. Import bundle\n2. Add custom product with variants\n3. Adjust stock in StockManagement",
      "Bundle + stock delta", "Bundle import respects plan limits; StockHistory records every delta"),
    tc("SELL-006", "Orders & Fulfillment", "Order Alert Sound, Accept, Pack & Handover", "P0", "E2E",
      "New order in SELLER_PENDING", "1. Verify order_alert.mp3 & popup\n2. Click Accept -> Pack -> Ready for Pickup",
      "Instant order", "Transitions SELLER_PENDING -> SELLER_ACCEPTED -> PICKUP_READY; emits socket update"),
    tc("SELL-007", "Phone Orders", "Seller CreatePhoneOrder & Payment Link", "P1", "Functional",
      "Seller logged in", "1. Open /seller/create-phone-order\n2. Enter customer phone, items, address\n3. Generate pay link",
      "Phone + 2 items", "Creates order & payLinkToken; link opens PhoneOrderPayPage"),
    tc("SELL-008", "Logistics", "NotifyRidersModal vs GuestCourierAssignmentPanel", "P0", "E2E",
      "Packed order", "1. Trigger NotifyRidersModal broadcast\n2. Or assign Guest Courier phone",
      "Guest courier phone", "Riders receive push/socket alert; guest courier gets /guest-delivery link"),
    tc("SELL-009", "Returns & Complaints", "Seller Returns Approval & Complaint Response", "P1", "Functional",
      "Complaint in ASSIGNED state", "1. Open /seller/complaints & /seller/returns\n2. Approve or Reject with evidence",
      "Complaint C-xxxx", "Moves complaint to SELLER_APPROVED / SELLER_REJECTED and appends complaint_event"),
    tc("SELL-010", "Finance & Settlements", "Earnings, SellerSettlementsView, Bulk & COD Commission", "P0", "Functional",
      "Delivered COD & Prepaid orders", "1. Verify SellerEarningsContext totals\n2. View BulkSettlements\n3. Pay COD commission via Razorpay",
      "COD + Prepaid orders", "Net payout matches order breakdown; COD commission payment reconciles ledger"),
    tc("SELL-011", "Marketing", "SellerCoupons & SellerRewardCampaigns Scope", "P1", "Functional",
      "Seller logged in", "1. Create seller coupon & reward campaign\n2. Attempt applying coupon to a DIFFERENT seller's cart",
      "Seller-scoped coupon", "Applies only to creator seller's store; rejected on other stores"),
    tc("SELL-012", "Staff RBAC", "14-Module Seller Staff Permissions (read vs write)", "P0", "Security",
      "Seller owner logged in", "1. Invite staff with orders:read only\n2. Login as staff\n3. Attempt order accept or withdrawal",
      "orders:read staff", "Write endpoints & ungranted modules (withdrawals, coupons, etc.) return 403"),
  ];
}

function buildDeliveryDeepCases() {
  return [
    tc("DEL-001", "Delivery Auth", "Splash, OTP Login & Pending Rider Block", "P0", "Functional",
      "Approved & pending rider", "1. Login with pending rider\n2. Login with approved rider",
      "Rider phone + OTP", "Pending rider blocked from dashboard/broadcasts; approved rider enters Dashboard"),
    tc("DEL-002", "Broadcast & Lock", "Delivery Broadcast Alert & Atomic Order Claim", "P0", "E2E",
      "Order in DELIVERY_SEARCH", "1. Receive broadcast on 2 rider devices\n2. Both tap Accept simultaneously",
      "2 riders, 1 order", "Atomic lock assigns order to first rider; second gets already-claimed error"),
    tc("DEL-003", "Handover OTP", "Pickup Confirmation, Start Delivery & Customer OTP", "P0", "E2E",
      "Assigned order", "1. Confirm pickup\n2. Slide Start Delivery\n3. Enter wrong customer OTP then valid OTP",
      "Wrong OTP vs Valid OTP", "Wrong OTP rejected; valid OTP transitions to DELIVERED & triggers settlement"),
    tc("DEL-004", "Proximity Geo", "120m Delivery Proximity Boundary Check", "P0", "Security",
      "Order OUT_FOR_DELIVERY", "1. Attempt delivery >120m away from customer pin\n2. Retry within 120m",
      "150m vs 50m distance", "Out-of-range blocked with location error; in-range succeeds",
      "Fail", "proximityService.test.js failing: checkProximity returns inRange: true for >120m & >150m", "BUG-DEL-001"),
    tc("DEL-005", "Live Tracking", "Navigation Map & Real-Time GPS Emission", "P1", "Functional",
      "Order OUT_FOR_DELIVERY", "1. Open Navigation & DeliveryTrackingMap\n2. Move simulated GPS coordinates",
      "Route polyline + pings", "TrackingClient emits coordinates; customer & FleetRadar update live"),
    tc("DEL-006", "Return Pickup", "ReturnPickupProofUpload & Handover", "P1", "Functional",
      "Return pickup assigned", "1. Upload photo in ReturnPickupProofUpload\n2. Confirm return pickup",
      "Image file <5MB", "Proof uploaded and attached to return/complaint record"),
    tc("DEL-007", "COD & Payouts", "COD Cash Collection, Remittance & Earnings Exclusion", "P0", "Functional",
      "COD order delivered", "1. Check CodCash & EarningsPage\n2. Remit COD cash via CodPaymentStatus",
      "COD Rs 500 order", "COD cash excluded from net rider earnings; remittance updates DeliveryCodRemittance"),
    tc("DEL-008", "Guest Courier", "GuestDeliveryPage Token Auth, Map & Cash Settlement", "P0", "E2E",
      "Guest courier link issued", "1. Open /guest-delivery/:token\n2. View GuestNavigationMap\n3. Complete delivery & OTP",
      "Valid guest token", "Completes delivery without rider app login; GuestCourierCashSettlement created"),
  ];
}

function buildAdminOperatorDeepCases() {
  return [
    tc("ADM-001", "Admin & Staff Auth", "SuperAdmin 2FA & L1-L4 Operator Login", "P0", "Security",
      "Admin + L1-L4 accounts", "1. Login SuperAdmin with 2FA email OTP\n2. Login L1-L4 at StaffAuth",
      "admin@admin.com + qa.l1-l4", "Role & permissions array loaded into AuthContext"),
    tc("ADM-002", "Operator BRD (C1)", "Commission & P&L Stripped Across Read + Mutation APIs & UI", "P0", "Security",
      "Logged in as L1-L4", "1. Open OrderDetail\n2. Inspect GET /orders/details/:id, GET /admin/dashboard, PUT /orders/status/:id",
      "Delivered order", "Zero commission/margin/profit fields in API or UI for L1-L4; Admin sees full breakdown",
      "Pass", "Verified fixed in operator_module_test_report.md (C1 + 3rd leak path)"),
    tc("ADM-003", "Operator BRD (C2/C4)", "Least-Access Route Gates (Users, LoginActivity, Partial-Cancel)", "P0", "Security",
      "Logged in as L1", "1. Call GET/PUT /admin/users\n2. Call GET/DELETE /admin/login-activities\n3. Call partial-cancel & cancel/approve",
      "L1 JWT", "All restricted routes return 403 Missing permission",
      "Pass", "Verified fixed in operator_module_test_report.md (C2, C4)"),
    tc("ADM-004", "Operator BRD (C3)", "Instant Session Termination & JWT Revocation", "P0", "Security",
      "2 active sessions A & B", "1. Terminate Session A in SessionMonitor\n2. Replay Session A JWT",
      "Active JWT", "Session A immediately returns 401 Session terminated",
      "Pass", "Verified fixed in operator_module_test_report.md (C3)"),
    tc("ADM-005", "Operator BRD (M1)", "Tiered Approval Chain (L2<=500 -> L3<=2000 -> L4<=15000 -> Admin)", "P0", "Functional",
      "Approval limits active", "1. L2 escalates Rs 800 -> L3 approves\n2. L3 escalates Rs 2500 -> L4 approves\n3. Test self-approval",
      "Rs 800, Rs 2500, Self", "Routes up chain; out-of-limit & self-approval return 403",
      "Pass", "Verified fixed in operator_module_test_report.md (M1)"),
    tc("ADM-006", "Operator BRD (M2/M3)", "Operator Call Log & Delivery Completion Call Gate", "P0", "Functional",
      "Order OUT_FOR_DELIVERY", "1. Mark Delivered without completion call\n2. Skip step without reason\n3. Log completion call & retry",
      "OUT_FOR_DELIVERY order", "400 until completion call & skip reason logged; Admin views all call logs",
      "Pass", "Verified fixed in operator_module_test_report.md (M2, M3)"),
    tc("ADM-007", "Operations Console", "Order Reassignment Eligibility & Legacy Workflow", "P0", "Functional",
      "Orders in various statuses", "1. Reassign out_for_delivery order\n2. Block delivered/cancelled reassignment",
      "Legacy + v2 orders", "Pre-delivery allowed; terminal states blocked",
      "Fail", "order-reassignment-eligibility.test.js failing for legacy out_for_delivery", "BUG-ORD-001"),
    tc("ADM-008", "Complaint Console", "8-State Complaint Machine, 4 Culprits & Settlement Hold", "P0", "E2E",
      "Open complaint C-xxxx", "1. Transition NEW -> UNDER_REVIEW -> CALL_DONE -> ASSIGNED -> REFUNDED -> CLOSED\n2. Assign culprit (SELLER/RIDER/PLATFORM/CUSTOMER)",
      "Complaint C-xxxx", "Validates transitions, writes ledger entries, releases/deducts settlement on close"),
    tc("ADM-009", "Settlement Console", "7-State Seller Settlement (WINDOW_OPEN -> SETTLED) & RazorpayX", "P0", "E2E",
      "Delivered order past 24h window", "1. Verify 4 checks pass (READY)\n2. Mark REVIEWED -> PAYING -> SETTLED (manual txn or RazorpayX)",
      "Order settlement", "Idempotent payout; generates invoice & locks amounts"),
    tc("ADM-010", "Rewards (20 Subtypes)", "Reward Campaign Wizard (14 Cashback, 4 Coupon, 2 Referral)", "P0", "Functional",
      "Admin on /admin/reward-campaigns", "1. Create all 20 offer subtypes\n2. Test bad ObjectId in Product/Category IDs\n3. Test status draft->active->paused",
      "20 subtypes + bad ObjectId", "All 20 create cleanly; bad ObjectId returns clean 400; hideBudget/hideMaxCap respected",
      "Pass", "Verified fixed in rewards_campaigns_test_report.md (C1, M1)"),
    tc("ADM-011", "Promo Engine Coupons", "Standalone Coupon Upper Bound (<=100%) & Date Validation", "P0", "Functional",
      "Admin on /admin/coupons", "1. Submit 500% discount\n2. Submit -10\n3. Submit past Start Date\n4. Create valid 20% coupon",
      "500%, -10, past date, 20%", "500% & -10 return 400; past date shows toast; 20% creates 201",
      "Pass", "Verified fixed in rewards_campaigns_test_report.md (M2, M4)"),
    tc("ADM-012", "Accountant & Exports", "Orders/GMV, GST/TCS, Expenses, Bulk Settlements & Audit Pack", "P0", "Functional",
      "Accountant / SuperAdmin", "1. Export Orders/GMV Excel\n2. Export GST/TCS\n3. Download AuditPack ZIP",
      "Date range", "ExcelJS/Archiver downloads valid non-empty files with reconciled figures"),
    tc("ADM-013", "System & SEO Infra", "SystemHealth, FleetRadar, ReviewModeration & SEO Sitemap", "P1", "Functional",
      "Admin logged in", "1. Check /admin/system-health (DB/Redis)\n2. Check /admin/fleet-radar\n3. Trigger sitemap rebuild",
      "Live metrics", "Health telemetry & radar load; SEO sitemap rebuild updates timestamp"),
  ];
}

function buildBugsData(backendJest) {
  const bugs = [
    {
      bugId: "BUG-DEL-001", module: "Delivery / Proximity", severity: "Critical",
      title: "checkProximity returns inRange: true when distance exceeds 120m",
      steps: "1. Run backend/__tests__/proximityService.test.js\n2. Call checkProximity with coordinates >120m and >150m apart",
      expected: "result.inRange === false for distances >120m",
      actual: "result.inRange === true (4 assertions failed in Jest)",
      ref: "backend/__tests__/proximityService.test.js", reportedBy: TESTER_NAME, status: "Open", verifiedBy: "",
    },
    {
      bugId: "BUG-ORD-001", module: "Orders / Reassignment", severity: "Major",
      title: "canReassignOrderBeforeDelivery returns false for legacy out_for_delivery status",
      steps: "1. Run backend/__tests__/order-reassignment-eligibility.test.js\n2. Pass { status: 'out_for_delivery' } without workflowStatus",
      expected: "canReassignOrderBeforeDelivery returns true",
      actual: "Returns false",
      ref: "backend/__tests__/order-reassignment-eligibility.test.js:35", reportedBy: TESTER_NAME, status: "Open", verifiedBy: "",
    },
    {
      bugId: "BUG-ORD-002", module: "Orders / Schema", severity: "Major",
      title: "Legacy/v2 order update fails with deliveryRiderStep (0) < min (1)",
      steps: "1. Take v2-workflow order where deliveryRiderStep defaults to 0\n2. Operator updates status via PUT /orders/status/:orderId",
      expected: "Status updates cleanly to packed",
      actual: "500 Order validation failed: deliveryRiderStep (0) is less than minimum allowed value (1)",
      ref: "operator_module_test_report.md (Finding in passing)", reportedBy: TESTER_NAME, status: "Open", verifiedBy: "",
    },
    {
      bugId: "BUG-REW-002", module: "Rewards / Cashback", severity: "Critical",
      title: "Cashback crediting awards Rs 0 for normal seller-fulfillment deliveries (wrong-ID bug)",
      steps: "1. Create active 5% Instant Cashback campaign\n2. Place real customer order -> seller fulfills -> rider delivers",
      expected: "5% cashback credited to customer wallet",
      actual: "Rs 0 credited due to wrong ID passed in delivery event",
      ref: "rewards_campaigns_test_report.md (C2)", reportedBy: TESTER_NAME, status: "Open", verifiedBy: "",
    },
    {
      bugId: "BUG-AUTH-001", module: "Auth / LoginActivity", severity: "Major",
      title: "LoginActivity unit tests failing (recordLogin session deactivation)",
      steps: "1. Run backend/__tests__/loginActivity.test.js",
      expected: "Previous active sessions deactivated before creating new session",
      actual: "updateMany mock called 0 times",
      ref: "backend/__tests__/loginActivity.test.js:40", reportedBy: TESTER_NAME, status: "Open", verifiedBy: "",
    },
    {
      bugId: "BUG-CAT-001", module: "Catalog / Bulk Rates", severity: "Major",
      title: "bulk-rates-endpoints.test.js timing out / failing on claimCatalogProduct",
      steps: "1. Run backend/__tests__/bulk-rates-endpoints.test.js",
      expected: "Catalog claim & variant pricing tests pass within 5000ms",
      actual: "Multiple tests exceed 5000ms timeout; mockProductCreate called 0 times",
      ref: "backend/__tests__/bulk-rates-endpoints.test.js", reportedBy: TESTER_NAME, status: "Open", verifiedBy: "",
    },
    {
      bugId: "BUG-PERF-001", module: "Performance / Load", severity: "Critical",
      title: "Congestion collapse past ~50-100 journeys/s; recommended-stores returns 2.4MB unpaginated",
      steps: "1. Run k6 loadtest/step-knee.sh against API\n2. Ramp above 100 journeys/s",
      expected: "Graceful backpressure (503 Retry-After) & fast recovery",
      actual: "In-flight requests climb to 25,400; DB pool (30) saturates; requires container restart",
      ref: "loadtest/REPORT.md", reportedBy: TESTER_NAME, status: "Open", verifiedBy: "",
    },
    {
      bugId: "BUG-SEC-001", module: "Security / Rate Limiter", severity: "Critical",
      title: "Rate limiter trusts client-supplied X-Forwarded-For first hop (bypassable)",
      steps: "1. Send requests with rotating X-Forwarded-For header",
      expected: "Rate limit enforced against trusted proxy client IP",
      actual: "Each spoofed IP receives a fresh 240/min bucket",
      ref: "backend/app/middleware/rateLimiter.js:23-29; loadtest/REPORT.md", reportedBy: TESTER_NAME, status: "Open", verifiedBy: "",
    },
    {
      bugId: "BUG-SEO-001", module: "SEO / Infrastructure", severity: "Critical",
      title: "Nginx serves SPA index.html for /robots.txt, /sitemap.xml, /llms.txt & Googlebot",
      steps: "1. Request /robots.txt or /sitemap.xml on zinto.in\n2. Inspect dynamicRendererService.js",
      expected: "Proxied to backend SEO endpoints; valid JSON-LD without &quot; escaping",
      actual: "Returns 200 text/html SPA shell; dynamicRendererService has redirect loop & escaped JSON-LD",
      ref: "grandbazar-audit/FULL-AUDIT-REPORT.md", reportedBy: TESTER_NAME, status: "Open", verifiedBy: "",
    },
  ];

  if (backendJest?.testResults) {
    const coveredPaths = new Set(bugs.map((b) => b.ref.split(":")[0].replace("backend/", "")));
    let autoIdx = 1;
    for (const suite of backendJest.testResults) {
      if (suite.status === "failed") {
        const rel = path.relative(BACKEND_DIR, suite.name).replace(/\\/g, "/");
        if (!coveredPaths.has(rel)) {
          const failedTests = (suite.assertionResults || []).filter((a) => a.status === "failed");
          bugs.push({
            bugId: `BUG-JEST-${String(autoIdx++).padStart(3, "0")}`,
            module: "Backend Automated Suite",
            severity: "Major",
            title: `Jest suite failed: ${rel} (${failedTests.length} failing assertion(s))`,
            steps: `Run: cd backend && npx jest ${rel}`,
            expected: "All assertions pass",
            actual: failedTests.map((t) => t.fullName).slice(0, 3).join(" | ") || (suite.message || "").slice(0, 180) || "Suite failed",
            ref: `backend/${rel}`,
            reportedBy: TESTER_NAME,
            status: "Open",
            verifiedBy: "",
          });
        }
      }
    }
  }
  return bugs;
}

async function generateReport() {
  const backendJest = readJsonSafe(path.join(ROOT_DIR, "jest-backend.json"));
  const frontendJest = readJsonSafe(path.join(ROOT_DIR, "jest-frontend.json"));
  const { routeFiles, endpoints } = extractBackendRoutes();
  const jobFiles = listFiles(path.join(BACKEND_DIR, "app", "jobs"), ".js");
  const modelFiles = listFiles(path.join(BACKEND_DIR, "app", "models"), ".js");
  const buttonRows = extractAllFrontendButtons();

  const wb = new ExcelJS.Workbook();
  wb.creator = TESTER_NAME;
  wb.created = new Date();

  const SHEET_NAMES = {
    summary: "Executive Summary",
    auto: "Automated Test Results",
    buttons: "Button & UI Controls Matrix",
    customer: "Customer App (Deep E2E)",
    seller: "Seller Portal (Deep E2E)",
    delivery: "Delivery & Guest (Deep E2E)",
    admin: "Admin & Operator (Deep E2E)",
    apiJobs: "API, Jobs & Real-Time",
    bugs: "Defect Log (Bugs)",
    trace: "Traceability Matrix",
  };

  const summarySheet = wb.addWorksheet(SHEET_NAMES.summary);
  const autoSheet = wb.addWorksheet(SHEET_NAMES.auto);
  const buttonsSheet = wb.addWorksheet(SHEET_NAMES.buttons);
  const customerSheet = wb.addWorksheet(SHEET_NAMES.customer);
  const sellerSheet = wb.addWorksheet(SHEET_NAMES.seller);
  const deliverySheet = wb.addWorksheet(SHEET_NAMES.delivery);
  const adminSheet = wb.addWorksheet(SHEET_NAMES.admin);
  const apiJobsSheet = wb.addWorksheet(SHEET_NAMES.apiJobs);
  const bugsSheet = wb.addWorksheet(SHEET_NAMES.bugs);
  const traceSheet = wb.addWorksheet(SHEET_NAMES.trace);

  // 1. Automated Test Results
  const autoRows = [];
  const collectJest = (jestData, layer, baseDir) => {
    if (!jestData?.testResults) return;
    for (const s of jestData.testResults) {
      const assertions = s.assertionResults || [];
      const passed = assertions.filter((a) => a.status === "passed").length;
      const failed = assertions.filter((a) => a.status === "failed").length;
      const skipped = assertions.filter((a) => a.status === "pending" || a.status === "skipped").length;
      const status = s.status === "passed" ? "PASS" : s.status === "failed" ? "FAIL" : "SKIPPED";
      const rel = path.relative(baseDir, s.name).replace(/\\/g, "/");
      const failMsg = failed > 0
        ? assertions.filter((a) => a.status === "failed").map((a) => a.title).slice(0, 3).join("; ")
        : (s.status === "failed" ? (s.message || "").split("\n")[0].slice(0, 150) : "");
      autoRows.push({
        layer, suite: rel, status, passed, failed, skipped,
        total: assertions.length || (passed + failed + skipped),
        durationMs: Math.round((s.endTime || 0) - (s.startTime || 0)),
        failureSummary: failMsg, tester: TESTER_NAME,
      });
    }
  };
  collectJest(backendJest, "Backend (Jest)", BACKEND_DIR);
  collectJest(frontendJest, "Frontend (Jest)", FRONTEND_DIR);

  configureSheet(autoSheet, [
    { header: "Layer", key: "layer", width: 18 },
    { header: "Test Suite Path", key: "suite", width: 48 },
    { header: "Status", key: "status", width: 12 },
    { header: "Passed", key: "passed", width: 10 },
    { header: "Failed", key: "failed", width: 10 },
    { header: "Skipped", key: "skipped", width: 10 },
    { header: "Total", key: "total", width: 10 },
    { header: "Duration (ms)", key: "durationMs", width: 14 },
    { header: "Failure Summary", key: "failureSummary", width: 48 },
    { header: "Tester", key: "tester", width: 12 },
  ], autoRows, { statusColKey: null, badgeKeys: ["status"] });

  // 2. Button & UI Controls Matrix
  configureSheet(buttonsSheet, [
    { header: "TC ID", key: "tcId", width: 12 },
    { header: "Module", key: "module", width: 20 },
    { header: "Page / Component (File:Line)", key: "component", width: 42 },
    { header: "Route Path", key: "route", width: 28 },
    { header: "Button / Control Label", key: "buttonLabel", width: 28 },
    { header: "Handler / Trigger", key: "handler", width: 28 },
    { header: "Action Category", key: "actionType", width: 22 },
    { header: "Disabled / Guard Condition", key: "disabledGuard", width: 24 },
    { header: "Functional Test (Expected)", key: "expected", width: 42 },
    { header: "Negative / Edge Test Case", key: "edgeCase", width: 42 },
    { header: "Actual Result", key: "actual", width: 24 },
    { header: "Status", key: "status", width: 14 },
    { header: "Tester", key: "tester", width: 12 },
  ], buttonRows, { statusColKey: "status", badgeKeys: ["status"] });

  // 3. Deep E2E Sheets
  configureSheet(customerSheet, TEST_CASE_COLUMNS, buildCustomerDeepCases());
  configureSheet(sellerSheet, TEST_CASE_COLUMNS, buildSellerDeepCases());
  configureSheet(deliverySheet, TEST_CASE_COLUMNS, buildDeliveryDeepCases());
  configureSheet(adminSheet, TEST_CASE_COLUMNS, buildAdminOperatorDeepCases());

  // 4. API, Jobs & Real-Time
  const apiJobRows = [
    ...endpoints.map((ep, i) => ({
      id: `API-${String(i + 1).padStart(3, "0")}`,
      category: "REST Endpoint",
      source: `${ep.file}:${ep.line}`,
      methodOrType: ep.method,
      pathOrName: ep.path,
      authOrSchedule: ep.auth,
      expected: "Returns expected 2xx for authorized caller; 401/403 for unauthorized; 400 on invalid input",
      actual: "", status: "Not Run", tester: TESTER_NAME,
    })),
    ...jobFiles.map((jf, i) => ({
      id: `JOB-${String(i + 1).padStart(3, "0")}`,
      category: "Cron / Background Job",
      source: `app/jobs/${jf}`,
      methodOrType: "CRON",
      pathOrName: jf.replace(".js", ""),
      authOrSchedule: "scheduler.js / worker.js",
      expected: "Executes idempotently without uncaught errors or duplicate side effects",
      actual: "", status: "Not Run", tester: TESTER_NAME,
    })),
    {
      id: "RT-001", category: "Socket.IO", source: "app/socket/socketManager.js",
      methodOrType: "WS", pathOrName: "Order & Delivery Room Authorization",
      authOrSchedule: "socketAuth.js JWT",
      expected: "Only authorized customer, seller, rider, or admin joins order room; unauthorized join rejected",
      actual: "", status: "Not Run", tester: TESTER_NAME,
    },
    {
      id: "RT-002", category: "Bull Queue", source: "app/queues/orderQueues.js",
      methodOrType: "QUEUE", pathOrName: "Order & Pricing Async Queue Processors",
      authOrSchedule: "Redis + worker.js",
      expected: "Jobs process, retry on transient failure, and drain without deadlocks",
      actual: "", status: "Not Run", tester: TESTER_NAME,
    },
  ];

  configureSheet(apiJobsSheet, [
    { header: "TC ID", key: "id", width: 12 },
    { header: "Category", key: "category", width: 20 },
    { header: "Source File", key: "source", width: 34 },
    { header: "Method / Type", key: "methodOrType", width: 14 },
    { header: "Path / Job Name", key: "pathOrName", width: 42 },
    { header: "Auth / Schedule", key: "authOrSchedule", width: 32 },
    { header: "Expected Behavior", key: "expected", width: 42 },
    { header: "Actual Result", key: "actual", width: 26 },
    { header: "Status", key: "status", width: 14 },
    { header: "Tester", key: "tester", width: 12 },
  ], apiJobRows, { statusColKey: "status", badgeKeys: ["status"] });

  // 5. Defect Log
  const bugRows = buildBugsData(backendJest);
  configureSheet(bugsSheet, [
    { header: "Bug ID", key: "bugId", width: 14 },
    { header: "Module", key: "module", width: 22 },
    { header: "Severity", key: "severity", width: 12 },
    { header: "Title", key: "title", width: 44 },
    { header: "Steps to Reproduce", key: "steps", width: 40 },
    { header: "Expected Result", key: "expected", width: 32 },
    { header: "Actual Result", key: "actual", width: 36 },
    { header: "Code / Report Ref", key: "ref", width: 34 },
    { header: "Reported By", key: "reportedBy", width: 12 },
    { header: "Status", key: "status", width: 12 },
    { header: "Verified By", key: "verifiedBy", width: 14 },
  ], bugRows, { statusColKey: null, badgeKeys: ["severity", "status"] });

  // 6. Traceability Matrix
  const traceRows = [
    ...routeFiles.map((rf) => ({
      layer: "Backend Route", artifact: rf.file, mappedSheet: SHEET_NAMES.apiJobs,
      tcPrefix: "API-*", coverageNote: `${endpoints.filter((e) => e.file === rf.file).length} endpoints extracted`,
    })),
    ...jobFiles.map((jf) => ({
      layer: "Background Job", artifact: `app/jobs/${jf}`, mappedSheet: SHEET_NAMES.apiJobs,
      tcPrefix: "JOB-*", coverageNote: "Scheduled / Worker execution",
    })),
    ...modelFiles.map((mf) => ({
      layer: "Mongoose Model", artifact: `app/models/${mf}`, mappedSheet: SHEET_NAMES.apiJobs,
      tcPrefix: "API-* / Jest", coverageNote: "Schema validation & persistence",
    })),
    { layer: "Frontend Buttons", artifact: "All 300+ JSX/TSX files", mappedSheet: SHEET_NAMES.buttons, tcPrefix: "BTN-*", coverageNote: `${buttonRows.length} button controls extracted` },
    { layer: "Frontend Module", artifact: "modules/customer (30+ routes)", mappedSheet: SHEET_NAMES.customer, tcPrefix: "CUST-*", coverageNote: "16 deep E2E scenarios" },
    { layer: "Frontend Module", artifact: "modules/seller (63 routes)", mappedSheet: SHEET_NAMES.seller, tcPrefix: "SELL-*", coverageNote: "12 deep E2E scenarios" },
    { layer: "Frontend Module", artifact: "modules/delivery & guestDelivery (24 routes)", mappedSheet: SHEET_NAMES.delivery, tcPrefix: "DEL-*", coverageNote: "8 deep E2E scenarios" },
    { layer: "Frontend Module", artifact: "modules/admin (133 routes)", mappedSheet: SHEET_NAMES.admin, tcPrefix: "ADM-*", coverageNote: "13 deep E2E scenarios" },
  ];

  configureSheet(traceSheet, [
    { header: "Layer", key: "layer", width: 18 },
    { header: "Artifact / File", key: "artifact", width: 44 },
    { header: "Mapped Test Sheet", key: "mappedSheet", width: 28 },
    { header: "TC ID Prefix", key: "tcPrefix", width: 16 },
    { header: "Coverage Notes", key: "coverageNote", width: 34 },
  ], traceRows, { statusColKey: null, badgeKeys: [] });

  // 7. Executive Summary
  summarySheet.columns = [
    { width: 32 }, { width: 16 }, { width: 14 }, { width: 14 },
    { width: 14 }, { width: 14 }, { width: 14 }, { width: 16 },
  ];

  summarySheet.mergeCells("A1:H1");
  const titleCell = summarySheet.getCell("A1");
  titleCell.value = "GrandBazar (Zinto) — Master QA Testing Report (Deep Functional + Button Matrix)";
  titleCell.font = { bold: true, size: 15, color: { argb: COLORS.headerText }, name: "Calibri" };
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.navy } };
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  summarySheet.getRow(1).height = 34;

  const metaRows = [
    ["Tester Name", TESTER_NAME, "Report Date", REPORT_DATE, "Backend Endpoints", endpoints.length, "UI Buttons Extracted", buttonRows.length],
    ["Project", "GrandBazar (Zinto)", "Environment", "Local / Staging", "Background Jobs", jobFiles.length, "Jest Suites", autoRows.length],
  ];
  metaRows.forEach((mr) => {
    const r = summarySheet.addRow(mr);
    r.height = 20;
    r.eachCell((cell, col) => {
      cell.font = { size: 10, bold: col % 2 === 1, name: "Calibri" };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: col % 2 === 1 ? COLORS.mutedBg : "FFFFFFFF" } };
      cell.border = { top: { style: "thin", color: { argb: COLORS.border } }, bottom: { style: "thin", color: { argb: COLORS.border } }, left: { style: "thin", color: { argb: COLORS.border } }, right: { style: "thin", color: { argb: COLORS.border } } };
    });
  });

  summarySheet.addRow([]);
  const modHeader = summarySheet.addRow(["Test Sheet / Module", "Total Cases", "Passed", "Failed", "Blocked", "In Progress", "Not Run", "Pass Rate %"]);
  styleHeaderRow(modHeader, COLORS.slate);

  const testSheetsMeta = [
    { name: SHEET_NAMES.buttons, statusCol: "L" },
    { name: SHEET_NAMES.customer, statusCol: "K" },
    { name: SHEET_NAMES.seller, statusCol: "K" },
    { name: SHEET_NAMES.delivery, statusCol: "K" },
    { name: SHEET_NAMES.admin, statusCol: "K" },
    { name: SHEET_NAMES.apiJobs, statusCol: "I" },
  ];

  const startRow = modHeader.number + 1;
  testSheetsMeta.forEach((m) => {
    const range = `'${m.name}'!${m.statusCol}2:${m.statusCol}5000`;
    const r = summarySheet.addRow([
      m.name,
      { formula: `COUNTA('${m.name}'!A2:A5000)` },
      { formula: `COUNTIF(${range},"Pass")` },
      { formula: `COUNTIF(${range},"Fail")` },
      { formula: `COUNTIF(${range},"Blocked")` },
      { formula: `COUNTIF(${range},"In Progress")` },
      { formula: `COUNTIF(${range},"Not Run")` },
      null,
    ]);
    const rowNum = r.number;
    r.getCell(8).value = { formula: `IFERROR(C${rowNum}/(B${rowNum}-G${rowNum}),0)` };
    r.getCell(8).numFmt = "0.0%";
    r.eachCell((c) => {
      c.font = { size: 10, name: "Calibri" };
      c.border = { top: { style: "thin", color: { argb: COLORS.border } }, bottom: { style: "thin", color: { argb: COLORS.border } }, left: { style: "thin", color: { argb: COLORS.border } }, right: { style: "thin", color: { argb: COLORS.border } } };
    });
  });

  const endRow = startRow + testSheetsMeta.length - 1;
  const totalRow = summarySheet.addRow([
    "TOTAL (All UI Buttons, E2E & API)",
    { formula: `SUM(B${startRow}:B${endRow})` },
    { formula: `SUM(C${startRow}:C${endRow})` },
    { formula: `SUM(D${startRow}:D${endRow})` },
    { formula: `SUM(E${startRow}:E${endRow})` },
    { formula: `SUM(F${startRow}:F${endRow})` },
    { formula: `SUM(G${startRow}:G${endRow})` },
    { formula: `IFERROR(C${endRow + 1}/(B${endRow + 1}-G${endRow + 1}),0)` },
  ]);
  totalRow.getCell(8).numFmt = "0.0%";
  totalRow.eachCell((c) => {
    c.font = { bold: true, size: 10, name: "Calibri" };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLORS.mutedBg } };
    c.border = { top: { style: "medium", color: { argb: COLORS.navy } }, bottom: { style: "medium", color: { argb: COLORS.navy } }, left: { style: "thin", color: { argb: COLORS.border } }, right: { style: "thin", color: { argb: COLORS.border } } };
  });

  summarySheet.addRow([]);
  const autoHdr = summarySheet.addRow(["Automated Suites & Defects", "Total", "Passed / Fixed", "Failed / Open", "Skipped", "Pass Rate %", "", ""]);
  styleHeaderRow(autoHdr, COLORS.slate);

  const jestRow = summarySheet.addRow([
    "Jest Automated Suites (Backend + Frontend)",
    { formula: `COUNTA('${SHEET_NAMES.auto}'!A2:A500)` },
    { formula: `COUNTIF('${SHEET_NAMES.auto}'!C2:C500,"PASS")` },
    { formula: `COUNTIF('${SHEET_NAMES.auto}'!C2:C500,"FAIL")` },
    { formula: `COUNTIF('${SHEET_NAMES.auto}'!C2:C500,"SKIPPED")` },
    null,
  ]);
  jestRow.getCell(6).value = { formula: `IFERROR(C${jestRow.number}/B${jestRow.number},0)` };
  jestRow.getCell(6).numFmt = "0.0%";

  const bugRow = summarySheet.addRow([
    "Logged Defects (All Severities)",
    { formula: `COUNTA('${SHEET_NAMES.bugs}'!A2:A500)` },
    { formula: `COUNTIF('${SHEET_NAMES.bugs}'!J2:J500,"Fixed")` },
    { formula: `COUNTIF('${SHEET_NAMES.bugs}'!J2:J500,"Open")` },
    { formula: `COUNTIF('${SHEET_NAMES.bugs}'!C2:C500,"Critical")` },
    "Critical Count in Col E",
  ]);
  [jestRow, bugRow].forEach((r) => {
    r.eachCell((c) => {
      c.font = { size: 10, name: "Calibri" };
      c.border = { top: { style: "thin", color: { argb: COLORS.border } }, bottom: { style: "thin", color: { argb: COLORS.border } }, left: { style: "thin", color: { argb: COLORS.border } }, right: { style: "thin", color: { argb: COLORS.border } } };
    });
  });

  await wb.xlsx.writeFile(OUTPUT_PATH);
  console.log(`Generated ${OUTPUT_PATH}`);
  console.log(`Summary: ${buttonRows.length} UI buttons, ${autoRows.length} Jest suites, ${endpoints.length} API endpoints, ${jobFiles.length} jobs, ${modelFiles.length} models, ${bugRows.length} defects.`);
}

generateReport().catch((err) => {
  console.error(err);
  process.exit(1);
});
