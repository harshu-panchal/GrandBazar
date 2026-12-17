import { sweepDelayedDeliveries } from "../services/deliveryTimerService.js";
import logger from "../services/logger.js";

export function getDeliveryTimerJobInterval() {
  return parseInt(process.env.DELIVERY_TIMER_JOB_INTERVAL_MS || "60000", 10);
}

export function getDeliveryTimerJobHandler() {
  return async () => {
    try {
      await sweepDelayedDeliveries();
    } catch (error) {
      logger.error("Delivery timer sweep failed", { jobName: "deliveryTimerJob", error: error.message });
    }
  };
}
