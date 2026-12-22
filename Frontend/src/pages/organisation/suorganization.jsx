import { useState, useEffect, useMemo, useCallback } from "react";
import { useGetMeSuperAdmin } from "../../auth/server-state/superadmin/auth/suauth.hook";
import {
  useGetAllEmployees,
  useGetAllManagers,
  useGetAllAdmins,
  useGetOrgInfo,
  useGetParticularEmployee,
  useGetParticularManager,
  useGetParticularAdmin,
  usePromoteEmployeeToTeamLead,
  useRemoveEmployeeFromTeamLead,
  useDemoteTeamLead,
  useAssignEmployeeToTeamLead,
} from "../../auth/server-state/superadmin/other/suother.hook";
import OrganisationChartPage from "../../components/OrganisationChartPage";
import {
  fullName,
  getDepartmentName,
  isWorking,
} from "../../components/orgHierarchy";

const BRAND = "#730042";
const BRAND_LIGHT = "rgba(115,0,66,0.07)";
const REFRESH_MS = 1000 * 60 * 2;

const NODE_COLOR = {
  sa: "#1a0d14",
  admin: "#730042",
  manager: "#CD166E",
  employee: "#64748b",
};

const fmtDate = (iso) => {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

const fmtDob = (iso) => {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
};

const getInitials = (f = "", l = "") =>
  `${f[0] || ""}${l[0] || ""}`.toUpperCase();

function Avatar({
  initials,
  sizeClass = "w-11 h-11 sm:w-12 sm:h-12",
  textClass = "text-sm sm:text-base",
  bg = BRAND,
  image,
}) {
  const [errored, setErrored] = useState(false);
  if (image && !errored) {
    return (
      <img
        src={image}
        alt={initials}
        className={`rounded-full object-cover shrink-0 ${sizeClass}`}
        style={{ boxShadow: `0 2px 8px ${bg}40` }}
        onError={() => setErrored(true)}
      />
    );
  }
  return (
    <div
      className={`flex items-center justify-center rounded-full font-bold text-white shrink-0 ${sizeClass} ${textClass}`}
      style={{
        background: bg,
        boxShadow: `0 2px 8px ${bg}40`,
        letterSpacing: "0.02em",
      }}
    >
      {initials}
    </div>
  );
}

function Badge({ children, color = BRAND, bg = BRAND_LIGHT }) {
  return (
    <span
      className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold shrink-0"
      style={{ color, background: bg, letterSpacing: "0.02em" }}
    >
      {children}
    </span>
  );
}

const PRIMARY_ORDER = ["EL", "SL", "ML", "PL"];

const LEAVE_META = {
  EL: { label: "Earned Leave", color: "#730042" },
  SL: { label: "Sick Leave", color: "#2563eb" },
  ML: { label: "Maternity Leave", color: "#78716c" },
  PL: { label: "Paternity Leave", color: "#16a34a" },
  pbc: { label: "PBC (Paid Leave)" },
  lwp: { label: "LWP (Leave Without Pay)" },
};

const LEAVE_BALANCE_HIDDEN_KEYS = new Set([
  "_id",
  "__v",
  "employee",
  "organisation_id",
  "createdAt",
  "updatedAt",
  "mlStartDate",
  "mlEndDate",
  "lastAccrualDate",
]);

function humanizeKey(key) {
  if (LEAVE_META[key]?.label) return LEAVE_META[key].label;
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .replace(/^./, (c) => c.toUpperCase())
    .trim();
}

function fmtLeaveDate(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function normalizeBucket(val) {
  if (val && typeof val === "object") {
    return {
      entitled: Number(val.entitled ?? 0),
      availed: Number(val.availed ?? 0),
      accrued: val.accrued != null ? Number(val.accrued) : null,
      yearlyEntitled:
        val.yearlyEntitled != null ? Number(val.yearlyEntitled) : null,
    };
  }
  return {
    entitled: Number(val ?? 0),
    availed: 0,
    accrued: null,
    yearlyEntitled: null,
  };
}

function QuotaCard({ typeKey, rawValue }) {
  const meta = LEAVE_META[typeKey] || {
    label: humanizeKey(typeKey),
    color: "#730042",
  };
  const { entitled, availed, accrued } = normalizeBucket(rawValue);
  const remaining = entitled - availed;
  const pct =
    entitled > 0 ? Math.min(100, Math.max(0, (availed / entitled) * 100)) : 0;
  const isEmpty = entitled === 0;

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-4 sm:p-5 min-w-0">
      <div className="flex items-center justify-between gap-2 mb-3">
        <span className="text-sm font-semibold text-slate-900 truncate">
          {meta.label}
        </span>
        <span
          className="text-[11px] font-semibold px-2.5 py-1 rounded-full shrink-0"
          style={{
            color: isEmpty ? "#9ca3af" : meta.color,
            background: isEmpty ? "#f3f4f6" : `${meta.color}18`,
          }}
        >
          {remaining} left
        </span>
      </div>

      <div className="w-full h-[5px] rounded-full bg-gray-100 overflow-hidden mb-3">
        <div
          className="h-full rounded-full"
          style={{
            width: `${pct}%`,
            background: isEmpty ? "#e5e7eb" : meta.color,
          }}
        />
      </div>

      <div className="flex items-center justify-between text-xs sm:text-[13px] text-gray-500">
        <span>
          Entitled: <b className="text-slate-800 font-semibold">{entitled}</b>
        </span>
        <span>
          Availed: <b className="text-slate-800 font-semibold">{availed}</b>
        </span>
      </div>
      {accrued != null && (
        <div className="text-xs sm:text-[13px] text-gray-500 mt-1.5">
          Accrued: <b className="text-slate-800 font-semibold">{accrued}</b>
        </div>
      )}
    </div>
  );
}

function CounterTile({ typeKey, rawValue }) {
  const meta = LEAVE_META[typeKey];
  const value =
    rawValue && typeof rawValue === "object"
      ? (rawValue.entitled ?? 0)
      : rawValue;
  return (
    <div className="bg-white rounded-xl border border-gray-100 p-4 sm:p-5 min-w-0">
      <div className="text-xs text-gray-400 mb-2 truncate">
        {meta?.label || humanizeKey(typeKey)}
      </div>
      <div className="text-xl sm:text-2xl font-bold text-slate-900 font-['DM_Mono',monospace]">
        {typeof value === "boolean" ? (value ? "Yes" : "No") : value}
      </div>
    </div>
  );
}

function LeaveBalanceTab({ leaveBalance, isLoading, showHeader = true }) {
  if (isLoading)
    return (
      <div className="flex justify-center pt-9">
        <div className="w-6 h-6 rounded-full border-2 border-[#730042]/30 border-t-[#730042] animate-spin" />
      </div>
    );

  if (!leaveBalance)
    return (
      <div className="text-xs sm:text-sm text-gray-400 text-center pt-9">
        No leave balance record found.
      </div>
    );

  const allKeys = Object.keys(leaveBalance).filter(
    (k) => !LEAVE_BALANCE_HIDDEN_KEYS.has(k),
  );
  const primaryKeys = PRIMARY_ORDER.filter((k) => allKeys.includes(k));
  const secondaryKeys = allKeys.filter(
    (k) =>
      !PRIMARY_ORDER.includes(k) &&
      (typeof leaveBalance[k] !== "object" || leaveBalance[k] === null),
  );

  if (!primaryKeys.length && !secondaryKeys.length)
    return (
      <div className="text-xs sm:text-sm text-gray-400 text-center pt-9">
        No leave balance fields to show.
      </div>
    );

  return (
    <div className="bg-[#fafbfc] rounded-2xl border border-gray-100 p-4 sm:p-6 min-w-0">
      {showHeader && (
        <div className="mb-4 sm:mb-5">
          <h3 className="text-base sm:text-lg font-bold text-slate-900">
            Leave Balance
          </h3>
          <p className="text-xs sm:text-sm text-gray-400 mt-0.5">
            Current leave entitlements
          </p>
        </div>
      )}

      {primaryKeys.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
          {primaryKeys.map((key) => (
            <QuotaCard key={key} typeKey={key} rawValue={leaveBalance[key]} />
          ))}
        </div>
      )}

      {secondaryKeys.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 mt-3 sm:mt-4">
          {secondaryKeys.map((key) => (
            <CounterTile key={key} typeKey={key} rawValue={leaveBalance[key]} />
          ))}
        </div>
      )}

      {leaveBalance.lastAccrualDate && (
        <div className="text-[11px] text-gray-400 text-right mt-3">
          Last accrual: {fmtLeaveDate(leaveBalance.lastAccrualDate)}
        </div>
      )}
    </div>
  );
}

