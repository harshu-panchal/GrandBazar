import { pickColumns } from "../app/controller/admin/accountantController.js";

const allowed = [{ key: "orderId" }, { key: "gst" }, { key: "net" }];
const keys = (requested) => pickColumns(requested, allowed).map((c) => c.key);

describe("Orders/GMV export column selection", () => {
  it("keeps only the requested columns, in the requested order", () => {
    expect(keys("net,orderId")).toEqual(["net", "orderId"]);
  });

  it("ignores columns the role is not allowed to see", () => {
    expect(keys("orderId,totalMargin")).toEqual(["orderId"]);
  });

  it("exports every allowed column when none are requested", () => {
    expect(keys(undefined)).toEqual(["orderId", "gst", "net"]);
  });
});
