const mongoose = require("mongoose");
const { Schema } = mongoose;

// One entry per thing that happened to the request (audit trail).
const historySchema = new Schema(
  {
    action: {
      type: String,
      required: true,
      enum: ["SUBMITTED", "APPROVED", "REJECTED", "FORWARDED", "AUTO_FORWARDED"],
    },
    by: { type: Schema.Types.ObjectId, default: null },
    by_model: {
      type: String,
      enum: ["User", "Manager", "Admin", "SuperAdmin", "System"],
      default: null,
    },
    to: { type: Schema.Types.ObjectId, default: null },
    to_model: { type: String, default: null },
    comment: { type: String, default: "", maxlength: 500 },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const timesheetFixRequestSchema = new Schema(
  {
    // organisation_id is the SuperAdmin _id, same as every other timesheet model
    organisation_id: {
      type: Schema.Types.ObjectId,
      ref: "SuperAdmin",
      required: true,
      index: true,
    },

    // who is asking for the fix
    requester: {
      type: Schema.Types.ObjectId,
      required: true,
      refPath: "requester_model",
    },
    requester_model: {
      type: String,
      required: true,
      enum: ["Admin", "Manager", "User"],
    },

    // what needs fixing
    timesheet: {
      type: Schema.Types.ObjectId,
      ref: "Timesheet",
      required: true,
    },
    time_log: { type: Schema.Types.ObjectId, ref: "TimeLog", required: true },
    log_date: { type: Date, required: true },
    original_minutes: { type: Number, required: true },
    requested_minutes: { type: Number, required: true, min: 1, max: 1440 },
    reason: { type: String, required: true, trim: true, maxlength: 500 },

    status: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      default: "PENDING",
      index: true,
    },

    // who currently holds the request. The 5-day auto-forward clock is
    // handler_assigned_at; it is reset every time the request moves.
    currentHandler: {
      type: Schema.Types.ObjectId,
      refPath: "currentHandlerModel",
      default: null,
    },
    currentHandlerModel: {
      type: String,
      enum: ["Manager", "Admin", "SuperAdmin", null],
      default: null,
    },
    handler_assigned_at: { type: Date, default: Date.now },
    escalation_level: { type: Number, default: 0 },

    history: [historySchema],
  },
  { timestamps: true },
);

// auto-forward job: PENDING requests, oldest assignment first
timesheetFixRequestSchema.index({ status: 1, handler_assigned_at: 1 });
// approver inbox
timesheetFixRequestSchema.index({
  organisation_id: 1,
  currentHandler: 1,
  status: 1,
});
// employee "my requests"
timesheetFixRequestSchema.index({ organisation_id: 1, requester: 1, createdAt: -1 });
// only ONE open request per time log
timesheetFixRequestSchema.index(
  { time_log: 1 },
  { unique: true, partialFilterExpression: { status: "PENDING" } },
);

module.exports =
  mongoose.models.TimesheetFixRequest ||
  mongoose.model("TimesheetFixRequest", timesheetFixRequestSchema);