function ReviewsTab({ uid, role }) {
  const fetchFn =
    role === "manager"
      ? useGetParticularManager
      : role === "admin"
        ? useGetParticularAdmin
        : useGetParticularEmployee;
  const { data, isLoading } = fetchFn(uid);
  const reviews = data?.reviews || [];

  if (isLoading)
    return (
      <div className="flex justify-center pt-9">
        <div className="w-6 h-6 rounded-full border-2 border-[#730042]/30 border-t-[#730042] animate-spin" />
      </div>
    );

  if (!reviews.length)
    return (
      <div className="text-xs sm:text-sm text-gray-400 text-center pt-9">
        No reviews yet.
      </div>
    );

  return (
    <div className="flex flex-col gap-3 min-w-0">
      {reviews.map((r) => (
        <div
          key={r._id}
          className="bg-[#fafbfc] rounded-xl border border-gray-100 p-3 sm:p-4 min-w-0"
        >
          <div className="flex justify-between items-start mb-2 gap-2 flex-wrap">
            <div className="flex min-w-0 items-center gap-2">
              <Avatar
                initials={getInitials(r.reviewer?.f_name, r.reviewer?.l_name)}
                image={r.reviewer?.profile_image}
                sizeClass="w-7 h-7"
                textClass="text-[9px]"
              />
              <span className="text-xs sm:text-sm font-semibold text-slate-900 truncate min-w-0">
                {r.reviewer?.f_name} {r.reviewer?.l_name}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-xs sm:text-sm font-bold text-slate-900">
                {r.overallScore != null ? r.overallScore.toFixed(1) : "–"}/5
              </span>
              {r.overallRating && (
                <span className="text-[11px] text-gray-400">
                  · {r.overallRating}
                </span>
              )}
            </div>
          </div>
          {(r.taskSubmission || r.behaviourEthics || r.attendance) && (
            <div className="flex flex-wrap gap-2 mb-1.5 text-[11px] text-gray-500">
              {r.taskSubmission && (
                <span>
                  Task: {r.taskSubmission.percentage}% (
                  {r.taskSubmission.rating})
                </span>
              )}
              {r.behaviourEthics && (
                <span>Behaviour: {r.behaviourEthics.score}/5</span>
              )}
              {r.attendance && (
                <span>Attendance: {r.attendance.percentage}%</span>
              )}
            </div>
          )}
          <p className="text-xs sm:text-sm text-gray-600 m-0 leading-relaxed break-words">
            {r.comment}
          </p>
          <div className="text-[11px] text-gray-400 mt-1.5">{r.monthYear}</div>
        </div>
      ))}
    </div>
  );
}

