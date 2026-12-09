const mongoose = require("mongoose");

const historySchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    by: { type: mongoose.Schema.Types.ObjectId },
    byModel: { type: String },
    byName: { type: String, default: "" },
    note: { type: String, default: "" },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const contractorInvoiceSchema = new mongoose.Schema(
  {
    organisation_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SuperAdmin",
      required: true,
      index: true,
    },
    contractor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    manager: { type: mongoose.Schema.Types.ObjectId, ref: "Manager", default: null },
    invoiceNumber: { type: String, required: true },
    periodStart: { type: Date, required: true },
    periodEnd: { type: Date, required: true },
    source: { type: String, enum: ["TIMESHEET", "MANUAL", "AUTO"], default: "TIMESHEET" },
    rateType: { type: String, enum: ["hourly", "daily", "monthly", "fixed"], required: true },
    rate: { type: Number, required: true, min: 0 },
    units: { type: Number, required: true, min: 0 },
    description: { type: String, trim: true, default: "", maxlength: 1000 },
    currency: { type: String, default: "INR" },
    grossAmount: { type: Number, required: true, min: 0 },
    gstPercent: { type: Number, default: 0, min: 0, max: 28 },
    gstAmount: { type: Number, default: 0, min: 0 },
    tdsPercent: { type: Number, default: 0, min: 0, max: 30 },
    tdsAmount: { type: Number, default: 0, min: 0 },
    netPayable: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: ["DRAFT", "SUBMITTED", "MANAGER_APPROVED", "APPROVED", "PAID", "REJECTED"],
      default: "DRAFT",
      index: true,
    },
    submittedAt: { type: Date },
    managerApprovedAt: { type: Date },
    approvedAt: { type: Date },
    rejectedAt: { type: Date },
    rejectionReason: { type: String, default: "" },
    payment: {
      mode: { type: String, enum: ["BANK_TRANSFER", "UPI", "CHEQUE", "CASH", "OTHER"] },
      reference: { type: String, trim: true },
      paidOn: { type: Date },
    },
    paidAt: { type: Date },
    history: [historySchema],
  },
  { timestamps: true }
);

contractorInvoiceSchema.index({ organisation_id: 1, invoiceNumber: 1 }, { unique: true });
contractorInvoiceSchema.index({ organisation_id: 1, contractor: 1, periodStart: 1 });

module.exports = mongoose.model("ContractorInvoice", contractorInvoiceSchema);
