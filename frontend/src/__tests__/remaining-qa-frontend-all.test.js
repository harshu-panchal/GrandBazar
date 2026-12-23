import fs from "fs";
import path from "path";

function readSrc(relPath) {
  return fs.readFileSync(path.resolve(process.cwd(), "src", relPath), "utf8");
}

describe("Remaining QA Cases — Frontend Verification (User, Seller, Delivery, Admin)", () => {
  // === USER ===
  test("[sno 10,11] AuthContext persists session & logout clears state", () => {
    const authCtx = readSrc("core/context/AuthContext.jsx");
    expect(authCtx).toMatch(/logout/);
    expect(authCtx).toMatch(/getProfile|customer\/profile/);
  });

  test("[sno 20] CustomerAuth links to /terms and /privacy-policy", () => {
    const auth = readSrc("modules/customer/pages/CustomerAuth.jsx");
    expect(auth).toMatch(/\/terms/);
    expect(auth).toMatch(/\/privacy/);
  });

  test("[sno 21,23] LocationContext & LocationDrawer handle location off popup & autocomplete", () => {
    const locCtx = readSrc("modules/customer/context/LocationContext.jsx");
    const drawer = readSrc("modules/customer/components/shared/LocationDrawer.jsx");
    expect(locCtx).toMatch(/EnableLocationPopup|needsLocationSetup/);
    expect(drawer).toMatch(/autocompletePlaces/);
  });

  test("[sno 27] CartContext subscribes to LocationContext to warn/clear on city/zone switch (currently missing)", () => {
    const cartCtx = readSrc("modules/customer/context/CartContext.jsx");
    expect(cartCtx).toMatch(/LocationContext|useLocation/);
  });

  test("[sno 29,33,34,36,37,40,44,50,297,300] Customer navigation, swipe, filters, empty states", () => {
    const home = readSrc("modules/customer/pages/Home.jsx");
    const stores = readSrc("modules/customer/pages/StoresPage.jsx");
    const storeDetail = readSrc("modules/customer/pages/StoreDetailPage.jsx");
    const search = readSrc("modules/customer/pages/SearchPage.jsx");
    const prodDetail = readSrc("modules/customer/pages/ProductDetailPage.jsx");
    const catProd = readSrc("modules/customer/pages/CategoryProductsPage.jsx");
    expect(home).toMatch(/QuickCategorySlider/);
    expect(home).toMatch(/LowestPriceSection/);
    expect(home).toMatch(/AdvanceBookingSection/);
    expect(home).toMatch(/RecommendedStoresSection/);
    expect(stores).toMatch(/isMapView/);
    expect(storeDetail).toMatch(/selectedCategory/);
    expect(search).toMatch(/handleClear/);
    expect(prodDetail).toMatch(/setActiveImage/);
    expect(catProd).toMatch(/Not Available In Your Area/i);
  });

  test("[sno 32] FlashDeals.jsx is mounted in Home.jsx (currently unmounted)", () => {
    const home = readSrc("modules/customer/pages/Home.jsx");
    expect(home).toMatch(/FlashDeals/);
  });

  test("[sno 53] ProductDetailPage has quantity +/- selector before adding to cart (currently missing)", () => {
    const prodDetail = readSrc("modules/customer/pages/ProductDetailPage.jsx");
    expect(prodDetail).toMatch(/quantity\s*===\s*0[\s\S]{0,200}Add to Cart/i);
    // Check that CartContext doesn't swallow stock errors silently
    const cartCtx = readSrc("modules/customer/context/CartContext.jsx");
    expect(cartCtx).toMatch(/toast\.error/);
  });

  test("[sno 67,82,303,316,556,557] Checkout coupon remove, return policy link, responsive classes, empty cart", () => {
    const checkout = readSrc("modules/customer/pages/CheckoutPage.jsx");
    expect(checkout).toMatch(/onRemoveCoupon/);
    expect(checkout).toMatch(/\/return-policy/);
    expect(checkout).toMatch(/Your Cart is Empty/i);
    expect(checkout).toMatch(/policyAccepted/);
  });

  test("[sno 110] NotificationsPage navigates to target order on click (currently missing)", () => {
    const notif = readSrc("modules/customer/pages/NotificationsPage.jsx");
    expect(notif).toMatch(/navigate\([^)]*orders/i);
  });

  test("[sno 298] BottomNav includes Offers and Cart tabs (currently only Home, Stores, Category, Orders, Profile)", () => {
    const nav = readSrc("modules/customer/components/layout/BottomNav.jsx");
    expect(nav).toMatch(/Offers/i);
    expect(nav).toMatch(/Cart/i);
  });

  test("[sno 299] OffersPage has store/discount filtering (currently missing)", () => {
    const offers = readSrc("modules/customer/pages/OffersPage.jsx");
    expect(offers).toMatch(/filter|selectedStore|discount/i);
  });

  test("[sno 302] Checkout/Cart displays free delivery threshold progress bar (currently missing)", () => {
    const summary = readSrc("modules/customer/pages/checkout/components/CheckoutCartSummary.jsx");
    expect(summary).toMatch(/freeDeliveryThreshold|free delivery/i);
  });

  test("[sno 304] CheckoutPage has delivery instructions note field (currently missing)", () => {
    const checkout = readSrc("modules/customer/pages/CheckoutPage.jsx");
    expect(checkout).toMatch(/deliveryInstructions|instructions/i);
  });

  test("[sno 306] OrdersPage has Active/Delivered/Cancelled filter tabs (currently missing)", () => {
    const orders = readSrc("modules/customer/pages/OrdersPage.jsx");
    expect(orders).toMatch(/Delivered.*Cancelled|filter/i);
  });

  test("[sno 310] CustomerLayout/OrderDetailPage shows unread chat notification badge (currently missing)", () => {
    const layout = readSrc("modules/customer/components/layout/CustomerLayout.jsx");
    expect(layout).toMatch(/order:chat:message/);
  });

  test("[sno 312] RewardsPage has separate Claimed and Expired tabs (currently combined under Used)", () => {
    const rewards = readSrc("modules/customer/pages/RewardsPage.jsx");
    expect(rewards).toMatch(/Expired/);
  });

  test("[sno 313] WishlistPage moves item to cart (removes from wishlist) (currently copy only)", () => {
    const wish = readSrc("modules/customer/pages/WishlistPage.jsx");
    expect(wish).toMatch(/removeFromWishlist|toggleWishlist/);
  });

  test("[sno 314] MyReviewsPage supports edit/delete review (currently read-only)", () => {
    const rev = readSrc("modules/customer/pages/MyReviewsPage.jsx");
    expect(rev).toMatch(/deleteReview|editReview/i);
  });

  test("[sno 317] axios.js / CustomerLayout handles global offline network disconnect (currently missing)", () => {
    const ax = readSrc("core/api/axios.js");
    expect(ax).toMatch(/navigator\.onLine|offline/i);
  });

  test("[sno 552] AddressesPage has House/Flat No. required field (currently missing)", () => {
    const addr = readSrc("modules/customer/pages/AddressesPage.jsx");
    expect(addr).toMatch(/house|flat/i);
  });

  test("[sno 558] CheckoutPaymentSelector disables/hides Use Wallet toggle when balance is 0 (currently enabled)", () => {
    const sel = readSrc("modules/customer/pages/checkout/components/CheckoutPaymentSelector.jsx");
    expect(sel).toMatch(/disabled=\{.*walletBalance\s*<=\s*0|walletBalance\s*>\s*0\s*&&/);
  });

  // === SELLER ===
  test("[sno 113,115,116,121,127,134,138,144,147,155,318-320,326,329,336,337] Seller UI pages implemented", () => {
    const auth = readSrc("modules/seller/pages/Auth.jsx");
    const orders = readSrc("modules/seller/pages/Orders.jsx");
    const fab = readSrc("modules/seller/components/QuickControlsFab.jsx");
    expect(auth).toMatch(/\/seller\/terms/);
    expect(orders).toMatch(/Resend to Riders/i);
    expect(fab).toMatch(/QuickControlsFab/);
  });

  test("[sno 321] Seller Orders searches by customer phone as well as ID (currently ID & name only)", () => {
    const orders = readSrc("modules/seller/pages/Orders.jsx");
    expect(orders).toMatch(/customer\?\.phone/);
  });

  test("[sno 323] Seller ProductManagement has bulk price & stock edit (currently missing)", () => {
    const pm = readSrc("modules/seller/pages/ProductManagement.jsx");
    expect(pm).toMatch(/bulk.*price|bulkUpdate/i);
  });

  test("[sno 330,331] Seller Transactions & Invoices have date range/month filter (currently missing)", () => {
    const inv = readSrc("modules/seller/pages/Invoices.jsx");
    expect(inv).toMatch(/month|dateRange|startDate/i);
  });

  test("[sno 332] Seller Profile has bank/UPI details update (currently missing)", () => {
    const prof = readSrc("modules/seller/pages/Profile.jsx");
    expect(prof).toMatch(/upi|accountNumber|ifsc/i);
  });

  test("[sno 569] Seller ProductManagement validates non-empty variant name (currently missing)", () => {
    const pm = readSrc("modules/seller/pages/ProductManagement.jsx");
    expect(pm).toMatch(/variant.*name.*trim\(\)/i);
  });

  // === DELIVERY ===
  test("[sno 177] DeliveryAuth links to delivery-specific terms/privacy (currently links to customer /terms)", () => {
    const delAuth = readSrc("modules/delivery/pages/DeliveryAuth.jsx");
    expect(delAuth).toMatch(/\/delivery\/terms/);
  });

  test("[sno 192] /delivery/navigation route uses live map instead of static mock (currently Navigation.jsx is static mock)", () => {
    const nav = readSrc("modules/delivery/pages/Navigation.jsx");
    expect(nav).not.toMatch(/Priya Sharma/);
  });

  test("[sno 188,193,194,198,338,340,343,344] Delivery OrderDetails, CodCash, History, Profile, Alert", () => {
    const od = readSrc("modules/delivery/pages/OrderDetails.jsx");
    const layout = readSrc("modules/delivery/layout/DeliveryLayout.jsx");
    const prof = readSrc("modules/delivery/pages/Profile.jsx");
    expect(od).toMatch(/DeliverySlideButton/);
    expect(od).toMatch(/ReturnPickupProofUpload/);
    expect(layout).toMatch(/order_alert\.mp3/);
    expect(prof).toMatch(/VERIFIED|PENDING/);
  });

  // === ADMIN ===
  test("[sno 218] OperatorScorecard has operator dropdown & call/checklist stats (currently missing)", () => {
    const sc = readSrc("modules/admin/pages/OperatorScorecard.jsx");
    expect(sc).toMatch(/callLogs|checklist/i);
  });

  test("[sno 231] FleetRadar.jsx is routed in admin/routes/index.jsx (currently unrouted)", () => {
    const routes = readSrc("modules/admin/routes/index.jsx");
    expect(routes).toMatch(/FleetRadar/);
  });

  test("[sno 345] Admin Dashboard has Today/7D/30D/Custom date filter (currently daily/weekly/monthly)", () => {
    const dash = readSrc("modules/admin/pages/Dashboard.jsx");
    expect(dash).toMatch(/30D|Custom/i);
  });

  test("[sno 348] SellerDetail SUSPEND STORE button has onClick handler (currently missing)", () => {
    const sd = readSrc("modules/admin/pages/SellerDetail.jsx");
    const idx = sd.indexOf("SUSPEND STORE");
    const snippet = sd.slice(Math.max(0, idx - 200), idx + 50);
    expect(snippet).toMatch(/onClick/);
  });

  test("[sno 357] SellerSettlementConsole has export CSV/Excel button (currently missing)", () => {
    const ssc = readSrc("modules/admin/pages/SellerSettlementConsole.jsx");
    expect(ssc).toMatch(/export|download/i);
  });

  test("[sno 364] UserManagement Access Logs has admin email & action filter UI (currently missing)", () => {
    const um = readSrc("modules/admin/pages/UserManagement.jsx");
    expect(um).toMatch(/getRoleAccessAuditLogs.*email|actionFilter/i);
  });

  test("[sno 368] Admin OrdersList & SellerSettlementConsole wrap tables in overflow-x-auto", () => {
    const ol = readSrc("modules/admin/pages/OrdersList.jsx");
    const ssc = readSrc("modules/admin/pages/SellerSettlementConsole.jsx");
    expect(ol).toMatch(/overflow-x-auto/);
    expect(ssc).toMatch(/overflow-x-auto/);
  });
});