// Card-click detail drawer — rendered ONLY on the SuperAdmin page.
function EmployeeDetailPanel({
  person,
  type,
  onClose,
  onRemoveFromTeamLead,
  isRemovingTeamLead,
}) {
  const [tab, setTab] = useState("info");

  const promoteMutation = usePromoteEmployeeToTeamLead();
  const demoteMutation = useDemoteTeamLead();
  useAssignEmployeeToTeamLead();

  const handleDemoteTeamLead = () => {
    if (!window.confirm(`Remove ${fullName(person)} as Team Lead?`)) return;
    demoteMutation.mutate(person._id, { onSuccess: () => onClose?.() });
  };

  const isEmployee = type === "employee";
  const isAlreadyTeamLead =
    String(person?.employeeType || "")
      .trim()
      .toLowerCase()
      .replace(/[\s_-]/g, "") === "teamlead" || person?.isTeamLead === true;

  const handlePromoteToTeamLead = () => {
    if (!window.confirm(`Promote ${fullName(person)} to Team Lead?`)) {
      return;
    }
    promoteMutation.mutate(person._id);
  };

  const isManager = type === "manager";
  const isAdmin = type === "admin";
  const isSA = type === "superadmin";

  const name = fullName(person);

  const accentColor = isSA
    ? NODE_COLOR.sa
    : isAdmin
      ? NODE_COLOR.admin
      : isManager
        ? NODE_COLOR.manager
        : NODE_COLOR.employee;
  const roleLabel = isSA
    ? "Super Admin"
    : isAdmin
      ? "Admin"
      : isManager
        ? "Manager"
        : "Employee";

  const detailFetchFn = isAdmin
    ? useGetParticularAdmin
    : isManager
      ? useGetParticularManager
      : !isSA
        ? useGetParticularEmployee
        : null;

  const { data: detailData, isLoading: detailLoading } = detailFetchFn
    ? detailFetchFn(person._id)
    : { data: null, isLoading: false };

  const leaveBalance = detailData?.leaveBalance || null;

  const baseFields = useMemo(() => {
    if (isSA) {
      const activeLicense = person.licenses?.find(
        (l) => l.isActive && new Date(l.expiresAt) > new Date(),
      );
      const isTrial =
        person.is_trial_active &&
        new Date() < new Date(person.trial_expires_at);

      const currentPlanLabel = isTrial
        ? "Trial"
        : activeLicense?.plan || person.plan || "—";

      const currentPlanExpiry = isTrial
        ? fmtDate(person.trial_expires_at)
        : activeLicense
          ? fmtDate(activeLicense.expiresAt)
          : fmtDate(person.plan_expires_at);

      return [
        ["Email", person.email],
        ["Organisation", person.organisation_name],
        ["Domain", person.company_domain || "—"],
        ["Plan", currentPlanLabel],
        ["Plan expires", currentPlanExpiry],
        ["Status", person.status],
        ["Member since", fmtDate(person.createdAt)],
      ];
    }
    if (isAdmin)
      return [
        ["Emp ID", person.empid || "—"],
        ["Email", person.work_email],
        ["Phone", person.personal_contact || "—"],
        ["Gender", person.gender || "—"],
        ["Marital", person.marital_status || "—"],
        ["Designation", person.designation || "—"],
        ["Status", person.status || "—"],
      ];
    if (isManager)
      return [
        ["Emp ID", person.empid || "—"],
        ["Email", person.work_email],
        ["Phone", person.personal_contact || "—"],
        ["Gender", person.gender || "—"],
        ["Marital", person.marital_status || "—"],
        ["Department", getDepartmentName(person.department)],
        ["Designation", person.designation || "—"],
        ["Location", person.office_location || "—"],
        [
          "DOJ",
          fmtDate(
            detailData?.manager?.date_of_joining ??
              detailData?.manager?.createdAt ??
              person.date_of_joining ??
              person.createdAt,
          ),
        ],
      ];
    return [
      ["Emp ID", person.empid || "—"],
      ["Email", person.work_email],
      ["Phone", person.personal_contact || "—"],
      ["Gender", person.gender || "—"],
      ["Marital", person.marital_status || "—"],
      ["Department", getDepartmentName(person.department)],
      ["Designation", person.designation || "—"],
      ["Location", person.office_location || "—"],
      [
        "DOJ",
        fmtDate(
          detailData?.user?.date_of_joining ??
            detailData?.user?.createdAt ??
            person.date_of_joining ??
            person.createdAt,
        ),
      ],
    ];
  }, [person, detailData, isSA, isAdmin, isManager]);

  const dobIso = isSA
    ? null
    : isAdmin
      ? (detailData?.admin?.date_of_birth ?? person.date_of_birth)
      : isManager
        ? (detailData?.manager?.date_of_birth ?? person.date_of_birth)
        : (detailData?.user?.date_of_birth ?? person.date_of_birth);
  const dobLabel = fmtDob(dobIso);

  const fields = useMemo(() => {
    if (!dobLabel) return baseFields;
    const row = ["Date of birth", dobLabel];
    const at = baseFields.findIndex(([label]) => label === "Marital");
    if (at === -1) return [...baseFields, row];
    return [...baseFields.slice(0, at + 1), row, ...baseFields.slice(at + 1)];
  }, [baseFields, dobLabel]);

  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="fixed top-0 right-0 bottom-0 w-full sm:max-w-md md:max-w-lg h-full bg-white shadow-2xl z-50 overflow-y-auto flex flex-col">
        <div className="sticky top-0 bg-white border-b border-[#eedde8] px-4 sm:px-6 py-4 flex items-center justify-between z-10 min-w-0">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-bold text-[#1a0d14] font-['Syne',sans-serif] truncate">
              Profile details
            </h2>
            <p className="text-xs text-[#9e7e90] mt-0.5 truncate">
              {roleLabel} · {name}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex items-center justify-center w-10 h-10 sm:w-8 sm:h-8 rounded-lg border border-[#eedde8] text-[#6b4e5e] text-xl hover:bg-[#fdf6fa] transition-colors shrink-0"
          >
            ×
          </button>
        </div>

        <div className="p-4 sm:p-6 flex-1 min-w-0">
          <div
            className="rounded-xl p-4 sm:p-6 mb-5 flex flex-col items-center gap-2.5 border min-w-0"
            style={{
              background: `linear-gradient(135deg, ${accentColor}0d, ${accentColor}05)`,
              borderColor: `${accentColor}20`,
            }}
          >
            <Avatar
              initials={getInitials(person.f_name, person.l_name)}
              image={person.profile_image}
              sizeClass="w-14 h-14 sm:w-16 sm:h-16"
              textClass="text-xl sm:text-2xl"
              bg={accentColor}
            />
            <div className="text-center min-w-0 w-full">
              <div className="text-base font-bold text-[#1a0d14] font-['Syne',sans-serif] break-words">
                {name}
              </div>
              <div className="text-xs text-[#8c6d7f] mt-0.5 break-all">
                {person.work_email || person.email}
              </div>
            </div>
            <div className="flex gap-1.5 flex-wrap justify-center mt-1">
              <Badge color={accentColor} bg={`${accentColor}15`}>
                {roleLabel}
              </Badge>
              {(person.department || person.designation) && (
                <Badge color="#4a3542" bg="#f5edf2">
                  {person.department
                    ? getDepartmentName(person.department)
                    : person.designation}
                </Badge>
              )}
            </div>

            {isEmployee && (
              <div className="mt-3">
                {isAlreadyTeamLead ? (
                  <div className="flex flex-col items-center gap-2">
                    <Badge color="#730042" bg="#73004215">
                      Team Lead
                    </Badge>
                    <button
                      type="button"
                      onClick={handleDemoteTeamLead}
                      disabled={demoteMutation.isPending}
                      className="px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      {demoteMutation.isPending
                        ? "Removing..."
                        : "Remove Team Lead role"}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handlePromoteToTeamLead}
                    disabled={promoteMutation.isPending}
                    className="px-4 py-2 rounded-lg bg-[#730042] text-white text-xs font-semibold hover:bg-[#5c0035] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    {promoteMutation.isPending
                      ? "Promoting..."
                      : "Promote to Team Lead"}
                  </button>
                )}
              </div>
            )}
          </div>

          {!isSA && (
            <div className="flex gap-2 mb-5 flex-wrap min-w-0">
              {["info", "leave", "reviews"].map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`px-4 py-2 rounded-lg border text-xs font-medium transition-all min-h-[40px] flex items-center shrink-0 ${
                    tab === t
                      ? "bg-[#730042] text-white border-[#730042] shadow-md"
                      : "bg-white text-[#6b4e5e] border-[#eedde8] hover:bg-[#fdf6fa]"
                  }`}
                  onClick={() => setTab(t)}
                >
                  {t === "info"
                    ? "Information"
                    : t === "leave"
                      ? "Leave Balance"
                      : "Reviews"}
                </button>
              ))}
            </div>
          )}

          {(tab === "info" || isSA) && (
            <div className="bg-[#faf8fa] rounded-xl p-4 sm:px-5 border border-[#eedde8] flex flex-col min-w-0">
              {fields.map(([label, val]) => (
                <div
                  key={label}
                  className="flex items-start justify-between gap-3 py-2.5 border-b border-[#f3e8ef] last:border-b-0 text-xs sm:text-sm min-w-0"
                >
                  <span className="text-[#8c6d7f] shrink-0">{label}</span>
                  <span
                    className="flex-1 text-[#1a0d14] font-medium text-right break-all min-w-0"
                    style={{ maxWidth: "65%" }}
                  >
                    {val || "—"}
                  </span>
                </div>
              ))}

              {type === "employee" &&
                person.teamLeadId &&
                !isAlreadyTeamLead && (
                  <div className="mt-5 rounded-xl border border-red-100 bg-red-50 p-4">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Team Lead Assignment
                    </h3>

                    <p className="text-xs text-gray-500 mt-1">
                      Remove this employee from their assigned Team Lead. Their
                      official Manager reporting will remain unchanged.
                    </p>

                    <button
                      type="button"
                      disabled={isRemovingTeamLead}
                      onClick={() => onRemoveFromTeamLead(person)}
                      className="mt-3 w-full rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isRemovingTeamLead
                        ? "Removing..."
                        : "Remove from Team Lead"}
                    </button>
                  </div>
                )}
            </div>
          )}

          {tab === "leave" && !isSA && (
            <LeaveBalanceTab
              leaveBalance={leaveBalance}
              isLoading={detailLoading}
              showHeader={false}
            />
          )}

          {tab === "reviews" && !isSA && (
            <ReviewsTab uid={person._id} role={type} />
          )}
        </div>
      </div>
    </>
  );
}

