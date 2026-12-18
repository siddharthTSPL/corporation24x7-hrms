const { dateToKey } = require("../../core/dateParser");

const PERSON_MODEL = { employee: "User", manager: "Manager", admin: "Admin" };
const WORKING = { $in: ["working", null] };
const TEAM_LIMIT = 26;

const PROFILE_FIELDS = "empid f_name l_name work_email personal_contact designation department office_location date_of_joining date_of_birth employeeType status working_status Under_manager teamLeadId reporting_manager reporting_manager_model";
const PERSON_CARD_FIELDS = "f_name l_name designation department employeeType";

const defaultModels = () => ({
  User: require("../../../Models/user.model"),
  Manager: require("../../../Models/manager.model"),
  Admin: require("../../../Models/Admin.model"),
  SuperAdmin: require("../../../Models/superadmin.model"),
});

const fullName = (doc) => (doc ? [doc.f_name, doc.l_name].filter(Boolean).join(" ").trim() : "");

const toCard = (doc) => ({ name: fullName(doc), designation: doc.designation || "", department: doc.department || "", isTeamLead: doc.employeeType === "Team Lead" });

const createProfileRepo = ({ models } = {}) => {
  let m = models || null;
  const M = () => (m = m || defaultModels());

  const getPerson = async (ctx, fields) => {
    const modelName = PERSON_MODEL[ctx.role];
    if (!modelName) return null;
    return M()[modelName].findOne({ _id: ctx.userId, organisation_id: ctx.orgId }).select(fields).lean();
  };

  const resolveManager = async (ctx, person) => {
    let id = null;
    let model = null;
    if (ctx.role === "employee") {
      id = person.Under_manager || null;
      model = "Manager";
    } else {
      id = person.reporting_manager || null;
      model = person.reporting_manager_model || null;
    }
    if (!id || !M()[model]) return null;
    const filter = model === "SuperAdmin" ? { _id: id } : { _id: id, organisation_id: ctx.orgId };
    const doc = await M()[model].findOne(filter).select("f_name l_name designation").lean();
    if (!doc) return null;
    return { name: fullName(doc), designation: doc.designation || "" };
  };

  const getProfile = async (ctx) => {
    const person = await getPerson(ctx, PROFILE_FIELDS);
    if (!person) return null;
    const manager = await resolveManager(ctx, person);
    let teamLead = null;
    if (ctx.role === "employee" && person.teamLeadId) {
      const tl = await M().User.findOne({ _id: person.teamLeadId, organisation_id: ctx.orgId }).select("f_name l_name").lean();
      teamLead = tl ? fullName(tl) : null;
    }
    return {
      empId: person.empid || "",
      name: fullName(person),
      email: person.work_email || "",
      phone: person.personal_contact || "",
      designation: person.designation || "",
      department: person.department || "",
      location: person.office_location || "",
      employeeType: person.employeeType || null,
      joiningKey: person.date_of_joining ? dateToKey(person.date_of_joining) : null,
      birthKey: person.date_of_birth ? dateToKey(person.date_of_birth) : null,
      manager,
      teamLead,
      working: !person.working_status || person.working_status === "working",
    };
  };

  const getDates = async (ctx) => {
    const person = await getPerson(ctx, "f_name l_name date_of_joining date_of_birth");
    if (!person) return null;
    return { name: fullName(person), joiningKey: person.date_of_joining ? dateToKey(person.date_of_joining) : null, birthKey: person.date_of_birth ? dateToKey(person.date_of_birth) : null };
  };

  const listTeam = async (ctx) => {
    const person = await getPerson(ctx, "Under_manager reporting_manager reporting_manager_model");
    if (!person) return null;
    const org = ctx.orgId;
    const manager = await resolveManager(ctx, person);

    if (ctx.role === "employee") {
      if (!person.Under_manager) return { manager, members: [], kind: "peers", truncated: false };
      const rows = await M()
        .User.find({ organisation_id: org, Under_manager: person.Under_manager, working_status: WORKING, _id: { $ne: ctx.userId } })
        .select(PERSON_CARD_FIELDS)
        .sort({ f_name: 1 })
        .limit(TEAM_LIMIT)
        .lean();
      return { manager, members: rows.slice(0, TEAM_LIMIT - 1).map(toCard), kind: "peers", truncated: rows.length >= TEAM_LIMIT };
    }

    const reportsTo = { reporting_manager: ctx.userId, reporting_manager_model: PERSON_MODEL[ctx.role] };
    const [users, managers, admins] = await Promise.all([
      ctx.role === "manager" ? M().User.find({ organisation_id: org, Under_manager: ctx.userId, working_status: WORKING }).select(PERSON_CARD_FIELDS).sort({ f_name: 1 }).limit(TEAM_LIMIT).lean() : [],
      M().Manager.find({ organisation_id: org, working_status: WORKING, ...reportsTo }).select(PERSON_CARD_FIELDS).sort({ f_name: 1 }).limit(TEAM_LIMIT).lean(),
      M().Admin.find({ organisation_id: org, working_status: WORKING, ...reportsTo }).select(PERSON_CARD_FIELDS).sort({ f_name: 1 }).limit(TEAM_LIMIT).lean(),
    ]);
    const all = [...managers, ...admins, ...users].map(toCard);
    return { manager, members: all.slice(0, TEAM_LIMIT - 1), kind: "reports", truncated: all.length >= TEAM_LIMIT };
  };

  return { getProfile, getDates, listTeam };
};

let defaultRepo = null;
const getDefaultRepo = () => {
  if (!defaultRepo) defaultRepo = createProfileRepo();
  return defaultRepo;
};

module.exports = { createProfileRepo, getDefaultRepo, PERSON_MODEL, TEAM_LIMIT };
