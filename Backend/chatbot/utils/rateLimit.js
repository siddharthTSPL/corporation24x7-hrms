const { logger } = require("./logger");

const createRateLimiter = ({ max, windowMs = 60000, keyFn }) => {
  const hits = new Map();

  const sweeper = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(key);
    }
  }, windowMs);
  if (typeof sweeper.unref === "function") sweeper.unref();

  return (req, res, next) => {
    const key = keyFn(req);
    if (!key) return next();

    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;

    const remaining = Math.max(max - entry.count, 0);
    res.set("X-RateLimit-Limit", String(max));
    res.set("X-RateLimit-Remaining", String(remaining));

    if (entry.count > max) {
      const retryAfter = Math.max(Math.ceil((entry.resetAt - now) / 1000), 1);
      res.set("Retry-After", String(retryAfter));
      logger.warn(`rate limit hit for ${key}`);
      return res.status(429).json({
        success: false,
        code: "RATE_LIMITED",
        message: "Bahut zyada messages ho gaye. Thodi der baad dobara try kijiye.",
        retryAfter,
      });
    }
    return next();
  };
};

module.exports = { createRateLimiter };
