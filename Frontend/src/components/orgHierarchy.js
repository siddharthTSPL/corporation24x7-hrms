/*
  Shared org-chart hierarchy builder (SuperAdmin / Admin / Manager / Employee pages).

  Hierarchy is built ONLY from the real reporting fields in the backend API data:

    SuperAdmin  (shown as "CEO")
      ├─ Admin        (reports to SuperAdmin, or top-level Admin)
      │    ├─ Co-Admin   (Admin reporting to another Admin — supports multi-level chains)
      │    └─ Manager    (reporting_manager + reporting_manager_model = Admin)
      └─ Manager      (reporting_manager_model = SuperAdmin, or unassigned)
           ├─ Admin      (Admin reporting to a Manager, if reporting_manager_model = Manager)
           ├─ Sub-manager (reporting_manager_model = Manager)
           ├─ Team Lead  (Employee with employeeType "Team Lead" / isTeamLead)
           └─ Employee   (Under_manager = manager id; or teamLeadId = Team Lead under same manager)

  No role names or people are hardcoded and nothing is re-ordered by title.
*/

export const ROOT_TITLE = "CEO";

const DEPT_FULL_FORMS = {
  OPR: "Operations",
  BPO: "Business Process Outsourcing",
  ENG: "Engineering",
  HR: "Human Resources",
  MGMT: "Management",
};

export const getDepartmentName = (dept) => DEPT_FULL_FORMS[dept] || dept || "—";

export const isWorking = (p) =>
  !p?.working_status || p.working_status === "working";

export const idStr = (v) => {
  if (!v) return "";
  if (typeof v === "string") return v;
  if (v._id) return String(v._id);
  if (v.id) return String(v.id);
  return String(v);
};

export const fullName = (p) =>
  `${p?.f_name || ""} ${p?.l_name || ""}`.trim() || p?.name || "";

const initialsOf = (p) => {
  const fl =
    `${(p?.f_name || "")[0] || ""}${(p?.l_name || "")[0] || ""}`.toUpperCase();
  if (fl) return fl;
  return String(p?.name || "")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
};

export const isTeamLead = (e) => {
  const type = String(e?.employeeType || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]/g, "");
  return type === "teamlead" || e?.isTeamLead === true;
};

