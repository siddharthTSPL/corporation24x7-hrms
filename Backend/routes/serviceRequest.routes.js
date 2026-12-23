const router = require("express").Router();
const wrap = require("../middleware/errorhandling/asynchandler");
const anyRoleAuth = require("../middleware/auth/Anyrole.middleware");
const ServiceRequest = require("../Models/serviceRequest.model");
const { createRequest, decideRequest, pendingFilter } = require("../utils/serviceRequest.utils");

const actor = (req) => ({ orgId: req.actor.organisation_id, meId: req.actor.id, model: req.actor.recipientModel });
const send = (res, { code, ...body }) => res.status(code).json(body);

router.use(anyRoleAuth);
router.get("/", wrap(async (req, res) => {
  const me = actor(req);
  const [mine, pending] = await Promise.all([
    ServiceRequest.find({ organisation_id: me.orgId, requester: me.meId, requesterModel: me.model }).sort({ createdAt: -1 }).limit(50).lean(),
    me.model === "User" ? [] : ServiceRequest.find(pendingFilter(me)).populate({ path: "requester", select: "f_name l_name" }).sort({ createdAt: 1 }).limit(50).lean(),
  ]);
  res.json({ success: true, mine, pending, role: me.model });
}));
router.post("/", wrap(async (req, res) => send(res, await createRequest(actor(req), req.body))));
router.put("/:id", wrap(async (req, res) => send(res, await decideRequest(actor(req), req.params.id, req.body.decision, req.body.remarks))));

module.exports = router;
