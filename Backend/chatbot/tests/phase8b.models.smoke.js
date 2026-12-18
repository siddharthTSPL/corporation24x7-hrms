const assert = require("node:assert");
const mongoose = require("mongoose");

const User = require("../../Models/user.model");
const Reimbursement = require("../../Models/reimbursement.model");
const { createRequestRepo } = require("../tools/requests/requestRepo");

const id = () => new mongoose.Types.ObjectId();
const ctx = { userId: String(id()), orgId: String(id()) };
const fields = [];

const capture = (Model) => ({
  findOne: (filter) => {
    Model.find(filter).cast(Model);
    const chain = {
      select: (s) => {
        fields.push(...s.split(" ").map((f) => [Model, f]));
        return { lean: async () => null };
      },
    };
    return chain;
  },
});

(async () => {
  const repo = createRequestRepo({ models: { User: capture(User), Reimbursement: capture(Reimbursement) }, utils: { invalidateUserCache: () => null } });
  await repo.hasBankDetails(ctx);
  await repo.getContacts(ctx);
  await repo.findDuplicateClaim(ctx, { type: "Travel", amount: 500, dateKey: "2026-12-10" });
  fields.forEach(([Model, f]) => assert.ok(Model.schema.path(f), `${Model.modelName}.${f}`));
  console.log("phase8b models smoke: OK");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
