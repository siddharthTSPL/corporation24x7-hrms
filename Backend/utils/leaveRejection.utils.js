const MAX_REJECTION_REASON = 500;

/**
 * Leave rejections must carry a reason (same rule as timesheets).
 * Reads `remarks` (or `reason`) from the request body.
 * Returns { reason } or { error } — call sites do: if (error) return next(error)
 */
const parseRejectionReason = (req) => {
  const raw = req.body?.remarks ?? req.body?.reason;
  const reason = typeof raw === "string" ? raw.trim() : "";
  if (!reason) {
    return {
      error: Object.assign(new Error("Reason is required when rejecting a leave"), {
        statusCode: 400,
      }),
    };
  }
  if (reason.length > MAX_REJECTION_REASON) {
    return {
      error: Object.assign(
        new Error(`Reason must be ${MAX_REJECTION_REASON} characters or less`),
        { statusCode: 400 },
      ),
    };
  }
  return { reason };
};

module.exports = { parseRejectionReason, MAX_REJECTION_REASON };