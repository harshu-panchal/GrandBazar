import { buildTimer, resolveTimerStart, validateTimerInput } from "../app/services/deliveryTimerService.js";

describe("delivery timer", () => {
  test("deadline = start + limit", () => {
    const start = new Date("2026-12-20T10:00:00Z");
    expect(buildTimer({ limitHours: 3, startAt: start }).deadlineAt.toISOString()).toBe("2026-12-20T13:00:00.000Z");
  });
  test("instant order has no start until seller accepts", () => {
    expect(resolveTimerStart("instant", { deliveryDate: new Date(), windowEnd: "15:00" })).toBeNull();
    expect(buildTimer({ limitHours: 3, startAt: null }).deadlineAt).toBeNull();
  });
  test("scheduled order starts at slot end in store timezone", () => {
    const s = resolveTimerStart("scheduled", {
      deliveryDate: new Date("2026-12-20T00:00:00Z"), windowEnd: "15:00", timezone: "Asia/Kolkata",
    });
    expect(s.toISOString()).toBe("2026-12-20T09:30:00.000Z");
  });
  test("override validation", () => {
    expect(() => validateTimerInput({})).toThrow();
    expect(() => validateTimerInput({ limitHours: 0 })).toThrow();
    expect(() => validateTimerInput({ startAt: "nope" })).toThrow();
    expect(validateTimerInput({ limitHours: 5 }).limitHours).toBe(5);
  });
});
