const PERSON_MODEL = { employee: "User", manager: "Manager", admin: "Admin" };

const defaultModels = () => ({
  Permission: require("../../Models/permission.model"),
  SuperAdmin: require("../../Models/superadmin.model"),
});

const defaultUnlockedPlans = () => require("../../middleware/auth/planFeatureGate.middleware").UNLOCKED_PLANS;

const createAccess = ({ models, unlockedPlans } = {}) => {
  let m = models || null;
  const M = () => (m = m || defaultModels());

  const permission = async (ctx, path, { legacyDefault = false } = {}) => {
    const userModel = PERSON_MODEL[ctx.role];
    if (!userModel) return false;
    const doc = await M().Permission.findOne({ user_id: ctx.userId, user_model: userModel, organisation_id: ctx.orgId }).lean();
    if (!doc) return legacyDefault;
    let value = doc;
    for (const key of String(path).split(".")) value = value == null ? undefined : value[key];
    if (value === undefined) return legacyDefault;
    return !!value;
  };

  const plan = async (ctx) => {
    const org = await M().SuperAdmin.findById(ctx.orgId).select("licenses is_trial_active trial_expires_at");
    if (!org) return false;
    if (typeof org.isTrialValid === "function" && org.isTrialValid()) return true;
    const unlocked = unlockedPlans || defaultUnlockedPlans();
    const now = Date.now();
    const license = (org.licenses || []).find((l) => l.product === "torchx_talent" && l.isActive && new Date(l.expiresAt).getTime() > now);
    return !!license && unlocked.includes(license.plan);
  };

  return { permission, plan };
};

let defaultAccess = null;
const getDefaultAccess = () => {
  if (!defaultAccess) defaultAccess = createAccess();
  return defaultAccess;
};

const accessFrom = (deps) => (deps && deps.access) || getDefaultAccess();

module.exports = { createAccess, getDefaultAccess, accessFrom, PERSON_MODEL };
