const mongoose = require("mongoose");

const contractorChecklistSchema = new mongoose.Schema(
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
    },
    items: [
      {
        key: { type: String, required: true },
        done: { type: Boolean, default: false },
        note: { type: String, trim: true, default: "" },
        doneAt: { type: Date },
        doneBy: { type: mongoose.Schema.Types.ObjectId },
        doneByModel: { type: String },
      },
    ],
  },
  { timestamps: true }
);

contractorChecklistSchema.index(
  { organisation_id: 1, contractor: 1 },
  { unique: true }
);

module.exports = mongoose.model("ContractorChecklist", contractorChecklistSchema);
