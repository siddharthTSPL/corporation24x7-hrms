const mongoose = require("mongoose");
const { leaveHistoryPlugin } = require("../utils/leaveHistory.plugin");

const managerLeaveSchema = new mongoose.Schema({
  organisation_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "SuperAdmin",
    required: true,
    index: true,
  },

  manager: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Manager",
    required: true,
  },

  applicantName: { type: String },
  applicantEmail: { type: String },
  applicantRole: { type: String, default: "Manager" },

  leaveType: {
    type: String,
    enum: ["el", "sl", "ml", "pl", "half_day_el", "half_day_sl", "lwp", "comp_off"],
    required: true,
  },

  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  days: { type: Number, required: true },

  lwpDays: { type: Number, default: 0 },

  // Custom approval flow: admins allowed to act on this request (any one).
  approverPool: [{ type: mongoose.Schema.Types.ObjectId, ref: "Admin" }],

  reason: { type: String, required: true },

  supportingDocument: {
    url: {
      type: String,
      default: null,
    },
    fileId: {
      type: String,
      default: null,
    },
    originalName: {
      type: String,
      default: null,
    },
    mimeType: {
      type: String,
      default: null,
    },
    sizeKb: {
      type: Number,
      default: null,
    },
  },

  status: {
    type: String,
    enum: [
      "pending_reporting_manager",
      "pending_admin",
      "pending_coadmin",
      "pending_superadmin",
      "forwarded_admin",
      "approved_reporting_manager",
      "approved_admin",
      "approved_superadmin",
      "rejected_reporting_manager",
      "rejected_admin",
      "rejected_superadmin",
    ],
    default: "pending_reporting_manager",
  },

  directed_to: {
    type: mongoose.Schema.Types.ObjectId,
    refPath: "directed_to_model",
    default: null,
  },

  directed_to_model: {
    type: String,
    enum: ["Manager", "Admin", "SuperAdmin"],
    default: null,
  },

  handlerChain: [{ type: mongoose.Schema.Types.ObjectId }],
  handler_assigned_at: { type: Date, default: Date.now },
  escalation_level: { type: Number, default: 0 },
  last_escalated_at: { type: Date, default: null },

  forwardedBy: { type: mongoose.Schema.Types.ObjectId, ref: "Admin", default: null },
  forwardedByModel: { type: String, enum: ["Admin"], default: null },

  approvedBy: {
    type: mongoose.Schema.Types.ObjectId,
    refPath: "approvedByModel",
  },

  approvedByModel: {
    type: String,
    enum: ["Manager", "Admin", "SuperAdmin"],
    default: null,
  },

  rejectedBy: {
    type: mongoose.Schema.Types.ObjectId,
    refPath: "rejectedByModel",
  },

  rejectedByModel: {
    type: String,
    enum: ["Manager", "Admin", "SuperAdmin"],
    default: null,
  },

  remarks: { type: String },

  createdAt: { type: Date, default: Date.now },

  deleteAt: {
    type: Date,
    default: null,
    index: { expires: 0 },
  },
});

managerLeaveSchema.plugin(leaveHistoryPlugin, {
  applicantField: "manager",
  applicantModel: "Manager",
});

managerLeaveSchema.index({ manager: 1, status: 1 });
managerLeaveSchema.index({ approverPool: 1, status: 1 });
managerLeaveSchema.index({ directed_to: 1, status: 1 });
managerLeaveSchema.index({ createdAt: -1 });

module.exports = mongoose.model("ManagerLeave", managerLeaveSchema);
