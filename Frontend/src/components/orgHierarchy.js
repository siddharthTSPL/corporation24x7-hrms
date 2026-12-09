/*
  Shared org-chart hierarchy builder (SuperAdmin / Admin / Manager / Employee pages).

  Hierarchy is built ONLY from the real reporting fields in your API data:

    SuperAdmin  (shown as "CEO")
      └─ Admin        (reports directly to the SuperAdmin)
           └─ Co-Admin   (an Admin that reports to another Admin)
           └─ Manager    (reporting_manager + reporting_manager_model = Admin | SuperAdmin | Manager)
                └─ Sub-manager (reporting_manager_model = Manager)
                └─ Team Lead  (Employee with employeeType "Team Lead")
                └─ Employee   (Under_manager = manager id; or teamLeadId = a Team Lead of the same manager)

  A Manager can report to an Admin OR directly to the SuperAdmin - both work.
  No role names / counts are hardcoded and nothing is re-ordered by title.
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
 * @param superAdmin   object (f_name/l_name/_id|id/profile_image/organisation_name or name)
 * @param admins       [{ _id, f_name, ... , reporting_manager?, reporting_manager_model? }]
 * @param managers     [{ _id, reporting_manager, reporting_manager_model, role, ... }]
 * @param employees    [{ _id, Under_manager, teamLeadId, employeeType, ... }]
 * @param lines        (person) => [string]  text lines shown on the card
 * @param mark         { sa?, admin?, mgr?, emp? }  -> return true for the logged-in person
 * @param onOpen       (person, type) => void   card click (ONLY pass this on the SuperAdmin page)
 * @param attachOrphans  true  -> people with a missing/broken manager are shown under the root
 *                       false -> they are only returned in `orphans` (SuperAdmin shows a notice)
 * @returns { root, orphans: { managers, employees } }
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
  attachOrphans = false,
}) {
  const linesOf =
    lines ||
    ((p) => [
      p.department ? getDepartmentName(p.department) : "—",
      p.designation || "—",
    ]);

  const saId = idStr(superAdmin?._id || superAdmin?.id);
  const adminIds = new Set(admins.map((a) => idStr(a._id)).filter(Boolean));
  const managerIds = new Set(managers.map((m) => idStr(m._id)).filter(Boolean));

  const opener = (person, type) =>
    onOpen ? () => onOpen(person, type) : undefined;

  // -------- who is the parent of this person? -> "Admin:<id>" | "Manager:<id>" | "SuperAdmin:<id>" | null
  const resolveParent = (p, selfId) => {
    const pid = idStr(p.reporting_manager);
    if (!pid || pid === selfId) return null;
    const model = modelOf(p.reporting_manager_model);
    const exists = {
      Admin: adminIds.has(pid),
      Manager: managerIds.has(pid),
      // there is only ONE SuperAdmin per organisation, so a record that says
      // "reports to SuperAdmin" belongs to the root even if the id shape differs
      SuperAdmin: (!!saId && pid === saId) || model === "SuperAdmin",
    };
    // model given -> must match; model missing -> try to find the id anywhere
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

  // -------- index the flat lists once
  const coAdminsOf = new Map(); // "Admin:<id>"  -> [admins reporting to that admin]
  const managersOf = new Map(); // "<Type>:<id>" -> [managers reporting to that parent]
  const employeesOf = new Map(); // "<managerId>" -> [employees]
  const topAdmins = []; // admins that report to the SuperAdmin (or have no valid parent)

  admins.forEach((a) => {
    const id = idStr(a._id);
    if (!id) return;
    const parent = resolveParent(a, id);
    if (parent && parent.startsWith("Admin:")) push(coAdminsOf, parent, a);
    else topAdmins.push(a);
  });

  managers.forEach((m) => {
    const id = idStr(m._id);
    if (!id) return;
    const parent = resolveParent(m, id);
    if (parent) push(managersOf, parent, m);
  });

  employees.forEach((e) => {
    const mid = idStr(e.Under_manager);
    if (mid) push(employeesOf, mid, e);
  });

  // -------- node builders (the `seen` sets stop duplicates and reporting loops)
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
      name: fullName(e),
      initials: initialsOf(e),
      lines: linesOf(e),
      empid: e.empid || "—",
      image: e.profile_image,
      isYou: !!mark.emp?.(e),
      isTeamLead: tl,
      teamLeadId: e.teamLeadId ? idStr(e.teamLeadId) : null,
      hay: [e.department, e.designation, e.employeeType],
      onClick: opener(e, "employee"),
      children: [],
    };
  };

  const employeeNodesOf = (managerId) => {
    const mine = employeesOf.get(managerId) || [];
    const tlIds = new Set(mine.filter(isTeamLead).map((e) => idStr(e._id)));
    // members whose Team Lead is under the SAME manager nest under that Team Lead,
    // everyone else stays directly under the manager (nobody disappears)
    const direct = mine.filter(
      (e) => isTeamLead(e) || !tlIds.has(idStr(e.teamLeadId)),
    );
    return sortEmployees(direct)
      .map((e) => {
        const node = empNode(e);
        if (node && isTeamLead(e)) {
          node.children = sortEmployees(
            mine.filter(
              (x) => !isTeamLead(x) && idStr(x.teamLeadId) === idStr(e._id),
            ),
          )
            .map((x) => empNode(x))
            .filter(Boolean);
        }
        return node;
      })
      .filter(Boolean);
  };

  const mgrNode = (m) => {
    const id = idStr(m._id);
    if (!id || seenManagers.has(id)) return null;
    seenManagers.add(id);
    const subs = sortManagers(managersOf.get(`Manager:${id}`))
      .map((x) => mgrNode(x))
      .filter(Boolean);
    return {
      key: `m-${id}`,
      kind: "mgr",
      role: m.role || "manager",
      name: fullName(m),
      initials: initialsOf(m),
      lines: linesOf(m),
      empid: m.empid || "—",
      image: m.profile_image,
      isYou: !!mark.mgr?.(m),
      hay: [m.department, m.designation],
      onClick: opener(m, "manager"),
      children: [...subs, ...employeeNodesOf(id)],
    };
  };

  // kind: "admin" (reports to SuperAdmin) | "coadmin" (reports to an Admin)
  const adminNode = (a, kind = "admin") => {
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
      name: fullName(a),
      initials: initialsOf(a),
      lines: linesOf(a),
      empid: a.empid || "—",
      image: a.profile_image,
      isYou: !!mark.admin?.(a),
      hay: [a.department, a.designation],
      onClick: opener(a, "admin"),
      children: [...coAdmins, ...mgrs],
    };
  };

  // -------- root: SuperAdmin (CEO) -> Admins + managers that report straight to SuperAdmin
  const rootChildren = [
    ...[...topAdmins].sort(byName).map((a) => adminNode(a, "admin")),
    ...sortManagers(managersOf.get("SuperAdmin:root")).map((m) => mgrNode(m)),
  ].filter(Boolean);

  // admins stuck in an Admin <-> Admin loop are shown under the root instead of vanishing
  admins.forEach((a) => {
    if (seenAdmins.has(idStr(a._id))) return;
    const n = adminNode(a, "admin");
    if (n) rootChildren.push(n);
  });

  // -------- whoever is still not placed has a missing / broken / looping manager
  const orphanManagers = managers.filter(
    (m) => idStr(m._id) && !seenManagers.has(idStr(m._id)),
  );
  const orphanEmployees = employees.filter(
    (e) => idStr(e._id) && !seenEmployees.has(idStr(e._id)),
  );

  // why is each of them unassigned? (shown in the SuperAdmin notice + console)
  const tail = (id) => `…${String(id).slice(-6)}`;
  const reasons = {};
  orphanManagers.forEach((m) => {
    const pid = idStr(m.reporting_manager);
    const model = modelOf(m.reporting_manager_model);
    reasons[idStr(m._id)] = !pid
      ? "reporting_manager is empty"
      : managerIds.has(pid) || adminIds.has(pid)
        ? "its Admin/Manager is itself unplaced (reporting loop)"
        : `reports to ${model || "unknown model"} ${tail(pid)}, which is not in the loaded list`;
  });
  orphanEmployees.forEach((e) => {
    const mid = idStr(e.Under_manager);
    reasons[idStr(e._id)] = !mid
      ? "Under_manager is empty"
      : managerIds.has(mid)
        ? "its manager is unplaced"
        : `manager ${tail(mid)} is not in the loaded managers list`;
  });

  if (attachOrphans) {
    orphanManagers.forEach((m) => {
      const n = mgrNode(m);
      if (n) rootChildren.push(n);
    });
    orphanEmployees.forEach((e) => {
      const n = empNode(e);
      if (n) rootChildren.push(n);
    });
  }

  const saName = fullName(superAdmin) || superAdmin?.name || ROOT_TITLE;

  const root = {
    key: "sa",
    kind: "sa",
    // The top node is the CEO (not "Organization Head" / "Super Admin").
    roleLabel: ROOT_TITLE,
    title: ROOT_TITLE,
    name: saName,
    initials: initialsOf(superAdmin),
    lines: [ROOT_TITLE, orgName || superAdmin?.organisation_name || ""].filter(
      Boolean,
    ),
    image: superAdmin?.profile_image || orgLogo,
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
      reasons,
    },
  };
}

/**
 * Admin org-info API returns an already nested payload:
 *   { super_admin, admin, coAdmins:[{managers}], managers:[{subManagers, employees}], superAdminManagers }
 * This turns it into the flat lists buildHierarchy() expects, writing the reporting
 * fields from the nesting, so the Admin page uses the exact same logic as every other role.
 *
 * Reporting rules written here (an explicit reporting_manager from the API is always kept):
 *   - the logged-in Admin           -> reports to the SuperAdmin (CEO)
 *   - every entry of data.coAdmins  -> reports to the logged-in Admin  => Co-Admin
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

  // logged-in admin sits directly under the SuperAdmin (CEO)
  const myAdminId = addAdmin(data?.admin, saId, "SuperAdmin");
  // co-admins report to the logged-in admin
  (data?.coAdmins || []).forEach((a) => addAdmin(a, myAdminId, "Admin"));

  // `data.managers` are the logged-in admin's managers
  (data?.managers || []).forEach((m) => addManager(m, myAdminId, "Admin"));
  // managers that report straight to the Super Admin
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