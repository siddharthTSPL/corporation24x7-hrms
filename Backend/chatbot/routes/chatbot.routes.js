const express = require("express");
const asyncHandler = require("../../middleware/errorhandling/asynchandler");
const anyRoleAuth = require("../../middleware/auth/Anyrole.middleware");
const config = require("../config/env");
const { createRateLimiter } = require("../utils/rateLimit");
const controller = require("../controllers/chatbot.controller");
const adminController = require("../controllers/chatbot.admin.controller");

const router = express.Router();

const featureGate = (req, res, next) => {
  if (config.enabled) return next();
  const err = new Error(`Cannot find ${req.originalUrl}`);
  err.statusCode = 404;
  return next(err);
};

const rateLimit = createRateLimiter({
  max: config.rateLimitPerMin,
  windowMs: 60 * 1000,
  keyFn: (req) => (req.actor && req.actor.id ? `${req.actor.recipientModel}:${req.actor.id}` : null),
});

router.use(featureGate);
router.use(anyRoleAuth);
router.use(rateLimit);

router.get("/health", asyncHandler(controller.health));
router.post("/message", asyncHandler(controller.message));
router.post("/confirm", asyncHandler(controller.confirm));
router.post("/clear", asyncHandler(controller.clear));
router.get("/reminders", asyncHandler(controller.reminders));
router.get("/history", asyncHandler(controller.history));
router.post("/feedback", asyncHandler(controller.feedback));
router.get("/admin/metrics", asyncHandler(adminController.metrics));
router.get("/admin/unanswered", asyncHandler(adminController.unanswered));
router.post("/admin/unanswered/resolve", asyncHandler(adminController.resolveUnanswered));
router.get("/admin/rollout", asyncHandler(adminController.getRolloutState));
router.post("/admin/rollout", asyncHandler(adminController.setRolloutState));

module.exports = router;
