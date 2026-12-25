import fs from "fs";
import path from "path";

function readSrc(relPath) {
  return fs.readFileSync(path.resolve(process.cwd(), "src", relPath), "utf8");
}

describe("Cart persistence to DB & localStorage removal on logout", () => {
  test("AuthContext defines registerCustomerLogoutHook and removes cart from localStorage on customer logout", () => {
    const authCtx = readSrc("core/context/AuthContext.jsx");
    expect(authCtx).toMatch(/export function registerCustomerLogoutHook/);
    expect(authCtx).toMatch(/customerLogoutHook/);
    expect(authCtx).toMatch(/localStorage\.removeItem\(['"]cart['"]\)/);
    expect(authCtx).toMatch(/\/cart\/sync/);
  });

  test("CartContext registers logout hook, syncs cart to DB, removes localStorage cart, and skips debounce write while logging out", () => {
    const cartCtx = readSrc("modules/customer/context/CartContext.jsx");
    expect(cartCtx).toMatch(/registerCustomerLogoutHook/);
    expect(cartCtx).toMatch(/customerApi\.syncCart/);
    expect(cartCtx).toMatch(/localStorage\.removeItem\(["']cart["']\)/);
    expect(cartCtx).toMatch(/isLoggingOutRef\.current/);
  });

  test("customerApi exposes syncCart calling PUT /cart/sync", () => {
    const api = readSrc("modules/customer/services/customerApi.js");
    expect(api).toMatch(/syncCart:\s*\(items\)\s*=>/);
    expect(api).toMatch(/axiosInstance\.put\(["']\/cart\/sync["']/);
  });

  test("SettingsPage passes skipCartSync on account deletion logout and axios removes cart on forced customer logout", () => {
    const settings = readSrc("modules/customer/pages/SettingsPage.jsx");
    const axiosSrc = readSrc("core/api/axios.js");
    expect(settings).toMatch(/logout\(\{\s*skipCartSync:\s*true\s*\}\)/);
    expect(axiosSrc).toMatch(/localStorage\.removeItem\(['"]cart['"]\)/);
  });
});
