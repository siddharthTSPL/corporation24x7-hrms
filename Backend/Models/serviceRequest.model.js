const mongoose = require("mongoose");
const id = mongoose.Schema.Types.ObjectId;
const schema = new mongoose.Schema({
  organisation_id: { type: id, required: true, index: true },
  kind: { type: String, enum: ["on_duty", "asset", "document"], required: true },
  requester: { type: id, required: true, refPath: "requesterModel" },
  requesterModel: { type: String, enum: ["User", "Manager", "Admin"], required: true },
  item: { type: String, maxlength: 120, default: "" },
  startKey: { type: String, default: "" },
  endKey: { type: String, default: "" },
  reason: { type: String, maxlength: 300, default: "" },
  handler: { type: id, default: null },
  handlerModel: { type: String, enum: ["Manager", "Admin", "SuperAdmin"], required: true },
  status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
  decidedBy: { type: id, default: null },
  decidedAt: Date,
  remarks: { type: String, default: "" },
}, { timestamps: true });
schema.index({ organisation_id: 1, status: 1, handlerModel: 1 });
schema.index({ requester: 1, createdAt: -1 });
module.exports = mongoose.models.ServiceRequest || mongoose.model("ServiceRequest", schema);
