import { pendingTarget } from "../modules/admin/components/dashboard/pendingTarget";

const queues = [
  { key: "shopApprovals", count: 1, link: "/shops" },
  { key: "deliveryPartners", count: 5, link: "/riders" },
  { key: "withdrawals", count: 9, link: "/withdrawals" },
];

test("opens the largest queue that counts towards Pending Approvals", () => {
  expect(pendingTarget(queues, () => true).link).toBe("/riders");
});

test("skips queues the user cannot open", () => {
  expect(pendingTarget(queues, (p) => p === "sellers").link).toBe("/shops");
  expect(pendingTarget([], () => true)).toBeUndefined();
});
