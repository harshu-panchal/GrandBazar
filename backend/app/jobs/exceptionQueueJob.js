import { sweepResolvedExceptions } from "../services/exceptionQueueService.js";
import logger from "../services/logger.js";

// Auto-closes ExceptionQueue entries whose underlying stall has cleared
// (seller accepted, OTP verified, order moved on another way) — see
// exceptionQueueService.js. Runs often: an open exception is a live
// "needs attention" signal for operators, so it shouldn't linger stale
// for longer than this interval after the real blocker is gone.
const DEFAULT_INTERVAL_MS = 30000;

export function getExceptionQueueJobInterval() {
  return parseInt(process.env.EXCEPTION_QUEUE_JOB_INTERVAL_MS || `${DEFAULT_INTERVAL_MS}`, 10);
}

export function getExceptionQueueJobHandler() {
  return async () => {
    const startTime = Date.now();
    try {
      const result = await sweepResolvedExceptions();
      if (result.resolved > 0) {
        logger.info("Exception queue sweep completed", {
          jobName: "exceptionQueueJob",
          duration: Date.now() - startTime,
          ...result,
        });
      }
    } catch (error) {
      logger.error("Exception queue sweep failed", {
        jobName: "exceptionQueueJob",
        duration: Date.now() - startTime,
        error: error.message,
      });
    }
  };
}
