const mongoose = require("mongoose");

const contractAgreementSchema = new mongoose.Schema(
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
    kind: {
      type: String,
      enum: ["CONTRACT", "NDA", "RENEWAL"],
      required: true,
    },
    title: { type: String, required: true, trim: true },
    body: { type: String, required: true },
    bodyHash: { type: String, required: true },
    status: {
      type: String,
      enum: ["PENDING", "SIGNED", "DECLINED", "VOID"],
      default: "PENDING",
      index: true,
    },
    termSnapshot: {
      startDate: Date,
      endDate: Date,
      rateType: String,
      rate: Number,
      tdsPercent: Number,
    },
    sentBy: { type: mongoose.Schema.Types.ObjectId },
    sentByModel: { type: String, enum: ["SuperAdmin", "Admin", "Manager", "User", "System"] },
    sentAt: { type: Date, default: Date.now },
    signedAt: { type: Date },
    signerName: { type: String, trim: true },
    signerIp: { type: String },
    signerUserAgent: { type: String },
    declinedAt: { type: Date },
    declineReason: { type: String, trim: true },
    voidedAt: { type: Date },
  },
  { timestamps: true }
);

contractAgreementSchema.index({ organisation_id: 1, contractor: 1, status: 1 });

module.exports = mongoose.model("ContractAgreement", contractAgreementSchema);
