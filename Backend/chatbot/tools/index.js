const ROLES = ["employee", "manager", "admin", "superadmin"];
const RISKS = ["read", "write", "manager_write"];
const NAME_RE = /^[a-z][a-z0-9_]{2,59}$/;

class ToolRegistryError extends Error {
  constructor(issues) {
    super(`Invalid tool registry:\n- ${issues.join("\n- ")}`);
    this.name = "ToolRegistryError";
    this.issues = issues;
  }
}

const requiredKeysOf = (tool) => (Array.isArray(tool.required) ? tool.required : []);

const schemaKeys = (schema) => {
  const shape = typeof schema.shape === "function" ? schema.shape() : schema.shape;
  return shape && typeof shape === "object" ? Object.keys(shape) : null;
};

const validateTool = (tool, index) => {
  const issues = [];
  const label = tool && typeof tool.name === "string" ? tool.name : `tool #${index}`;
  const bad = (msg) => issues.push(`${label}: ${msg}`);

  if (!tool || typeof tool !== "object") return [`${label}: not an object`];
  if (typeof tool.name !== "string" || !NAME_RE.test(tool.name)) bad("name must be snake_case (3-60 chars)");
  if (typeof tool.description !== "string" || !tool.description.trim()) bad("description missing");
  if (!Array.isArray(tool.roles) || !tool.roles.length) bad("roles must be a non-empty array");
  else tool.roles.forEach((r) => { if (!ROLES.includes(r)) bad(`unknown role "${r}"`); });
  if (!tool.params || typeof tool.params.safeParse !== "function") bad("params must be a zod schema");
  if (!Array.isArray(tool.required)) bad("required must be an array");
  if (!RISKS.includes(tool.risk)) bad(`risk must be one of ${RISKS.join(", ")}`);
  if (typeof tool.confirm !== "boolean") bad("confirm must be boolean");
  else if (tool.risk === "read" && tool.confirm) bad("read tools must not need confirm");
  else if (tool.risk && tool.risk !== "read" && !tool.confirm) bad("write tools must set confirm: true");
  ["validate", "execute", "format"].forEach((fn) => {
    if (typeof tool[fn] !== "function") bad(`${fn} must be a function`);
  });
  if (tool.extract !== undefined && typeof tool.extract !== "function") bad("extract must be a function");
  if (tool.fromRoute !== undefined && typeof tool.fromRoute !== "function") bad("fromRoute must be a function");
  if (tool.risk && tool.risk !== "read" && typeof tool.confirmDetails !== "function") bad("write tools must define confirmDetails(ctx, params, lang, data)");

  if (tool.params && typeof tool.params.safeParse === "function" && Array.isArray(tool.required)) {
    const keys = schemaKeys(tool.params);
    if (keys) {
      tool.required.forEach((k) => { if (!keys.includes(k)) bad(`required param "${k}" is not in params schema`); });
    }
    const askFor = tool.askFor && typeof tool.askFor === "object" ? tool.askFor : {};
    tool.required.forEach((k) => { if (!askFor[k]) bad(`askFor missing for required param "${k}"`); });
  }
  return issues;
};

const createRegistry = (tools = []) => {
  const issues = [];
  const map = new Map();
  tools.forEach((tool, i) => {
    issues.push(...validateTool(tool, i));
    if (tool && typeof tool.name === "string") {
      if (map.has(tool.name)) issues.push(`${tool.name}: duplicate tool name`);
      map.set(tool.name, tool);
    }
  });
  if (issues.length) throw new ToolRegistryError(issues);

  return Object.freeze({
    get: (name) => map.get(name) || null,
    has: (name) => map.has(name),
    names: () => [...map.keys()],
    list: () => [...map.values()],
    isReadOnly: (name) => !!map.get(name) && map.get(name).risk === "read",
    isWrite: (name) => !!map.get(name) && map.get(name).risk !== "read",
    size: map.size,
  });
};

let defaultRegistry = null;
const getRegistry = () => {
  if (!defaultRegistry) {
    // eslint-disable-next-line global-require
    defaultRegistry = createRegistry([...require("./leave"), ...require("./wfh"), ...require("./requests"), ...require("./services"), ...require("./tickets"), ...require("./timesheet"), ...require("./approvals"), ...require("./team"), ...require("./recruitment"), ...require("./attendance"), ...require("./profile"), ...require("./payroll"), ...require("./misc")]);
  }
  return defaultRegistry;
};
const resetRegistry = () => {
  defaultRegistry = null;
};

module.exports = { createRegistry, getRegistry, resetRegistry, validateTool, ToolRegistryError, ROLES, RISKS, requiredKeysOf };
