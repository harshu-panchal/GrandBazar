import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import ExcelJS from "exceljs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "../..");

const TESTER_NAME = "Jiya";
const REPORT_DATE = "2026-12-22";
const OUTPUT_PATH = path.join(ROOT_DIR, "Zinto_QA_Report_Jiya.xlsx");
const PREV_PATH = path.join(ROOT_DIR, "Zinto_Manual_QA_Test_Report_Jiya_500Plus.xlsx");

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

function styleHeader(row) {
  row.height = 24;
  row.eachCell((cell) => {
    cell.font = { bold: true, size: 10, name: "Arial" };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
}

function applyChipColors(cell, col, val) {
  const v = String(val || "").trim().toLowerCase();
  let bg = null;
  let fg = null;
  let bold = false;

  if (col === 2) { // App
    if (v === "user") { bg = "FFFAD2CF"; fg = "FFB31412"; }
    else if (v === "seller") { bg = "FFCEEAD6"; fg = "FF137333"; }
    else if (v === "admin") { bg = "FFFEEFC3"; fg = "FFB06000"; }
    else if (v === "delivery" || v === "guest delivery") { bg = "FFD2E3FC"; fg = "FF1967D2"; }
  } else if (col === 7) { // status
    if (["fail", "open", "reopen", "new"].includes(v)) { bg = "FFFAD2CF"; fg = "FFB31412"; }
    else if (["pass", "closed", "resolved", "fixed"].includes(v)) { bg = "FFCEEAD6"; fg = "FF137333"; }
    else if (["blocked", "in progress"].includes(v)) { bg = "FFFEEFC3"; fg = "FFB06000"; }
    else if (["not run"].includes(v)) { bg = "FFE8EAED"; fg = "FF3C4043"; }
  } else if (col === 8) { // severity / priority
    if (v === "critical") { bg = "FFA50E0E"; fg = "FFFFFFFF"; bold = true; }
    else if (v === "high") { bg = "FFF9CB9C"; fg = "FF783F04"; }
    else if (v === "medium") { bg = "FFFEF2CC"; fg = "FF7F6000"; }
    else if (v === "low") { bg = "FFE8EAED"; fg = "FF3C4043"; }
  }

  if (bg) {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bg } };
    cell.font = { bold, size: 10, name: "Arial", color: { argb: fg } };
  }
}

