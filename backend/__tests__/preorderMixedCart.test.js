import { assertCartPreorderRules } from "../app/services/preOrderCampaignService.js";

describe("assertCartPreorderRules", () => {
  test("regular items may ride along with one pre-order campaign", async () => {
    const r = await assertCartPreorderRules([{ campaignId: "C1" }, {}, { campaignId: "C1" }]);
    expect(r).toEqual({ hasPreorder: true, campaignId: "C1" });
  });
  test("two campaigns are still rejected", async () => {
    await expect(assertCartPreorderRules([{ campaignId: "C1" }, { campaignId: "C2" }])).rejects.toThrow(/multiple/);
  });
  test("all-regular cart is not a pre-order", async () => {
    expect((await assertCartPreorderRules([{}, {}])).hasPreorder).toBe(false);
  });
});
