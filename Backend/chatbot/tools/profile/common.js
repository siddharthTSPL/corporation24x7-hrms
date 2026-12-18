const { z, PERSONAL_ROLES } = require("../leave/common");
const { getDefaultRepo } = require("./profileRepo");

const repoFrom = (deps) => (deps && deps.profileRepo) || getDefaultRepo();

const maskPhone = (value) => {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.length < 4) return "";
  return `${"X".repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
};

module.exports = { z, PERSONAL_ROLES, repoFrom, maskPhone };
