const mongoose = require("mongoose");
const id = mongoose.Schema.Types.ObjectId;
const schema = new mongoose.Schema({
  organisation_id: { type: id, required: true, index: true },
  requester: { type: id, required: true, refPath: "requesterModel" },
  requesterModel: { type: String, enum: ["User", "Manager", "Admin"], required: true },
  dateKey: { type: String, required: true },
  checkIn: { type: Date, required: true },
  checkOut: { type: Date, required: true },
  reason: { type: String, required: true, maxlength: 300 },
  handler: { type: id, required: true },
  handlerModel: { type: String, enum: ["Manager", "Admin", "SuperAdmin"], required: true },
  status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending" },
  previous: { checkIn: Date, checkOut: Date, status: String }, // audit copy
  decidedAt: Date,
  remarks: String,
}, { timestamps: true });
schema.index({ requester: 1, dateKey: 1 }, { unique: true, partialFilterExpression: { status: "pending" } });
module.exports = mongoose.model("AttendanceRegularization", schema);
