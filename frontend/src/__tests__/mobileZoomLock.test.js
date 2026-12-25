import fs from "fs";
import path from "path";

function readFrontend(relPath) {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("Mobile finger zoom lock for customer, delivery, and seller panels", () => {
  test("index.html sets maximum-scale=1.0 and user-scalable=no in viewport meta", () => {
    const html = readFrontend("index.html");
    expect(html).toMatch(/name="viewport"[^>]*maximum-scale=1\.0[^>]*user-scalable=no/);
  });

  test("RouteMeta toggles no-mobile-zoom class and viewport meta for non-admin routes", () => {
    const routeMeta = readFrontend("src/core/seo/RouteMeta.jsx");
    expect(routeMeta).toMatch(/normalized === '\/admin' \|\| normalized\.startsWith\('\/admin\/'\)/);
    expect(routeMeta).toMatch(/classList\.toggle\('no-mobile-zoom', !isAdminRoute\)/);
    expect(routeMeta).toMatch(/maximum-scale=1\.0, user-scalable=no/);
  });

  test("index.css applies touch-action: pan-x pan-y under html.no-mobile-zoom", () => {
    const css = readFrontend("src/index.css");
    expect(css).toMatch(/html\.no-mobile-zoom[\s\S]*touch-action:\s*pan-x pan-y/);
  });

  test("main.jsx blocks multi-touch and Safari gesture zoom when no-mobile-zoom is active", () => {
    const main = readFrontend("src/main.jsx");
    expect(main).toMatch(/touchstart.*touchmove/);
    expect(main).toMatch(/event\.touches\.length > 1/);
    expect(main).toMatch(/gesturestart.*gesturechange/);
    expect(main).toMatch(/passive:\s*false/);
  });
});
