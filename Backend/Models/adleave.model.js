const mongoose = require("mongoose");
const { leaveHistoryPlugin } = require("../utils/leaveHistory.plugin");

const adminLeaveSchema = new mongoose.Schema(
  {
    organisation_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },

    admin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      required: true,
      index: true,
    },

    applicantName: {
      type: String,
      default: "",
      trim: true,
    },

    applicantEmail: {
      type: String,
      default: "",
      trim: true,
    },

    applicantRole: {
      type: String,
      default: "Admin",
      trim: true,
    },

    leaveType: {
      type: String,
      enum: ["el", "sl", "ml", "pl", "half_day_el", "half_day_sl", "lwp", "comp_off"],
      required: true,
      lowercase: true,
      trim: true,
    },

    startDate: {
      type: Date,
      required: true,
    },

    endDate: {
      type: Date,
      required: true,
    },

    days: {
      type: Number,
      required: true,
      min: 0.5,
    },

    lwpDays: { type: Number, default: 0 },

    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },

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
        "pending_superadmin",
        "pending_reporting_manager",
        "approved_superadmin",
        "approved_reporting_manager",
        "rejected_superadmin",
        "rejected_reporting_manager",
      ],
      default: "pending_superadmin",
      index: true,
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

    approvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      refPath: "approvedByModel",
      default: null,
    },

    approvedByModel: {
      type: String,
      enum: ["SuperAdmin", "Admin", "Manager"],
      default: "SuperAdmin",
    },

    rejectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      refPath: "rejectedByModel",
      default: null,
    },

    rejectedByModel: {
      type: String,
      enum: ["SuperAdmin", "Admin", "Manager"],
      default: "SuperAdmin",
    },

    remarks: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },

    approvedAt: {
      type: Date,
      default: null,
    },

    rejectedAt: {
      type: Date,
      default: null,
    },

    deleteAt: {
      type: Date,
      default: null,
      index: { expires: 0 },
    },
  },
  {
    timestamps: true,
  },
);

adminLeaveSchema.plugin(leaveHistoryPlugin, {
  applicantField: "admin",
  applicantModel: "Admin",
});

adminLeaveSchema.index({ admin: 1, status: 1 });
adminLeaveSchema.index({ organisation_id: 1, status: 1 });
adminLeaveSchema.index({ startDate: 1, endDate: 1 });
adminLeaveSchema.index({ createdAt: -1 });

module.exports = mongoose.model("AdminLeave", adminLeaveSchema);