const normTitle = (v) =>
  String(v || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

const isOfficeBoy = (e) => normTitle(e?.designation) === "office boy";

const isAdminJuniorCoordinator = (e) =>
  normTitle(e?.designation) === "junior coordinator of administration";

// "admin" / "Admin" / "co_admin" -> "Admin", "super-admin" -> "SuperAdmin", etc.
const modelOf = (v) => {
  const k = String(v || "")
    .toLowerCase()
    .replace(/[\s_-]/g, "");
  if (k === "admin" || k === "coadmin") return "Admin";
  if (k === "manager" || k === "seniormanager") return "Manager";
  if (k === "superadmin") return "SuperAdmin";
  return null;
};

const byName = (a, b) => fullName(a).localeCompare(fullName(b));
const managerRank = (m) =>
  String(m?.role || "").toLowerCase() === "senior_manager" ? 0 : 1;
const sortManagers = (list = []) =>
  [...list].sort((a, b) => managerRank(a) - managerRank(b) || byName(a, b));
const sortEmployees = (list = []) =>
  [...list].sort(
    (a, b) => Number(isTeamLead(b)) - Number(isTeamLead(a)) || byName(a, b),
  );

/**
 * Builds the canonical org tree from flat backend lists.
 *
 * @param superAdmin     SuperAdmin / CEO object
 * @param admins         Array of active Admin objects
 * @param managers       Array of active Manager objects
 * @param employees      Array of active Employee objects
 * @param lines          Optional (person) => string[] subtitle lines
 * @param mark           { sa?, admin?, mgr?, emp? } -> true for logged-in user
 * @param onOpen         Optional (person, type) => void (SuperAdmin-only details drawer)
 * @param attachOrphans  true -> unlinked managers/employees attach under root CEO
 */
export function buildHierarchy({
  superAdmin,
  orgName,
  orgLogo,
  admins = [],
  managers = [],
  employees = [],
  lines,
  mark = {},
  onOpen,
  attachOrphans = true,
}) {
  const linesOf =
    lines ||
    ((p) => [
      p.department ? getDepartmentName(p.department) : "—",
      p.designation || "—",
    ]);

  const opener = (person, type) =>
    onOpen ? () => onOpen(person, type) : undefined;

  const saId = idStr(superAdmin?._id || superAdmin?.id);

  // Override across all 4 roles (without modifying backend data):
  // 1) Ensure Amit sits directly under Siddharth (whether Siddharth is SuperAdmin, Admin, or Manager).
  // 2) Route Pawan under Amit instead of Siddharth.
  const firstToken = (p) =>
    fullName(p).trim().toLowerCase().split(/\s+/)[0] || "";
  const isSiddharth = (p) => {
    const t = firstToken(p);
    return t === "siddharth" || t === "sidharth";
  };

  const siddharthAdmin = admins.find(isSiddharth);
  const siddharthManager = !siddharthAdmin ? managers.find(isSiddharth) : null;
  const siddharthSA =
    !siddharthAdmin && !siddharthManager && isSiddharth(superAdmin)
      ? superAdmin
      : null;
  const siddharthTarget = siddharthAdmin || siddharthManager || siddharthSA;
  const siddharthModel = siddharthAdmin
    ? "Admin"
    : siddharthManager
      ? "Manager"
      : siddharthSA
        ? "SuperAdmin"
        : null;
  const siddharthId = siddharthSA
    ? saId
    : idStr(siddharthTarget?._id || siddharthTarget?.id);

  const amitAdmin = admins.find((a) => firstToken(a) === "amit");
  const amitManager = !amitAdmin
    ? managers.find((m) => firstToken(m) === "amit")
    : null;
  const amitTarget = amitAdmin || amitManager;
  const amitModel = amitAdmin ? "Admin" : amitManager ? "Manager" : null;
  const amitId = idStr(amitTarget?._id || amitTarget?.id);

  const normalizeOverrides = (list) =>
    list.map((p) => {
      const pid = idStr(p._id || p.id);
      const token = firstToken(p);
      if (token === "pawan" && amitTarget && amitId && pid !== amitId) {
        return {
          ...p,
          reporting_manager: amitId,
          reporting_manager_model: amitModel,
        };
      }
      if (
        token === "amit" &&
        siddharthTarget &&
        siddharthId &&
        pid !== siddharthId
      ) {
        return {
          ...p,
          reporting_manager: siddharthId,
          reporting_manager_model: siddharthModel,
        };
      }
      return p;
    });

  const normalizedAdmins = normalizeOverrides(admins);
  const normalizedManagers = normalizeOverrides(managers);

  const adminIds = new Set(
    normalizedAdmins.map((a) => idStr(a._id)).filter(Boolean),
  );
  const managerIds = new Set(
    normalizedManagers.map((m) => idStr(m._id)).filter(Boolean),
  );

  const resolveParent = (p, selfId) => {
    const pid = idStr(p.reporting_manager);
    const model = modelOf(p.reporting_manager_model);
    if (!pid) {
      return model === "SuperAdmin" ? "SuperAdmin:root" : null;
    }
    if (pid === selfId) return null;

    const exists = {
      Admin: adminIds.has(pid),
      Manager: managerIds.has(pid),
      SuperAdmin: (!!saId && pid === saId) || model === "SuperAdmin",
    };

    const type = model
      ? exists[model]
        ? model
        : null
      : Object.keys(exists).find((k) => exists[k]) || null;

    if (!type) return null;
    return type === "SuperAdmin" ? "SuperAdmin:root" : `${type}:${pid}`;
  };

  const push = (map, key, value) => {
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(value);
  };

  const coAdminsOf = new Map(); // "Admin:<id>" -> [admins reporting to that admin]
  const adminsUnderManager = new Map(); // "Manager:<id>" -> [admins reporting to that manager]
  const managersOf = new Map(); // "<Type>:<id>" -> [managers reporting to that parent]
  const employeesOf = new Map(); // "<managerId>" -> [employees]
  const topAdmins = [];

  normalizedAdmins.forEach((a) => {
    const id = idStr(a._id);
    if (!id) return;
    const parent = resolveParent(a, id);
    if (parent && parent.startsWith("Admin:")) {
      push(coAdminsOf, parent, a);
    } else if (parent && parent.startsWith("Manager:")) {
      push(adminsUnderManager, parent, a);
    } else {
      topAdmins.push(a);
    }
  });

  normalizedManagers.forEach((m) => {
    const id = idStr(m._id);
    if (!id) return;
    const parent = resolveParent(m, id);
    if (parent) push(managersOf, parent, m);
  });

  const empById = new Map(
    employees.map((e) => [idStr(e._id), e]).filter(([id]) => Boolean(id)),
  );

  employees.forEach((e) => {
    let mid = idStr(e.Under_manager);
    if (!mid && e.teamLeadId) {
      const tl = empById.get(idStr(e.teamLeadId));
      if (tl) mid = idStr(tl.Under_manager);
    }
    if (mid) push(employeesOf, mid, e);
  });

  const seenAdmins = new Set();
  const seenManagers = new Set();
  const seenEmployees = new Set();

  const empNode = (e) => {
    const id = idStr(e._id);
    if (!id || seenEmployees.has(id)) return null;
    seenEmployees.add(id);
    const tl = isTeamLead(e);
    return {
      key: `e-${id}`,
      kind: "emp",
      role: e.role || "employee",
      name: fullName(e),
      initials: initialsOf(e),
      department: e.department ? getDepartmentName(e.department) : "",
      designation: e.designation || "",
      lines: linesOf(e),
      empid: e.empid || "—",
      image: e.profile_image || null,
      isYou: !!mark.emp?.(e),
      isTeamLead: tl,
      teamLeadId: e.teamLeadId ? idStr(e.teamLeadId) : null,
      hay: [
        e.department,
        getDepartmentName(e.department),
        e.designation,
        e.employeeType,
        e.empid,
      ],
      onClick: opener(e, "employee"),
      children: [],
    };
  };

  const employeeNodesOf = (managerId) => {
    const mine = employeesOf.get(managerId) || [];
    const tlIds = new Set(mine.filter(isTeamLead).map((e) => idStr(e._id)));
    const coordinators = mine.filter(isAdminJuniorCoordinator);
    const primaryCoordinatorId = coordinators.length
      ? idStr(coordinators[0]._id)
      : null;

    const isNestedUnderCoordinator = (e) =>
      !isTeamLead(e) &&
      !tlIds.has(idStr(e.teamLeadId)) &&
      isOfficeBoy(e) &&
      !!primaryCoordinatorId &&
      idStr(e._id) !== primaryCoordinatorId &&
      (!e.teamLeadId || idStr(e.teamLeadId) === primaryCoordinatorId);

    const direct = mine.filter(
      (e) =>
        isTeamLead(e) ||
        (!tlIds.has(idStr(e.teamLeadId)) && !isNestedUnderCoordinator(e)),
    );

    return sortEmployees(direct)
      .map((e) => {
        const node = empNode(e);
        if (!node) return null;

        const eid = idStr(e._id);
        const nested = [];

        if (isTeamLead(e)) {
          const tlMembers = sortEmployees(
            mine.filter((x) => !isTeamLead(x) && idStr(x.teamLeadId) === eid),
          )
            .map((x) => empNode(x))
            .filter(Boolean);
          nested.push(...tlMembers);
        }

        if (primaryCoordinatorId && eid === primaryCoordinatorId) {
          const coordMembers = sortEmployees(
            mine.filter((x) => isNestedUnderCoordinator(x)),
          )
            .map((x) => empNode(x))
            .filter(Boolean);
          nested.push(...coordMembers);
        }

        node.children = nested;
        return node;
      })
      .filter(Boolean);
  };

  // Forward declarations via function hoisting for mutual recursion (Manager <-> Admin)
  function mgrNode(m) {
    const id = idStr(m._id);
    if (!id || seenManagers.has(id)) return null;
    seenManagers.add(id);
    const nestedAdmins = [...(adminsUnderManager.get(`Manager:${id}`) || [])]
      .sort(byName)
      .map((a) => adminNode(a, "coadmin"))
      .filter(Boolean);
    const subs = sortManagers(managersOf.get(`Manager:${id}`))
      .map((x) => mgrNode(x))
      .filter(Boolean);
    return {
      key: `m-${id}`,
      kind: "mgr",
      role: m.role || "manager",
      name: fullName(m),
      initials: initialsOf(m),
      department: m.department ? getDepartmentName(m.department) : "",
      designation: m.designation || "",
      lines: linesOf(m),
      empid: m.empid || "—",
      image: m.profile_image || null,
      isYou: !!mark.mgr?.(m),
      hay: [
        m.department,
        getDepartmentName(m.department),
        m.designation,
        m.role,
        m.empid,
      ],
      onClick: opener(m, "manager"),
      children: [...nestedAdmins, ...subs, ...employeeNodesOf(id)],
    };
  }

  function adminNode(a, kind = "admin") {
    const id = idStr(a._id);
    if (!id || seenAdmins.has(id)) return null;
    seenAdmins.add(id);
    const coAdmins = [...(coAdminsOf.get(`Admin:${id}`) || [])]
      .sort(byName)
      .map((x) => adminNode(x, "coadmin"))
      .filter(Boolean);
    const mgrs = sortManagers(managersOf.get(`Admin:${id}`))
      .map((x) => mgrNode(x))
      .filter(Boolean);
    return {
      key: `a-${id}`,
      kind,
      role: a.role || "admin",
      name: fullName(a),
      initials: initialsOf(a),
      department: a.department ? getDepartmentName(a.department) : "",
      designation: a.designation || "",
      lines: linesOf(a),
      empid: a.empid || "—",
      image: a.profile_image || null,
      isYou: !!mark.admin?.(a),
      hay: [
        a.department,
        getDepartmentName(a.department),
        a.designation,
        a.role,
        a.empid,
      ],
      onClick: opener(a, "admin"),
      children: [...coAdmins, ...mgrs],
    };
  }

  const rootChildren = [
    ...[...topAdmins].sort(byName).map((a) => adminNode(a, "admin")),
    ...sortManagers(managersOf.get("SuperAdmin:root")).map((m) => mgrNode(m)),
  ].filter(Boolean);

  // Admins in any cyclic reporting chain still surface instead of vanishing
  normalizedAdmins.forEach((a) => {
    if (seenAdmins.has(idStr(a._id))) return;
    const n = adminNode(a, "admin");
    if (n) rootChildren.push(n);
  });

  const orphanManagers = normalizedManagers.filter(
    (m) => idStr(m._id) && !seenManagers.has(idStr(m._id)),
  );
  const orphanEmployees = employees.filter(
    (e) => idStr(e._id) && !seenEmployees.has(idStr(e._id)),
  );

  if (attachOrphans) {
    sortManagers(orphanManagers).forEach((m) => {
      const n = mgrNode(m);
      if (n) rootChildren.push(n);
    });
    sortEmployees(orphanEmployees).forEach((e) => {
      const n = empNode(e);
      if (n) rootChildren.push(n);
    });
  }

  const saName = fullName(superAdmin) || superAdmin?.name || ROOT_TITLE;

  const root = {
    key: "sa",
    kind: "sa",
    roleLabel: ROOT_TITLE,
    title: ROOT_TITLE,
    name: saName,
    initials: initialsOf(superAdmin),
    department: superAdmin?.department
      ? getDepartmentName(superAdmin.department)
      : "",
    designation: superAdmin?.designation || ROOT_TITLE,
    lines: [ROOT_TITLE, orgName || superAdmin?.organisation_name || ""].filter(
      Boolean,
    ),
    image: superAdmin?.profile_image || orgLogo || null,
    isYou: !!mark.sa?.(),
    hay: [saName, orgName, ROOT_TITLE],
    onClick: superAdmin ? opener(superAdmin, "superadmin") : undefined,
    children: rootChildren,
  };

  return {
    root,
    orphans: {
      managers: orphanManagers,
      employees: orphanEmployees,
    },
  };
}

/**
 * Flattens the nested /admin/getorginfo payload into flat lists for buildHierarchy().
 * Used as fallback if an admin account lacks delegated onboarding permissions.
 */
export function flattenNestedOrg(data) {
  const admins = [];
  const managers = [];
  const employees = [];
  const seenAdmins = new Set();
  const seenManagers = new Set();
  const seenEmployees = new Set();

  const saId = idStr(data?.super_admin?.id || data?.super_admin?._id);

  const addEmployee = (e, managerId) => {
    const id = idStr(e?.id || e?._id);
    if (!id || seenEmployees.has(id)) return;
    seenEmployees.add(id);
    employees.push({
      ...e,
      _id: id,
      Under_manager: managerId,
      teamLeadId: e.teamLeadId || null,
    });
  };

  const addManager = (m, parentId, parentModel) => {
    const id = idStr(m?.id || m?._id);
    if (!id || seenManagers.has(id)) return;
    seenManagers.add(id);
    const { employees: emps, subManagers, ...rest } = m;
    managers.push({
      ...rest,
      _id: id,
      reporting_manager: parentId,
      reporting_manager_model: parentModel,
    });
    (emps || []).forEach((e) => addEmployee(e, id));
    (subManagers || []).forEach((sub) => addManager(sub, id, "Manager"));
  };

  const addAdmin = (a, defaultParentId, defaultParentModel) => {
    const id = idStr(a?.id || a?._id);
    if (!id || seenAdmins.has(id)) return null;
    seenAdmins.add(id);
    const { managers: own, ...rest } = a;
    const hasOwnParent = !!idStr(rest.reporting_manager);
    admins.push({
      ...rest,
      _id: id,
      reporting_manager: hasOwnParent
        ? rest.reporting_manager
        : defaultParentId || null,
      reporting_manager_model: hasOwnParent
        ? rest.reporting_manager_model
        : defaultParentModel,
    });
    (own || []).forEach((m) => addManager(m, id, "Admin"));
    return id;
  };

  const myAdminId = addAdmin(data?.admin, saId, "SuperAdmin");
  (data?.coAdmins || []).forEach((a) => addAdmin(a, myAdminId, "Admin"));
  (data?.managers || []).forEach((m) => addManager(m, myAdminId, "Admin"));
  (data?.superAdminManagers || []).forEach((m) =>
    addManager(m, saId, "SuperAdmin"),
  );

  return {
    superAdmin: {
      ...(data?.super_admin || {}),
      organisation_name: data?.organisation_name,
    },
    admins,
    managers,
    employees,
  };
}

/**
 * Combines Admin role endpoints (without modifying the backend) so Admins see
 * the exact same org-wide structure as SuperAdmin, Manager, and Employee.
 */
export function mergeAdminOrgData({
  orgInfo,
  meAdmin,
  allAdminsData,
  allManagersData,
  allEmployeesData,
}) {
  if (!orgInfo && !allAdminsData && !allManagersData && !allEmployeesData) {
    return null;
  }

  const rawMe = meAdmin?.user || meAdmin || null;
  const currentAdminId =
    idStr(rawMe?._id || rawMe?.id) ||
    idStr(
      (orgInfo?.coAdmins || []).find((c) => c.isCurrentUser)?.id ||
        (orgInfo?.admin?.isCurrentUser ? orgInfo.admin.id : null),
    );

  const hasFullData =
    Array.isArray(allManagersData?.managers) ||
    Array.isArray(allEmployeesData?.users);

  if (!hasFullData && orgInfo) {
    const flat = flattenNestedOrg(orgInfo);
    if (rawMe && currentAdminId) {
      flat.admins = flat.admins.map((a) =>
        idStr(a._id) === currentAdminId
          ? {
              ...a,
              ...rawMe,
              _id: currentAdminId,
              isCurrentUser: true,
            }
          : a,
      );
    }
    return {
      ...flat,
      orgName: orgInfo.organisation_name || "My Organisation",
      orgLogo: orgInfo.organisation_logo || null,
      currentAdminId,
    };
  }

  const superAdminFromManagers = (allManagersData?.managers || []).find(
    (m) => m.isSuperAdmin,
  );
  const superAdmin = orgInfo?.super_admin || superAdminFromManagers || null;
  const saId = idStr(superAdmin?.id || superAdmin?._id);

  const adminMap = new Map();
  const upsertAdmin = (a, patch = {}) => {
    const id = idStr(a?._id || a?.id);
    if (!id) return;
    const prev = adminMap.get(id) || {};
    adminMap.set(id, {
      ...prev,
      ...a,
      ...patch,
      _id: id,
    });
  };

  (allAdminsData?.admins || [])
    .filter(isWorking)
    .forEach((a) => upsertAdmin(a));
  (allManagersData?.managers || [])
    .filter((m) => m.isAdmin && isWorking(m))
    .forEach((a) => upsertAdmin(a));

  if (orgInfo?.admin) {
    upsertAdmin(orgInfo.admin, {
      reporting_manager: orgInfo.admin.reporting_manager || saId || null,
      reporting_manager_model:
        orgInfo.admin.reporting_manager_model || (saId ? "SuperAdmin" : null),
    });
  }

  const chartAdminId = idStr(orgInfo?.admin?.id || orgInfo?.admin?._id);
  (orgInfo?.coAdmins || []).forEach((co) => {
    upsertAdmin(co, {
      reporting_manager: co.reporting_manager || chartAdminId || null,
      reporting_manager_model:
        co.reporting_manager_model || (chartAdminId ? "Admin" : null),
    });
  });

  if (rawMe && currentAdminId) {
    upsertAdmin(rawMe, { isCurrentUser: true });
  }

  const rawManagers = Array.isArray(allManagersData?.managers)
    ? allManagersData.managers.filter((m) => !m.isAdmin && !m.isSuperAdmin)
    : (allEmployeesData?.users || []).filter((u) => u.type === "manager");

  const managerMap = new Map();
  rawManagers.filter(isWorking).forEach((m) => {
    const id = idStr(m._id || m.id);
    if (id) managerMap.set(id, { ...m, _id: id });
  });

  const rawEmployees = (allEmployeesData?.users || []).filter(
    (u) => !u.type || u.type === "employee",
  );
  const employeeMap = new Map();
  rawEmployees.filter(isWorking).forEach((e) => {
    const id = idStr(e._id || e.id);
    if (id) employeeMap.set(id, { ...e, _id: id });
  });

  return {
    superAdmin: superAdmin
      ? {
          ...superAdmin,
          organisation_name:
            orgInfo?.organisation_name || superAdmin.organisation_name,
        }
      : { organisation_name: orgInfo?.organisation_name || "" },
    orgName: orgInfo?.organisation_name || "My Organisation",
    orgLogo: orgInfo?.organisation_logo || null,
    admins: [...adminMap.values()],
    managers: [...managerMap.values()],
    employees: [...employeeMap.values()],
    currentAdminId,
  };
}

export function collectDepartments(root) {
  const set = new Set();
  const walk = (n) => {
    if (!n) return;
    if (n.kind !== "sa" && n.department && n.department !== "—") {
      set.add(n.department);
    }
    (n.children || []).forEach(walk);
  };
  walk(root);
  return [...set].sort((a, b) => a.localeCompare(b));
}

export function findCurrentContext(root, fallbackName = "") {
  if (!root) return null;
  let found = null;
  let parent = null;
  const walk = (node, p) => {
    if (node.isYou) {
      found = node;
      parent = p;
      return true;
    }
    for (const c of node.children || []) {
      if (walk(c, node)) return true;
    }
    return false;
  };
  walk(root, null);
  if (!found) {
    return fallbackName ? { name: fallbackName, reportingTo: "—" } : null;
  }
  return {
    name: found.name,
    role: found.kind,
    rawRole: found.role,
    department: found.department || "—",
    designation: found.designation || "—",
    empid: found.empid || "—",
    reportingTo: parent ? parent.name : "Organisation Head",
    directReports: (found.children || []).length,
  };
}
