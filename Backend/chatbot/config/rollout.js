const fs = require("fs");
const path = require("path");
const config = require("./env");
const { logger } = require("../utils/logger");

const ALL_ROLES = ["employee", "manager", "admin", "superadmin"];
const FILE_CHECK_MS = 5000;

const parseList = (raw) =>
  String(raw || "")
    .split(",")
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);

const cleanRoles = (list, label) => {
  const out = [];
  for (const role of list) {
    if (ALL_ROLES.includes(role)) out.push(role);
    else logger.warn(`rollout: unknown role "${role}" in ${label} ignored`);
  }
  return [...new Set(out)];
};

const cleanOrgIds = (list) => [...new Set(list.map((v) => String(v).trim()).filter((v) => /^[0-9a-f]{24}$/i.test(v)).map((v) => v.toLowerCase()))];

const envBase = () => {
  const roles = process.env.CHATBOT_ENABLED_ROLES ? cleanRoles(parseList(process.env.CHATBOT_ENABLED_ROLES), "CHATBOT_ENABLED_ROLES") : [...ALL_ROLES];
  const writeRoles = process.env.CHATBOT_WRITE_ROLES ? cleanRoles(parseList(process.env.CHATBOT_WRITE_ROLES), "CHATBOT_WRITE_ROLES") : [...ALL_ROLES];
  const orgIds = process.env.CHATBOT_PILOT_ORG_IDS ? cleanOrgIds(parseList(process.env.CHATBOT_PILOT_ORG_IDS)) : [];
  return { roles, writeRoles, orgIds };
};

const rolloutFilePath = () => process.env.CHATBOT_ROLLOUT_FILE || path.join(__dirname, "rollout.json");

const createRollout = ({ baseConfig = config, readFile = (p) => fs.readFileSync(p, "utf8"), statFile = (p) => fs.statSync(p), now = () => Date.now(), filePath = rolloutFilePath } = {}) => {
  const base = envBase();
  let cache = { checkedAt: -Infinity, mtimeMs: -1, overrides: null };

  const loadOverrides = () => {
    const t = now();
    if (t - cache.checkedAt < FILE_CHECK_MS) return cache.overrides;
    cache.checkedAt = t;
    const file = filePath();
    let stat;
    try {
      stat = statFile(file);
    } catch (err) {
      cache.mtimeMs = -1;
      cache.overrides = null;
      return null;
    }
    if (stat.mtimeMs === cache.mtimeMs) return cache.overrides;
    try {
      const parsed = JSON.parse(readFile(file));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("rollout file must be a JSON object");
      cache.overrides = parsed;
      cache.mtimeMs = stat.mtimeMs;
      logger.info(`rollout: loaded ${file}`);
    } catch (err) {
      logger.error(`rollout: ignoring invalid ${file}: ${err.message}`);
      cache.mtimeMs = stat.mtimeMs;
    }
    return cache.overrides;
  };

  const getState = () => {
    const o = loadOverrides() || {};
    const roles = Array.isArray(o.roles) ? cleanRoles(o.roles.map((v) => String(v).toLowerCase()), "rollout.json roles") : base.roles;
    const writeRoles = Array.isArray(o.writeRoles) ? cleanRoles(o.writeRoles.map((v) => String(v).toLowerCase()), "rollout.json writeRoles") : base.writeRoles;
    const orgIds = Array.isArray(o.orgIds) ? cleanOrgIds(o.orgIds) : base.orgIds;
    return {
      enabled: !!baseConfig.enabled && o.enabled !== false,
      writeEnabled: !!baseConfig.writeToolsEnabled && o.writeEnabled !== false,
      roles,
      writeRoles,
      orgIds,
      note: typeof o.note === "string" ? o.note.slice(0, 200) : null,
      fileActive: !!loadOverrides(),
    };
  };

  const chatAllowed = (ctx) => {
    const s = getState();
    if (!s.enabled) return { ok: false, reason: "disabled" };
    if (!ctx || !s.roles.includes(ctx.role)) return { ok: false, reason: "role_not_enabled" };
    if (s.orgIds.length && !s.orgIds.includes(String(ctx.orgId).toLowerCase())) return { ok: false, reason: "org_not_enabled" };
    return { ok: true, reason: null };
  };

  const writeAllowed = (ctx) => {
    if (!chatAllowed(ctx).ok) return false;
    const s = getState();
    return s.writeEnabled && s.writeRoles.includes(ctx.role);
  };

  const reset = () => {
    cache = { checkedAt: -Infinity, mtimeMs: -1, overrides: null };
  };

  const ALLOWED_PATCH = ["enabled", "writeEnabled", "writeRoles", "roles", "note"];

  const updateFile = (patch, { writeFile = (p, d) => fs.writeFileSync(p, d), renameFile = (a, b) => fs.renameSync(a, b) } = {}) => {
    const file = filePath();
    let current = {};
    try {
      current = JSON.parse(readFile(file));
      if (!current || typeof current !== "object" || Array.isArray(current)) current = {};
    } catch (err) {
      current = {};
    }
    const next = { ...current };
    for (const key of ALLOWED_PATCH) {
      if (patch[key] === undefined) continue;
      if (key === "enabled" || key === "writeEnabled") next[key] = !!patch[key];
      else if (key === "note") next[key] = String(patch[key]).slice(0, 200);
      else next[key] = cleanRoles((Array.isArray(patch[key]) ? patch[key] : []).map((v) => String(v).toLowerCase()), key);
    }
    const tmp = `${file}.tmp`;
    writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`);
    renameFile(tmp, file);
    reset();
    return getState();
  };

  return { getState, chatAllowed, writeAllowed, reset, updateFile };
};

let defaultRollout = null;
const getRollout = () => {
  if (!defaultRollout) defaultRollout = createRollout();
  return defaultRollout;
};

module.exports = { createRollout, getRollout, ALL_ROLES };
