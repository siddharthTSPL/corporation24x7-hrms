const { keyToDate, keyToEndDate } = require("../../core/dateParser");

const defaultModels = () => ({
  User: require("../../../Models/user.model"),
  Manager: require("../../../Models/manager.model"),
  Admin: require("../../../Models/Admin.model"),
  Reimbursement: require("../../../Models/reimbursement.model"),
});

const defaultUtils = () => ({
  invalidateUserCache: require("../../../middleware/cache/cache.middleware").invalidateUserCache,
});

const COLUMN = { personal: "personal_contact", emergency: "e_contact" };

const createRequestRepo = ({ models, utils } = {}) => {
  let m = models || null;
  let u = utils || null;
  const M = () => (m = m || defaultModels());
  const U = () => (u = u || defaultUtils());

  const personKey = (ctx) => ({ manager: "Manager", admin: "Admin" })[ctx.role] || "User";

  const hasBankDetails = async (ctx) => {
    const user = await M()[personKey(ctx)].findOne({ _id: ctx.userId, organisation_id: ctx.orgId }).select("bank_name account_holder_name account_number ifsc_code").lean();
    return !!user && ["bank_name", "account_holder_name", "account_number", "ifsc_code"].every((k) => String(user[k] || "").trim());
  };

  const findDuplicateClaim = async (ctx, { type, amount, dateKey }) => {
    const doc = await M()
      .Reimbursement.findOne({
        organisation_id: ctx.orgId,
        submittedBy: ctx.userId,
        submitterModel: personKey(ctx),
        reimbursementType: type,
        amountClaimed: amount,
        expenseDate: { $gte: keyToDate(dateKey), $lte: keyToEndDate(dateKey) },
        status: { $in: ["submitted", "approved", "paid"] },
        isDeleted: { $ne: true },
      })
      .select("claimNumber status")
      .lean();
    return doc ? { claimNumber: doc.claimNumber, status: doc.status } : null;
  };

  const getContacts = async (ctx) => {
    const user = await M().User.findOne({ _id: ctx.userId, organisation_id: ctx.orgId }).select("personal_contact e_contact").lean();
    return user ? { personal: user.personal_contact || "", emergency: user.e_contact || "" } : null;
  };

  const updateContact = async (ctx, field, mobile) => {
    const user = await M().User.findOne({ _id: ctx.userId, organisation_id: ctx.orgId });
    if (!user) return null;
    user[COLUMN[field]] = mobile;
    user.updatedAt = Date.now();
    await user.save();
    U().invalidateUserCache(user._id);
    return { field };
  };

  return { hasBankDetails, findDuplicateClaim, getContacts, updateContact };
};

let defaultRepo = null;
const getDefaultRepo = () => {
  if (!defaultRepo) defaultRepo = createRequestRepo();
  return defaultRepo;
};

module.exports = { createRequestRepo, getDefaultRepo };
