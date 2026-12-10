// One-off dev/demo seed: repurposes a handful of EXISTING orders into the
// "unassigned, waiting for a rider" state (workflowStatus: DELIVERY_SEARCH,
// deliveryBoy: null) so the Operations Console's Unassigned Orders panel
// has something to show, without creating fake new orders. Writes directly
// to the collection (bypassing the Mongoose model/services) so no
// notification/socket events fire for real customers/riders.
import mongoose from "mongoose";
import dotenv from "dotenv";
dotenv.config();

const COUNT = parseInt(process.argv[2] || "4", 10);

async function run() {
  await mongoose.connect(process.env.MONGO_URI);
  const Orders = mongoose.connection.db.collection("orders");

  const candidates = await Orders.find({
    workflowStatus: { $ne: "DELIVERY_SEARCH" },
  })
    .sort({ createdAt: -1 })
    .limit(COUNT)
    .toArray();

  if (candidates.length === 0) {
    console.log("No existing orders found to repurpose.");
    process.exit(0);
  }

  const now = new Date();
  for (const order of candidates) {
    await Orders.updateOne(
      { _id: order._id },
      {
        $set: {
          workflowStatus: "DELIVERY_SEARCH",
          status: "confirmed",
          deliveryBoy: null,
          assignedAt: null,
          deliverySearchExpiresAt: new Date(now.getTime() + 60 * 60000),
          deliverySearchMeta: { radiusMeters: 5000, attempt: 1, lastBroadcastAt: now },
        },
        // deliveryRiderStep's schema requires >= 1, so "no step yet" must be
        // absent, not 0 — a stored 0 fails Mongoose's whole-document
        // validation on every future order.save(), even for unrelated edits.
        $unset: { deliveryRiderStep: "" },
      },
    );
    console.log(`Repurposed order ${order.orderId || order._id} -> unassigned`);
  }

  console.log(`Done. ${candidates.length} order(s) now show in Unassigned Orders.`);
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
