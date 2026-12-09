const mongoose = require("mongoose");
require("dotenv").config();
const User = require("../Models/user.model");
const ContractAgreement = require("../Models/contractagreement.model");
const { assignDefaultPermissions } = require("../utils/Onboardingdefaults.utils");
const { contractorPermissionOverrides, bootstrapContractor } = require("../utils/contractorFlow.utils");

const APPLY = process.argv.includes("--apply");

const run = async () => {
  await mongoose.connect(process.env.LINK);
  const contractors = await User.find({ workerType: "contractor" });
  console.log(`${contractors.length} contractor(s) found${APPLY ? "" : " (dry run, add --apply)"}`);
  for (const c of contractors) {
    const hasAgreements = await ContractAgreement.exists({ organisation_id: c.organisation_id, contractor: c._id });
    console.log(`- ${c.empid}: ${hasAgreements ? "agreements present" : "needs agreements"}, status ${c.contract?.status || "unset"}`);
    if (!APPLY) continue;
    if (!c.contract?.status) await User.updateOne({ _id: c._id }, { $set: { "contract.status": "active" } });
    await assignDefaultPermissions(c._id, "employee", c.organisation_id, c._id, "Admin", null, contractorPermissionOverrides());
    if (!hasAgreements) await bootstrapContractor({ contractor: c, actor: { id: c._id, model: "System" } });
  }
  await mongoose.disconnect();
};

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