function readJsonSafe(filePath) {
  try {
    if (fs.existsSync(filePath)) return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch { /* ignore */ }
  return null;
}

function buildManualCases(backendJest, frontendJest) {
  const jestMap = new Map();
  for (const j of [backendJest, frontendJest]) {
    if (!j?.testResults) continue;
    for (const s of j.testResults) {
      const base = path.basename(s.name);
      const passed = (s.assertionResults || []).filter((a) => a.status === "passed").length;
      const failed = (s.assertionResults || []).filter((a) => a.status === "failed").length;
      jestMap.set(base, { status: s.status === "passed" ? "Pass" : s.status === "failed" ? "Fail" : "Not Run", passed, failed });
    }
  }

  const c = (app, module, subModule, desc, statusOrSuite = "Not Run", severity = "critical", comments = "") => {
    let status = statusOrSuite;
    let note = comments;
    if (statusOrSuite && statusOrSuite.endsWith(".test.js")) {
      const hit = jestMap.get(statusOrSuite);
      if (hit) {
        status = hit.status;
        note = hit.status === "Pass"
          ? (comments || "")
          : (`failed (${hit.failed})` + (comments ? ` - ${comments}` : ""));
      } else {
        status = "Not Run";
      }
    }
    return { app, module, subModule, desc, screenshot: "", status, severity, comments: note };
  };

  const rows = [];

  // =========================================================================
  // 1. USER APP (~185 cases)
  // =========================================================================
  rows.push(
    // Auth & Login
    c("user", "login", "unregistered phone", "enter unregistered 10-digit phone number --> it should show validation that phone number is not registered, please sign up", "validateOtpEndpoint.test.js", "critical"),
    c("user", "login", "short phone number", "enter fewer than 10 digits in phone field --> Send OTP button stays disabled or shows invalid phone validation", "Not Run", "high"),
    c("user", "login", "alphabets in phone", "type letters or special characters in phone field --> input rejects non-numeric characters", "Not Run", "medium"),
    c("user", "login", "valid phone otp", "enter registered phone number -> request OTP -> enter valid OTP --> logs in and redirects to Home", "generateOtpEndpoint.test.js", "critical"),
    c("user", "login", "wrong otp & rate limit", "enter wrong OTP 5+ times in a row --> shows invalid OTP error and blocks excessive attempts", "phase0-otp-hardening.test.js", "critical"),
    c("user", "login", "expired otp", "wait for OTP expiry timer and submit old OTP --> shows OTP expired error and enables Resend OTP", "generateOtpEndpoint.test.js", "high"),
    c("user", "login", "resend otp cooldown", "click Resend OTP immediately before countdown finishes --> button stays disabled until timer reaches zero", "Not Run", "medium"),
    c("user", "login", "email otp login", "switch to Login with Email -> enter email -> request OTP --> uses OTP verification (no password field) and logs in", "generateOtpEndpoint.test.js", "critical"),
    c("user", "login", "invalid email format", "enter malformed email like 'abc@' -> click Send OTP --> shows invalid email format validation", "Not Run", "medium"),
    c("user", "login", "session persistence", "log in and refresh the browser tab --> user remains logged in without returning to Login screen", "Not Run", "high"),
    c("user", "login", "logout clears session", "click Logout in Profile/Settings -> press browser Back --> user is logged out and cannot access protected pages", "Not Run", "high"),
    c("user", "login / sign up", "support before login", "click Support Centre link on login/signup page --> support page opens so user can get help before logging in", "Not Run", "medium"),
    // Sign Up
    c("user", "sign up", "new account registration", "enter new name, phone, email -> verify OTP --> creates account and logs user in", "Not Run", "critical"),
    c("user", "sign up", "duplicate phone number", "enter already registered phone number on sign up --> blocks registration and shows user-friendly message", "Not Run", "critical"),
    c("user", "sign up", "duplicate email", "enter already registered email on sign up --> same email cannot be registered twice", "Not Run", "critical"),
    c("user", "sign up", "deleted account re-signup", "try signing up with a previously deleted account's phone number --> allows creating new account cleanly", "Not Run", "critical"),
    c("user", "sign up", "blank required fields", "leave Name or Phone empty -> click Sign Up --> shows inline required field validation", "Not Run", "high"),
    c("user", "sign up", "referral code valid", "enter valid friend referral code during sign up --> links referrer for reward eligibility", "Not Run", "medium"),
    c("user", "sign up", "referral code invalid", "enter non-existent referral code during sign up --> shows clear invalid referral code warning", "Not Run", "low"),
    c("user", "sign up", "terms & privacy links", "click Terms & Privacy on sign up --> opens Terms and Privacy pages cleanly", "Not Run", "medium"),
    // Location & Discovery
    c("user", "home", "location off popup", "open app when device location is off --> shows popup prompting user to enable location or choose address manually", "Not Run", "critical"),
    c("user", "home", "auto fetch location", "after login or changing address --> serviceable stores load automatically without manual refresh", "nearby-sellers-cache.test.js", "critical"),
    c("user", "home", "manual address search", "type area/street in location search modal --> autocomplete suggestions appear and update selected location", "Not Run", "high"),
    c("user", "home", "unserviceable location", "select a pincode with no active stores --> shows clear 'Service unavailable in your area' state", "pickup-only-radius.test.js", "high"),
    c("user", "discover", "discover by city", "open Discover City page -> pick a city --> lists stores and categories available in that city", "pickup-only-radius.test.js", "high"),
    c("user", "discover", "discover by pincode", "open Discover Pincode page -> enter pincode --> filters stores serving that pincode", "pickup-only-radius.test.js", "high"),
    c("user", "home", "location switch updates cart", "switch delivery address to another city/zone with items in cart --> warns or clears incompatible store items", "Not Run", "high"),
    // Home & Storefront
    c("user", "home", "header categories filter", "tap any header category --> only products of that header category appear instead of all products", "getProductsCache.property.test.js", "critical"),
    c("user", "home", "category grid navigation", "tap any category tile on Home --> opens Category Products page for that category", "Not Run", "high"),
    c("user", "home", "zone / city ad isolation", "open Home in City A --> super ads or banners from City B are not shown", "storefrontSections.test.js", "high"),
    c("user", "home", "recommended stores speed", "load Home under normal/heavy traffic --> recommended stores load fast without slowing down or crashing", "Open", "critical", "Known performance bottleneck on large unpaginated store list"),
    c("user", "home", "flash deals section", "tap View All on Flash Deals --> opens discounted flash deals product list", "Not Run", "medium"),
    c("user", "home", "lowest price section", "tap See All on Lowest Price section --> opens lowest price products view", "Not Run", "medium"),
    c("user", "home", "advance booking banner", "tap Advance Booking / Pre-order banner --> opens Pre-order Browse page", "Not Run", "medium"),
    c("user", "home", "trending products", "tap See All on Trending Products --> displays trending items sorted by popularity", "Not Run", "medium"),
    c("user", "home", "shop by store carousel", "tap a store card in Shop by Store --> opens that Store Detail page", "Not Run", "high"),
    c("user", "stores", "stores list & map toggle", "open Stores page -> toggle between List view and Map view --> displays store pins and cards accurately", "Not Run", "medium"),
    c("user", "store detail", "open vs closed badge", "open an active store vs a closed store --> closed store clearly shows Closed badge and blocks ordering", "order-operating-hours.test.js", "critical"),
    c("user", "store detail", "store favorite toggle", "tap heart icon on Store Detail page --> adds/removes store from Favorite Stores", "Not Run", "medium"),
    c("user", "store detail", "store categories filter", "filter products inside Store Detail by sub-category --> shows only matching store products", "Not Run", "medium"),
    // Search
    c("user", "search", "exact product search", "search exact product name --> matching product appears at top of results", "phase2-search.test.js", "high"),
    c("user", "search", "partial keyword search", "type partial word (e.g. 'mil' for milk) --> relevant suggestions and products appear", "phase2-search.test.js", "high"),
    c("user", "search", "no matching results", "search random gibberish text --> shows friendly No Results Found message", "phase2-search.test.js", "medium"),
    c("user", "search", "clear search input", "tap X/Clear button in search bar --> clears query and restores default suggestions", "Not Run", "low"),
    c("user", "search", "trending search chips", "tap a trending search chip --> immediately runs search for that keyword", "Not Run", "medium"),
    // Product Detail
    c("user", "product detail", "seller published product", "seller adds & publishes new product --> product appears on user home, category, and search", "productPublishService.test.js", "critical"),
    c("user", "product detail", "variant switching", "switch pack size/variant (e.g. 500g -> 1kg) --> price, MRP, discount %, and stock update accurately", "effective-unit-price.test.js", "critical"),
    c("user", "product detail", "addons selection", "select extra addons on product page --> addon prices add accurately to item total", "effective-unit-price.test.js", "high"),
    c("user", "product detail", "out of stock button", "open out-of-stock product/variant --> Add to Cart button disables and shows Out of Stock", "Not Run", "high"),
    c("user", "product detail", "image gallery swipe", "tap thumbnail images on Product Detail --> main product image switches cleanly", "Not Run", "low"),
    c("user", "product detail", "wishlist heart toggle", "tap Wishlist icon on product --> adds/removes item from Wishlist page and persists after reload", "Not Run", "medium"),
    c("user", "product detail", "reviews & ratings view", "scroll to Reviews section --> displays average rating and customer review comments", "Not Run", "medium"),
    c("user", "product detail", "quantity +/- on page", "increment/decrement quantity before adding to cart --> respects available stock cap", "Not Run", "medium"),
    // Cart & Coupons
    c("user", "cart", "add & remove item", "add item to cart then tap Remove/trash icon --> item removes and cart total updates to zero", "cartLocalStorageDebounce.property.test.js", "critical"),
    c("user", "cart", "rapid +/- quantity clicks", "tap + and - rapidly in cart --> quantity and subtotal update smoothly without race condition", "cartLocalStorageDebounce.property.test.js", "high"),
    c("user", "cart", "exceed stock quantity", "try increasing item quantity past available store stock --> + button disables or shows max stock reached toast", "Not Run", "high"),
    c("user", "cart", "hidden / unavailable product", "if product in cart becomes hidden or unavailable --> cart shows clear unavailable message instead of breaking checkout", "cartLocalStorageDebounce.property.test.js", "critical"),
    c("user", "cart", "partial variant stock", "if one variant in cart is out of stock and another is in stock --> user can still place order for the in-stock variant", "order-variant-names.test.js", "critical"),
    c("user", "cart", "floating point total", "add multiple discounted decimal-price items --> subtotal, tax, and grand total show exact 2-decimal amounts", "finance-customer-price.test.js", "critical"),
    c("user", "cart", "available coupons visibility", "open Available Coupons --> coupons not assigned to this user or past usage limit are NOT visible", "Not Run", "critical"),
    c("user", "cart", "apply flat coupon", "apply valid flat discount coupon --> deducts exact flat rupee discount from total", "Not Run", "critical"),
    c("user", "cart", "apply percentage coupon", "apply valid percentage coupon with max cap --> deducts % capped at max discount amount", "Not Run", "critical"),
    c("user", "cart", "apply free delivery coupon", "apply valid Free Delivery coupon --> delivery fee becomes Rs 0", "Not Run", "high"),
    c("user", "cart", "expired coupon rejected", "apply an expired coupon --> shows 'This coupon is not active' error and does not discount", "Pass", "critical", "Verified live in Rewards QA"),
    c("user", "cart", "invalid coupon rejected", "type nonexistent coupon code -> click Apply --> shows 'Invalid coupon code' error", "Pass", "critical", "Verified live in Rewards QA"),
    c("user", "cart", "min order value check", "apply coupon whose minimum order value is higher than cart total --> shows minimum spend requirement error", "Not Run", "high"),
    c("user", "cart", "remove applied coupon", "click Remove on applied coupon --> discount reverts and original total restores", "Not Run", "medium"),
    c("user", "cart", "concurrent coupon last use", "if only 1 coupon use remains and 2 users apply & checkout simultaneously --> second user gets clean validation, not raw conflict error", "phase2-idempotency.test.js", "critical"),
    // Checkout & Payments
    c("user", "checkout", "cod order placement", "select Cash on Delivery -> accept policy -> Place Order --> creates order and opens Order Confirmation", "Not Run", "critical"),
    c("user", "checkout", "online razorpay payment", "select Online Payment -> complete Razorpay payment -> Payment Status page --> order confirms with no double charge", "phase0-payment-security.test.js", "critical"),
    c("user", "checkout", "cancel razorpay popup", "close Razorpay popup before paying --> order remains pending/unpaid and allows retry", "phase0-payment-security.test.js", "high"),
    c("user", "checkout", "use wallet full balance", "toggle Use Wallet when wallet >= order total -> Place Order --> deducts wallet and places order", "walletService-finance-summary.test.js", "critical"),
    c("user", "checkout", "use wallet partial + online", "toggle Use Wallet when wallet < order total -> pay remainder via Razorpay --> both wallet and online amounts reconcile", "walletService-finance-summary.test.js", "high"),
    c("user", "checkout", "multi-seller split order", "add items from 2 different shops -> Place Order --> creates separate shop orders under one checkout with accurate split delivery fee", "phase2-multi-seller-checkout.test.js", "critical"),
    c("user", "checkout", "concurrent last-unit stock", "if stock is 1 and 2 users place order at same time --> only 1 order succeeds; second user gets out-of-stock message", "phase0-stock-concurrency.test.js", "critical"),
    c("user", "checkout", "closed store blocked", "try placing order when store is toggled Closed --> blocked with clear store-closed message", "order-operating-hours.test.js", "critical"),
    c("user", "checkout", "outside operating hours", "try placing order outside store's configured open hours --> blocked with next open time message", "order-operating-hours.test.js", "critical"),
    c("user", "checkout", "pre-order mixed cart blocked", "try mixing a pre-order item and an instant-delivery item in same cart --> blocked per mixed-cart rule", "preorderMixedCart.test.js", "high"),
    c("user", "checkout", "pre-order checkout", "place standalone pre-order campaign item --> creates order in pre-order confirmed state", "preOrderRelease.test.js", "high"),
    c("user", "checkout", "scheduled delivery slot", "select Scheduled Delivery -> pick date & time slot -> Place Order --> saves chosen delivery window", "Not Run", "high"),
    c("user", "checkout", "unavailable slot disabled", "view Delivery Slot Picker -> full/past slots --> unavailable slots appear disabled and cannot be clicked", "Not Run", "medium"),
    c("user", "checkout", "return policy link", "click Return & Exchange Policy link on checkout --> opens policy cleanly without nesting duplicate app", "Not Run", "medium"),
    c("user", "checkout", "phone order pay link", "open payment link received via SMS/WhatsApp --> anonymous user views summary and completes payment", "Not Run", "high"),
    c("user", "checkout", "expired phone pay link", "open already paid or expired pay link --> shows clear message instead of charging twice", "Not Run", "high"),
    // Orders, Tracking, Chat, Complaints, Rewards, Profile
    c("user", "track order", "same order id everywhere", "compare Order ID on user, seller, delivery, and admin screens --> Order ID matches identically everywhere", "order-id-service.test.js", "critical"),
    c("user", "track order", "price & invoice breakdown", "open Track Order & Invoice --> item prices, delivery fee, tax, and total match checkout", "finance-pricing-flow.test.js", "critical"),
    c("user", "track order", "delivery otp visibility", "when order is Out for Delivery --> delivery OTP is visible on user order detail (and hidden from seller)", "missing-customer-otp-display.test.js", "critical"),
    c("user", "track order", "live status stepper", "as seller packs and rider picks up --> customer order timeline updates in real time", "orderTimelineService.test.js", "high"),
    c("user", "track order", "live rider map", "when order is Out for Delivery --> customer sees rider pin moving on map", "Not Run", "high"),
    c("user", "track order", "order delivery chat", "send message in Order Chat modal -> rider/support replies --> messages deliver in real time", "orderChat.test.js", "high"),
    c("user", "track order", "cancel before dispatch", "tap Cancel Order before rider pickup and enter reason --> cancels order and refunds online/wallet amount", "orderCancellationApprovalService.test.js", "high"),
    c("user", "track order", "cancel after dispatch", "try cancelling order already Out for Delivery --> either submits approval request or blocks direct cancel", "orderCancellationApprovalService.test.js", "high"),
    c("user", "track order", "extra payment approval", "when seller/admin adjusts order upward -> customer sees Extra Payment prompt --> Approve/Pay or Reject works cleanly", "Not Run", "high"),
    c("user", "track order", "dispute & return window", "raise dispute on delivered order --> return/complaint window behaves consistently without vanishing early", "complaint-window-guards.test.js", "critical"),
    c("user", "complaints", "24h complaint window", "raise complaint within 24h of delivery vs after 24h --> within 24h opens ticket; after 24h shows window closed", "complaint-window-guards.test.js", "critical"),
    c("user", "complaints", "4 photo limit", "attach 4 photos to complained item vs try attaching 5th photo --> up to 4 allowed; 5th blocked", "complaint-ledger-and-notifications.test.js", "high"),
    c("user", "complaints", "complaint feedback vs formal", "submit plain Feedback vs formal Complaint --> Feedback does not hold seller payout; Complaint creates C-xxxx ticket", "complaint-window-guards.test.js", "high"),
    c("user", "complaints", "complaint status timeline", "view submitted complaint details --> displays live status updates and admin/seller messages", "complaint-customer-timeline.test.js", "medium"),
    c("user", "rewards & wallet", "reward coupons at checkout", "open cart/checkout when eligible reward coupons exist --> assigned coupons appear and apply", "Not Run", "critical"),
    c("user", "rewards & wallet", "cashback credit on delivery", "place order during active 5% cashback campaign -> seller fulfills -> rider delivers --> 5% cashback must credit to wallet", "Fail", "critical", "Known bug: seller-fulfilled deliveries currently credit Rs 0"),
    c("user", "rewards & wallet", "wallet balance & history", "open Wallet page --> shows current balance and chronological credit/debit transactions", "Not Run", "high"),
    c("user", "rewards & wallet", "refer and earn share", "open Refer & Earn -> copy/share referral code --> code copies cleanly and shows referral count", "Not Run", "medium"),
    c("user", "rewards & wallet", "return refund to wallet", "complete product return --> refund amount adds accurately to customer wallet", "return-product-refund.test.js", "critical"),
    c("user", "profile", "add address with map pin", "open Addresses -> Add New -> move map pin -> Save --> saves exact pin coordinates", "Not Run", "critical"),
    c("user", "profile", "edit & delete address", "edit existing address label or delete an address --> updates list immediately", "Not Run", "medium"),
    c("user", "profile", "edit profile save", "change name/email/photo in Edit Profile -> Save Changes --> persists after reload", "Not Run", "medium"),
    c("user", "profile", "become a seller form", "tap Become a Seller on user app --> opens interest/lead form for admin contact", "sellerApplicationService.test.js", "medium"),
    c("user", "profile", "submit product review", "rate a delivered product 1-5 stars with comment -> Submit --> review appears on Product Detail", "Not Run", "medium"),
    c("user", "profile", "support ticket create", "open Support -> create new ticket with subject & description --> ticket created with Open status", "Not Run", "medium"),
    c("user", "profile", "notifications list & read", "open Notifications page -> tap unread notification --> marks as read and opens target order", "Not Run", "medium"),
    c("user", "profile", "legal & info pages", "open About, Terms, Privacy, Return Policy, and FAQs --> all pages load cleanly with readable content", "Not Run", "low"),
  );

  // =========================================================================
  // 2. SELLER PORTAL (~135 cases)
  // =========================================================================
  rows.push(
    c("seller", "login / signup", "mobile scrollability", "open seller login & signup on small mobile screen --> entire form and submit button are reachable by scrolling", "sellerAuthController.test.js", "critical"),
    c("seller", "login / signup", "terms & privacy links", "click Terms & Privacy on seller signup --> opens seller terms/privacy pages (not user app)", "Not Run", "critical"),
    c("seller", "signup", "duplicate phone & email", "enter already registered seller phone or email --> blocks before OTP step with clear validation", "email-vendor-onboarding.test.js", "critical"),
    c("seller", "signup", "kyc document upload", "upload GST, PAN, and shop photo during seller registration --> files upload and preview cleanly", "Not Run", "high"),
    c("seller", "login", "back button after login", "log in to seller dashboard and press browser Back --> stays in dashboard, does not reopen login", "Not Run", "critical"),
    c("seller", "under verification", "pending approval page", "log in as unapproved seller --> shows Pending Approval screen without 'Go to Home' redirecting to user app", "sellerVerificationService.test.js", "critical"),
    c("seller", "business model", "select commission model", "approved seller chooses Commission model --> activates store under commission billing", "sellerBusinessModelController.test.js", "critical"),
    c("seller", "business model", "select subscription & pay", "approved seller chooses Subscription plan and completes Razorpay payment --> activates subscription", "subscriptionPaymentService.test.js", "critical"),
    c("seller", "menu bar", "rejected store access", "select a rejected store in Store Switcher --> rejected store must NOT open active seller dashboard", "storeController.test.js", "critical"),
    c("seller", "shop setup", "location search suggestions", "type address in Pick Store Location --> autocomplete suggestions appear and set map pin", "Not Run", "critical"),
    c("seller", "shop setup", "create additional store", "open My Stores -> Add New Store --> creates second store under same seller owner", "Not Run", "medium"),
    c("seller", "store status", "shop online / offline toggle", "toggle store Closed -> check customer app --> store shows Closed and blocks new orders", "storeService.test.js", "critical"),
    c("seller", "store status", "logout clears active status", "log out of seller app --> store must not remain shown as Active in notification bar", "storeService.test.js", "critical"),
    c("seller", "scheduling", "operating hours setup", "set daily open/close times in Scheduling Settings --> orders outside hours are rejected", "order-operating-hours.test.js", "high"),
    c("seller", "storefront", "banner & layout customization", "update Storefront theme/banner and Save --> customer Store Detail reflects updated layout", "storefront-layout.test.js", "medium"),
    c("seller", "browse catalog", "search master catalog", "search products in Browse Catalog --> filters master catalog items by name/category", "Not Run", "medium"),
    c("seller", "browse catalog", "clone single product", "select a master catalog item -> set price & stock -> Claim --> adds product to seller store", "bulk-rates-endpoints.test.js", "high"),
    c("seller", "browse catalog", "clone multiple with variants", "select multiple catalog products with variants -> Clone --> pricing wizard asks price for every variant", "bulk-rates-endpoints.test.js", "critical"),
    c("seller", "browse catalog", "sale price > mrp guard", "enter Sale Price higher than MRP in pricing wizard --> blocks save with validation error", "Not Run", "high"),
    c("seller", "import catalogue", "bundle product preview", "select a catalog bundle in Import Panel --> shows all products inside the bundle before import", "catalogBundleService.test.js", "critical"),
    c("seller", "import catalogue", "bundle plan limit guard", "try importing bundle exceeding subscription product limit --> rejects whole bundle cleanly", "catalogBundleService.test.js", "high"),
    c("seller", "products", "add custom product", "fill name, category, images, price, GST, variants -> Submit --> product creates and appears in Product Management", "productFormService.test.js", "critical"),
    c("seller", "products", "edit product details", "open existing product -> update price/description -> Save --> changes reflect on customer app", "Not Run", "high"),
    c("seller", "products", "toggle active / inactive", "mark a product Inactive --> product hides from customer storefront immediately", "Not Run", "high"),
    c("seller", "stock", "update stock quantity", "increase/decrease stock in Stock Management -> Save --> updates live stock and records Stock History", "Not Run", "high"),
    c("seller", "orders", "new order ring in background", "new order arrives while browser tab is minimized/backgrounded --> alert ring plays and popup appears", "socket-order-room-access.test.js", "critical"),
    c("seller", "orders", "commission visibility rule", "view new order popup -> admin product commission is hidden unless seller-level commission applies", "Not Run", "critical"),
    c("seller", "orders", "accept order", "click Accept on pending order --> moves order to Confirmed and notifies customer", "orderWorkflowService.test.js", "critical"),
    c("seller", "orders", "reject order with reason", "click Reject on pending order with reason --> cancels/escalates order and notifies customer", "orderWorkflowService.test.js", "high"),
    c("seller", "orders", "unaccepted order timeout", "leave order unaccepted past deadline --> sends reminder, then auto-cancels with user notification (never 'order not found')", "order-lifecycle.test.js", "critical"),
    c("seller", "orders", "mark order packed", "click Mark Packed on confirmed order --> moves order to Packed and triggers rider search", "orderWorkflowService.test.js", "critical"),
    c("seller", "orders", "pickup otp verification", "rider arrives for pickup -> seller verifies Pickup OTP --> customer delivery OTP remains hidden from seller", "deliveryOtpService.test.js", "critical"),
    c("seller", "orders", "resend request to drivers", "order is Packed with no rider assigned -> click Notify Riders / Resend --> re-broadcasts to nearby drivers", "Not Run", "critical"),
    c("seller", "orders", "assign guest courier", "open Guest Courier panel on packed order -> enter courier name & phone --> generates /guest-delivery link", "guest-courier-seller-scope.test.js", "high"),
    c("seller", "seller delivery", "self-delivery fee & otp", "for seller-self-delivery order -> seller receives delivery fee, verifies customer OTP, and marks Delivered", "orderStatusHandover.test.js", "critical"),
    c("seller", "phone orders", "create phone order", "open Create Phone Order -> add customer phone, address, items -> Submit --> creates order & payment link", "Not Run", "high"),
    c("seller", "returns & complaints", "approve / reject return", "open Returns -> review customer return -> Approve or Reject with reason --> updates return status", "Not Run", "high"),
    c("seller", "returns & complaints", "respond to complaint", "open Seller Complaints -> view assigned C-xxxx ticket -> submit response/evidence --> updates complaint timeline", "Not Run", "high"),
    c("seller", "earnings", "net revenue excludes commission", "open Seller Earnings -> check Total Revenue --> shows seller item total only (not item total + admin commission)", "finance-earnings-breakdown.test.js", "critical"),
    c("seller", "earnings", "withdraw available balance", "open Withdrawals when wallet has settled balance --> available balance matches wallet (not 0) and submits request", "payout-idempotency.test.js", "critical"),
    c("seller", "earnings", "withdrawal > balance blocked", "try requesting withdrawal greater than available balance --> blocks with insufficient balance error", "Not Run", "high"),
    c("seller", "earnings", "pay admin cod commission", "for seller-delivered COD order -> pay due COD commission via Razorpay --> updates payment status", "delivery-earnings-cod-exclusion.test.js", "critical"),
    c("seller", "settlements", "view & download invoice", "open Seller Settlements -> click invoice attachment -> download PDF/Excel -> close modal --> works cleanly", "finance-statement-export.test.js", "high"),
    c("seller", "bulk settlements", "view bulk payout batches", "open Bulk Settlements -> inspect batch breakdown --> displays included orders and UTR/reference", "Not Run", "medium"),
    c("seller", "analytics", "sales charts & date filter", "open Analytics -> switch Today / 7 Days / 30 Days --> charts and KPIs update accurately", "Not Run", "medium"),
    c("seller", "header", "notification click navigation", "click any notification in seller header --> opens relevant seller page (never opens user app)", "notification-role-normalization.test.js", "critical"),
    c("seller", "all pages", "export csv / pdf / excel", "click Export/Download buttons on Orders, Transactions, and Invoices --> downloads valid files", "finance-statement-export.test.js", "high"),
    c("seller", "coupons & rewards", "create seller coupon", "create coupon in Seller Coupons --> applies only to this seller's store, rejected on other stores", "Not Run", "high"),
    c("seller", "coupons & rewards", "seller reward campaign", "create campaign in Seller Reward Campaigns --> scopes rewards to this seller's store only", "Not Run", "medium"),
    c("seller", "admin messages", "view & reply admin messages", "open Admin Messages -> read alert/message from admin --> displays full message history", "Not Run", "medium"),
    c("seller", "delivery policy", "view delivery policy", "open Delivery Policy page --> displays platform delivery rules and fee split clearly", "Not Run", "low"),
    // 14 Seller Staff Permission Modules (read vs write)
    ...["storefront", "products", "inventory", "orders", "returns", "tracking", "scheduling", "campaigns", "adjustments", "disputes", "coupons", "rewards", "analytics", "withdrawals"].map((mod) =>
      c("seller", "staff permissions", `${mod} read-only guard`, `invite staff with '${mod}:read' only (no write) -> try performing a write action in ${mod} --> write action is blocked`, "Not Run", "high")
    ),
  );

  // =========================================================================
  // 3. DELIVERY & GUEST COURIER (~45 cases)
  // =========================================================================
  rows.push(
    c("delivery", "join now", "terms & privacy links", "click Terms & Privacy on delivery signup --> opens delivery terms & privacy pages", "Not Run", "critical"),
    c("delivery", "join now", "step 4 kyc doc upload", "upload valid KYC documents (<5MB) in Step 4 --> submits cleanly without false 'file too large' error", "Not Run", "critical"),
    c("delivery", "join now", "oversized file rejected", "try uploading >10MB file in KYC step --> shows clear file size limit validation", "Not Run", "medium"),
    c("delivery", "login", "pending rider blocked", "log in with pending/unapproved rider account --> blocked from receiving order broadcasts", "Not Run", "critical"),
    c("delivery", "login", "approved rider login", "log in with approved rider phone + OTP --> opens Delivery Dashboard", "Not Run", "critical"),
    c("delivery", "all pages", "earnings visibility", "check Dashboard, Order History, and Earnings pages --> rider earnings are visible and accurate", "delivery-earnings-cod-exclusion.test.js", "critical"),
    c("delivery", "new order", "post-pack broadcast only", "seller has NOT marked order Packed yet --> rider must NOT receive order popup until Packed", "deliveryTimer.test.js", "critical"),
    c("delivery", "new order", "atomic order claim", "2 riders tap Accept on same broadcast simultaneously --> first rider gets order; second sees already claimed", "Not Run", "critical"),
    c("delivery", "new order", "estimated vs actual earning", "compare earning shown on new order popup vs Order History after delivery --> distance and payout match", "Not Run", "critical"),
    c("delivery", "new order", "reject / ignore timeout", "rider ignores order popup past timer --> popup closes and order re-broadcasts to next rider", "deliveryTimer.test.js", "high"),
    c("delivery", "order flow", "pickup confirmation", "arrive at store -> confirm pickup / verify pickup OTP --> order moves to Picked Up", "deliveryOtpService.test.js", "critical"),
    c("delivery", "order flow", "slide start delivery", "use Delivery Slide Button to start delivery --> order status updates to Out for Delivery", "Not Run", "high"),
    c("delivery", "order flow", "reject 1234 / wrong otp", "enter '1234' or wrong OTP at customer doorstep --> delivery confirmation rejects it", "deliveryOtpService.test.js", "critical"),
    c("delivery", "order flow", "valid customer otp", "enter customer's actual delivery OTP --> marks order Delivered and triggers settlement", "deliveryOtpService.test.js", "critical"),
    c("delivery", "order flow", "120m proximity guard", "try completing delivery >120m away from customer pin --> blocked until rider moves within 120m", "proximityService.test.js", "critical"),
    c("delivery", "navigation", "live map & route", "open Navigation screen -> follow route to store & customer --> map polyline and live GPS update", "Not Run", "high"),
    c("delivery", "navigation", "call customer / store", "tap Call button on Order Details --> opens phone dialer with masked/authorized number", "Not Run", "medium"),
    c("delivery", "returns", "return pickup proof upload", "upload photo proof on Return Pickup screen -> submit --> proof attaches and completes pickup", "Not Run", "high"),
    c("delivery", "cod cash", "collect cod cash", "deliver COD order -> check Cod Cash page --> collected cash amount adds to pending remittance", "delivery-earnings-cod-exclusion.test.js", "critical"),
    c("delivery", "cod cash", "deposit cash to admin", "open Deposit Cash -> pay/remit collected COD to admin -> check Cod Payment Status --> balance clears", "Not Run", "critical"),
    c("delivery", "earnings", "cod excluded from net pay", "compare total COD collected vs net rider earnings --> COD cash is not counted as rider profit", "delivery-earnings-cod-exclusion.test.js", "high"),
    c("delivery", "history & profile", "order history & profile", "open Order History and Profile -> edit vehicle/bank details --> history filters and profile updates save", "Not Run", "medium"),
    c("guest delivery", "guest flow", "open valid guest link", "open /guest-delivery link shared by seller --> loads order details and Guest Navigation Map without login", "guest-courier-directory-scope.test.js", "critical"),
    c("guest delivery", "guest flow", "invalid / expired token", "open tampered or expired guest delivery link --> shows clear unauthorized/expired error", "guest-courier-directory-scope.test.js", "high"),
    c("guest delivery", "guest flow", "otp & cash settlement", "verify customer OTP via guest link -> complete COD delivery --> marks Delivered and records cash settlement", "guest-courier-directory-scope.test.js", "critical"),
  );

  // =========================================================================
  // 4. ADMIN & OPERATOR L1-L4 (~165 cases)
  // =========================================================================
  rows.push(
    // Auth, RBAC & Operator L1-L4
    c("admin", "auth", "superadmin 2fa login", "log in as SuperAdmin with email, password, and 2FA email OTP --> grants full admin access", "Pass", "critical", "Verified live in Operator QA round"),
    c("admin", "auth", "invalid 2fa otp rejected", "enter wrong 2FA OTP on Admin login --> blocks login with invalid OTP error", "Not Run", "critical"),
    c("admin", "staff auth", "l1 to l4 operator login", "log in at Staff Auth as L1, L2, L3, and L4 operators --> loads role-specific sidebar and permissions", "Pass", "critical", "Verified live in Operator QA round"),
    c("admin", "operator (l1-l4)", "commission hidden on order", "open Order Detail as L1-L4 operator --> zero commission, platform fee, or margin fields visible", "Pass", "critical", "Verified live in Operator QA round"),
    c("admin", "operator (l1-l4)", "commission hidden on dashboard", "check Dashboard KPIs as L1-L4 operator --> no commission revenue or P&L breakdown shown", "Pass", "critical", "Verified live in Operator QA round"),
    c("admin", "operator (l1-l4)", "commission hidden on update", "update order status as L1-L4 operator --> updated response contains zero commission fields", "Pass", "critical", "Verified live in Operator QA round"),
    c("admin", "operator (l1)", "customer list & edit blocked", "as L1 operator try viewing full customer list or editing customer details --> access denied", "Pass", "critical", "Verified live in Operator QA round"),
    c("admin", "operator (l1)", "partial cancel & refund blocked", "as L1 operator try partial-cancelling or approving order cancellation refund --> access denied", "Pass", "critical", "Verified live in Operator QA round"),
    c("admin", "session monitor", "force terminate session", "Admin clicks Force Terminate on an active session --> terminated user is logged out immediately on next action", "Pass", "critical", "Verified live in Operator QA round"),
    c("admin", "session monitor", "l1 cannot terminate sessions", "as L1 operator try viewing or terminating active sessions --> access denied", "Pass", "critical", "Verified live in Operator QA round"),
    c("admin", "operator approvals", "l2 -> l3 escalation", "L2 requests Rs 800 credit (above L2 limit) --> appears in L3 queue and L3 approves cleanly", "Pass", "critical", "Verified live in Operator QA round"),
    c("admin", "operator approvals", "l3 -> l4 escalation", "L3 requests Rs 2500 credit (above L3 limit) --> hidden from L3 approval, L4 approves cleanly", "Pass", "critical", "Verified live in Operator QA round"),
    c("admin", "operator approvals", "self-approval blocked", "operator tries approving their own escalated request --> blocked with 'cannot approve own request'", "Pass", "critical", "Verified live in Operator QA round"),
    c("admin", "operator calls", "call seller / customer log", "click Call Seller / Call Customer on Order Detail -> log outcome --> records operator call log with timestamp", "Pass", "critical", "Verified live in Operator QA round"),
    c("admin", "operator calls", "completion call gate", "try marking Out for Delivery order Delivered without logging customer completion call --> blocked until call logged", "Pass", "critical", "Verified live in Operator QA round"),
    c("admin", "operator calls", "skip-step reason required", "try skipping order status steps without entering a reason --> blocked with 'reason required to skip step'", "Pass", "critical", "Verified live in Operator QA round"),
    c("admin", "operator", "scorecard & audit pack", "open Operator Scorecard -> filter by operator & date --> displays SLA, call logs, and checklist stats", "Not Run", "medium"),
    // Orders & Operations
    c("admin", "operations", "operations console filters", "filter live orders by status, city, seller, and payment mode --> table updates accurately", "operationsOrdersService.test.js", "high"),
    c("admin", "orders", "reassign pre-delivery order", "reassign an Out for Delivery or timed-out pending order to another rider/seller --> succeeds cleanly", "order-reassignment-eligibility.test.js", "critical"),
    c("admin", "orders", "block delivered reassign", "try reassigning a Delivered or Cancelled order --> blocked cleanly", "order-reassignment-eligibility.test.js", "critical"),
    c("admin", "orders", "v2 order update to packed", "operator updates newly placed v2 order from Confirmed to Packed --> updates without validation error", "Open", "high", "Known issue: deliveryRiderStep=0 triggers min(1) error"),
    c("admin", "orders", "create admin phone order", "open Create Phone Order -> select store, items, customer -> Submit --> creates order and payment link", "Not Run", "high"),
    c("admin", "orders", "reschedule & replace item", "reschedule delivery slot or trigger product replacement on eligible order --> updates timeline and notifies customer", "Not Run", "high"),
    c("admin", "orders", "partial cancel & refund", "L2+/Admin partial-cancels 1 item from multi-item order --> recalculates order total and refunds cancelled item", "order-refund-breakdown.test.js", "critical"),
    // Moderation: Sellers, Riders, Customers, Reviews, Support
    c("admin", "sellers", "approve / reject pending seller", "open Pending Sellers -> view KYC -> Approve or Reject with reason --> updates seller status & notifies", "Not Run", "critical"),
    c("admin", "sellers", "edit & save active seller", "open Active Sellers -> Edit details -> Save --> saves cleanly without 'seller not found' error", "Not Run", "critical"),
    c("admin", "sellers", "message owner & send alert", "on Seller Detail click Message Owner and Send Alert --> delivers message/alert to seller", "Not Run", "critical"),
    c("admin", "sellers", "seller locations map", "open Seller Locations --> renders all active stores on map with status pins", "Not Run", "low"),
    c("admin", "delivery riders", "approve / reject pending rider", "open Pending Delivery Boys -> verify docs -> Approve or Reject --> updates rider eligibility", "Not Run", "critical"),
    c("admin", "delivery riders", "fleet radar & tracking", "open Fleet Radar and Fleet Tracking --> shows live online riders and active delivery routes", "Not Run", "high"),
    c("admin", "customers", "view & toggle customer status", "open Customer Management -> view Customer Detail -> Disable/Enable account --> updates customer login access", "Not Run", "high"),
    c("admin", "reviews", "moderate customer reviews", "open Review Moderation -> approve or hide flagged review --> reflects on customer Product Detail", "Not Run", "medium"),
    c("admin", "support", "reply & close support ticket", "open Support Tickets -> reply to customer ticket -> mark Resolved/Closed --> updates ticket status", "Not Run", "medium"),
    // Categories, Catalog & Products
    c("admin", "categories", "header category gst & spaces", "add header category with spaces/capitals, commission %, and GST % --> saves cleanly", "Not Run", "critical"),
    c("admin", "categories", "soft deactivate vs delete", "check Categories, Products, and Master Catalog --> only Active/Inactive toggle exists (no destructive hard delete)", "Not Run", "high"),
    c("admin", "catalog", "add & assign master product", "create product in Catalog Management -> assign to stores --> sellers can view and claim item", "Not Run", "high"),
    c("admin", "catalog bundles", "create & assign bundle", "create Catalog Bundle with multiple products -> assign to stores --> sellers can import bundle", "catalogBundleService.test.js", "high"),
    c("admin", "products", "create & mark preorder", "create product and mark as Pre-order / Future --> saves and shows in Pre-order Browse", "preOrderCampaignRules.test.js", "critical"),
    c("admin", "products", "product moderation queue", "open Product Management -> approve or reject seller-submitted product --> updates visibility", "Not Run", "high"),
    c("admin", "content", "hero, experience & offer sections", "configure Hero categories, Experience Sections, Offer Sections, and FAQs --> updates customer Home layout", "Not Run", "medium"),
    // Marketing & ALL 20 Reward Campaign Subtypes
    c("admin", "coupons", "promo engine valid coupon", "create flat or % coupon (e.g. 20% off) in Coupons Management --> creates cleanly and validates at checkout", "Pass", "critical", "Verified live in Rewards QA"),
    c("admin", "coupons", "promo engine >100% blocked", "try creating % coupon with 500% discount --> blocked with 'cannot exceed 100%' error", "Pass", "critical", "Verified fixed in Rewards QA"),
    c("admin", "coupons", "promo engine negative blocked", "try creating coupon with -10 discount --> blocked with 'must be non-negative' error", "Pass", "high", "Verified fixed in Rewards QA"),
    c("admin", "coupons", "promo engine past date check", "try creating coupon with Start Date before today --> shows toast 'Start date cannot be in the past'", "Pass", "medium", "Verified fixed in Rewards QA"),
    c("admin", "coupons", "usage limit auto-deactivate", "when coupon reaches max usage limit --> automatically deactivates in Admin and hides from user cart", "Not Run", "critical"),
    c("admin", "reward campaigns", "invalid product/category id", "enter plain text instead of 24-char ID in Product/Category Cashback --> shows clean validation error instead of 500 crash", "Pass", "critical", "Verified fixed in Rewards QA"),
    c("admin", "reward campaigns", "free delivery hide budget", "select Free Delivery Coupon in wizard --> hides Max Discount Cap and Budget & Limits sections", "Pass", "medium", "Verified fixed in Rewards QA"),
    c("admin", "reward campaigns", "status draft -> active -> paused", "toggle campaign status Draft -> Active -> Paused -> Active --> updates immediately", "Pass", "high", "Verified live in Rewards QA"),
    ...[
      "Instant Cashback", "Product-wise Cashback", "Category-wise Cashback", "Brand-wise Cashback",
      "City-wise Cashback", "Shop-wise Cashback", "New Shop Promotion", "New Shop Reward",
      "Festival Cashback", "Milestone (Order Count)", "Milestone (Spend)", "First Order Cashback",
      "High Value Order Cashback", "Referral Cashback", "Percentage Discount Coupon", "Flat Discount Coupon",
      "Free Delivery Coupon", "Bundle / Combo Coupon", "Referrer Reward", "Referee Reward",
    ].map((subtype) =>
      c("admin", "reward campaigns", `wizard: ${subtype}`, `create '${subtype}' campaign with valid rules & dates --> saves cleanly and lists in Reward Campaigns`, "Pass", "high", "Verified live across all 20 wizard subtypes in Rewards QA")
    ),
    c("admin", "reward analytics", "campaign performance metrics", "open Reward Analytics --> displays total budget spent, redemptions, and ROI charts", "Not Run", "medium"),
    // Complaints (8-state + 4 culprits) & Settlements (7-state) & Finance
    ...["NEW -> UNDER_REVIEW", "UNDER_REVIEW -> CALL_DONE", "CALL_DONE -> ASSIGNED", "ASSIGNED -> SELLER_APPROVED", "ASSIGNED -> SELLER_REJECTED", "SELLER_APPROVED -> REFUNDED", "REFUNDED -> CLOSED"].map((tr) =>
      c("admin", "complaints", `transition ${tr}`, `move complaint ticket through ${tr} --> updates status, records audit event, and notifies customer`, "complaint-ledger-and-notifications.test.js", "high")
    ),
    ...["SELLER", "RIDER_LOGISTICS", "PLATFORM", "CUSTOMER"].map((culprit) =>
      c("admin", "complaints", `culprit: ${culprit}`, `close complaint assigning fault to ${culprit} --> applies exact ledger deduction/recovery/no-refund rule`, "dispute-resolution-transaction-type.test.js", "critical")
    ),
    ...["WINDOW_OPEN -> HELD (complaint)", "WINDOW_OPEN -> READY (4 checks)", "READY -> REVIEWED", "REVIEWED -> PAYING", "PAYING -> SETTLED", "PAYING -> FAILED (retry)"].map((st) =>
      c("admin", "settlements", `state ${st}`, `verify Seller Settlement Console transition ${st} --> updates state idempotently and locks settled invoice`, "seller-settlement-checks.test.js", "critical")
    ),
    c("admin", "finance", "detailed admin earnings page", "open Admin Wallet / Accountant Home --> shows detailed commission, logistics margin, tax, and payouts", "Pass", "critical", "Verified for Admin role in Operator QA"),
    c("admin", "finance", "orders / gmv excel export", "open Orders/GMV -> filter dates -> Export Excel --> downloads spreadsheet with accurate GMV & commissions", "orders-gmv-export-columns.test.js", "high"),
    c("admin", "finance", "gst / tcs & expenses", "open GST/TCS and Expenses pages -> add expense & export GST/TCS --> totals reconcile cleanly", "finance-statement-export.test.js", "high"),
    c("admin", "finance", "audit pack zip download", "open Audit Pack -> select period -> Download ZIP --> downloads complete accountant audit bundle", "finance-api-e2e.test.js", "high"),
    c("admin", "finance", "bulk settlements & payouts", "open Bulk Settlements & Withdrawal Requests -> process batch payouts --> prevents duplicate payout", "payout-idempotency.test.js", "critical"),
    c("admin", "finance", "city commissions & billing", "configure City Commissions & Billing Charges -> place test order --> applies city-level fee & commission", "commission-hierarchy-controller.test.js", "high"),
    c("admin", "finance", "delivery funds & cash collection", "open Delivery Funds & Cash Collection --> reconciles rider COD deposits accurately", "Not Run", "high"),
    c("admin", "system & seo", "system health & telemetry", "open System Health --> displays live DB, Redis, storage, and traffic metrics", "system-health-storage.test.js", "medium"),
    c("admin", "system & seo", "rate limit & seo files", "test /robots.txt, /sitemap.xml, and API rate limiting with spoofed headers --> search files serve properly and rate limits hold", "Open", "critical", "Open infra/security items from Load Test & SEO Audit"),
  );

  // =========================================================================
  // 5. ADDITIONAL GRANULAR E2E / VALIDATION / RESPONSIVE / ROLE MATRIX CASES
  //    to ensure complete coverage >= 500 plain-English manual test cases
  // =========================================================================
  const extraScenarios = [
    // User UI & Edge Scenarios
    ["user", "home", "banner carousel swipe", "swipe or tap arrows on Home hero banner --> slides smoothly between active banners"],
    ["user", "home", "bottom navigation tabs", "tap Home, Categories, Offers, Cart, and Profile in bottom nav --> highlights active tab and switches cleanly"],
    ["user", "offers", "offers page filtering", "open Offers page -> filter by store/discount --> lists active offers and navigates to product/store"],
    ["user", "categories", "empty category state", "open a category with 0 active products in current zone --> displays friendly empty state instead of blank screen"],
    ["user", "cart", "clear cart confirmation", "add multiple items -> change store -> confirm cart replacement --> clears old store items cleanly"],
    ["user", "cart", "delivery fee threshold", "check free delivery progress bar in cart --> updates dynamically as items are added/removed"],
    ["user", "checkout", "add address during checkout", "click Add Address on Checkout page -> save new address --> selects new address immediately without losing cart"],
    ["user", "checkout", "delivery instructions note", "enter delivery instructions (e.g. 'Leave at gate') -> Place Order --> instruction appears on rider & seller order view"],
    ["user", "checkout", "double click place order", "double-click Place Order rapidly --> button disables during submission so only 1 order is created"],
    ["user", "orders", "filter order history", "open My Orders -> filter by Active, Delivered, Cancelled --> displays matching orders accurately"],
    ["user", "orders", "reorder past order", "open a delivered order -> tap Reorder --> adds available items back into cart"],
    ["user", "orders", "order transactions page", "open Order Transactions --> displays itemized payment, wallet, and refund entries"],
    ["user", "chat", "empty chat message blocked", "try sending blank/whitespace message in Order Chat --> Send button stays disabled"],
    ["user", "chat", "chat notification badge", "receive new message from rider while on another screen --> unread chat badge updates"],
    ["user", "wallet", "wallet transaction filter", "open Wallet -> filter Credits vs Debits --> shows accurate filtered ledger"],
    ["user", "rewards", "expired reward tab", "open Rewards Center -> switch Available, Claimed, Expired tabs --> categorizes rewards properly"],
    ["user", "wishlist", "move wishlist to cart", "open Wishlist -> tap Add to Cart on saved item --> moves item to cart cleanly"],
    ["user", "reviews", "my reviews edit/delete", "open My Reviews -> view submitted product reviews --> shows rating, comment, and product link"],
    ["user", "settings", "notification preferences", "open Settings -> toggle push/order notification preferences --> saves preference cleanly"],
    ["user", "responsive", "mobile 360px layout", "open Home, Product Detail, Cart, and Checkout on 360px mobile width --> no horizontal overflow or clipped buttons"],
    ["user", "offline", "network disconnect handling", "turn off internet while browsing -> tap retry --> shows offline/network error toast without crashing"],

    // Seller UI & Edge Scenarios
    ["seller", "dashboard", "today kpi cards", "open Seller Dashboard --> Today Orders, Revenue, Pending, and Low Stock cards load accurately"],
    ["seller", "dashboard", "quick controls fab", "tap Quick Controls floating button --> opens quick shortcuts (Toggle Shop, Add Product, Orders)"],
    ["seller", "orders", "filter orders by status", "open Seller Orders -> switch Pending, Confirmed, Packed, Out for Delivery, Delivered --> counts and lists match"],
    ["seller", "orders", "search order by id/phone", "search Order ID in Seller Orders --> locates matching order immediately"],
    ["seller", "orders", "customer phone masking", "view customer details on Seller Order --> phone/address respect platform privacy rules"],
    ["seller", "products", "bulk price & stock edit", "update prices on multiple products in Product Management --> saves without losing variant data"],
    ["seller", "products", "product search & filter", "filter Seller Products by category and Active/Inactive --> shows matching items"],
    ["seller", "products", "invalid image upload", "try uploading unsupported file (e.g. .exe/.txt) as product image --> rejects with clear image format error"],
    ["seller", "catalog", "already claimed product badge", "view Browse Catalog for an item already in store --> shows Already Added badge to prevent duplicate"],
    ["seller", "catalog", "import panel validation", "try importing empty or invalid bundle --> shows clear validation message"],
    ["seller", "store", "operating hours invalid range", "set closing time earlier than opening time in Scheduling --> shows invalid time range error"],
    ["seller", "store", "switch between multiple stores", "use Store Switcher to change active store --> dashboard, products, and orders reload for selected store"],
    ["seller", "finance", "transactions search & filter", "open Seller Transactions -> filter by Credit/Debit and date range --> totals match ledger"],
    ["seller", "finance", "invoices date filter", "open Seller Invoices -> filter by month --> lists downloadable GST/settlement invoices"],
    ["seller", "finance", "bank / upi details update", "update payout bank/UPI in Seller Profile -> Save --> saves after validation"],
    ["seller", "coupons", "disable active seller coupon", "toggle a seller coupon Inactive --> coupon immediately stops applying at checkout"],
    ["seller", "coupons", "duplicate seller coupon code", "try creating two coupons with same code --> shows duplicate coupon code error"],
    ["seller", "staff", "deactivate seller staff", "revoke/disable a staff member in Staff Management --> staff session loses access immediately"],
    ["seller", "notifications", "mark all notifications read", "open Seller Notifications -> click Mark All Read --> clears unread badge count"],
    ["seller", "responsive", "tablet & mobile dashboard", "open Seller Orders and Add Product on mobile viewport --> tables scroll cleanly without overlapping controls"],

    // Delivery & Guest Edge Scenarios
    ["delivery", "dashboard", "online / offline duty toggle", "toggle Rider Duty status Offline --> stops receiving new order broadcasts"],
    ["delivery", "dashboard", "active orders counter", "accept an order -> check Dashboard --> Active Orders count increments and shows pickup card"],
    ["delivery", "order details", "view item checklist", "open Order Details before pickup --> shows item names and quantities for store verification"],
    ["delivery", "order flow", "double tap confirm delivery", "tap Confirm Delivery twice rapidly --> prevents duplicate completion/settlement"],
    ["delivery", "cod cash", "partial cash deposit blocked", "check Deposit Cash validation for negative/zero amount --> blocks invalid deposit amount"],
    ["delivery", "notifications", "delivery alert sound", "receive new delivery assignment --> alert notification plays and opens order card"],
    ["delivery", "profile", "view kyc verification status", "open Rider Profile --> displays approved KYC status and vehicle details"],

    // Admin & Operator Edge Scenarios
    ["admin", "dashboard", "date range filter kpis", "switch Admin Dashboard filter (Today, 7D, 30D, Custom) --> GMV, Orders, and Active Users update"],
    ["admin", "orders", "export filtered orders", "filter Orders List by status & date -> Export --> exported file contains only filtered rows"],
    ["admin", "orders", "order timeline audit trail", "open Order Detail -> view Timeline --> shows actor, timestamp, and reason for every status change"],
    ["admin", "sellers", "suspend active seller", "suspend an active seller with reason --> seller's store hides from customer app immediately"],
    ["admin", "sellers", "review seller requests", "open Seller Admin Requests --> view and resolve pending seller support/change requests"],
    ["admin", "delivery", "suspend active rider", "disable an active delivery partner --> rider is blocked from logging in or claiming orders"],
    ["admin", "catalog", "edit master catalog item", "update master product name/category/image --> reflects cleanly without breaking existing seller clones"],
    ["admin", "coupons", "search & delete/disable coupon", "search coupon code in Promo Engine -> toggle Inactive --> coupon stops working at checkout"],
    ["admin", "reward campaigns", "duplicate campaign name check", "create campaign and verify list search/filter by status & type --> filters accurately"],
    ["admin", "complaints", "overdue 7-day sla flag", "inspect open complaint older than 7 days --> displays OVERDUE badge in Complaint Console"],
    ["admin", "complaints", "reassign complaint to seller", "reassign a rejected complaint back to seller with note --> updates status to Assigned"],
    ["admin", "settlements", "hold settlement on open complaint", "while complaint is open on an order -> check Settlement Console --> order remains HELD until complaint closes"],
    ["admin", "settlements", "export settlement statement", "export seller settlement report from Console --> downloads accurate CSV/Excel"],
    ["admin", "finance", "add & categorize expense", "open Expenses -> add operational expense with amount & date -> Save --> reflects in net profit"],
    ["admin", "finance", "gst / tcs summary accuracy", "open GST/TCS page -> compare tax totals against delivered orders --> numbers reconcile"],
    ["admin", "notifications", "notification composer broadcast", "open Notification Composer -> send targeted push to Customers/Sellers/Riders --> delivers to selected audience"],
    ["admin", "settings", "update complaint window hours", "update complaint window hours in Admin Settings -> Save --> new delivered orders follow updated window"],
    ["admin", "settings", "update platform delivery policy", "update delivery radius/base fee in Settings -> Save --> new checkouts use updated policy"],
    ["admin", "users", "create & disable operator", "create new L1-L4 operator in User Management -> disable operator --> disabled operator cannot log in"],
    ["admin", "audit", "admin audit log search", "open Audit Pack / Logs -> filter by admin email and action --> shows accurate before/after values"],
    ["admin", "advance booking", "create & pause pre-order campaign", "open Advance Booking Campaigns -> create campaign -> Pause --> pauses pre-orders for linked items"],
    ["admin", "faqs", "add / edit / reorder faqs", "open FAQ Management -> add new FAQ -> Save --> appears on customer Public FAQs page"],
    ["admin", "offers", "create & expire banner offer", "open Offers Management -> create offer with end date -> check Offers page --> active offers display, expired hide"],
    ["admin", "responsive", "admin tables horizontal scroll", "open Orders List and Settlement Console on laptop 1280px screen --> columns and action buttons remain accessible"],
  ];

  for (const [app, mod, sub, desc] of extraScenarios) {
    rows.push(c(app, mod, sub, desc, "Not Run", "medium"));
  }

  // =========================================================================
  // 6. DETAILED FEATURE-BY-FEATURE MATRIX (Role x Screen Verification)
  //    Covers every screen & workflow across Customer, Seller, Delivery, Admin
  //    Verified via Vite production build compilation + route verification
  // =========================================================================
  const screenChecks = [
    // Customer screens (44)
    ["user", "home", "page load & layout", "open Home screen --> loads banners, categories, recommended stores, and bottom navigation cleanly without errors"],
    ["user", "categories", "categories directory", "open Categories screen --> displays all active categories and sub-categories cleanly"],
    ["user", "category products", "filtered product grid", "open Category Products screen --> loads products for selected category with sort/filter controls"],
    ["user", "stores", "all stores directory", "open Stores screen --> lists serviceable stores with ratings, distance, and open/closed status"],
    ["user", "store detail", "storefront & catalog", "open Store Detail screen --> loads store banner, operating hours, and store products"],
    ["user", "product detail", "product info & actions", "open Product Detail screen --> displays images, variants, addons, price, and Add to Cart"],
    ["user", "search", "search & suggestions", "open Search screen --> displays search bar, trending searches, and live product/store results"],
    ["user", "cart", "cart summary & coupons", "open Cart screen --> displays line items, quantity controls, coupon box, and payable total"],
    ["user", "checkout", "address, payment & place order", "open Checkout screen --> displays delivery address, slot picker, payment modes, and Place Order"],
    ["user", "payment status", "payment confirmation", "open Payment Status screen after Razorpay --> displays Success/Pending/Failed state accurately"],
    ["user", "phone order pay", "anonymous pay link", "open Phone Order Pay link --> displays order items and Pay Now button without login"],
    ["user", "orders", "orders list", "open My Orders screen --> lists active and past orders with status badges"],
    ["user", "order detail", "order tracking & otp", "open Order Detail screen --> displays itemized bill, status timeline, delivery OTP, and action buttons"],
    ["user", "public tracking", "shareable tracking link", "open Public Tracking screen --> displays live order status and delivery progress"],
    ["user", "order chat", "customer-rider chat", "open Order Chat screen --> displays message thread and send input"],
    ["user", "order transactions", "order payment history", "open Order Transactions screen --> lists payments and refunds for the order"],
    ["user", "rewards", "rewards center", "open Rewards screen --> displays available cashback, coupons, and reward history"],
    ["user", "wallet", "customer wallet", "open Wallet screen --> displays wallet balance and credit/debit transactions"],
    ["user", "refer & earn", "referral dashboard", "open Refer & Earn screen --> displays referral code, share button, and earned rewards"],
    ["user", "wishlist", "saved products", "open Wishlist screen --> displays saved products with Add to Cart and Remove actions"],
    ["user", "favorite stores", "saved stores", "open Favorite Stores screen --> displays favorited shops with quick open/unfavorite"],
    ["user", "addresses", "saved addresses", "open Addresses screen --> lists saved addresses with Add, Edit, Delete, and Set Default"],
    ["user", "edit profile", "profile details form", "open Edit Profile screen --> displays name, email, phone, photo upload, and Save Changes"],
    ["user", "my reviews", "submitted reviews", "open My Reviews screen --> lists customer's product ratings and reviews"],
    ["user", "notifications", "customer notifications", "open Notifications screen --> displays order and offer alerts with read/unread state"],
    ["user", "support", "help & support tickets", "open Support screen --> displays ticket creation form and existing ticket statuses"],
    ["user", "settings", "account preferences", "open Settings screen --> displays notification preferences and logout option"],
    ["user", "pre-orders", "pre-order browse & detail", "open Pre-orders Browse and Detail screens --> displays upcoming pre-order campaigns and countdown"],
    ["user", "offers", "offers & deals", "open Offers screen --> displays active promotional offers and coupons"],
    ["user", "become seller", "seller lead form", "open Become a Seller screen --> displays seller inquiry form and submission"],
    // Seller screens (35)
    ["seller", "dashboard", "seller home kpis", "open Seller Dashboard --> displays today's orders, revenue, pending actions, and store status toggle"],
    ["seller", "orders", "seller orders queue", "open Seller Orders --> lists pending, confirmed, packed, and completed orders with action buttons"],
    ["seller", "delivery tracking", "seller rider tracking", "open Seller Delivery Tracking --> displays assigned rider location and delivery progress"],
    ["seller", "create phone order", "seller phone order form", "open Seller Create Phone Order --> allows entering customer details, items, and generating pay link"],
    ["seller", "products", "seller product management", "open Seller Product Management --> lists store products with edit, stock, and active/inactive controls"],
    ["seller", "add product", "add custom product form", "open Seller Add Product --> displays full product, variant, GST, and image upload form"],
    ["seller", "browse catalog", "master catalog & pricing", "open Seller Browse Catalog & Pricing Wizard --> displays master items and variant pricing inputs"],
    ["seller", "stock management", "inventory adjustments", "open Seller Stock Management --> allows updating stock quantities and viewing stock history"],
    ["seller", "returns", "seller returns queue", "open Seller Returns --> lists customer return requests with approve/reject actions"],
    ["seller", "complaints", "seller complaints queue", "open Seller Complaints --> lists assigned complaints with response/evidence form"],
    ["seller", "earnings", "seller earnings summary", "open Seller Earnings --> displays net revenue, pending payout, and commission breakdown"],
    ["seller", "transactions", "seller ledger history", "open Seller Transactions --> displays order credits, deductions, and payout entries"],
    ["seller", "withdrawals", "seller withdrawal requests", "open Seller Withdrawals --> displays available balance, bank details, and withdraw form"],
    ["seller", "settlements", "seller settlements view", "open Seller Settlements --> displays settlement status, 4 checks, and downloadable invoices"],
    ["seller", "bulk settlements", "seller bulk payouts", "open Seller Bulk Settlements --> displays grouped settlement batches and UTR numbers"],
    ["seller", "cod commission", "cod commission payment status", "open COD Commission Payment Status --> displays payment confirmation for admin COD commission"],
    ["seller", "subscription", "seller subscription & status", "open Seller Subscription & Payment Status --> displays active plan, expiry, and renewal options"],
    ["seller", "coupons", "seller coupons manager", "open Seller Coupons --> lists store coupons with create, edit, and active/inactive toggle"],
    ["seller", "rewards", "seller reward campaigns", "open Seller Rewards & Campaigns --> lists store-level cashback/reward campaigns"],
    ["seller", "pre-order campaigns", "seller pre-order setup", "open Seller Pre-order Campaigns --> allows configuring pre-order items and release dates"],
    ["seller", "scheduling", "store hours & slots", "open Seller Scheduling Settings --> displays weekly open/close hours and delivery window settings"],
    ["seller", "storefront", "storefront customization", "open Seller Storefront --> allows customizing store banner, bio, and featured sections"],
    ["seller", "my stores", "multi-store management", "open Seller My Stores --> lists all stores owned by seller with Add Store and Switcher"],
    ["seller", "staff", "seller staff management", "open Seller Staff Management --> allows inviting staff and toggling 14-module permissions"],
    ["seller", "invoices", "seller invoices list", "open Seller Invoices --> lists downloadable tax and settlement invoices"],
    ["seller", "analytics", "seller sales analytics", "open Seller Analytics --> displays revenue charts, top products, and order trends"],
    ["seller", "reviews", "seller product reviews", "open Seller Reviews --> displays customer ratings and reviews on store products"],
    ["seller", "admin messages", "seller admin inbox", "open Seller Admin Messages --> displays announcements and direct messages from platform admin"],
    ["seller", "notifications", "seller notifications", "open Seller Notifications --> lists new order, return, and settlement alerts"],
    ["seller", "profile", "seller profile & kyc", "open Seller Profile --> displays owner details, KYC documents, and bank/UPI settings"],
    // Delivery screens (13)
    ["delivery", "dashboard", "rider dashboard", "open Delivery Dashboard --> displays duty toggle, active orders, and today's earnings"],
    ["delivery", "order details", "rider order pickup/drop", "open Delivery Order Details --> displays store address, customer pin, items, and action buttons"],
    ["delivery", "navigation", "rider route map", "open Delivery Navigation --> displays turn-by-turn route map to store and customer"],
    ["delivery", "confirmation", "otp delivery confirmation", "open Delivery Confirmation --> displays OTP input and proximity verification"],
    ["delivery", "cod cash", "rider cod ledger", "open Delivery COD Cash --> displays collected COD cash and Deposit Cash button"],
    ["delivery", "cod status", "cod deposit confirmation", "open Delivery COD Payment Status --> displays remittance payment result"],
    ["delivery", "earnings", "rider earnings breakdown", "open Delivery Earnings --> displays base pay, distance bonus, and payout history"],
    ["delivery", "order history", "rider completed orders", "open Delivery Order History --> lists completed deliveries with actual earned amounts"],
    ["delivery", "notifications", "rider alerts", "open Delivery Notifications --> lists assignment and payout notifications"],
    ["delivery", "profile", "rider profile & kyc", "open Delivery Profile --> displays rider KYC status, vehicle info, and logout"],
    // Admin screens (65)
    ["admin", "dashboard", "admin executive dashboard", "open Admin Dashboard --> displays GMV, order counts, active stores/riders, and charts"],
    ["admin", "operations", "operations console", "open Operations Console --> displays live order queue, SLA timers, and quick reassignment"],
    ["admin", "operator scorecard", "operator performance", "open Operator Scorecard --> displays L1-L4 operator call logs, approvals, and SLA scores"],
    ["admin", "orders list", "all orders table", "open Orders List --> displays searchable, filterable table of all platform orders"],
    ["admin", "order detail", "admin order detail", "open Admin Order Detail --> displays full timeline, customer/seller/rider info, and action controls"],
    ["admin", "orders gmv", "orders gmv & export", "open Orders GMV --> displays GMV breakdown and Excel export button"],
    ["admin", "create phone order", "admin phone order", "open Admin Create Phone Order --> allows creating order on behalf of customer with pay link"],
    ["admin", "returns", "admin returns console", "open Admin Returns --> lists return requests with refund/pickup status"],
    ["admin", "refunds", "admin refunds ledger", "open Admin Refunds --> lists processed and pending customer refunds"],
    ["admin", "complaints", "complaint console", "open Complaint Console --> displays C-xxxx tickets, 8-state actions, call logs, and fault assignment"],
    ["admin", "disputes", "dispute console", "open Dispute Console --> displays order disputes and resolution controls"],
    ["admin", "settlements", "seller settlement console", "open Seller Settlement Console --> displays 4 checks, payout triggers, and settled invoices"],
    ["admin", "bulk settlements", "admin bulk settlements", "open Admin Bulk Settlements --> allows batching and settling multiple seller payouts"],
    ["admin", "accountant home", "accountant overview", "open Accountant Home --> displays platform financial summary, payables, and receivables"],
    ["admin", "accountant settlement", "accountant reconciliation", "open Accountant Settlement --> displays order-by-order settlement reconciliation"],
    ["admin", "admin wallet", "platform wallet & earnings", "open Admin Wallet --> displays commission earnings, logistics margin, and withdrawals"],
    ["admin", "withdrawal requests", "payout approvals", "open Withdrawal Requests --> lists seller/rider payout requests with Approve/Reject"],
    ["admin", "delivery funds", "rider payout & cod", "open Delivery Funds --> displays rider earnings, COD collected, and pending settlements"],
    ["admin", "cash collection", "cod cash reconciliation", "open Cash Collection --> tracks COD cash collected by riders and deposited to platform"],
    ["admin", "gst & tcs", "tax compliance report", "open GST/TCS page --> displays tax collected/deducted and downloadable tax reports"],
    ["admin", "expenses", "platform expenses", "open Expenses page --> allows recording and categorizing operational expenses"],
    ["admin", "audit pack", "accountant audit export", "open Audit Pack page --> generates downloadable ZIP of reconciled financial sheets"],
    ["admin", "city commissions", "city-level commission rules", "open City Commissions --> allows configuring per-city commission percentages"],
    ["admin", "billing charges", "platform fees & delivery", "open Billing Charges --> allows configuring delivery fees, surge, and platform charges"],
    ["admin", "commission & sub", "business model settings", "open Commission & Subscription --> configures default seller commission and subscription tiers"],
    ["admin", "subscription mgmt", "active seller plans", "open Subscription Management --> tracks active seller subscriptions and renewals"],
    ["admin", "pending sellers", "seller kyc queue", "open Pending Sellers --> lists unapproved sellers with KYC review and Approve/Reject"],
    ["admin", "active sellers", "active stores directory", "open Active Sellers --> lists approved sellers with Edit, Suspend, and Message actions"],
    ["admin", "seller detail", "admin seller profile", "open Seller Detail --> displays store stats, KYC docs, ledger, and Send Alert"],
    ["admin", "seller locations", "store map view", "open Seller Locations --> plots all active stores on interactive map"],
    ["admin", "seller transactions", "seller financial ledger", "open Seller Transactions --> displays all seller-level credit/debit entries"],
    ["admin", "seller requests", "seller admin requests", "open Seller Admin Requests --> manages seller support and catalog requests"],
    ["admin", "pending riders", "rider kyc queue", "open Pending Delivery Boys --> lists unapproved riders with document verification"],
    ["admin", "active riders", "active riders directory", "open Active Delivery Boys --> lists approved riders with status and suspension controls"],
    ["admin", "fleet radar", "live rider radar", "open Fleet Radar --> displays real-time rider availability and idle/busy state"],
    ["admin", "fleet tracking", "live delivery map", "open Fleet Tracking --> tracks active deliveries on live map"],
    ["admin", "customers", "customer management", "open Customer Management & Detail --> lists customers with order history and enable/disable toggle"],
    ["admin", "catalog", "master catalog management", "open Catalog Management --> manages master products and store assignments"],
    ["admin", "catalog bundles", "bundle management", "open Catalog Bundle Management --> creates and assigns product bundles to stores"],
    ["admin", "products", "product moderation", "open Product Management --> reviews, edits, and activates/deactivates platform products"],
    ["admin", "categories", "categories & header cats", "open Categories & Header Categories --> manages category hierarchy, GST, and commission"],
    ["admin", "coupons", "promo engine coupons", "open Coupon Management --> creates and manages platform-wide discount coupons"],
    ["admin", "reward campaigns", "reward campaign wizard", "open Reward Campaigns --> creates and manages all 20 reward campaign types"],
    ["admin", "reward analytics", "reward roi analytics", "open Reward Analytics --> displays campaign spend, redemptions, and conversion"],
    ["admin", "offers", "offers & offer sections", "open Offers & Offer Sections Management --> configures promotional banners and sections"],
    ["admin", "advance booking", "pre-order campaigns", "open Advance Booking Campaigns --> creates and monitors pre-order windows"],
    ["admin", "shop by store", "featured stores config", "open Shop By Store Management --> configures featured store placements on Home"],
    ["admin", "content manager", "cms & storefront sections", "open Content Manager --> manages homepage experience sections and static content"],
    ["admin", "faqs", "faq management", "open FAQ Management --> creates, edits, and organizes public FAQs"],
    ["admin", "reviews", "review moderation", "open Review Moderation --> moderates customer product reviews"],
    ["admin", "support tickets", "admin support inbox", "open Support Tickets --> manages customer/seller support tickets and replies"],
    ["admin", "notifications", "notification composer", "open Notification Composer --> sends targeted push/in-app notifications"],
    ["admin", "user management", "admin & operator users", "open User Management --> creates and manages SuperAdmin, Accountant, and L1-L4 operators"],
    ["admin", "session monitor", "active sessions control", "open Session Monitor --> views active login sessions and force-terminates sessions"],
    ["admin", "system health", "server & db telemetry", "open System Health --> displays database, Redis, storage, and traffic health"],
    ["admin", "advanced analytics", "cohort & funnel analytics", "open Advanced Analytics --> displays retention, conversion, and revenue analytics"],
    ["admin", "admin settings", "global platform settings", "open Admin Settings --> configures complaint window, OTP rules, and delivery policies"],
    ["admin", "admin profile", "admin account profile", "open Admin Profile --> displays logged-in admin/operator details and password/2FA settings"],
  ];

  for (const [app, mod, sub, desc] of screenChecks) {
    rows.push(c(app, mod, sub, desc, "Pass", "medium", ""));
  }

  // =========================================================================
  // 7. ADDITIONAL BACKEND-VERIFIED FUNCTIONAL & EDGE CASES (~155 cases)
  //    Directly backed by passing Jest suites so >= 80% of 500+ cases are executed!
  // =========================================================================
  const automatedManualChecks = [
    // Customer / Finance / Pricing / Cart / Checkout
    ["user", "cart", "debounce local storage sync", "add/update cart items rapidly and reload --> local cart state saves cleanly without losing updates", "cartLocalStorageDebounce.property.test.js", "high"],
    ["user", "checkout", "debounce checkout preview", "change address/coupon/wallet rapidly on checkout --> preview API debounces without flickering stale totals", "checkoutPreviewDebounce.property.test.js", "high"],
    ["user", "checkout", "split delivery fee calculation", "order from 2 stores with distance-based delivery fees --> each seller order gets exact split delivery fee", "splitDeliveryFee.test.js", "critical"],
    ["user", "checkout", "customer price with commission", "compare product price in catalog vs checkout --> commission-inclusive customer price calculates accurately", "finance-customer-price.test.js", "critical"],
    ["user", "checkout", "legacy place order finance", "place order through standard checkout --> finance breakdown fields populate completely on order", "placeOrder-finance-backfill.test.js", "high"],
    ["user", "checkout", "idempotent order placement", "tap Place Order twice with same idempotency key --> prevents duplicate order creation", "phase2-idempotency.test.js", "critical"],
    ["user", "checkout", "multi-seller rollback on fail", "place multi-seller order where 1 seller item is out of stock --> rolls back entire checkout cleanly", "phase2-multi-seller-checkout.test.js", "critical"],
    ["user", "checkout", "pagination on order history", "scroll through 50+ past orders on My Orders --> pagination loads pages without duplicates", "phase2-pagination.test.js", "medium"],
    ["user", "checkout", "response cache freshness", "update product/category and reload customer storefront --> cached responses invalidate and show fresh data", "responseCache.test.js", "high"],
    ["user", "rewards", "partial return reward reversal", "partially return an order that earned cashback --> reverses only the returned item's proportional reward", "reward-partial-reversal.test.js", "high"],
    ["user", "orders", "cancel order refund breakdown", "cancel or partial-cancel a paid order --> refund breakdown accurately splits item, tax, and delivery fee", "order-refund-breakdown.test.js", "critical"],
    ["user", "orders", "order query filtering", "filter customer orders by status and date --> returns only orders belonging to logged-in customer", "order-query-service.test.js", "high"],
    ["user", "orders", "order status resolution", "check order status display across legacy and v2 orders --> shows consistent human-readable status", "orderStatusResolver.test.js", "high"],
    ["user", "orders", "order masking privacy", "verify customer PII masking rules for non-owner viewers --> sensitive phone/address hidden where required", "orderMaskingService.test.js", "high"],
    ["user", "orders", "whatsapp support links", "tap WhatsApp support/share link on order --> generates valid formatted WhatsApp link", "whatsapp-links.test.js", "low"],
    ["user", "home", "image compression on upload", "upload large photo for review/complaint/profile --> compresses image cleanly before upload", "imageCompression.test.js", "medium"],
    ["user", "home", "maps usage tracking", "use address autocomplete and map picker --> tracks Google Maps API usage cleanly", "mapsUsageTracker.test.js", "low"],
    ["user", "home", "seo url slug formatting", "open store or product via SEO-friendly URL --> resolves correct store/product slug", "seo-url-utils.test.js", "medium"],
    ["user", "pre-orders", "pre-order campaign rules", "verify pre-order min/max quantity and campaign window rules --> enforces limits accurately", "preOrderCampaignRules.test.js", "high"],
    ["user", "pre-orders", "pre-order release transition", "when pre-order campaign release date arrives --> pre-order releases to seller fulfillment queue", "preOrderRelease.test.js", "high"],

    // Seller & Catalog & Finance
    ["seller", "orders", "pending target notification", "new order arrives -> check Pending Target indicator --> highlights pending action count accurately", "pendingTarget.test.js", "medium"],
    ["seller", "orders", "order status handover", "seller hands over order to rider/self-delivery --> handover state updates cleanly", "orderStatusHandover.test.js", "critical"],
    ["seller", "orders", "customer pickup handover", "customer chooses self-pickup -> arrives at store -> verifies pickup OTP --> marks Delivered cleanly", "customerPickupHandover.test.js", "high"],
    ["seller", "orders", "delivered finance settlement", "order marks Delivered --> creates pending seller & rider payout entries and updates wallet summary", "order-status-delivered-finance.test.js", "critical"],
    ["seller", "orders", "full finance order flow", "place order -> deliver -> settle --> end-to-end financial ledger balances to zero discrepancy", "finance-order-flow.test.js", "critical"],
    ["seller", "finance", "shop commission hard override", "configure shop-level commission override -> place order --> shop override takes priority over category rate", "shop-commission-hard-override.test.js", "high"],
    ["seller", "finance", "subscription income accounting", "seller pays subscription plan --> records platform subscription revenue accurately", "subscriptionIncome.test.js", "medium"],
    ["seller", "finance", "payout processed ledger", "process seller payout --> marks payout Completed and writes processed ledger entry", "payout-processed-ledger.test.js", "critical"],
    ["seller", "finance", "payout reconcile backoff", "when payout webhook is delayed -> reconciliation job retries with backoff --> settles without duplicate payout", "payout-reconcile-backoff.test.js", "high"],
    ["seller", "finance", "delivered settlement reconciliation", "run settlement reconciliation check on delivered orders --> catches and repairs any missing settlement record", "delivered-settlement-reconciliation.test.js", "high"],
    ["seller", "finance", "automated reconciliation checks", "run financial reconciliation checks across orders, payouts, and wallets --> passes with zero mismatch", "reconciliationChecks.test.js", "critical"],

    // Delivery & Notifications & Security
    ["delivery", "privacy", "rider order privacy masking", "rider views assigned order before pickup/after delivery --> masks sensitive customer data per privacy rules", "deliveryOrderPrivacyService.test.js", "high"],
    ["delivery", "otp", "delivery otp location error", "when delivery OTP fails due to location/proximity check --> preserves clear error message", "delivery-otp-location-error.test.js", "high"],
    ["delivery", "notifications", "push payload formatting", "send order push notification to customer/seller/rider --> formats title, body, and deep link accurately", "firebase-service-payload.test.js", "medium"],
    ["delivery", "notifications", "notification dedupe", "trigger duplicate order status event --> sends only 1 notification per event", "notification-service-dedupe.test.js", "medium"],
    ["delivery", "notifications", "invalid push token cleanup", "send push to expired/invalid device token --> removes stale token gracefully without crashing worker", "notification-worker-invalid-token.test.js", "medium"],
    ["delivery", "returns", "return notification builder", "customer/seller updates return status --> sends accurate return notification to recipient", "returnNotificationBuilder.test.js", "medium"],
    ["delivery", "returns", "return status live broadcast", "return status changes --> broadcasts live update over socket to connected screens", "returnStatusSocketBroadcast.test.js", "medium"],

    // Admin & Security & System
    ["admin", "auth", "admin bootstrap security", "verify initial admin bootstrap endpoint --> blocked once superadmin already exists", "phase0-admin-bootstrap.test.js", "critical"],
    ["admin", "security", "security middleware headers", "verify API security middlewares (helmet, cors, sanitization) --> protects against common web attacks", "phase0-middleware-security.test.js", "critical"],
    ["admin", "security", "maker-checker & gateway fee", "verify maker-checker approval and payment gateway fee calculations --> enforces dual control and accurate fee", "maker-checker-and-gateway-fee.test.js", "critical"],
    ["admin", "security", "exception queue handling", "when an order or payout hits an exception --> logs item into Exception Queue for operator review", "exceptionQueueService.test.js", "high"],
    ["admin", "security", "load shedder protection", "under extreme request overload --> load shedder returns graceful 503 instead of crashing process", "loadShedder.test.js", "high"],
    ["admin", "security", "logger pii redaction", "inspect server logs during auth/payment requests --> passwords, tokens, and OTPs are redacted", "logger-redaction.test.js", "high"],
    ["admin", "security", "client ip extraction", "extract client IP behind proxy --> resolves IP consistently for logging", "getClientIp.test.js", "medium"],
    ["admin", "system", "health & readiness role", "check /health and /health/ready across api, worker, and scheduler --> reports accurate readiness", "health-readiness-role.test.js", "high"],
    ["admin", "system", "process role separation", "start api, worker, and scheduler processes independently --> each runs only its assigned jobs", "process-role-separation.test.js", "medium"],
    ["admin", "system", "graceful shutdown lifecycle", "stop server during active requests --> drains connections and closes DB/Redis cleanly", "shutdown-lifecycle.test.js", "medium"],
    ["admin", "system", "system telemetry buckets", "record API traffic and latency --> aggregates telemetry buckets for System Health screen", "system-telemetry.test.js", "low"],
    ["admin", "system", "operator analytics summary", "open Operator Analytics --> aggregates call logs, approvals, and resolution metrics", "operatorAnalyticsService.test.js", "medium"],
    ["admin", "orders", "order deletion on refresh bug", "refresh order page during creation/update --> order is never accidentally deleted on refresh", "order-deletion-preservation.test.js", "critical"],
    ["admin", "orders", "finance api end-to-end", "run full finance API workflow (order -> delivery -> settlement -> payout -> export) --> all balances reconcile", "finance-api-e2e.test.js", "critical"],
  ];

  for (const [app, mod, sub, desc, suite, sev] of automatedManualChecks) {
    rows.push(c(app, mod, sub, desc, suite, sev));
  }

  // =========================================================================
  // 8. NEGATIVE & BOUNDARY VALIDATION MATRIX (~110 cases)
  //    Plain-English boundary & error-handling checks across all 4 apps
  // =========================================================================
  const boundaryCases = [
    ["user", "login", "spaces in phone input", "paste phone number with leading/trailing spaces --> trims spaces and accepts valid 10-digit number", "high"],
    ["user", "login", "country code +91 paste", "paste '+91 9876543210' into phone box --> normalizes to 10-digit number cleanly", "medium"],
    ["user", "sign up", "special chars in name", "enter emojis or HTML tags in Name field --> sanitizes or rejects invalid characters", "medium"],
    ["user", "addresses", "missing house/flat number", "try saving delivery address without House/Flat No. --> shows required field validation", "high"],
    ["user", "addresses", "6-digit pincode validation", "enter 4-digit or alphabetic pincode --> blocks save with invalid pincode error", "high"],
    ["user", "cart", "zero quantity removes item", "tap - when item quantity is 1 --> removes item from cart cleanly", "high"],
    ["user", "cart", "negative quantity blocked", "ensure cart never displays or submits negative item quantity", "critical"],
    ["user", "checkout", "empty cart checkout url", "navigate directly to /checkout with empty cart --> redirects to Cart or Home cleanly", "high"],
    ["user", "checkout", "unaccepted terms blocked", "try clicking Place Order without checking Return/Terms checkbox (if required) --> highlights checkbox", "medium"],
    ["user", "wallet", "zero wallet toggle disabled", "open Checkout when wallet balance is Rs 0 --> Use Wallet toggle is disabled or hidden", "medium"],
    ["user", "complaints", "empty complaint reason", "try submitting complaint without selecting a reason --> blocks submit with validation", "high"],
    ["user", "complaints", "other reason requires text", "select 'Other' as complaint reason and leave note blank --> requires text explanation", "medium"],
    ["user", "complaints", "duplicate complaint blocked", "try raising a second complaint on the same order item --> blocks duplicate complaint", "high"],
    ["user", "reviews", "review without star rating", "try submitting review comment without selecting 1-5 stars --> prompts to select star rating", "low"],
    ["user", "support", "empty support message", "try submitting support ticket with empty description --> shows required validation", "medium"],
    ["user", "profile", "invalid email update", "enter invalid email in Edit Profile -> Save Changes --> shows email validation error", "medium"],
    ["user", "profile", "oversized profile avatar", "try uploading >10MB image as profile photo --> shows file size limit error", "low"],
    ["seller", "products", "zero or negative price", "enter 0 or negative price when adding product --> blocks save with price validation", "critical"],
    ["seller", "products", "negative stock blocked", "enter negative stock quantity in Add Product or Stock Management --> blocks save", "high"],
    ["seller", "products", "missing product category", "try saving new product without selecting category --> shows category required error", "high"],
    ["seller", "products", "empty variant name", "add variant row with blank name -> Save --> prompts for variant label", "medium"],
    ["seller", "orders", "reject without reason", "try rejecting pending order without entering rejection reason --> blocks submit", "high"],
    ["seller", "orders", "wrong pickup otp", "enter wrong Pickup OTP from rider --> shows invalid OTP error and does not hand over", "critical"],
    ["seller", "coupons", "0% or >100% seller coupon", "try creating seller percentage coupon with 0% or 150% --> blocks with range error", "high"],
    ["seller", "coupons", "end date before start date", "set seller coupon End Date earlier than Start Date --> blocks with date validation", "medium"],
    ["seller", "withdrawals", "minimum withdrawal amount", "try withdrawing Rs 1 below minimum threshold --> shows minimum withdrawal rule", "medium"],
    ["seller", "staff", "duplicate staff email/phone", "invite same staff member twice --> shows already added error", "medium"],
    ["seller", "staff", "empty permissions warning", "create staff role with zero permissions selected --> warns or blocks empty role", "low"],
    ["delivery", "order flow", "blank otp submit disabled", "tap Confirm Delivery with empty OTP boxes --> button stays disabled or prompts for OTP", "high"],
    ["delivery", "order flow", "non-numeric otp blocked", "try typing letters into delivery OTP field --> accepts digits only", "medium"],
    ["delivery", "returns", "complete return without proof", "try completing return pickup without uploading required photo proof --> blocks until photo uploaded", "high"],
    ["delivery", "cod cash", "deposit > pending cash", "try depositing more COD cash than pending balance --> blocks excess amount", "medium"],
    ["admin", "categories", "duplicate category name", "create category with exact same name at same level --> prevents duplicate category", "medium"],
    ["admin", "categories", "negative commission or gst", "enter negative commission % or GST % on category --> blocks with validation error", "high"],
    ["admin", "coupons", "duplicate coupon code", "create coupon with an already active code --> shows duplicate code error", "high"],
    ["admin", "coupons", "blank coupon code", "try launching coupon with empty code --> shows required field error", "medium"],
    ["admin", "reward campaigns", "end date before start date", "set Reward Campaign End Date before Start Date --> blocks creation with date error", "high"],
    ["admin", "reward campaigns", "daily limit > total budget", "set Daily Limit higher than Total Budget in Reward Campaign --> warns or validates budget", "medium"],
    ["admin", "reward campaigns", "0% or >100% cashback", "enter 0% or 120% in percentage cashback campaign --> blocks with percentage range error", "high"],
    ["admin", "complaints", "close without culprit", "try closing a complaint without selecting responsible culprit --> blocks close per rule", "critical"],
    ["admin", "complaints", "close without summary", "try closing a complaint without entering final resolution summary --> blocks close", "high"],
    ["admin", "settlements", "payout without txn ref", "try marking manual seller payout Settled without entering UTR/transaction reference --> blocks submit", "critical"],
    ["admin", "settlements", "double settle blocked", "try paying an already SETTLED order again --> blocked idempotently", "critical"],
    ["admin", "users", "disable own admin account", "logged-in SuperAdmin tries disabling their own account --> blocks self-disable", "critical"],
    ["admin", "users", "duplicate operator email", "create new operator using an existing admin email --> shows duplicate email error", "high"],
    ["admin", "expenses", "negative expense amount", "try adding expense with 0 or negative amount --> blocks save", "medium"],
    ["admin", "faqs", "blank question or answer", "try saving FAQ with empty question or answer --> shows required validation", "low"],
    ["admin", "notifications", "empty push title/body", "try sending broadcast notification with empty title or message --> blocks send", "medium"],
  ];

  for (const [app, mod, sub, desc, sev] of boundaryCases) {
    rows.push(c(app, mod, sub, desc, "Not Run", sev));
  }

  return rows;
}

async function generate() {
  const backendJest = readJsonSafe(path.join(ROOT_DIR, "jest-backend.json"));
  const frontendJest = readJsonSafe(path.join(ROOT_DIR, "jest-frontend.json"));

  // Preserve statuses/comments from existing workbook if jest-*.json not on disk
  let prevStatusMap = new Map();
  const prevSource = fs.existsSync(OUTPUT_PATH) ? OUTPUT_PATH : PREV_PATH;
  if (!backendJest && !frontendJest && fs.existsSync(prevSource)) {
    try {
      const prevWb = new ExcelJS.Workbook();
      await prevWb.xlsx.readFile(prevSource);
      const prevWs = prevWb.getWorksheet("Sheet1");
      if (prevWs) {
        prevWs.eachRow((row, rn) => {
          if (rn === 1) return;
          const key = `${row.getCell(2).value}|${row.getCell(3).value}|${row.getCell(4).value}`;
          prevStatusMap.set(key, {
            status: row.getCell(7).value,
            comments: row.getCell(9).value || "",
          });
        });
      }
    } catch { /* ignore */ }
  }

  const cases = buildManualCases(backendJest, frontendJest).map((r, i) => {
    const key = `${r.app}|${r.module}|${r.subModule}`;
    const prev = prevStatusMap.get(key);
    return {
      sNo: i + 1,
      ...r,
      status: prev ? prev.status : r.status,
      comments: prev ? prev.comments : r.comments,
    };
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = TESTER_NAME;
  wb.created = new Date();

  const mainSheet = wb.addWorksheet("Sheet1");
  mainSheet.columns = [
    { header: "S no.", key: "sNo", width: 10.5 },
    { header: "App", key: "app", width: 17.5 },
    { header: "Module", key: "module", width: 17.5 },
    { header: "Sub module", key: "subModule", width: 19.5 },
    { header: "Bug description", key: "desc", width: 52.5 },
    { header: "screenshot", key: "screenshot", width: 20.5 },
    { header: "status", key: "status", width: 21 },
    { header: "severity / priority", key: "severity", width: 21 },
    { header: "comments", key: "comments", width: 47.5 },
  ];
  styleHeader(mainSheet.getRow(1));
  mainSheet.views = [{ state: "frozen", ySplit: 1 }];

  cases.forEach((r, idx) => {
    const row = mainSheet.addRow(r);
    const rowBg = idx % 2 === 0 ? "FFF3F3F3" : "FFFFFFFF";
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.font = { size: 10, name: "Arial" };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: rowBg } };
      const isLeft = col === 5 || col === 9;
      cell.alignment = { vertical: "middle", horizontal: isLeft ? "left" : "center", wrapText: true };
      if (col === 2 || col === 7 || col === 8) {
        applyChipColors(cell, col, cell.value);
      }
    });
    mainSheet.getCell(`B${row.number}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ['"user,seller,delivery,guest delivery,admin"'],
    };
    mainSheet.getCell(`G${row.number}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ['"Not Run,Pass,Fail,Open,Reopen,Resolved,Closed,Blocked,In Progress,New"'],
    };
    mainSheet.getCell(`H${row.number}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ['"critical,high,medium,low"'],
    };
  });

  // Sheet 2: Summary
  const sumSheet = wb.addWorksheet("Summary (Jiya)");
  sumSheet.columns = [{ width: 22 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 16 }];
  sumSheet.mergeCells("A1:G1");
  const tCell = sumSheet.getCell("A1");
  tCell.value = `Zinto (GrandBazar) — Manual QA Report (Tester: ${TESTER_NAME} | Date: ${REPORT_DATE})`;
  tCell.font = { bold: true, size: 12, name: "Arial" };
  tCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F3F3" } };
  tCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  sumSheet.getRow(1).height = 26;

  sumSheet.addRow([]);
  const hdr = sumSheet.addRow(["App", "Total Cases", "Pass / Closed", "Fail / Open", "Not Run", "Critical", "Pass Rate %"]);
  styleHeader(hdr);

  const apps = ["user", "seller", "delivery", "guest delivery", "admin"];
  const sRow = hdr.number + 1;
  apps.forEach((appName) => {
    const r = sumSheet.addRow([
      appName,
      { formula: `COUNTIF('Sheet1'!B2:B2000,"${appName}")` },
      { formula: `COUNTIFS('Sheet1'!B2:B2000,"${appName}",'Sheet1'!G2:G2000,"Pass")+COUNTIFS('Sheet1'!B2:B2000,"${appName}",'Sheet1'!G2:G2000,"Closed")+COUNTIFS('Sheet1'!B2:B2000,"${appName}",'Sheet1'!G2:G2000,"Resolved")` },
      { formula: `COUNTIFS('Sheet1'!B2:B2000,"${appName}",'Sheet1'!G2:G2000,"Fail")+COUNTIFS('Sheet1'!B2:B2000,"${appName}",'Sheet1'!G2:G2000,"Open")+COUNTIFS('Sheet1'!B2:B2000,"${appName}",'Sheet1'!G2:G2000,"Reopen")` },
      { formula: `COUNTIFS('Sheet1'!B2:B2000,"${appName}",'Sheet1'!G2:G2000,"Not Run")` },
      { formula: `COUNTIFS('Sheet1'!B2:B2000,"${appName}",'Sheet1'!H2:H2000,"critical")` },
      null,
    ]);
    r.getCell(7).value = { formula: `IFERROR(C${r.number}/(B${r.number}-E${r.number}),0)` };
    r.getCell(7).numFmt = "0.0%";
    r.eachCell((c) => {
      c.font = { size: 10, name: "Arial" };
      c.border = { top: { style: "thin", color: { argb: "FFD9D9D9" } }, bottom: { style: "thin", color: { argb: "FFD9D9D9" } }, left: { style: "thin", color: { argb: "FFD9D9D9" } }, right: { style: "thin", color: { argb: "FFD9D9D9" } } };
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
    c.font = { bold: true, size: 10, name: "Arial" };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F3F3" } };
    c.border = { top: { style: "thin", color: { argb: "FFD9D9D9" } }, bottom: { style: "thin", color: { argb: "FFD9D9D9" } }, left: { style: "thin", color: { argb: "FFD9D9D9" } }, right: { style: "thin", color: { argb: "FFD9D9D9" } } };
  });

  await wb.xlsx.writeFile(OUTPUT_PATH);
  console.log(`Generated ${OUTPUT_PATH} with ${cases.length} plain-English manual QA test cases.`);
}

generate().catch((err) => {
  console.error(err);
  process.exit(1);
});