export default function SuperAdminOrgChart() {
  const refetchOpts = {
    staleTime: 1000 * 60 * 5,
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: false,
  };

  const { data: saData, isLoading: loadingSA } = useGetMeSuperAdmin();
  const { data: orgData, isLoading: loadingOrg } = useGetOrgInfo();
  const { data: admData, isLoading: loadingAdm } = useGetAllAdmins(refetchOpts);
  const { data: mgrData, isLoading: loadingMgr } =
    useGetAllManagers(refetchOpts);
  const { data: empData, isLoading: loadingEmp } =
    useGetAllEmployees(refetchOpts);
  const removeTLMut = useRemoveEmployeeFromTeamLead();

  const [selected, setSelected] = useState(null);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const rawSuperAdmin = saData?.superAdmin || saData || null;
  const superAdmin = useMemo(() => {
    if (!rawSuperAdmin && !orgData?.super_admin) return null;
    return {
      ...(orgData?.super_admin || {}),
      ...(rawSuperAdmin || {}),
      organisation_name:
        orgData?.organisation_name || rawSuperAdmin?.organisation_name || "",
    };
  }, [rawSuperAdmin, orgData]);

  const admins = useMemo(
    () => (admData?.admins || []).filter(isWorking),
    [admData],
  );

  const managers = useMemo(() => {
    const raw = mgrData?.managers || mgrData || [];
    return (Array.isArray(raw) ? raw : []).filter(isWorking);
  }, [mgrData]);

  const employees = useMemo(() => {
    const raw = empData?.users || empData || [];
    const list = Array.isArray(raw) ? raw : [];
    const onlyEmployees = list.some((p) => p?.type)
      ? list.filter((p) => p.type === "employee")
      : list;
    return onlyEmployees.filter(isWorking);
  }, [empData]);

  // `selected.person` is a copy taken at click time. Read the latest record from
  // the refetched list so the panel updates after Promote to Team Lead.
  const selectedPerson =
    (selected?.type === "employee" &&
      employees.find((e) => e._id === selected.person?._id)) ||
    selected?.person;

  const orgName =
    orgData?.organisation_name ||
    superAdmin?.organisation_name ||
    "My Organisation";
  const orgLogo =
    orgData?.organisation_logo || superAdmin?.profile_image || null;
  const loading =
    loadingSA || loadingOrg || loadingAdm || loadingMgr || loadingEmp;
  const mark = useMemo(() => ({ sa: () => true }), []);
  const handleOpen = useCallback(
    (person, type) => setSelected({ person, type }),
    [],
  );

  return (
    <>
      <OrganisationChartPage
        orgName={orgName}
        orgLogo={orgLogo}
        superAdmin={superAdmin}
        admins={admins}
        managers={managers}
        employees={employees}
        mark={mark}
        onOpen={handleOpen}
        loading={loading}
        fallbackUserName={fullName(superAdmin)}
      />

      {selected && (
        <EmployeeDetailPanel
          key={`${selected.type}-${selected.person?._id || "sa"}`}
          person={selectedPerson}
          type={selected.type}
          onClose={() => setSelected(null)}
          onRemoveFromTeamLead={(p) =>
            removeTLMut.mutate(p._id, { onSuccess: () => setSelected(null) })
          }
          isRemovingTeamLead={removeTLMut.isPending}
        />
      )}
    </>
  );
}
