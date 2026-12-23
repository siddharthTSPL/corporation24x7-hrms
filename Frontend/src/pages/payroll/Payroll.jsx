import { useState, useEffect, useMemo } from "react";
import { FaFileExcel } from "react-icons/fa";
import {
  useGetPayrollPolicy,
  useSetPayrollPolicy,
  useUploadPayslipLogo,
  useResetPayrollPolicy,
  useAddPayrollAllowance,
  useUpdatePayrollAllowance,
  useRemovePayrollAllowance,
  useGetPaySchedule,
  useSetPaySchedule,
  useGetOrgOwner,
  useListSalaryStructures,
  useSetEmployeeCTC,
  useBulkSetEmployeeCTC,
  useUpdateAttendanceBasis,
  useReapplyPolicy,
  useGeneratePayroll,
  useBulkGeneratePayroll,
  useListPayrolls,
  useUpdatePayrollStatus,
  useDeletePayroll,
  useBulkUpdatePayrollStatus,
  useBulkDeletePayroll,
  useListEligibleForFnF,
  useGenerateFnF,
  useListFnF,
  useUpdateFnF,
  useUpdateFnFStatus,
  useDeleteFnF,
} from "../../auth/server-state/payroll/payroll.hook";
import {
  useGetAllEmployee,
  useGetAllAdmins,
} from "../../auth/server-state/adminother/adminother.hook";

const C = {
  brand: "#CD166E",
  brandDark: "#730042",
  brandLight: "rgba(205,22,110,0.08)",
  green: "#1D9E75",
  greenBg: "#e8f5e9",
  blue: "#378ADD",
  blueBg: "#e6f1fb",
  amber: "#BA7517",
  amberBg: "#faeeda",
  red: "#E24B4A",
  redBg: "#fcebeb",
  surface: "#ffffff",
  page: "#F9F8F2",
  border: "#ede5e0",
  text: "#2a1a16",
  muted: "#b0948a",
  mutedMid: "#c9bab5",
};

const TABS = [
  { key: "payslipSetup", label: "Setup Payslip" },
  { key: "schedule", label: "Pay Schedule" },
  { key: "statutory", label: "Statutory Components" },
  { key: "components", label: "Salary Components" },
  { key: "claims", label: "Claims & Declarations" },
  { key: "structures", label: "Salary Structures" },
  { key: "generate", label: "Generate Payroll" },
  { key: "records", label: "Payroll Records" },
  { key: "fnf", label: "Full & Final" },
];

const COMPONENT_CATEGORIES = [
  { key: "earning", label: "Earnings" },
  { key: "deduction", label: "Deductions" },
  { key: "benefit", label: "Benefits" },
  { key: "reimbursement", label: "Reimbursements" },
];

const CALC_TYPES = [
  { key: "flat", label: "Flat Amount" },
  { key: "percentOfGross", label: "% of Gross" },
  { key: "formula", label: "Custom Formula" },
];

const MODEL_LABEL = {
  User: "Employee",
  Manager: "Manager",
  Admin: "Admin",
  SuperAdmin: "Super Admin",
};
const MODELS = ["User", "Manager", "Admin", "SuperAdmin"];
const DEPARTMENT_LABEL = {
  OPR: "Operations",
  BPO: "Business Process Outsourcing",
  ENG: "Engineering",
  HR: "Human Resources",
  MGMT: "Management",
};
function departmentLabel(code) {
  if (!code || code === "—") return code || "—";
  return DEPARTMENT_LABEL[code] || code;
}
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function daysInMonthClient(month, year) {
  return new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
}

function fmtINR(n) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(roundINR(n));
}

function roundINR(n) {
  // `|| 0` turns -0 and NaN into a plain 0
  return Math.round(Number(n) || 0) || 0;
}

function getErrorMessage(err) {
  return err?.response?.data?.message || err?.message || "Something went wrong";
}

function Spinner({ size = 16, color = "#fff" }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        border: `2px solid ${color}33`,
        borderTop: `2px solid ${color}`,
        animation: "payroll-spin 0.7s linear infinite",
        flexShrink: 0,
      }}
    />
  );
}

function Toast({ message, type, onClose }) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onClose, 3200);
    return () => clearTimeout(t);
  }, [message]);
  if (!message) return null;
  const ok = type === "success";
  return (
    <div
      className="fixed top-3 right-3 sm:top-4 sm:right-4 z-[999] flex items-center gap-2.5 rounded-xl shadow-lg"
      style={{
        background: ok ? "#f0faf5" : "#fff5f5",
        border: `1px solid ${ok ? "#a8dfc3" : "#f5c6c6"}`,
        padding: "12px 16px",
        minWidth: 0,
        maxWidth: "calc(100vw - 24px)",
        width: "min(380px, calc(100vw - 24px))",
        animation: "payroll-slideIn 0.25s ease",
      }}
    >
      <div
        style={{
          width: 26,
          height: 26,
          borderRadius: "50%",
          background: ok ? C.greenBg : C.redBg,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        {ok ? (
          <svg width="13" height="13" viewBox="0 0 14 14">
            <polyline
              points="2,7 5.5,10.5 12,4"
              fill="none"
              stroke={C.green}
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        ) : (
          <svg width="13" height="13" viewBox="0 0 14 14">
            <line
              x1="3"
              y1="3"
              x2="11"
              y2="11"
              stroke={C.red}
              strokeWidth="2"
              strokeLinecap="round"
            />
            <line
              x1="11"
              y1="3"
              x2="3"
              y2="11"
              stroke={C.red}
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        )}
      </div>
      <span
        className="flex-1 min-w-0 break-words"
        style={{
          fontSize: 13,
          fontWeight: 500,
          color: ok ? "#1a5c3a" : "#7a1a1a",
        }}
      >
        {message}
      </span>
      <button
        onClick={onClose}
        style={{
          background: "none",
          border: "none",
          cursor: "pointer",
          color: C.muted,
          fontSize: 18,
          lineHeight: 1,
          padding: 0,
          flexShrink: 0,
        }}
      >
        ×
      </button>
    </div>
  );
}

function Card({ title, subtitle, children, right }) {
  return (
    <div
      className="min-w-0"
      style={{
        background: C.surface,
        borderRadius: 14,
        // "clip" looks identical to "hidden" but does not create a scroll
        // container.
        border: `1px solid ${C.border}`,
        overflow: "clip",
        position: "relative",
        marginBottom: 16,
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: 3,
          background: `linear-gradient(90deg, ${C.brand}, ${C.brandDark})`,
        }}
      />
      {(title || right) && (
        <div
          className="flex items-center justify-between gap-3 flex-wrap"
          style={{ padding: "16px 18px 0" }}
        >
          <div className="min-w-0">
            {title && (
              <h3
                style={{
                  margin: 0,
                  fontSize: 15,
                  fontWeight: 700,
                  color: C.text,
                }}
              >
                {title}
              </h3>
            )}
            {subtitle && (
              <p style={{ margin: "3px 0 0", fontSize: 12.5, color: C.muted }}>
                {subtitle}
              </p>
            )}
          </div>
          {right}
        </div>
      )}
      <div className="p-3 sm:p-[18px]">{children}</div>
    </div>
  );
}

function Field({ label, children, hint }) {
  return (
    <div className="min-w-0">
      <label
        style={{
          display: "block",
          fontSize: 12.5,
          fontWeight: 600,
          color: C.text,
          marginBottom: 6,
        }}
      >
        {label}
      </label>
      {children}
      {hint && (
        <p style={{ margin: "4px 0 0", fontSize: 11.5, color: C.muted }}>
          {hint}
        </p>
      )}
    </div>
  );
}

const inputStyle = {
  width: "100%",
  padding: "9px 11px",
  borderRadius: 9,
  border: `1px solid ${C.border}`,
  fontSize: 13.5,
  color: C.text,
  background: "#fff",
  outline: "none",
  fontFamily: "inherit",
};

function TextInput(props) {
  return (
    <input
      {...props}
      className={`min-w-0 ${props.className || ""}`}
      style={{ ...inputStyle, ...(props.style || {}) }}
    />
  );
}
function Select(props) {
  return (
    <select
      {...props}
      className={`min-w-0 ${props.className || ""}`}
      style={{ ...inputStyle, ...(props.style || {}) }}
    />
  );
}

function Toggle({ checked, onChange, disabled }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChange(!checked)}
      style={{
        width: 38,
        height: 21,
        borderRadius: 999,
        border: "none",
        cursor: disabled ? "not-allowed" : "pointer",
        background: checked ? C.brand : "#ddd2cd",
        position: "relative",
        flexShrink: 0,
        transition: "background .15s",
        opacity: disabled ? 0.6 : 1,
      }}
    >
      <span
        style={{
          position: "absolute",
          top: 2,
          left: checked ? 19 : 2,
          width: 17,
          height: 17,
          borderRadius: "50%",
          background: "#fff",
          transition: "left .15s",
          boxShadow: "0 1px 3px rgba(0,0,0,0.25)",
        }}
      />
    </button>
  );
}

function Badge({ children, color, bg }) {
  return (
    <span
      style={{
        display: "inline-block",
        padding: "3px 10px",
        borderRadius: 999,
        fontSize: 11.5,
        fontWeight: 700,
        color,
        background: bg,
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </span>
  );
}

function SubTabs({ items, active, onChange }) {
  return (
    <div
      className="flex items-center gap-1 flex-wrap mb-5"
      style={{ borderBottom: `1px solid ${C.border}` }}
    >
      {items.map((it) => (
        <button
          key={it.key}
          type="button"
          onClick={() => onChange(it.key)}
          style={{
            background: "none",
            border: "none",
            cursor: "pointer",
            fontFamily: "inherit",
            padding: "8px 14px 10px",
            fontSize: 13,
            fontWeight: 600,
            color: active === it.key ? C.brand : C.muted,
            borderBottom:
              active === it.key
                ? `2px solid ${C.brand}`
                : "2px solid transparent",
            marginBottom: -1,
          }}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

function statusBadge(status) {
  const map = {
    generated: { label: "Generated", color: C.blue, bg: C.blueBg },
    approved: { label: "Approved", color: C.amber, bg: C.amberBg },
    paid: { label: "Paid", color: C.green, bg: C.greenBg },
    on_hold: { label: "On Hold", color: C.red, bg: C.redBg },
  };
  const s = map[status] || { label: status, color: C.muted, bg: "#f2ece9" };
  return (
    <Badge color={s.color} bg={s.bg}>
      {s.label}
    </Badge>
  );
}

function PrimaryButton({ children, loading, ...rest }) {
  return (
    <button
      {...rest}
      disabled={loading || rest.disabled}
      className={`w-full sm:w-auto ${rest.className || ""}`}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        padding: "10px 16px",
        borderRadius: 9,
        border: "none",
        background: C.brand,
        color: "#fff",
        fontSize: 13,
        fontWeight: 700,
        cursor: loading || rest.disabled ? "not-allowed" : "pointer",
        opacity: loading || rest.disabled ? 0.7 : 1,
        fontFamily: "inherit",
        minHeight: 40,
        ...(rest.style || {}),
      }}
    >
      {loading && <Spinner size={13} />}
      {children}
    </button>
  );
}

function GhostButton({ children, ...rest }) {
  return (
    <button
      {...rest}
      className={rest.className || ""}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "8px 14px",
        borderRadius: 9,
        border: `1px solid ${C.border}`,
        background: "#fff",
        color: C.text,
        fontSize: 12.5,
        fontWeight: 600,
        cursor: "pointer",
        fontFamily: "inherit",
        minHeight: 36,
        ...(rest.style || {}),
      }}
    >
      {children}
    </button>
  );
}

function useEmployeeDirectory() {
  const { data: empData, isLoading: empLoading } = useGetAllEmployee();
  const { data: adminData, isLoading: adminLoading } = useGetAllAdmins();
  const { data: ownerData, isLoading: ownerLoading } = useGetOrgOwner();

  // The org-owner (SuperAdmin) record now comes from a shared endpoint that
  // both Admin and SuperAdmin tokens can call — so Admin can set CTC /
  // generate payroll for the SuperAdmin too, same as SuperAdmin already could
  // for themself.
  const owner = ownerData?.owner;

  return useMemo(() => {
    const users = (empData?.users || []).map((e) => ({
      _id: e._id,
      name: `${e.f_name || ""} ${e.l_name || ""}`.trim() || e.empid || e.uid,
      uid: e.uid,
      empid: e.empid || e.uid,
      model: e.type === "manager" ? "Manager" : "User",
    }));
    const admins = (adminData?.admins || []).map((a) => ({
      _id: a._id,
      name: `${a.f_name || ""} ${a.l_name || ""}`.trim() || a.empid || a.uid,
      uid: a.uid,
      empid: a.empid || a.uid,
      model: "Admin",
    }));
    // A SuperAdmin has no roster to fetch — it's a single person, the org
    // owner. Both Admin and SuperAdmin logins see them here so either can
    // build the SuperAdmin's salary structure/payroll, same flow as everyone else.
    const superAdmins = owner?._id
      ? [
          {
            _id: owner._id,
            name:
              `${owner.f_name || ""} ${owner.l_name || ""}`.trim() ||
              "Super Admin",
            uid: owner.empid || "OWNER",
            empid: owner.empid || "OWNER",
            designation: owner.designation || "",
            model: "SuperAdmin",
          },
        ]
      : [];

    const all = [...users, ...admins, ...superAdmins];
    const byId = new Map(all.map((p) => [String(p._id), p]));
    const byModel = {
      User: all.filter((p) => p.model === "User"),
      Manager: all.filter((p) => p.model === "Manager"),
      Admin: all.filter((p) => p.model === "Admin"),
      SuperAdmin: superAdmins,
    };
    // Both Admin and SuperAdmin can see "Super Admin" as a selectable
    // employee type now — only shown once the owner record has loaded.
    const visibleModels = superAdmins.length
      ? MODELS
      : MODELS.filter((m) => m !== "SuperAdmin");

    return {
      byId,
      byModel,
      visibleModels,
      loading: empLoading || adminLoading || ownerLoading,
    };
  }, [empData, adminData, owner, empLoading, adminLoading, ownerLoading]);
}

function resolveName(directory, id, fallbackModel) {
  const person = directory.byId.get(String(id));
  if (person) return `${person.name} (${person.empid})`;
  return `${MODEL_LABEL[fallbackModel] || fallbackModel} — ${String(id).slice(-6)}`;
}

async function readCSVFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  return new TextDecoder("utf-8").decode(bytes).replace(/^\uFEFF/, "");
}

function detectCSVDelimiter(text) {
  const counts = { ",": 0, ";": 0, "\t": 0 };
  let quoted = false;
  for (
    let index = 0;
    index < text.length && text[index] !== "\n" && text[index] !== "\r";
    index += 1
  ) {
    const char = text[index];
    if (char === '"' && quoted && text[index + 1] === '"') index += 1;
    else if (char === '"') quoted = !quoted;
    else if (!quoted && Object.hasOwn(counts, char)) counts[char] += 1;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1]
    ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]
    : ",";
}

function parseCSVRows(text, delimiter = ",") {
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"' && quoted && text[index + 1] === '"') {
      value += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      row.push(value.trim());
      value = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(value.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      value = "";
    } else {
      value += char;
    }
  }
  row.push(value.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function expandEmbeddedTabRows(rows) {
  if (!rows[0]?.[0]?.includes("\t")) return rows;
  return rows.map((row) => {
    const expanded = row[0].split("\t").map((cell) => cell.trim());
    const trailingValues = row
      .slice(1)
      .map((cell) => cell.trim())
      .filter(Boolean);
    for (const value of trailingValues) {
      const blankColumn = expanded.findIndex(
        (cell, index) => index >= 4 && !cell,
      );
      if (blankColumn >= 0) expanded[blankColumn] = value;
      else expanded.push(value);
    }
    return expanded;
  });
}

function normalizeCTCEffectiveDate(value) {
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";
  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) {
    const parsed = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return parsed.toISOString().slice(0, 10) === trimmed ? trimmed : null;
  }
  const named = trimmed.match(
    /^(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{2}|\d{4})$/,
  );
  if (!named) return null;
  const months = [
    "jan",
    "feb",
    "mar",
    "apr",
    "may",
    "jun",
    "jul",
    "aug",
    "sep",
    "oct",
    "nov",
    "dec",
  ];
  const month = months.indexOf(named[2].toLowerCase());
  const yearValue = Number(named[3]);
  const year =
    named[3].length === 2
      ? yearValue <= 49
        ? 2000 + yearValue
        : 1900 + yearValue
      : yearValue;
  const parsed = new Date(year, month, Number(named[1]));
  if (
    month < 0 ||
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month ||
    parsed.getDate() !== Number(named[1])
  )
    return null;
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(Number(named[1])).padStart(2, "0")}`;
}

function downloadCTCTemplate(directory, structures) {
  const currentByEmployee = new Map(
    structures.map((structure) => [
      `${structure.employeeModel}:${structure.employee}`,
      structure.ctc,
    ]),
  );
  const rows = [
    [
      "Employee Type",
      "Employee ID",
      "Employee Name",
      "Current Annual CTC",
      "New Annual CTC",
      "Effective From (YYYY-MM-DD)",
    ],
  ];
  for (const model of directory.visibleModels) {
    for (const person of directory.byModel[model] || []) {
      rows.push([
        model,
        person.empid,
        person.name,
        currentByEmployee.get(`${model}:${person._id}`) || "",
        "",
        "",
      ]);
    }
  }
  const csv = rows.map((row) => row.map(csvEscape).join(",")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" }),
  );
  link.download = "Salary CTC Bulk Template.csv";
  link.click();
  URL.revokeObjectURL(link.href);
}

function PayslipSetupTab({ notify }) {
  const { data, isLoading } = useGetPayrollPolicy();
  const { mutate: savePolicy, isPending: saving } = useSetPayrollPolicy();
  const { mutate: uploadLogo, isPending: uploading } = useUploadPayslipLogo();
  const [form, setForm] = useState(null);

  useEffect(() => {
    if (!data?.policy) return;
    const settings = data.policy.payslipSettings || {};
    setForm({
      companyName: settings.companyName || "",
      address: settings.address || "",
      email: settings.email || "",
      phone: settings.phone || "",
      logoUrl: settings.logoUrl || "",
    });
  }, [data]);

  const set = (field, value) =>
    setForm((current) => ({ ...current, [field]: value }));
  const handleSave = () => {
    const companyName = form?.companyName.trim();
    if (!companyName) {
      notify("Company name is required for the payslip", "error");
      return;
    }
    savePolicy(
      { payslipSettings: { ...form, companyName } },
      {
        onSuccess: () => notify("Payslip company details saved", "success"),
        onError: (error) => notify(getErrorMessage(error), "error"),
      },
    );
  };

  const handleLogo = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      file.size > 5 * 1024 * 1024
    ) {
      notify("Choose a PNG, JPG or WebP logo up to 5 MB", "error");
      return;
    }
    uploadLogo(file, {
      onSuccess: (result) => {
        set("logoUrl", result.logoUrl || "");
        notify("Logo uploaded. Save setup to apply it to payslips.", "success");
      },
      onError: (error) => notify(getErrorMessage(error), "error"),
    });
  };

  if (isLoading || !form) {
    return (
      <Card title="Payslip Company Details">
        <div
          className="flex items-center gap-2"
          style={{ color: C.muted, fontSize: 13 }}
        >
          <Spinner size={14} color={C.brand} /> Loading payslip setup…
        </div>
      </Card>
    );
  }

  const previewName = form.companyName.trim() || "Your Company Name";
  const initials =
    previewName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0])
      .join("")
      .toUpperCase() || "C";

  return (
    <Card
      title="Payslip Company Details"
      subtitle="Set the company name, address, contact details and logo shown on every payslip and PDF."
    >
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(300px,0.85fr)]">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Company name *">
            <TextInput
              value={form.companyName}
              onChange={(e) => set("companyName", e.target.value)}
              placeholder="Company or organisation name"
              maxLength={160}
            />
          </Field>
          <Field label="Company email">
            <TextInput
              type="email"
              value={form.email}
              onChange={(e) => set("email", e.target.value)}
              placeholder="payroll@company.com"
              maxLength={254}
            />
          </Field>
          <Field label="Phone number">
            <TextInput
              type="tel"
              value={form.phone}
              onChange={(e) => set("phone", e.target.value)}
              placeholder="Company contact number"
              maxLength={40}
            />
          </Field>
          <Field
            label="Company address"
            hint="Printed below the company name on the payslip."
          >
            <textarea
              value={form.address}
              onChange={(e) => set("address", e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="Street, area, city, state, PIN code"
              style={{ ...inputStyle, resize: "vertical" }}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Company logo" hint="PNG, JPG or WebP · Maximum 5 MB">
              <div className="flex flex-wrap items-center gap-3">
                <div
                  className="flex h-16 w-24 items-center justify-center overflow-hidden rounded-xl border bg-white p-2"
                  style={{ borderColor: C.border }}
                >
                  {form.logoUrl ? (
                    <img
                      src={form.logoUrl}
                      alt="Payslip logo preview"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <span
                      style={{ fontSize: 24, fontWeight: 800, color: C.brand }}
                    >
                      {initials}
                    </span>
                  )}
                </div>
                <label
                  className="inline-flex cursor-pointer items-center rounded-lg border px-3 py-2 text-sm font-semibold"
                  style={{ borderColor: C.border, color: C.text }}
                >
                  {uploading
                    ? "Uploading…"
                    : form.logoUrl
                      ? "Replace logo"
                      : "Upload logo"}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleLogo}
                    disabled={uploading}
                    className="sr-only"
                  />
                </label>
                {form.logoUrl && (
                  <GhostButton type="button" onClick={() => set("logoUrl", "")}>
                    Remove
                  </GhostButton>
                )}
              </div>
            </Field>
          </div>
        </div>

        <div className="min-w-0">
          <div
            style={{
              fontSize: 11,
              fontWeight: 800,
              letterSpacing: 1,
              textTransform: "uppercase",
              color: C.muted,
              marginBottom: 8,
            }}
          >
            Payslip header preview
          </div>
          <div
            style={{
              minHeight: 204,
              borderRadius: 14,
              padding: 18,
              color: "#fff",
              background: `linear-gradient(125deg, ${C.brand} 0%, ${C.brandDark} 100%)`,
              boxShadow: `0 12px 28px -18px ${C.brandDark}aa`,
              overflow: "hidden",
            }}
          >
            <div className="flex min-w-0 items-center gap-4">
              <div className="flex h-[72px] w-[94px] shrink-0 items-center justify-center rounded-xl bg-white p-2.5 shadow-sm">
                {form.logoUrl ? (
                  <img
                    src={form.logoUrl}
                    alt="Company logo"
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <span
                    style={{ color: C.brand, fontSize: 26, fontWeight: 850 }}
                  >
                    {initials}
                  </span>
                )}
              </div>
              <div className="min-w-0">
                <div
                  className="break-words"
                  style={{ fontSize: 19, lineHeight: 1.2, fontWeight: 800 }}
                >
                  {previewName}
                </div>
                {form.address && (
                  <div
                    className="mt-1 break-words"
                    style={{
                      fontSize: 11.5,
                      lineHeight: 1.45,
                      color: "#f6dcea",
                    }}
                  >
                    {form.address}
                  </div>
                )}
              </div>
            </div>
            {(form.email || form.phone) && (
              <div className="mt-4 flex flex-wrap gap-2">
                {form.email && (
                  <span
                    className="max-w-full break-all rounded-full border px-3 py-1.5"
                    style={{
                      background: "#ffffff1a",
                      borderColor: "#ffffff55",
                      fontSize: 11.5,
                    }}
                  >
                    ✉ {form.email}
                  </span>
                )}
                {form.phone && (
                  <span
                    className="max-w-full break-all rounded-full border px-3 py-1.5"
                    style={{
                      background: "#ffffff1a",
                      borderColor: "#ffffff55",
                      fontSize: 11.5,
                    }}
                  >
                    ☎ {form.phone}
                  </span>
                )}
              </div>
            )}
          </div>
          <p
            style={{
              margin: "9px 0 0",
              fontSize: 11.5,
              color: C.muted,
              lineHeight: 1.5,
            }}
          >
            This header appears on screen and in the downloaded PDF. It does not
            change salary structures or payroll calculations.
          </p>
        </div>
      </div>
      <div className="mt-5 flex justify-end">
        <PrimaryButton
          type="button"
          onClick={handleSave}
          loading={saving || uploading}
        >
          Save payslip details
        </PrimaryButton>
      </div>
    </Card>
  );
}

function PayScheduleTab({ notify }) {
  const { data, isLoading } = useGetPaySchedule();
  const { mutate: save, isPending: saving } = useSetPaySchedule();

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(null);

  useEffect(() => {
    if (data?.paySchedule)
      setForm(JSON.parse(JSON.stringify(data.paySchedule)));
  }, [data]);

  if (isLoading || !form) {
    return (
      <Card title="Pay Schedule">
        <div
          className="flex items-center gap-2"
          style={{ color: C.muted, fontSize: 13 }}
        >
          <Spinner size={14} color={C.brand} /> Loading pay schedule…
        </div>
      </Card>
    );
  }

  const locked = !!data?.paySchedule?.locked;

  const toggleWorkingDay = (day) => {
    setForm((prev) => {
      const has = prev.workingDays.includes(day);
      const workingDays = has
        ? prev.workingDays.filter((d) => d !== day)
        : [...prev.workingDays, day];
      return { ...prev, workingDays };
    });
  };

  const handleSave = () => {
    save(
      {
        workingDays: form.workingDays,
        payDay: Number(form.payDay),
        firstPayPeriodMonth: form.firstPayPeriodMonth
          ? Number(form.firstPayPeriodMonth)
          : undefined,
        firstPayPeriodYear: form.firstPayPeriodYear
          ? Number(form.firstPayPeriodYear)
          : undefined,
        firstPayDate: form.firstPayDate || undefined,
        noOfWorkingDays: Number(form.noOfWorkingDays),
      },
      {
        onSuccess: () => {
          notify("Pay Schedule saved", "success");
          setEditing(false);
        },
        onError: (e) => notify(getErrorMessage(e), "error"),
      },
    );
  };

  return (
    <Card
      title="Pay Schedule"
      subtitle="Fixed, organisation-wide payroll run schedule"
      right={
        !locked &&
        (editing ? (
          <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
            <GhostButton
              onClick={() => {
                setForm(JSON.parse(JSON.stringify(data.paySchedule)));
                setEditing(false);
              }}
              className="flex-1 sm:flex-none justify-center"
            >
              Cancel
            </GhostButton>
            <PrimaryButton
              onClick={handleSave}
              loading={saving}
              className="flex-1 sm:flex-none"
            >
              Save Schedule
            </PrimaryButton>
          </div>
        ) : (
          <GhostButton onClick={() => setEditing(true)}>Edit</GhostButton>
        ))
      }
    >
      {locked && (
        <div
          style={{
            background: C.amberBg,
            border: `1px solid #ecd6a8`,
            borderRadius: 10,
            padding: "10px 14px",
            marginBottom: 16,
            fontSize: 12.5,
            color: "#7a5710",
          }}
        >
          <strong>Note:</strong> Pay Schedule cannot be edited once you process
          the first pay run.
        </div>
      )}

      {!editing ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4">
          <div>
            <p style={{ fontSize: 11.5, color: C.muted, marginBottom: 3 }}>
              Pay Frequency
            </p>
            <p
              style={{
                fontSize: 14,
                fontWeight: 600,
                color: C.text,
                margin: 0,
              }}
            >
              {form.payFrequency || "Monthly"}
            </p>
          </div>
          <div>
            <p style={{ fontSize: 11.5, color: C.muted, marginBottom: 3 }}>
              Working Days
            </p>
            <p
              style={{
                fontSize: 14,
                fontWeight: 600,
                color: C.text,
                margin: 0,
              }}
            >
              {(form.workingDays || []).join(", ") || "—"}
            </p>
          </div>
          <div>
            <p style={{ fontSize: 11.5, color: C.muted, marginBottom: 3 }}>
              Pay Day
            </p>
            <p
              style={{
                fontSize: 14,
                fontWeight: 600,
                color: C.text,
                margin: 0,
              }}
            >
              {form.payDay
                ? `${form.payDay}${["th", "st", "nd", "rd"][form.payDay % 10 > 3 || Math.floor(form.payDay / 10) === 1 ? 0 : form.payDay % 10]} of every month`
                : "—"}
            </p>
          </div>
          <div>
            <p style={{ fontSize: 11.5, color: C.muted, marginBottom: 3 }}>
              No. of Working Days
            </p>
            <p
              style={{
                fontSize: 14,
                fontWeight: 600,
                color: C.text,
                margin: 0,
              }}
            >
              {form.noOfWorkingDays ?? "—"}
            </p>
          </div>
          <div>
            <p style={{ fontSize: 11.5, color: C.muted, marginBottom: 3 }}>
              First Pay Period
            </p>
            <p
              style={{
                fontSize: 14,
                fontWeight: 600,
                color: C.text,
                margin: 0,
              }}
            >
              {form.firstPayPeriodMonth
                ? `${MONTH_NAMES[form.firstPayPeriodMonth - 1]} ${form.firstPayPeriodYear || ""}`
                : "Not set"}
            </p>
          </div>
          <div>
            <p style={{ fontSize: 11.5, color: C.muted, marginBottom: 3 }}>
              First Pay Date
            </p>
            <p
              style={{
                fontSize: 14,
                fontWeight: 600,
                color: C.text,
                margin: 0,
              }}
            >
              {form.firstPayDate
                ? new Date(form.firstPayDate).toLocaleDateString("en-IN")
                : "Not set"}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <Field
            label="Working Days"
            hint="Days counted as working days each week"
          >
            <div className="flex items-center gap-2 flex-wrap">
              {WEEKDAYS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleWorkingDay(d)}
                  style={{
                    padding: "6px 12px",
                    borderRadius: 8,
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: "pointer",
                    border: `1px solid ${form.workingDays.includes(d) ? C.brand : C.border}`,
                    background: form.workingDays.includes(d)
                      ? C.brandLight
                      : "#fff",
                    color: form.workingDays.includes(d) ? C.brandDark : C.muted,
                  }}
                >
                  {d}
                </button>
              ))}
            </div>
          </Field>
          <Field label="Pay Day" hint="Day of month payroll is paid out">
            <TextInput
              type="number"
              min={1}
              max={31}
              value={form.payDay ?? 1}
              onChange={(e) =>
                setForm((p) => ({ ...p, payDay: e.target.value }))
              }
            />
          </Field>
          <Field
            label="No. of Working Days"
            hint="Fixed denominator used for per-day rate / LOP math, e.g. 30"
          >
            <TextInput
              type="number"
              min={1}
              max={31}
              value={form.noOfWorkingDays ?? 30}
              onChange={(e) =>
                setForm((p) => ({ ...p, noOfWorkingDays: e.target.value }))
              }
            />
          </Field>
          <div />
          <Field label="First Pay Period Month">
            <Select
              value={form.firstPayPeriodMonth || ""}
              onChange={(e) =>
                setForm((p) => ({ ...p, firstPayPeriodMonth: e.target.value }))
              }
            >
              <option value="">Not set</option>
              {MONTH_NAMES.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="First Pay Period Year">
            <TextInput
              type="number"
              value={form.firstPayPeriodYear || ""}
              onChange={(e) =>
                setForm((p) => ({ ...p, firstPayPeriodYear: e.target.value }))
              }
              placeholder="e.g. 2026"
            />
          </Field>
          <Field label="First Pay Date">
            <TextInput
              type="date"
              value={
                form.firstPayDate ? String(form.firstPayDate).slice(0, 10) : ""
              }
              onChange={(e) =>
                setForm((p) => ({ ...p, firstPayDate: e.target.value }))
              }
            />
          </Field>
        </div>
      )}
    </Card>
  );
}

const STATUTORY_SUBTABS = [
  { key: "epf", label: "EPF" },
  { key: "esi", label: "ESI" },
  { key: "pt", label: "Professional Tax" },
  { key: "lwf", label: "Labour Welfare Fund" },
  { key: "bonus", label: "Statutory Bonus" },
  { key: "timesheet", label: "Timesheet Overtime" },
];

function StatutoryTab({ notify }) {
  const { data, isLoading } = useGetPayrollPolicy();
  const { mutate: savePolicy, isPending: saving } = useSetPayrollPolicy();
  const { mutate: resetPolicy, isPending: resetting } = useResetPayrollPolicy();

  const [form, setForm] = useState(null);
  const [sub, setSub] = useState("epf");

  useEffect(() => {
    if (data?.policy) setForm(JSON.parse(JSON.stringify(data.policy)));
  }, [data]);

  if (isLoading || !form) {
    return (
      <Card title="Statutory Components">
        <div
          className="flex items-center gap-2"
          style={{ color: C.muted, fontSize: 13 }}
        >
          <Spinner size={14} color={C.brand} /> Loading…
        </div>
      </Card>
    );
  }

  const set = (path, value) => {
    setForm((prev) => {
      const next = { ...prev };
      const keys = path.split(".");
      let cur = next;
      for (let i = 0; i < keys.length - 1; i++) {
        cur[keys[i]] = { ...cur[keys[i]] };
        cur = cur[keys[i]];
      }
      cur[keys[keys.length - 1]] = value;
      return next;
    });
  };

  const handleSave = () => {
    savePolicy(
      {
        basic: form.basic,
        hra: form.hra,
        pf: form.pf,
        esi: form.esi,
        professionalTax: form.professionalTax,
        tds: form.tds,
        lwf: form.lwf,
        statutoryBonus: form.statutoryBonus,
        timesheetSync: form.timesheetSync,
      },
      {
        onSuccess: () => notify("Statutory components updated", "success"),
        onError: (e) => notify(getErrorMessage(e), "error"),
      },
    );
  };

  const handleReset = () => {
    if (
      !window.confirm(
        "Reset payroll policy to standard defaults? This affects new/reapplied salary structures only.",
      )
    )
      return;
    resetPolicy(undefined, {
      onSuccess: () => notify("Policy reset to standard defaults", "success"),
      onError: (e) => notify(getErrorMessage(e), "error"),
    });
  };

  return (
    <Card
      title="Statutory Components"
      right={
        <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
          <GhostButton
            onClick={handleReset}
            disabled={resetting}
            className="flex-1 sm:flex-none justify-center"
          >
            {resetting ? "Resetting…" : "Reset to Standard"}
          </GhostButton>
          <PrimaryButton
            onClick={handleSave}
            loading={saving}
            className="flex-1 sm:flex-none"
          >
            Save
          </PrimaryButton>
        </div>
      }
    >
      <SubTabs items={STATUTORY_SUBTABS} active={sub} onChange={setSub} />

      {sub === "epf" && (
        <div>
          <p style={{ fontSize: 13, color: C.muted, marginBottom: 16 }}>
            Any organisation with 20 or more employees must register for the
            Employee Provident Fund (EPF) scheme, a retirement benefit plan for
            all salaried employees.
          </p>
          <div className="flex items-center gap-3 flex-wrap mb-3">
            <Toggle
              checked={!!form.pf?.enabled}
              onChange={(v) => set("pf.enabled", v)}
            />
            <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>
              Registered for EPF
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Employee Contribution (%)">
              <TextInput
                type="number"
                min={0}
                max={100}
                disabled={!form.pf?.enabled}
                value={form.pf?.employeePercent ?? 0}
                onChange={(e) =>
                  set("pf.employeePercent", Number(e.target.value))
                }
              />
            </Field>
            <Field label="Employer Contribution (%)">
              <TextInput
                type="number"
                min={0}
                max={100}
                disabled={!form.pf?.enabled}
                value={form.pf?.employerPercent ?? 0}
                onChange={(e) =>
                  set("pf.employerPercent", Number(e.target.value))
                }
              />
            </Field>
            <Field
              label="Admin Charges (%)"
              hint="Employer cost; set as per the EPFO notification in force"
            >
              <TextInput
                type="number"
                step="0.01"
                min={0}
                max={5}
                disabled={!form.pf?.enabled}
                value={form.pf?.adminChargePercent ?? 0.5}
                onChange={(e) =>
                  set("pf.adminChargePercent", Number(e.target.value))
                }
              />
            </Field>
          </div>
          <div className="flex items-center gap-2 mt-3 flex-wrap">
            <Toggle
              checked={!!form.pf?.applyWageCeiling}
              onChange={(v) => set("pf.applyWageCeiling", v)}
              disabled={!form.pf?.enabled}
            />
            <span style={{ fontSize: 12.5, color: C.muted }}>
              Apply statutory wage ceiling (₹25,000 w.e.f. 17 Sep 2026)
            </span>
            <TextInput
              type="number"
              min={0}
              disabled={!form.pf?.enabled || !form.pf?.applyWageCeiling}
              value={form.pf?.wageCeiling ?? 0}
              onChange={(e) => set("pf.wageCeiling", Number(e.target.value))}
              style={{ maxWidth: 120 }}
            />
          </div>
        </div>
      )}

      {sub === "esi" && (
        <div>
          <p style={{ fontSize: 13, color: C.muted, marginBottom: 16 }}>
            Employee State Insurance (ESI) applies to establishments with 10 or
            more persons and only to employees whose monthly gross is at or
            below the wage threshold. Keep "Registered for ESI" in line with the
            actual registration and headcount; no ESI is calculated while it is
            off.
          </p>
          <div className="flex items-center gap-3 flex-wrap mb-3">
            <Toggle
              checked={!!form.esi?.enabled}
              onChange={(v) => set("esi.enabled", v)}
            />
            <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>
              Registered for ESI
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Employee Contribution (%)">
              <TextInput
                type="number"
                step="0.01"
                min={0}
                max={100}
                disabled={!form.esi?.enabled}
                value={form.esi?.employeePercent ?? 0}
                onChange={(e) =>
                  set("esi.employeePercent", Number(e.target.value))
                }
              />
            </Field>
            <Field label="Employer Contribution (%)">
              <TextInput
                type="number"
                step="0.01"
                min={0}
                max={100}
                disabled={!form.esi?.enabled}
                value={form.esi?.employerPercent ?? 0}
                onChange={(e) =>
                  set("esi.employerPercent", Number(e.target.value))
                }
              />
            </Field>
            <Field
              label="Wage Threshold (₹/month)"
              hint="ESI only applies at or below this gross"
            >
              <TextInput
                type="number"
                min={0}
                disabled={!form.esi?.enabled}
                value={form.esi?.wageThreshold ?? 0}
                onChange={(e) =>
                  set("esi.wageThreshold", Number(e.target.value))
                }
              />
            </Field>
          </div>
        </div>
      )}

      {sub === "pt" && (
        <div>
          <p style={{ fontSize: 13, color: C.muted, marginBottom: 16 }}>
            Professional Tax is a state-specific tax deducted from salary each
            month. Set your state's flat monthly slab amount.
          </p>
          <div className="flex items-center gap-3 flex-wrap mb-3">
            <Toggle
              checked={!!form.professionalTax?.enabled}
              onChange={(v) => set("professionalTax.enabled", v)}
            />
            <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>
              Applicable
            </span>
          </div>
          <Field label="Monthly Amount (₹)">
            <TextInput
              type="number"
              min={0}
              disabled={!form.professionalTax?.enabled}
              value={form.professionalTax?.monthlyAmount ?? 0}
              onChange={(e) =>
                set("professionalTax.monthlyAmount", Number(e.target.value))
              }
              style={{ maxWidth: 200 }}
            />
          </Field>
        </div>
      )}

      {sub === "lwf" && (
        <div>
          <p style={{ fontSize: 13, color: C.muted, marginBottom: 16 }}>
            Labour Welfare Fund (LWF) is a small, state-specific contribution
            shared by employee and employer. Many small organisations don't
            register for it.
          </p>
          <div className="flex items-center gap-3 flex-wrap mb-3">
            <Toggle
              checked={!!form.lwf?.enabled}
              onChange={(v) => set("lwf.enabled", v)}
            />
            <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>
              Registered for LWF
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Employee Contribution (₹)">
              <TextInput
                type="number"
                min={0}
                disabled={!form.lwf?.enabled}
                value={form.lwf?.employeeAmount ?? 0}
                onChange={(e) =>
                  set("lwf.employeeAmount", Number(e.target.value))
                }
              />
            </Field>
            <Field label="Employer Contribution (₹)">
              <TextInput
                type="number"
                min={0}
                disabled={!form.lwf?.enabled}
                value={form.lwf?.employerAmount ?? 0}
                onChange={(e) =>
                  set("lwf.employerAmount", Number(e.target.value))
                }
              />
            </Field>
          </div>
        </div>
      )}

      {sub === "bonus" && (
        <div>
          <p style={{ fontSize: 13, color: C.muted, marginBottom: 16 }}>
            Statutory Bonus under the Payment of Bonus Act — an employer-cost
            accrual of 8.33% to 20% of Basic. Shown as an employer contribution;
            it is not deducted from the employee.
          </p>
          <div className="flex items-center gap-3 flex-wrap mb-3">
            <Toggle
              checked={!!form.statutoryBonus?.enabled}
              onChange={(v) => set("statutoryBonus.enabled", v)}
            />
            <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>
              Applicable
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label="% of Basic" hint="8.33 – 20">
              <TextInput
                type="number"
                step="0.01"
                min={0}
                max={20}
                disabled={!form.statutoryBonus?.enabled}
                value={form.statutoryBonus?.percentOfBasic ?? 0}
                onChange={(e) =>
                  set("statutoryBonus.percentOfBasic", Number(e.target.value))
                }
              />
            </Field>
            <Field
              label="Calculation ceiling (₹/month)"
              hint="Higher of ₹7,000 or minimum wage"
            >
              <TextInput
                type="number"
                min={0}
                disabled={!form.statutoryBonus?.enabled}
                value={form.statutoryBonus?.calculationCeiling ?? 7000}
                onChange={(e) =>
                  set(
                    "statutoryBonus.calculationCeiling",
                    Number(e.target.value),
                  )
                }
              />
            </Field>
            <Field
              label="Eligibility limit (₹/month)"
              hint="Wages above this are not eligible"
            >
              <TextInput
                type="number"
                min={0}
                disabled={!form.statutoryBonus?.enabled}
                value={form.statutoryBonus?.eligibilityLimit ?? 21000}
                onChange={(e) =>
                  set("statutoryBonus.eligibilityLimit", Number(e.target.value))
                }
              />
            </Field>
          </div>
        </div>
      )}

      {sub === "timesheet" && (
        <div>
          <p style={{ fontSize: 13, color: C.muted, marginBottom: 16 }}>
            Pay overtime from <b>approved timesheets</b> automatically. Each
            month's payroll picks up the overtime hours logged in that month on
            approved timesheets and adds them to Earnings as Overtime. Hourly
            rate = Monthly Gross ÷ (No. of Working Days × Standard hours per
            day). Overtime on timesheets that are not approved yet is never
            paid. If you type an Overtime amount while generating payroll, that
            amount is used instead.
          </p>
          <div className="flex items-center gap-3 flex-wrap mb-3">
            <Toggle
              checked={!!form.timesheetSync?.enabled}
              onChange={(v) => set("timesheetSync.enabled", v)}
            />
            <span style={{ fontSize: 13, fontWeight: 600, color: C.text }}>
              Sync approved timesheet overtime to payroll
            </span>
          </div>
          <div
            className="grid grid-cols-1 sm:grid-cols-2 gap-4"
            style={{ maxWidth: 420 }}
          >
            <Field
              label="Overtime rate multiplier"
              hint="Statutory minimum 2 = double rate"
            >
              <TextInput
                type="number"
                step="0.1"
                min={2}
                max={10}
                value={form.timesheetSync?.overtimeMultiplier ?? 2}
                onChange={(e) =>
                  set(
                    "timesheetSync.overtimeMultiplier",
                    Number(e.target.value),
                  )
                }
              />
            </Field>
            <Field
              label="Standard hours per day"
              hint="Used for the hourly rate and for timesheet-basis day rules"
            >
              <TextInput
                type="number"
                step="0.5"
                min={1}
                max={24}
                value={form.timesheetSync?.standardHoursPerDay ?? 9}
                onChange={(e) =>
                  set(
                    "timesheetSync.standardHoursPerDay",
                    Number(e.target.value),
                  )
                }
              />
            </Field>
          </div>
        </div>
      )}

      <div
        className="flex items-center gap-3 flex-wrap mt-6 pt-5"
        style={{ borderTop: `1px dashed ${C.border}` }}
      >
        <Field
          label="TDS (Income Tax)"
          hint="Uses each employee's annualTaxEstimate ÷ 12"
        >
          <div className="flex items-center gap-3 flex-wrap">
            <Toggle
              checked={!!form.tds?.enabled}
              onChange={(v) => set("tds.enabled", v)}
            />
            <span style={{ fontSize: 12.5, color: C.muted }}>
              {form.tds?.enabled ? "Enabled" : "Disabled"}
            </span>
          </div>
        </Field>
      </div>
    </Card>
  );
}

function emptyComponentForm(category) {
  return {
    name: "",
    category,
    calculationType: "flat",
    percentOfGross: 0,
    flatAmount: 0,
    formula: "",
    considerForEPF: true,
    considerForESI: true,
    isFBP: false,
  };
}

function ComponentValueFields({ value, onChange, disabled, onUnlock }) {
  if (value.isBalancing) {
    return (
      <div className="flex items-center gap-2 flex-wrap">
        <span style={{ fontSize: 12.5, color: "#b0948a", fontStyle: "italic" }}>
          Auto — fills remaining gross
        </span>
        {onUnlock && (
          <button
            onClick={onUnlock}
            style={{
              background: "none",
              border: "none",
              color: "#378ADD",
              cursor: "pointer",
              fontSize: 12,
              fontWeight: 600,
              padding: 0,
            }}
          >
            Make it a normal allowance
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3 flex-wrap">
      <Select
        value={value.calculationType}
        onChange={(e) =>
          onChange({ ...value, calculationType: e.target.value })
        }
        disabled={disabled}
        style={{ maxWidth: 160 }}
      >
        {CALC_TYPES.map((c) => (
          <option key={c.key} value={c.key}>
            {c.label}
          </option>
        ))}
      </Select>
      {value.calculationType === "flat" && (
        <TextInput
          type="number"
          min={0}
          disabled={disabled}
          value={value.flatAmount ?? 0}
          onChange={(e) =>
            onChange({ ...value, flatAmount: Number(e.target.value) })
          }
          placeholder="₹ / month"
          style={{ maxWidth: 130 }}
        />
      )}
      {value.calculationType === "percentOfGross" && (
        <TextInput
          type="number"
          min={0}
          max={100}
          disabled={disabled}
          value={value.percentOfGross ?? 0}
          onChange={(e) =>
            onChange({ ...value, percentOfGross: Number(e.target.value) })
          }
          placeholder="% of Gross"
          style={{ maxWidth: 130 }}
        />
      )}
      {value.calculationType === "formula" && (
        <TextInput
          disabled={disabled}
          value={value.formula ?? ""}
          onChange={(e) => onChange({ ...value, formula: e.target.value })}
          placeholder="e.g. basic*0.1 + 500"
          style={{ maxWidth: 220 }}
        />
      )}
    </div>
  );
}

function ComponentsTab({ notify }) {
  const { data, isLoading } = useGetPayrollPolicy();
  const { mutate: addAllowance, isPending: adding } = useAddPayrollAllowance();
  const { mutate: updateAllowance } = useUpdatePayrollAllowance();
  const { mutate: removeAllowance } = useRemovePayrollAllowance();
  const { mutate: savePolicy, isPending: savingRules } = useSetPayrollPolicy();

  const [form, setForm] = useState(null);
  const [category, setCategory] = useState("earning");
  const [showAdd, setShowAdd] = useState(false);
  const [newComponent, setNewComponent] = useState(
    emptyComponentForm("earning"),
  );

  useEffect(() => {
    if (data?.policy) {
      const policy = JSON.parse(JSON.stringify(data.policy));

      policy.allowances = (policy.allowances || []).map((a) => ({
        ...a,
        _key: a.name,
      }));
      setForm(policy);
    }
  }, [data]);

  useEffect(() => {
    setShowAdd(false);
    setNewComponent(emptyComponentForm(category));
  }, [category]);

  if (isLoading || !form) {
    return (
      <Card title="Salary Components">
        <div
          className="flex items-center gap-2"
          style={{ color: C.muted, fontSize: 13 }}
        >
          <Spinner size={14} color={C.brand} /> Loading…
        </div>
      </Card>
    );
  }

  const set = (path, value) => {
    setForm((prev) => {
      const next = { ...prev };
      const keys = path.split(".");
      let cur = next;
      for (let i = 0; i < keys.length - 1; i++) {
        cur[keys[i]] = { ...cur[keys[i]] };
        cur = cur[keys[i]];
      }
      cur[keys[keys.length - 1]] = value;
      return next;
    });
  };

  const handleSaveRules = () => {
    savePolicy(
      {
        basic: form.basic,
        hra: form.hra,
        pf: form.pf,
        esi: form.esi,
        professionalTax: form.professionalTax,
        tds: form.tds,
        lwf: form.lwf,
        statutoryBonus: form.statutoryBonus,
      },
      {
        onSuccess: () => notify("Salary Structure Rules updated", "success"),
        onError: (e) => notify(getErrorMessage(e), "error"),
      },
    );
  };

  const rows = (form.allowances || []).filter(
    (a) => (a.category || "earning") === category,
  );

  const handleField = (key, patch) => {
    setForm((prev) => ({
      ...prev,
      allowances: prev.allowances.map((a) =>
        a._key === key ? { ...a, ...patch } : a,
      ),
    }));
  };

  const commit = (a) => {
    const renamed = a.name !== a._key;
    if (renamed && !a.name.trim())
      return notify("Component name can't be empty", "error");
    updateAllowance(
      {
        name: a._key,
        data: {
          calculationType: a.calculationType || "flat",
          percentOfBasic: a.percentOfBasic,
          percentOfCTC: a.percentOfCTC,
          percentOfGross: a.percentOfGross,
          flatAmount: a.flatAmount,
          formula: a.formula,
          enabled: a.enabled,
          considerForEPF: a.considerForEPF,
          considerForESI: a.considerForESI,
          isFBP: a.isFBP,
          ...(renamed ? { newName: a.name } : {}),
        },
      },
      {
        onSuccess: () => {
          notify(`"${a.name}" updated`, "success");
          if (renamed)
            setForm((prev) => ({
              ...prev,
              allowances: prev.allowances.map((x) =>
                x._key === a._key ? { ...x, _key: a.name } : x,
              ),
            }));
        },
        onError: (e) => notify(getErrorMessage(e), "error"),
      },
    );
  };

  const handleUnlock = (a) => {
    updateAllowance(
      { name: a._key, data: { isBalancing: false } },
      {
        onSuccess: () => {
          notify(`"${a.name}" is now a normal, editable allowance`, "success");
          setForm((prev) => ({
            ...prev,
            allowances: prev.allowances.map((x) =>
              x._key === a._key ? { ...x, isBalancing: false } : x,
            ),
          }));
        },
        onError: (e) => notify(getErrorMessage(e), "error"),
      },
    );
  };

  const handleDelete = (a) => {
    if (a.isBalancing) return;
    if (!window.confirm(`Remove component "${a.name}"?`)) return;
    removeAllowance(a._key, {
      onSuccess: () => notify("Component removed", "success"),
      onError: (e) => notify(getErrorMessage(e), "error"),
    });
  };

  const handleAdd = () => {
    if (!newComponent.name.trim())
      return notify("Component name is required", "error");
    if (
      newComponent.calculationType === "formula" &&
      !newComponent.formula.trim()
    )
      return notify("Enter a formula, e.g. basic*0.1 + 500", "error");
    addAllowance(newComponent, {
      onSuccess: () => {
        notify("Component added", "success");
        setNewComponent(emptyComponentForm(category));
        setShowAdd(false);
      },
      onError: (e) => notify(getErrorMessage(e), "error"),
    });
  };

  const showEpfEsiCols = category === "earning";
  const showFbpCol = category === "reimbursement";

  return (
    <Card
      title="Salary Components"
      right={
        <PrimaryButton
          onClick={() => setShowAdd((v) => !v)}
          className="flex-1 sm:flex-none"
        >
          {showAdd ? "Cancel" : "+ Add Component"}
        </PrimaryButton>
      }
    >
      <SubTabs
        items={COMPONENT_CATEGORIES}
        active={category}
        onChange={setCategory}
      />

      {category === "earning" && (
        <div
          className="mb-5 pb-5"
          style={{ borderBottom: `1px dashed ${C.border}` }}
        >
          <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
            <p
              style={{
                fontSize: 12.5,
                fontWeight: 700,
                color: C.text,
                textTransform: "uppercase",
                letterSpacing: 0.4,
                margin: 0,
              }}
            >
              Salary Structure Rules
            </p>
            <PrimaryButton onClick={handleSaveRules} loading={savingRules}>
              Save
            </PrimaryButton>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Basic % of Gross" hint="1–100">
              <TextInput
                type="number"
                min={1}
                max={100}
                value={form.basic?.percentOfGross ?? 0}
                onChange={(e) =>
                  set("basic.percentOfGross", Number(e.target.value))
                }
              />
            </Field>
            <Field label="HRA">
              <div className="flex items-center gap-3 flex-wrap">
                <Toggle
                  checked={!!form.hra?.enabled}
                  onChange={(v) => set("hra.enabled", v)}
                />
                <TextInput
                  type="number"
                  min={0}
                  max={100}
                  disabled={!form.hra?.enabled}
                  value={form.hra?.percentOfBasic ?? 0}
                  onChange={(e) =>
                    set("hra.percentOfBasic", Number(e.target.value))
                  }
                  style={{ maxWidth: 130 }}
                />
                <span style={{ fontSize: 12.5, color: C.muted }}>
                  % of Basic
                </span>
              </div>
            </Field>
          </div>
        </div>
      )}

      {showAdd && (
        <div
          className="mb-5 pb-5"
          style={{ borderBottom: `1px dashed ${C.border}` }}
        >
          <p
            style={{
              fontSize: 12.5,
              fontWeight: 700,
              color: C.text,
              textTransform: "uppercase",
              letterSpacing: 0.4,
              marginBottom: 10,
            }}
          >
            New{" "}
            {COMPONENT_CATEGORIES.find(
              (c) => c.key === category,
            )?.label.replace(/s$/, "")}{" "}
            Component
          </p>
          <div className="flex items-end gap-3 flex-wrap">
            <Field
              label="Name"
              hint="e.g. add Conveyance first, then Fixed Conveyance"
            >
              <TextInput
                value={newComponent.name}
                onChange={(e) =>
                  setNewComponent((p) => ({ ...p, name: e.target.value }))
                }
                placeholder="e.g. Conveyance"
                style={{ maxWidth: 200 }}
              />
            </Field>
            <Field label="Calculation">
              <ComponentValueFields
                value={newComponent}
                onChange={setNewComponent}
              />
            </Field>
            {category === "reimbursement" && (
              <Field label="Flexible Benefit Plan">
                <div className="flex items-center gap-2">
                  <Toggle
                    checked={!!newComponent.isFBP}
                    onChange={(v) =>
                      setNewComponent((p) => ({ ...p, isFBP: v }))
                    }
                  />
                  <span style={{ fontSize: 12, color: C.muted }}>
                    Mark as FBP
                  </span>
                </div>
              </Field>
            )}
            <PrimaryButton onClick={handleAdd} loading={adding}>
              Add Component
            </PrimaryButton>
          </div>
          {newComponent.calculationType === "formula" && (
            <p style={{ fontSize: 11.5, color: C.muted, marginTop: 8 }}>
              Available variables: <code>basic</code>, <code>gross</code>{" "}
              (monthly gross), <code>ctc</code> (annual), <code>hra</code>.
              Example: <code>basic*0.1 + 500</code>
            </p>
          )}
        </div>
      )}

      <div className="overflow-x-auto overscroll-x-contain -mx-1">
        <table
          className="w-full"
          style={{ borderCollapse: "collapse", minWidth: 640 }}
        >
          <thead>
            <tr
              style={{
                textAlign: "left",
                fontSize: 11.5,
                color: C.muted,
                textTransform: "uppercase",
                letterSpacing: 0.4,
              }}
            >
              <th style={{ padding: "6px 10px" }}>Name</th>
              <th style={{ padding: "6px 10px" }}>Calculation</th>
              {showEpfEsiCols && (
                <th style={{ padding: "6px 10px" }}>Consider for EPF</th>
              )}
              {showEpfEsiCols && (
                <th style={{ padding: "6px 10px" }}>Consider for ESI</th>
              )}
              {showFbpCol && <th style={{ padding: "6px 10px" }}>FBP</th>}
              <th style={{ padding: "6px 10px" }}>Status</th>
              <th style={{ padding: "6px 10px" }}></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && !showAdd && (
              <tr>
                <td
                  colSpan={showEpfEsiCols || showFbpCol ? 6 : 4}
                  style={{ padding: "14px 10px", fontSize: 13, color: C.muted }}
                >
                  No{" "}
                  {COMPONENT_CATEGORIES.find(
                    (c) => c.key === category,
                  )?.label.toLowerCase()}{" "}
                  configured yet.
                </td>
              </tr>
            )}
            {rows.map((a) => (
              <tr key={a._key} style={{ borderTop: `1px solid ${C.border}` }}>
                <td style={{ padding: "8px 10px", verticalAlign: "top" }}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <TextInput
                      value={a.name}
                      onChange={(e) =>
                        handleField(a._key, { name: e.target.value })
                      }
                      style={{ maxWidth: 160, fontWeight: 600 }}
                    />
                    {a.isBalancing && (
                      <Badge color={C.blue} bg={C.blueBg}>
                        Locked
                      </Badge>
                    )}
                  </div>
                </td>
                <td style={{ padding: "8px 10px", verticalAlign: "top" }}>
                  <ComponentValueFields
                    value={a}
                    onChange={(patch) => handleField(a._key, patch)}
                    disabled={false}
                    onUnlock={a.isBalancing ? () => handleUnlock(a) : undefined}
                  />
                </td>
                {showEpfEsiCols && (
                  <td style={{ padding: "8px 10px", verticalAlign: "top" }}>
                    <Toggle
                      checked={a.considerForEPF !== false}
                      onChange={(v) =>
                        handleField(a._key, { considerForEPF: v })
                      }
                    />
                  </td>
                )}
                {showEpfEsiCols && (
                  <td style={{ padding: "8px 10px", verticalAlign: "top" }}>
                    <Toggle
                      checked={a.considerForESI !== false}
                      onChange={(v) =>
                        handleField(a._key, { considerForESI: v })
                      }
                    />
                  </td>
                )}
                {showFbpCol && (
                  <td style={{ padding: "8px 10px", verticalAlign: "top" }}>
                    <Toggle
                      checked={!!a.isFBP}
                      onChange={(v) => handleField(a._key, { isFBP: v })}
                    />
                  </td>
                )}
                <td style={{ padding: "8px 10px", verticalAlign: "top" }}>
                  <Toggle
                    checked={!!a.enabled}
                    onChange={(v) => handleField(a._key, { enabled: v })}
                    disabled={a.isBalancing}
                  />
                </td>
                <td
                  style={{
                    padding: "8px 10px",
                    whiteSpace: "nowrap",
                    verticalAlign: "top",
                  }}
                >
                  <GhostButton
                    onClick={() => commit(a)}
                    style={{ marginRight: 8 }}
                  >
                    Save
                  </GhostButton>
                  {!a.isBalancing && (
                    <button
                      onClick={() => handleDelete(a)}
                      style={{
                        background: "none",
                        border: "none",
                        color: C.red,
                        cursor: "pointer",
                        fontSize: 12.5,
                        fontWeight: 600,
                      }}
                    >
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {category === "earning" && (
        <p style={{ fontSize: 11.5, color: C.muted, marginTop: 12 }}>
          Every earning here — including "Fixed Allowance" — can be flat, % of
          Gross/Basic/CTC, or a custom formula (e.g.{" "}
          <code>basic*0.1 + 500</code>), and it's actually used when payroll
          runs. Any part of the gross nothing accounts for shows up
          automatically as "Other Allowance". A{" "}
          <Badge color={C.blue} bg={C.blueBg}>
            Locked
          </Badge>{" "}
          row is a legacy auto-balancing component — click "Make it a normal
          allowance" to free it up.
        </p>
      )}
    </Card>
  );
}

const CLAIMS_SUBTABS = [
  { key: "fbp", label: "Flexible Benefit Plan" },
  { key: "reimbursement", label: "Reimbursement Claims" },
  { key: "itd", label: "Income Tax Declaration" },
  { key: "poi", label: "Proof Of Investments" },
];

function ClaimsTab({ notify }) {
  const { data, isLoading } = useGetPayrollPolicy();
  const [sub, setSub] = useState("fbp");

  const fbpComponents = (data?.policy?.allowances || []).filter(
    (a) => a.category === "reimbursement" && a.isFBP,
  );

  return (
    <Card title="Claims and Declarations">
      <SubTabs items={CLAIMS_SUBTABS} active={sub} onChange={setSub} />

      {sub === "fbp" && (
        <>
          {isLoading ? (
            <div
              className="flex items-center gap-2"
              style={{ color: C.muted, fontSize: 13 }}
            >
              <Spinner size={14} color={C.brand} /> Loading…
            </div>
          ) : fbpComponents.length === 0 ? (
            <div className="flex flex-col items-center text-center py-10 px-4">
              <p
                style={{
                  fontSize: 17,
                  fontWeight: 700,
                  color: C.text,
                  marginBottom: 8,
                }}
              >
                No Active FBP component
              </p>
              <p style={{ fontSize: 13, color: C.muted, maxWidth: 480 }}>
                Your organisation does not have an active FBP component
                associated to an employee. Mark a reimbursement as FBP component
                under Settings &gt; Salary Components &gt; Reimbursements.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto overscroll-x-contain -mx-1">
              <table
                className="w-full"
                style={{ borderCollapse: "collapse", minWidth: 420 }}
              >
                <thead>
                  <tr
                    style={{
                      textAlign: "left",
                      fontSize: 11.5,
                      color: C.muted,
                      textTransform: "uppercase",
                      letterSpacing: 0.4,
                    }}
                  >
                    <th style={{ padding: "6px 10px" }}>Name</th>
                    <th style={{ padding: "6px 10px" }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {fbpComponents.map((c) => (
                    <tr
                      key={c.name}
                      style={{ borderTop: `1px solid ${C.border}` }}
                    >
                      <td
                        style={{
                          padding: "8px 10px",
                          fontSize: 13,
                          fontWeight: 600,
                          color: C.text,
                        }}
                      >
                        {c.name}
                      </td>
                      <td style={{ padding: "8px 10px" }}>
                        {c.enabled !== false ? (
                          <Badge color={C.green} bg={C.greenBg}>
                            Active
                          </Badge>
                        ) : (
                          <Badge color={C.muted} bg="#f2ece9">
                            Inactive
                          </Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {sub !== "fbp" && (
        <div className="flex flex-col items-center text-center py-10 px-4">
          <p
            style={{
              fontSize: 17,
              fontWeight: 700,
              color: C.text,
              marginBottom: 8,
            }}
          >
            {CLAIMS_SUBTABS.find((s) => s.key === sub)?.label}
          </p>
          <p style={{ fontSize: 13, color: C.muted, maxWidth: 480 }}>
            This section isn't set up yet for this organisation.
          </p>
        </div>
      )}
    </Card>
  );
}

function StructuresTab({ notify, directory }) {
  const [modelFilter, setModelFilter] = useState("");
  const { data, isLoading } = useListSalaryStructures(
    modelFilter ? { employeeModel: modelFilter } : undefined,
  );
  const { data: allStructuresData, isLoading: allStructuresLoading } =
    useListSalaryStructures();
  const { mutate: setCTC, isPending: saving } = useSetEmployeeCTC();
  const { mutate: bulkSetCTC, isPending: bulkSaving } = useBulkSetEmployeeCTC();
  const { mutate: reapply } = useReapplyPolicy();
  const { mutate: changeBasis, isPending: changingBasis } =
    useUpdateAttendanceBasis();

  const [form, setForm] = useState({
    employeeModel: "User",
    employee: "",
    ctc: "",
    effectiveFrom: "",
    attendanceBasis: "attendance",
  });
  const [bulkPreview, setBulkPreview] = useState([]);
  const [bulkIssues, setBulkIssues] = useState([]);
  const [bulkFileName, setBulkFileName] = useState("");
  const { data: formModelData } = useListSalaryStructures({
    employeeModel: form.employeeModel,
  });

  const people = directory.byModel[form.employeeModel] || [];

  const handleBulkFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBulkFileName(file.name);
    setBulkPreview([]);
    setBulkIssues([]);
    try {
      let csvText = await readCSVFile(file);
      const separatorDirective = csvText.match(/^sep=(.)\r?\n/i);
      const delimiter = separatorDirective?.[1] || detectCSVDelimiter(csvText);
      if (separatorDirective)
        csvText = csvText.slice(separatorDirective[0].length);
      const rows = expandEmbeddedTabRows(parseCSVRows(csvText, delimiter));
      if (rows.length < 2) throw new Error("CSV has no employee rows");
      const headers = rows[0].map((header) =>
        header
          .replace(/\u0000/g, "")
          .toLowerCase()
          .replace(/[^a-z0-9]/g, ""),
      );
      const column = (name) => headers.indexOf(name);
      const typeColumn = column("employeetype");
      const idColumn = column("employeeid");
      const ctcColumn = column("newannualctc");
      const dateColumn = headers.findIndex(
        (header) =>
          header === "effectivefrom" || header.startsWith("effectivefrom"),
      );
      if ([typeColumn, idColumn, ctcColumn].some((index) => index < 0))
        throw new Error(
          "Required columns: Employee Type, Employee ID, New Annual CTC",
        );

      const preview = [];
      const issues = [];
      const seen = new Set();
      const allStructures = allStructuresData?.structures || [];
      for (const [index, cells] of rows.slice(1).entries()) {
        const newCtcValue = cells[ctcColumn] || "";
        if (!newCtcValue.trim()) continue;
        const line = index + 2;
        const typeValue = (cells[typeColumn] || "").trim();
        const employeeModel = Object.keys(MODEL_LABEL).find(
          (model) =>
            model.toLowerCase() === typeValue.toLowerCase() ||
            MODEL_LABEL[model].toLowerCase() === typeValue.toLowerCase(),
        );
        const employeeId = (cells[idColumn] || "").trim();
        const person =
          employeeModel &&
          (directory.byModel[employeeModel] || []).find(
            (candidate) =>
              String(candidate.empid).toLowerCase() ===
              employeeId.toLowerCase(),
          );
        const ctc = Number(newCtcValue.replace(/[,₹\s]/g, ""));
        const effectiveFromValue =
          dateColumn >= 0 ? (cells[dateColumn] || "").trim() : "";
        const effectiveFrom = normalizeCTCEffectiveDate(effectiveFromValue);
        const key = `${employeeModel}:${person?._id || employeeId.toLowerCase()}`;
        if (!employeeModel || !person)
          issues.push(`Row ${line}: employee type or ID was not found`);
        else if (!Number.isFinite(ctc) || ctc <= 0)
          issues.push(`Row ${line}: enter a valid annual CTC greater than 0`);
        else if (effectiveFromValue && !effectiveFrom)
          issues.push(`Row ${line}: invalid Effective From date`);
        else if (seen.has(key))
          issues.push(`Row ${line}: duplicate employee in CSV`);
        else {
          seen.add(key);
          const current = allStructures.find(
            (structure) =>
              String(structure.employee) === String(person._id) &&
              structure.employeeModel === employeeModel,
          );
          preview.push({
            employee: person._id,
            employeeModel,
            employeeId: person.empid,
            name: person.name,
            currentCtc: current?.ctc || 0,
            ctc,
            effectiveFrom,
          });
        }
      }
      if (!preview.length && !issues.length)
        issues.push("Fill New Annual CTC for at least one employee");
      setBulkPreview(preview);
      setBulkIssues(issues);
    } catch (error) {
      setBulkIssues([error.message || "Could not read the CSV file"]);
    }
  };

  const applyBulkCTC = () => {
    if (!bulkPreview.length || bulkIssues.length) return;
    bulkSetCTC(
      {
        rows: bulkPreview.map(
          ({ employee, employeeModel, ctc, effectiveFrom }) => ({
            employee,
            employeeModel,
            ctc,
            effectiveFrom: effectiveFrom || undefined,
          }),
        ),
      },
      {
        onSuccess: (res) => {
          notify(res?.message || "Bulk salary structures saved", "success");
          setBulkPreview([]);
          setBulkIssues([]);
          setBulkFileName("");
        },
        onError: (err) => notify(getErrorMessage(err), "error"),
      },
    );
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!form.employee || !form.ctc)
      return notify("Select an employee and enter a CTC", "error");
    setCTC(
      {
        employee: form.employee,
        employeeModel: form.employeeModel,
        ctc: Number(form.ctc),
        effectiveFrom: form.effectiveFrom || undefined,
        attendanceBasis: form.attendanceBasis,
      },
      {
        onSuccess: (res) => {
          notify(res?.message || "Salary structure saved", "success");
          setForm({
            employeeModel: form.employeeModel,
            employee: "",
            ctc: "",
            effectiveFrom: "",
            attendanceBasis: "attendance",
          });
        },
        onError: (err) => notify(getErrorMessage(err), "error"),
      },
    );
  };

  const handleBasisChange = (employeeId, attendanceBasis) => {
    changeBasis(
      { employee: employeeId, attendanceBasis },
      {
        onSuccess: (res) =>
          notify(res?.message || "Attendance basis updated", "success"),
        onError: (err) => notify(getErrorMessage(err), "error"),
      },
    );
  };

  const handleReapply = (employeeId) => {
    reapply(employeeId, {
      onSuccess: () =>
        notify("Policy re-applied to employee's structure", "success"),
      onError: (err) => notify(getErrorMessage(err), "error"),
    });
  };

  // A to Z by employee name. Anyone not found in the directory goes to the bottom.
  const structures = [...(data?.structures || [])].sort((a, b) => {
    const nameA = directory.byId.get(String(a.employee))?.name;
    const nameB = directory.byId.get(String(b.employee))?.name;
    if (!nameA || !nameB) return Number(!nameA) - Number(!nameB);
    return nameA.localeCompare(nameB, "en", { sensitivity: "base" });
  });

  return (
    <>
      <Card
        title="Set / Revise CTC"
        subtitle="Setting CTC auto-computes the monthly breakup from the current policy. Setting it again revises CTC and keeps history."
      >
        <form
          onSubmit={handleSubmit}
          className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 items-end"
        >
          <Field label="Employee Type">
            <Select
              value={form.employeeModel}
              onChange={(e) =>
                setForm((p) => ({
                  ...p,
                  employeeModel: e.target.value,
                  employee: "",
                  attendanceBasis: "attendance",
                }))
              }
            >
              {directory.visibleModels.map((m) => (
                <option key={m} value={m}>
                  {MODEL_LABEL[m]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Employee">
            <Select
              value={form.employee}
              onChange={(e) => {
                const id = e.target.value;
                const existing = (formModelData?.structures || []).find(
                  (s) => String(s.employee) === String(id),
                );
                setForm((p) => ({
                  ...p,
                  employee: id,
                  attendanceBasis: existing?.attendanceBasis || "attendance",
                }));
              }}
              disabled={directory.loading}
            >
              <option value="">
                {directory.loading ? "Loading…" : "Select employee"}
              </option>
              {people.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.name} ({p.empid})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Fixed Annual CTC (₹)">
            <TextInput
              type="number"
              min={1}
              value={form.ctc}
              onChange={(e) => setForm((p) => ({ ...p, ctc: e.target.value }))}
              placeholder="e.g. 600000"
            />
          </Field>
          <Field label="Effective From" hint="Defaults to today">
            <TextInput
              type="date"
              value={form.effectiveFrom}
              onChange={(e) =>
                setForm((p) => ({ ...p, effectiveFrom: e.target.value }))
              }
            />
          </Field>
          <Field
            label="Payroll Attendance Basis"
            hint={
              form.attendanceBasis === "timesheet"
                ? "Approved timesheet hours: 85%+ = full day, 50–85% = half day, below 50% or no timesheet = absent (LOP). Approved overtime is paid too."
                : "Paid days come from attendance (default)"
            }
          >
            <Select
              value={form.attendanceBasis}
              onChange={(e) =>
                setForm((p) => ({ ...p, attendanceBasis: e.target.value }))
              }
              disabled={form.employeeModel === "SuperAdmin"}
            >
              <option value="attendance">Attendance (default)</option>
              <option
                value="timesheet"
                disabled={form.employeeModel === "SuperAdmin"}
              >
                Timesheet
              </option>
            </Select>
          </Field>
          <PrimaryButton type="submit" loading={saving} className="mb-6">
            Save Salary Structure
          </PrimaryButton>
        </form>
      </Card>

      <Card
        title="Bulk Set / Revise CTC"
        subtitle="Download the employee template, fill New Annual CTC, then upload the CSV to review all changes before applying them."
      >
        <div className="flex flex-wrap items-center gap-3">
          <GhostButton
            onClick={() =>
              downloadCTCTemplate(
                directory,
                allStructuresData?.structures || [],
              )
            }
            disabled={directory.loading || allStructuresLoading}
          >
            <FaFileExcel size={12} /> Download CSV Template
          </GhostButton>
          <label
            className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold cursor-pointer"
            style={{
              background: C.brandLight,
              color: C.brand,
              opacity: allStructuresLoading ? 0.6 : 1,
            }}
          >
            <FaFileExcel size={12} /> Upload Completed CSV
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleBulkFile}
              disabled={allStructuresLoading || bulkSaving}
              className="hidden"
            />
          </label>
          {bulkFileName && (
            <span style={{ fontSize: 12, color: C.muted }}>{bulkFileName}</span>
          )}
        </div>
        <p style={{ marginTop: 10, fontSize: 12, color: C.muted }}>
          Revised CTC becomes active immediately. Existing payroll records stay
          unchanged unless regenerated; a regenerated record uses the active
          CTC. Effective From is recorded on the salary structure.
        </p>
        <p style={{ marginTop: 4, fontSize: 12, color: C.muted }}>
          Date format: YYYY-MM-DD (example: 2026-10-09). Excel dates like
          09-Oct-26 are also accepted.
        </p>
        {bulkIssues.length > 0 && (
          <div
            role="alert"
            style={{
              marginTop: 12,
              padding: 12,
              borderRadius: 8,
              background: C.redBg,
              color: C.red,
              fontSize: 12,
            }}
          >
            <strong>Fix these CSV rows before applying:</strong>
            <ul className="mt-1 list-disc pl-5">
              {bulkIssues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </div>
        )}
        {bulkPreview.length > 0 && (
          <>
            <div
              style={{
                marginTop: 14,
                fontSize: 13,
                color: C.text,
                fontWeight: 700,
              }}
            >
              {bulkPreview.length} employee{bulkPreview.length === 1 ? "" : "s"}{" "}
              ready to update
            </div>
            <div className="mt-2 max-h-72 overflow-auto">
              <table
                className="w-full"
                style={{ borderCollapse: "collapse", minWidth: 620 }}
              >
                <thead>
                  <tr
                    style={{
                      textAlign: "left",
                      fontSize: 11,
                      color: C.muted,
                      textTransform: "uppercase",
                    }}
                  >
                    <th style={{ padding: "7px 9px" }}>Employee</th>
                    <th style={{ padding: "7px 9px" }}>Type</th>
                    <th style={{ padding: "7px 9px" }}>Current CTC</th>
                    <th style={{ padding: "7px 9px" }}>New CTC</th>
                    <th style={{ padding: "7px 9px" }}>Effective From</th>
                  </tr>
                </thead>
                <tbody>
                  {bulkPreview.map((row) => (
                    <tr
                      key={`${row.employeeModel}:${row.employee}`}
                      style={{ borderTop: `1px solid ${C.border}` }}
                    >
                      <td
                        style={{
                          padding: "7px 9px",
                          fontSize: 12.5,
                          color: C.text,
                        }}
                      >
                        {row.name} ({row.employeeId})
                      </td>
                      <td
                        style={{
                          padding: "7px 9px",
                          fontSize: 12,
                          color: C.muted,
                        }}
                      >
                        {MODEL_LABEL[row.employeeModel]}
                      </td>
                      <td style={{ padding: "7px 9px", fontSize: 12.5 }}>
                        {row.currentCtc ? fmtINR(row.currentCtc) : "Not set"}
                      </td>
                      <td
                        style={{
                          padding: "7px 9px",
                          fontSize: 12.5,
                          fontWeight: 700,
                        }}
                      >
                        {fmtINR(row.ctc)}
                      </td>
                      <td
                        style={{
                          padding: "7px 9px",
                          fontSize: 12,
                          color: C.muted,
                        }}
                      >
                        {row.effectiveFrom || "Today"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PrimaryButton
              type="button"
              loading={bulkSaving}
              disabled={bulkIssues.length > 0}
              onClick={applyBulkCTC}
              className="mt-4"
            >
              Apply {bulkPreview.length} CTC Update
              {bulkPreview.length === 1 ? "" : "s"}
            </PrimaryButton>
          </>
        )}
      </Card>

      <Card
        title="Salary Structures"
        right={
          <Select
            value={modelFilter}
            onChange={(e) => setModelFilter(e.target.value)}
            style={{ maxWidth: 160 }}
          >
            <option value="">All Types</option>
            {directory.visibleModels.map((m) => (
              <option key={m} value={m}>
                {MODEL_LABEL[m]}
              </option>
            ))}
          </Select>
        }
      >
        {isLoading ? (
          <div
            className="flex items-center gap-2"
            style={{ color: C.muted, fontSize: 13 }}
          >
            <Spinner size={14} color={C.brand} /> Loading…
          </div>
        ) : structures.length === 0 ? (
          <p style={{ color: C.muted, fontSize: 13 }}>
            No salary structures found.
          </p>
        ) : (
          <div className="overflow-x-auto overscroll-x-contain -mx-1">
            <table
              className="w-full"
              style={{ borderCollapse: "collapse", minWidth: 880 }}
            >
              <thead>
                <tr
                  style={{
                    textAlign: "left",
                    fontSize: 11.5,
                    color: C.muted,
                    textTransform: "uppercase",
                    letterSpacing: 0.4,
                  }}
                >
                  <th style={{ padding: "6px 10px" }}>Employee</th>
                  <th style={{ padding: "6px 10px" }}>Department</th>
                  <th style={{ padding: "6px 10px" }}>Role</th>
                  <th style={{ padding: "6px 10px" }}>CTC (Annual)</th>
                  <th style={{ padding: "6px 10px" }}>Monthly Gross</th>
                  <th style={{ padding: "6px 10px" }}>Basic</th>
                  <th style={{ padding: "6px 10px" }}>HRA</th>
                  <th style={{ padding: "6px 10px" }}>Effective From</th>
                  <th style={{ padding: "6px 10px" }}>Attendance Basis</th>
                  <th style={{ padding: "6px 10px" }}></th>
                </tr>
              </thead>
              <tbody>
                {structures.map((s) => (
                  <tr
                    key={s._id}
                    style={{ borderTop: `1px solid ${C.border}` }}
                  >
                    <td
                      style={{
                        padding: "8px 10px",
                        fontSize: 13,
                        fontWeight: 600,
                        color: C.text,
                      }}
                    >
                      {resolveName(directory, s.employee, s.employeeModel)}
                      {(s.missingBankAccount || s.missingDateOfJoining) && (
                        <div
                          style={{
                            marginTop: 2,
                            display: "flex",
                            flexDirection: "column",
                            gap: 1,
                          }}
                        >
                          {s.missingBankAccount && (
                            <span
                              style={{
                                fontSize: 10.5,
                                fontWeight: 500,
                                color: "#B45309",
                              }}
                            >
                              ⚠ Bank account not mentioned
                            </span>
                          )}
                          {s.missingDateOfJoining && (
                            <span
                              style={{
                                fontSize: 10.5,
                                fontWeight: 500,
                                color: "#B45309",
                              }}
                            >
                              ⚠ Date of joining not added
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                    <td
                      style={{
                        padding: "8px 10px",
                        fontSize: 12.5,
                        color: C.muted,
                      }}
                    >
                      {departmentLabel(s.department)}
                    </td>
                    <td
                      style={{
                        padding: "8px 10px",
                        fontSize: 12.5,
                        color: C.muted,
                      }}
                    >
                      {s.designation || "—"}
                    </td>
                    <td style={{ padding: "8px 10px", fontSize: 13 }}>
                      {fmtINR(s.ctc)}
                    </td>
                    <td style={{ padding: "8px 10px", fontSize: 13 }}>
                      {fmtINR(s.breakup?.monthlyGross)}
                    </td>
                    <td style={{ padding: "8px 10px", fontSize: 13 }}>
                      {fmtINR(s.breakup?.basic)}
                    </td>
                    <td style={{ padding: "8px 10px", fontSize: 13 }}>
                      {fmtINR(s.breakup?.hra)}
                    </td>
                    <td
                      style={{
                        padding: "8px 10px",
                        fontSize: 12.5,
                        color: C.muted,
                      }}
                    >
                      {s.effectiveFrom
                        ? new Date(s.effectiveFrom).toLocaleDateString("en-IN")
                        : "—"}
                    </td>
                    <td
                      style={{
                        padding: "8px 10px",
                        fontSize: 12.5,
                        color: C.muted,
                      }}
                    >
                      <Select
                        value={s.attendanceBasis || "attendance"}
                        disabled={changingBasis}
                        onChange={(e) =>
                          handleBasisChange(s.employee, e.target.value)
                        }
                        style={{ minWidth: 130 }}
                      >
                        <option value="attendance">Attendance</option>
                        <option
                          value="timesheet"
                          disabled={s.employeeModel === "SuperAdmin"}
                        >
                          Timesheet
                        </option>
                      </Select>
                      {s.attendanceBasis === "timesheet" &&
                        s.timesheetBasisFrom?.month && (
                          <div style={{ marginTop: 2, fontSize: 10.5 }}>
                            from {MONTH_NAMES[s.timesheetBasisFrom.month - 1]}{" "}
                            {s.timesheetBasisFrom.year}
                          </div>
                        )}
                    </td>
                    <td style={{ padding: "8px 10px", whiteSpace: "nowrap" }}>
                      <GhostButton onClick={() => handleReapply(s.employee)}>
                        Re-apply Policy
                      </GhostButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

function GenerateTab({ notify, directory }) {
  const now = new Date();
  const { mutate: generate, isPending: generating } = useGeneratePayroll();
  const { mutate: bulkGenerate, isPending: bulkGenerating } =
    useBulkGeneratePayroll();
  const { data: scheduleData } = useGetPaySchedule();
  const scheduleWorkingDays = scheduleData?.paySchedule?.noOfWorkingDays || 30;

  const [single, setSingle] = useState({
    employeeModel: "User",
    employee: "",
    month: now.getMonth() + 1,
    year: now.getFullYear(),
    calendarDays: String(
      daysInMonthClient(now.getMonth() + 1, now.getFullYear()),
    ),
    workingDays: String(scheduleWorkingDays),
    paidDays: "",
    bonus: "",
    incentive: "",
    overtime: "",
    reimbursement: "",
    otherEarnings: "",
    loan: "",
    advance: "",
    otherDeductions: "",
    remarks: "",
    force: false,
  });
  const [bulk, setBulk] = useState({
    employeeModel: "User",
    month: now.getMonth() + 1,
    year: now.getFullYear(),
    force: false,
  });
  const [singleResult, setSingleResult] = useState(null);
  const [bulkResult, setBulkResult] = useState(null);

  const people = directory.byModel[single.employeeModel] || [];

  const numOrUndef = (v) =>
    v === "" || v === null || v === undefined ? undefined : Number(v);

  const handleMonthYear = (field, value) => {
    setSingle((p) => {
      const next = { ...p, [field]: value };
      const cd = daysInMonthClient(next.month, next.year);
      return {
        ...next,
        calendarDays: String(cd),
        workingDays: p.workingDays || String(scheduleWorkingDays),
      };
    });
  };

  const lopDaysPreview = (() => {
    const wd = Number(single.workingDays);
    const pd = Number(single.paidDays);
    if (!wd || single.paidDays === "" || Number.isNaN(pd)) return null;
    return Math.max(0, Math.round((wd - pd) * 100) / 100);
  })();

  const handleSingle = (e) => {
    e.preventDefault();
    if (!single.employee) return notify("Select an employee", "error");
    if (single.paidDays === "" || single.paidDays === null)
      return notify("Enter Paid Days for this month", "error");
    if (Number(single.paidDays) > Number(single.workingDays)) {
      return notify("Paid Days cannot be greater than Working Days", "error");
    }
    setSingleResult(null);
    generate(
      {
        employee: single.employee,
        employeeModel: single.employeeModel,
        month: Number(single.month),
        year: Number(single.year),
        paidDays: Number(single.paidDays),
        workingDays: numOrUndef(single.workingDays),
        calendarDays: numOrUndef(single.calendarDays),
        bonus: numOrUndef(single.bonus),
        incentive: numOrUndef(single.incentive),
        overtime: numOrUndef(single.overtime),
        reimbursement: numOrUndef(single.reimbursement),
        otherEarnings: numOrUndef(single.otherEarnings),
        loan: numOrUndef(single.loan),
        advance: numOrUndef(single.advance),
        otherDeductions: numOrUndef(single.otherDeductions),
        remarks: single.remarks || undefined,
        force: single.force || undefined,
      },
      {
        onSuccess: (res) => {
          notify(res?.message || "Payroll generated", "success");
          setSingleResult(res?.payroll || null);
        },
        onError: (err) => notify(getErrorMessage(err), "error"),
      },
    );
  };

  const handleBulk = (e) => {
    e.preventDefault();
    setBulkResult(null);
    bulkGenerate(
      {
        month: Number(bulk.month),
        year: Number(bulk.year),
        employeeModel: bulk.employeeModel,
        force: bulk.force || undefined,
      },
      {
        onSuccess: (res) => {
          notify(
            `Generated ${res.generated}, skipped ${res.skipped}`,
            "success",
          );
          setBulkResult(res);
        },
        onError: (err) => notify(getErrorMessage(err), "error"),
      },
    );
  };

  return (
    <>
      <Card
        title="Generate Payroll — Single Employee"
        subtitle="Requires a salary structure (set CTC first). Enter Paid Days by hand each month — no auto attendance pull, no email sent."
      >
        <form onSubmit={handleSingle}>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 items-end mb-5">
            <Field label="Employee Type">
              <Select
                value={single.employeeModel}
                onChange={(e) =>
                  setSingle((p) => ({
                    ...p,
                    employeeModel: e.target.value,
                    employee: "",
                  }))
                }
              >
                {directory.visibleModels.map((m) => (
                  <option key={m} value={m}>
                    {MODEL_LABEL[m]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Employee">
              <Select
                value={single.employee}
                onChange={(e) =>
                  setSingle((p) => ({ ...p, employee: e.target.value }))
                }
              >
                <option value="">Select employee</option>
                {people.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.name} ({p.empid})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Month">
              <Select
                value={single.month}
                onChange={(e) => handleMonthYear("month", e.target.value)}
              >
                {MONTH_NAMES.map((m, i) => (
                  <option key={m} value={i + 1}>
                    {m}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Year">
              <TextInput
                type="number"
                value={single.year}
                onChange={(e) => handleMonthYear("year", e.target.value)}
              />
            </Field>
          </div>

          <p
            style={{
              fontSize: 12.5,
              fontWeight: 700,
              color: C.text,
              textTransform: "uppercase",
              letterSpacing: 0.4,
              marginBottom: 10,
            }}
          >
            Attendance
          </p>
          <div
            className="grid grid-cols-2 sm:grid-cols-4 gap-4 items-end mb-5 pb-5"
            style={{ borderBottom: `1px dashed ${C.border}` }}
          >
            <Field label="Calendar Days" hint="Days in the month">
              <TextInput
                type="number"
                min={1}
                max={31}
                value={single.calendarDays}
                onChange={(e) =>
                  setSingle((p) => ({ ...p, calendarDays: e.target.value }))
                }
              />
            </Field>
            <Field label="Working Days" hint="From Pay Schedule">
              <TextInput
                type="number"
                min={1}
                max={31}
                value={single.workingDays}
                onChange={(e) =>
                  setSingle((p) => ({ ...p, workingDays: e.target.value }))
                }
              />
            </Field>
            <Field
              label="Paid Days"
              hint={`Present — manual entry (max ${single.workingDays || "—"})`}
            >
              <TextInput
                type="number"
                min={0}
                max={single.workingDays || undefined}
                step="0.5"
                value={single.paidDays}
                onChange={(e) =>
                  setSingle((p) => ({ ...p, paidDays: e.target.value }))
                }
                placeholder="e.g. 27"
                required
              />
            </Field>
            <Field label="LOP Days" hint="Auto-calculated">
              <div
                style={{
                  ...inputStyle,
                  background: "#f7f3f1",
                  color: C.muted,
                  display: "flex",
                  alignItems: "center",
                }}
              >
                {lopDaysPreview === null ? "—" : lopDaysPreview}
              </div>
            </Field>
          </div>

          <p
            style={{
              fontSize: 12.5,
              fontWeight: 700,
              color: C.text,
              textTransform: "uppercase",
              letterSpacing: 0.4,
              marginBottom: 10,
            }}
          >
            Earnings &amp; Deductions (this month only)
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 items-end">
            <Field label="Bonus (₹)">
              <TextInput
                type="number"
                min={0}
                value={single.bonus}
                onChange={(e) =>
                  setSingle((p) => ({ ...p, bonus: e.target.value }))
                }
              />
            </Field>
            <Field label="Incentive (₹)">
              <TextInput
                type="number"
                min={0}
                value={single.incentive}
                onChange={(e) =>
                  setSingle((p) => ({ ...p, incentive: e.target.value }))
                }
              />
            </Field>
            <Field
              label="Overtime (₹)"
              hint="Leave blank to use approved timesheet overtime (if sync is on)"
            >
              <TextInput
                type="number"
                min={0}
                value={single.overtime}
                onChange={(e) =>
                  setSingle((p) => ({ ...p, overtime: e.target.value }))
                }
              />
            </Field>
            <Field label="Reimbursement (₹)">
              <TextInput
                type="number"
                min={0}
                value={single.reimbursement}
                onChange={(e) =>
                  setSingle((p) => ({ ...p, reimbursement: e.target.value }))
                }
              />
            </Field>
            <Field label="Other Earnings (₹)">
              <TextInput
                type="number"
                min={0}
                value={single.otherEarnings}
                onChange={(e) =>
                  setSingle((p) => ({ ...p, otherEarnings: e.target.value }))
                }
              />
            </Field>
            <Field label="Loan EMI (₹)">
              <TextInput
                type="number"
                min={0}
                value={single.loan}
                onChange={(e) =>
                  setSingle((p) => ({ ...p, loan: e.target.value }))
                }
              />
            </Field>
            <Field label="Advance Deduction (₹)">
              <TextInput
                type="number"
                min={0}
                value={single.advance}
                onChange={(e) =>
                  setSingle((p) => ({ ...p, advance: e.target.value }))
                }
              />
            </Field>
            <Field label="Other Deduction (₹)">
              <TextInput
                type="number"
                min={0}
                value={single.otherDeductions}
                onChange={(e) =>
                  setSingle((p) => ({ ...p, otherDeductions: e.target.value }))
                }
              />
            </Field>
            <Field label="Remarks">
              <TextInput
                value={single.remarks}
                onChange={(e) =>
                  setSingle((p) => ({ ...p, remarks: e.target.value }))
                }
              />
            </Field>
          </div>

          <div className="flex items-center gap-2 flex-wrap mt-4">
            <input
              id="single-force"
              type="checkbox"
              checked={single.force}
              onChange={(e) =>
                setSingle((p) => ({ ...p, force: e.target.checked }))
              }
            />
            <label
              htmlFor="single-force"
              style={{ fontSize: 12.5, color: C.muted }}
            >
              Force overwrite if approved/paid
            </label>
          </div>

          <PrimaryButton type="submit" loading={generating} className="mt-4">
            Generate Payroll
          </PrimaryButton>
        </form>

        {singleResult && (
          <div
            className="mt-4 pt-4"
            style={{ borderTop: `1px dashed ${C.border}` }}
          >
            <div className="flex flex-wrap gap-x-8 gap-y-2">
              <span style={{ fontSize: 13 }}>
                <strong>Gross Earnings:</strong>{" "}
                {fmtINR(singleResult.earnings?.gross)}
              </span>
              <span style={{ fontSize: 13 }}>
                <strong>Total Earnings:</strong>{" "}
                {fmtINR(singleResult.earnings?.totalEarnings)}
              </span>
              <span style={{ fontSize: 13 }}>
                <strong>Total Deductions:</strong>{" "}
                {fmtINR(singleResult.deductions?.totalDeductions)}
              </span>
              <span
                style={{ fontSize: 13.5, fontWeight: 700, color: C.brandDark }}
              >
                <strong>Net Pay:</strong> {fmtINR(singleResult.netSalary)}
              </span>
              {statusBadge(singleResult.status)}
            </div>
          </div>
        )}
      </Card>

      <Card
        title="Bulk Generate — Whole Organisation"
        subtitle="Generates payroll for every active employee (of the chosen type) who already has a salary structure, using their attendance summary for the month"
      >
        <form
          onSubmit={handleBulk}
          className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 items-end"
        >
          <Field label="Employee Type">
            <Select
              value={bulk.employeeModel}
              onChange={(e) =>
                setBulk((p) => ({ ...p, employeeModel: e.target.value }))
              }
            >
              {directory.visibleModels.map((m) => (
                <option key={m} value={m}>
                  {MODEL_LABEL[m]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Month">
            <Select
              value={bulk.month}
              onChange={(e) =>
                setBulk((p) => ({ ...p, month: e.target.value }))
              }
            >
              {MONTH_NAMES.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Year">
            <TextInput
              type="number"
              value={bulk.year}
              onChange={(e) => setBulk((p) => ({ ...p, year: e.target.value }))}
            />
          </Field>
          <div className="flex items-center gap-2 flex-wrap">
            <input
              id="bulk-force"
              type="checkbox"
              checked={bulk.force}
              onChange={(e) =>
                setBulk((p) => ({ ...p, force: e.target.checked }))
              }
            />
            <label
              htmlFor="bulk-force"
              style={{ fontSize: 12.5, color: C.muted }}
            >
              Force overwrite
            </label>
          </div>
          <PrimaryButton type="submit" loading={bulkGenerating}>
            Bulk Generate
          </PrimaryButton>
        </form>

        {bulkResult && (
          <div
            className="mt-4 pt-4"
            style={{ borderTop: `1px dashed ${C.border}` }}
          >
            <p style={{ fontSize: 13, marginBottom: 8 }}>
              <strong>{bulkResult.generated}</strong> generated,{" "}
              <strong>{bulkResult.skipped}</strong> skipped
            </p>
            {bulkResult.skippedDetails?.length > 0 && (
              <ul style={{ fontSize: 12.5, color: C.muted, paddingLeft: 18 }}>
                {bulkResult.skippedDetails.map((s, i) => (
                  <li key={i} className="break-words">
                    {resolveName(directory, s.employee, bulk.employeeModel)} —{" "}
                    {s.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Card>
    </>
  );
}

function PayslipRow({ label, value, bold }) {
  return (
    <>
      <span
        style={{
          fontSize: bold ? 13 : 12.5,
          color: bold ? C.text : C.muted,
          fontWeight: bold ? 700 : 400,
        }}
        className="break-words"
      >
        {label}
      </span>
      <span
        style={{
          fontSize: bold ? 13 : 13,
          fontWeight: bold ? 700 : 400,
          textAlign: "right",
        }}
      >
        {value}
      </span>
    </>
  );
}

function PayslipSection({ title, children }) {
  return (
    <div className="mb-4 pt-3" style={{ borderTop: `1px dashed ${C.border}` }}>
      <p
        style={{
          fontSize: 11,
          fontWeight: 700,
          color: C.muted,
          textTransform: "uppercase",
          letterSpacing: 0.5,
          marginBottom: 8,
        }}
      >
        {title}
      </p>
      <div className="grid grid-cols-2 gap-x-3 sm:gap-x-4 gap-y-1.5">
        {children}
      </div>
    </div>
  );
}

function humanizeKey(key) {
  const spaced = String(key).replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

const EARNINGS_LABELS = { other: "Other Earnings" };
const DEDUCTIONS_LABELS = {
  pf: "Employee PF",
  esi: "ESI",
  professionalTax: "Professional Tax",
  tds: "TDS",
  lwf: "LWF",
  loan: "Loan EMI",
  advance: "Advance",
  other: "Other Deduction",
};
const EMPLOYER_LABELS = {
  pf: "Employer PF",
  pfAdmin: "Employer PF Admin Charges",
  esi: "Employer ESI",
  lwf: "Employer LWF",
  statutoryBonus: "Statutory Bonus",
};

const EARNINGS_EXCLUDE = [
  "gross",
  "benefits",
  "reimbursementComponents",
  "totalEarnings",
];
const DEDUCTIONS_EXCLUDE = ["lossOfPay", "components", "totalDeductions"];

function dynamicRows(obj, excludeKeys, labelOverrides) {
  return Object.entries(obj || {})
    .filter(
      ([key, value]) =>
        !excludeKeys.includes(key) && typeof value === "number" && value !== 0,
    )
    .map(([key, value]) => ({
      label: labelOverrides[key] || humanizeKey(key),
      amount: value,
    }));
}

function getPayslipLineItems(payroll) {
  const breakup = payroll.breakup || {};

  const earnings = [
    { label: "Basic", amount: breakup.basic || 0 },
    { label: "HRA", amount: breakup.hra || 0 },
    ...(breakup.allowances || []).map((a) => ({
      label: a.name,
      amount: a.amount,
    })),
    ...dynamicRows(payroll.earnings, EARNINGS_EXCLUDE, EARNINGS_LABELS),
    ...(breakup.benefitComponents || []).map((c) => ({
      label: c.name,
      amount: c.amount,
    })),
    ...(breakup.reimbursementComponents || []).map((c) => ({
      label: c.name,
      amount: c.amount,
    })),
  ];

  const deductions = [
    ...dynamicRows(payroll.deductions, DEDUCTIONS_EXCLUDE, DEDUCTIONS_LABELS),
    ...(breakup.deductionComponents || []).map((c) => ({
      label: c.name,
      amount: c.amount,
    })),
  ];

  const employerContribution = dynamicRows(
    payroll.employerContribution,
    [],
    EMPLOYER_LABELS,
  );

  return { earnings, deductions, employerContribution };
}

/* =============================================================================
   PAYSLIP TEMPLATE (new design) — company header in beetroot #730042
   ============================================================================= */

const BEETROOT = "#730042";

/* ---------- helpers ---------- */

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
];

function twoDigitWords(n) {
  return n < 20
    ? ONES[n]
    : TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : "");
}
function threeDigitWords(n) {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? ONES[h] + " Hundred" : "", r ? twoDigitWords(r) : ""]
    .filter(Boolean)
    .join(" ");
}

// Indian numbering (Thousand / Lakh / Crore)
function amountInWords(value) {
  const rounded = Math.round(Number(value) || 0) || 0;
  if (rounded === 0) return "Zero Rupees Only";
  let num = Math.abs(rounded);
  const parts = [];
  const crore = Math.floor(num / 10000000);
  num %= 10000000;
  const lakh = Math.floor(num / 100000);
  num %= 100000;
  const thousand = Math.floor(num / 1000);
  num %= 1000;
  if (crore) parts.push(threeDigitWords(crore) + " Crore");
  if (lakh) parts.push(twoDigitWords(lakh) + " Lakh");
  if (thousand) parts.push(twoDigitWords(thousand) + " Thousand");
  if (num) parts.push(threeDigitWords(num));
  return (rounded < 0 ? "Minus " : "") + parts.join(" ") + " Rupees Only";
}

// Company lines shown under the company name. Only the fields that exist on
// payroll.organisationSnapshot are printed, so nothing breaks if the backend
// only sends `name` today. Add more fields to the snapshot to show them here.
function getOrgDetailLines(org) {
  const o = org || {};
  const lines = [];
  if (o.address) lines.push(String(o.address));
  const ids = [
    o.cin && `CIN: ${o.cin}`,
    o.gstin && `GSTIN: ${o.gstin}`,
    o.pan && `PAN: ${o.pan}`,
  ].filter(Boolean);
  if (ids.length) lines.push(ids.join("  |  "));
  return lines;
}

function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character],
  );
}

/* ---------- HTML -> PDF (direct file download, no print dialog) ----------
   Needs:  npm i jspdf html2canvas
   The slip HTML is rendered in a hidden iframe (so its own <style> applies),
   captured with html2canvas, then placed on A4 page(s) with jsPDF.         */

const safeFileName = (s) =>
  String(s ?? "")
    .replace(/[\\/:*?"<>|]/g, "-")
    .trim();

async function htmlToPdfDownload(html, filename) {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText =
    "position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;visibility:hidden;";
  document.body.appendChild(iframe);

  try {
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
      import("html2canvas"),
      import("jspdf"),
    ]);

    const doc = iframe.contentDocument;
    doc.open();
    doc.write(html);
    doc.close();

    // let layout / fonts settle
    await new Promise((r) => setTimeout(r, 350));
    if (doc.fonts?.ready) await doc.fonts.ready;
    await Promise.all(
      Array.from(doc.images).map((image) => {
        if (image.complete) return Promise.resolve();
        return new Promise((resolve) => {
          image.onload = resolve;
          image.onerror = resolve;
          setTimeout(resolve, 3000);
        });
      }),
    );
    iframe.style.height = `${doc.body.scrollHeight}px`;

    const canvas = await html2canvas(doc.body, {
      scale: 2,
      backgroundColor: "#ffffff",
      useCORS: true,
    });

    const pdf = new jsPDF({
      unit: "mm",
      format: "a4",
      orientation: "portrait",
    });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const imgH = (canvas.height * pageW) / canvas.width;
    const img = canvas.toDataURL("image/jpeg", 0.98);

    let heightLeft = imgH;
    let position = 0;
    pdf.addImage(img, "JPEG", 0, position, pageW, imgH);
    heightLeft -= pageH;
    while (heightLeft > 0) {
      position = heightLeft - imgH;
      pdf.addPage();
      pdf.addImage(img, "JPEG", 0, position, pageW, imgH);
      heightLeft -= pageH;
    }
    pdf.save(filename);
  } catch (err) {
    console.error("PDF generation failed", err);
    alert("PDF download failed. Please try again.");
  } finally {
    if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
  }
}

/* ---------- downloadable payslip (PDF) ---------- */

async function downloadPayslip({
  payroll,
  name,
  employeeId,
  department,
  designation,
  bankName,
  accountNumber,
  orgName,
}) {
  const att = payroll.attendance || {};
  const { earnings, deductions, employerContribution } =
    getPayslipLineItems(payroll);
  const hasDeductions = deductions.length > 0;
  const period = `${MONTH_NAMES[payroll.month - 1]} ${payroll.year}`;
  const orgDetails = getOrgDetailLines(payroll.organisationSnapshot);
  const orgLogoUrl = payroll.organisationSnapshot?.logoUrl || "";
  const orgEmail = payroll.organisationSnapshot?.email || "";
  const orgPhone = payroll.organisationSnapshot?.phone || "";
  const statusText = payroll.status
    ? payroll.status
        .split("_")
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" ")
    : "";

  // html2canvas small pills/chips ke andar text neeche shift kar deta hai (line-height/vertical-align
  // se fix nahi hota). Isliye status badge aur contact chips inline SVG hain: text ki position
  // coordinates se fixed hoti hai, aur browser SVG ko khud rasterise karta hai.
  const measureCtx = document.createElement("canvas").getContext("2d");
  const textWidth = (text, weight) => {
    const value = String(text ?? "");
    if (!measureCtx) return value.length * 5.6;
    measureCtx.font = `${weight} 9.5px Arial, Helvetica, sans-serif`;
    return measureCtx.measureText(value).width;
  };
  const SVG_FONT = 'font-family="Arial, Helvetica, sans-serif" font-size="9.5"';
  const statusColors = {
    paid: ["#e8f5e9", "#16764b"],
    approved: ["#faeeda", "#8a5a00"],
    generated: ["#e6f1fb", "#27689d"],
    on_hold: ["#fcebeb", "#a42d2d"],
  }[payroll.status] || ["#e6f1fb", "#27689d"];
  const statusPill = statusText
    ? (() => {
        const width = Math.ceil(textWidth(statusText, 700)) + 22;
        return `<svg class="slip-pill" width="${width}" height="22" viewBox="0 0 ${width} 22" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${width}" height="22" rx="11" fill="${statusColors[0]}"/><text x="${width / 2}" y="14.4" text-anchor="middle" ${SVG_FONT} font-weight="700" fill="${statusColors[1]}">${escapeHtml(statusText)}</text></svg>`;
      })()
    : "";
  const contactChip = (label, value) => {
    const labelWidth = Math.ceil(textWidth(label, 700));
    const valueWidth = Math.ceil(textWidth(value, 400));
    const width = 12 + labelWidth + 8 + valueWidth + 12;
    return `<svg class="org-chip" width="${width}" height="26" viewBox="0 0 ${width} 26" xmlns="http://www.w3.org/2000/svg"><rect x="0.5" y="0.5" width="${width - 1}" height="25" rx="12.5" fill="#ffffff" fill-opacity="0.15" stroke="#ffffff" stroke-opacity="0.6"/><text x="12" y="16.4" ${SVG_FONT} font-weight="700" fill="#ffd9ec">${escapeHtml(label)}</text><text x="${12 + labelWidth + 8}" y="16.4" ${SVG_FONT} fill="#ffffff">${escapeHtml(value)}</text></svg>`;
  };

  const rowsHtml = (items) =>
    items.length
      ? items
          .map(
            (r) =>
              `<tr><td>${r.label}</td><td class="amt">${fmtINR(r.amount)}</td></tr>`,
          )
          .join("")
      : `<tr><td class="empty" colspan="2">—</td></tr>`;

  const detail = (label, value) =>
    `<div class="d"><span class="lbl">${label}</span><span class="val">${value}</span></div>`;

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${orgName ? escapeHtml(orgName) + " - " : ""}Payslip - ${escapeHtml(name)} - ${escapeHtml(period)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #2a1a16; margin: 0; padding: 20px; background: #fff; }
  .sheet { max-width: 780px; margin: 0 auto; border: 1px solid #e3d6dd; border-top: 6px solid ${BEETROOT}; border-radius: 14px; padding: 24px; }

  .head { display: flex; align-items: center; justify-content: space-between; gap: 14px; min-height: 145px; padding: 18px 20px; border-radius: 12px; color: #fff; background: linear-gradient(125deg, #CD166E 0%, ${BEETROOT} 100%); }
  .head-main { flex: 1 1 auto; min-width: 0; }
  .org-brand { display: flex; align-items: center; gap: 12px; width: 100%; min-width: 0; }
  .org-logo-frame { width: 82px; height: 78px; flex: 0 0 82px; display: flex; align-items: center; justify-content: center; padding: 8px; border-radius: 12px; background: #fff; }
  .org-logo { max-width: 100%; max-height: 100%; object-fit: contain; }
  .org-copy { min-width: 0; padding-left: 12px; border-left: 2px solid #ffffff88; }
  .org-copy.no-logo { padding-left: 0; border-left: 0; }
  .org { font-size: 21px; font-weight: 800; color: #fff; margin: 0; line-height: 1.2; }
  .org-line { font-size: 11.5px; color: #f6dcea; margin: 5px 0 0; line-height: 1.5; }
  .org-contact { display: block; margin-top: 9px; font-size: 0; line-height: 0; }
  .org-chip { display: inline-block; vertical-align: top; max-width: 100%; height: auto; margin: 0 8px 6px 0; }
  .payslip-meta { flex: 0 0 190px; width: 190px; text-align: right; }
  .slip-title-row { width: auto; margin-left: auto; border-collapse: collapse; }
  .slip-title-row td { padding: 0; border: 0; height: 26px; vertical-align: middle; white-space: nowrap; }
  .slip-title-row .slip-title { padding-right: 10px; text-align: right; color: #fff; font-size: 20px; font-weight: 800; letter-spacing: 1.7px; line-height: 26px; }
  .slip-title-row .slip-status { text-align: right; }
  .slip-pill { display: block; margin-left: auto; }
  .period-card { display: flex; align-items: center; justify-content: center; gap: 9px; margin-top: 9px; padding: 8px 9px; border: 1px solid #ffffff66; border-radius: 10px; background: #ffffff1c; text-align: left; }
  .period-icon { width: 22px; height: 22px; flex: 0 0 22px; }
  .period-copy { color: #f6dcea; font-size: 10.5px; line-height: 1.25; }
  .period-copy strong { display: block; color: #fff; font-size: 12.5px; margin-top: 2px; }

  .box { border: 1px solid #e3d6dd; border-radius: 10px; margin-top: 16px; overflow: hidden; }
  .box.attendance-box, .box.contribution-box { margin-top: 14px; }
  .box-title { background: #f7eef2; color: ${BEETROOT}; font-size: 11px; font-weight: 800; letter-spacing: 0.8px; text-transform: uppercase; padding: 7px 14px; border-bottom: 1px solid #e3d6dd; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; }
  .d { display: flex; gap: 8px; padding: 7px 14px; font-size: 12.5px; border-bottom: 1px solid #f3eaee; }
  .d .lbl { color: #8a7a74; min-width: 112px; }
  .d .val { font-weight: 700; color: #2a1a16; word-break: break-word; }
  .att { display: grid; grid-template-columns: repeat(4, 1fr); }
  .att div { padding: 10px 14px; border-right: 1px solid #f3eaee; }
  .att div:last-child { border-right: none; }
  .att .lbl { font-size: 10.5px; color: #8a7a74; text-transform: uppercase; letter-spacing: 0.4px; }
  .att .val { font-size: 15px; font-weight: 800; margin-top: 2px; }

  .cols { display: flex; gap: 16px; margin-top: 14px; align-items: stretch; }
  .col { flex: 1; border: 1px solid #e3d6dd; border-radius: 10px; overflow: hidden; display: flex; flex-direction: column; }
  table { width: 100%; border-collapse: collapse; }
  th { background: ${BEETROOT}; color: #fff; text-align: left; font-size: 11px; letter-spacing: 0.7px; text-transform: uppercase; padding: 8px 12px; }
  th.amt, td.amt { text-align: right; }
  td { font-size: 12.5px; padding: 7px 12px; border-bottom: 1px solid #f3eaee; }
  td.empty { color: #b0948a; text-align: center; }
  .grow { flex: 1; }
  .total td { background: #f7eef2; font-weight: 800; color: ${BEETROOT}; border-top: 2px solid ${BEETROOT}; border-bottom: none; }

  .net { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-top: 14px; padding: 14px 18px; background: #f7eef2; border: 1px solid ${BEETROOT}; border-radius: 10px; }
  .net .lbl { font-size: 12px; font-weight: 800; letter-spacing: 1px; color: ${BEETROOT}; }
  .net .words { font-size: 11.5px; color: #6b5a54; margin-top: 4px; }
  .net .val { font-size: 24px; font-weight: 800; color: ${BEETROOT}; white-space: nowrap; }

  .note { font-size: 11.5px; color: #6b5a54; margin-top: 12px; }
  .foot { margin-top: 18px; padding-top: 10px; border-top: 1px dashed #d9c9d1; text-align: center; font-size: 10.5px; color: #8a7a74; }
</style>
</head>
<body>
  <div class="sheet">
    <div class="head">
      <div class="head-main">
        <div class="org-brand">
          ${orgLogoUrl ? `<div class="org-logo-frame"><img class="org-logo" src="${escapeHtml(orgLogoUrl)}" alt="Company logo"/></div>` : ""}
          <div class="org-copy ${orgLogoUrl ? "" : "no-logo"}"><p class="org">${escapeHtml(orgName || "Company")}</p>
            ${orgDetails.map((l) => `<p class="org-line">${escapeHtml(l)}</p>`).join("")}
            ${orgEmail || orgPhone ? `<div class="org-contact">${orgEmail ? contactChip("Email", orgEmail) : ""}${orgPhone ? contactChip("Phone", orgPhone) : ""}</div>` : ""}
          </div>
        </div>
      </div>
      <div class="payslip-meta">
        <table class="slip-title-row"><tbody><tr><td class="slip-title">PAYSLIP</td><td class="slip-status">${statusPill}</td></tr></tbody></table>
        <div class="period-card">
          <svg class="period-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>
          <div class="period-copy">For the month of<strong>${escapeHtml(period)}</strong></div>
        </div>
      </div>
    </div>

    <div class="box">
      <div class="box-title">Employee Details</div>
      <div class="grid">
        ${detail("Employee Name", name)}
        ${detail("Employee ID", employeeId)}
        ${detail("Department", departmentLabel(department))}
        ${detail("Designation", designation)}
        ${detail("Bank Name", bankName || "—")}
        ${detail("Account Number", accountNumber || "—")}
      </div>
    </div>

    <div class="box attendance-box">
      <div class="box-title">Attendance Summary</div>
      <div class="att">
        <div><div class="lbl">Calendar Days</div><div class="val">${att.calendarDays ?? att.daysInMonth ?? "—"}</div></div>
        <div><div class="lbl">Working Days</div><div class="val">${att.workingDays ?? "—"}</div></div>
        <div><div class="lbl">Paid Days</div><div class="val">${att.paidDays ?? "—"}</div></div>
        <div><div class="lbl">LOP Days</div><div class="val">${att.lopDays ?? "—"}</div></div>
      </div>
    </div>

    <div class="cols">
      <div class="col">
        <table class="grow">
          <thead><tr><th>Earnings</th><th class="amt">Amount</th></tr></thead>
          <tbody>${rowsHtml(earnings)}</tbody>
        </table>
        <table>
          <tbody><tr class="total"><td>GROSS EARNINGS</td><td class="amt">${fmtINR(payroll.earnings?.totalEarnings)}</td></tr></tbody>
        </table>
      </div>
      ${
        hasDeductions
          ? `
      <div class="col">
        <table class="grow">
          <thead><tr><th>Deductions</th><th class="amt">Amount</th></tr></thead>
          <tbody>${rowsHtml(deductions)}</tbody>
        </table>
        <table>
          <tbody><tr class="total"><td>TOTAL DEDUCTIONS</td><td class="amt">${fmtINR(payroll.deductions?.totalDeductions)}</td></tr></tbody>
        </table>
      </div>`
          : ""
      }
    </div>

    <div class="net">
      <div>
        <div class="lbl">NET PAY</div>
        <div class="words">${amountInWords(payroll.netSalary)}</div>
      </div>
      <div class="val">${fmtINR(payroll.netSalary)}</div>
    </div>

    ${
      employerContribution.length
        ? `
    <div class="box contribution-box">
      <div class="box-title">Employer Contributions (not deducted from salary)</div>
      <table>
        <tbody>${rowsHtml(employerContribution)}</tbody>
      </table>
    </div>`
        : ""
    }

    ${att.manualEntry ? `<p class="note">Paid Days entered manually for this pay run.</p>` : ""}
    ${payroll.remarks ? `<p class="note"><strong>Remarks:</strong> ${payroll.remarks}</p>` : ""}

    <div class="foot">This is a system-generated payslip and does not require a signature.</div>
  </div>
</body>
</html>`;

  await htmlToPdfDownload(
    html,
    `Payslip - ${safeFileName(name)} - ${safeFileName(period)}.pdf`,
  );
}

/* ---------- on-screen payslip ("View Payslip") ---------- */

function PayslipTable({ title, rows, totalLabel, total }) {
  return (
    <div
      style={{
        border: `1px solid ${C.border}`,
        borderRadius: 10,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div
        style={{
          background: BEETROOT,
          color: "#fff",
          display: "flex",
          justifyContent: "space-between",
          padding: "8px 12px",
          fontSize: 11,
          fontWeight: 700,
          letterSpacing: 0.7,
          textTransform: "uppercase",
        }}
      >
        <span>{title}</span>
        <span>Amount</span>
      </div>
      <div style={{ flex: 1 }}>
        {rows.length === 0 && (
          <div
            style={{
              padding: "10px 12px",
              fontSize: 12.5,
              color: C.muted,
              textAlign: "center",
            }}
          >
            —
          </div>
        )}
        {rows.map((r, i) => (
          <div
            key={`${title}-${i}-${r.label}`}
            className="flex justify-between gap-3"
            style={{
              padding: "7px 12px",
              fontSize: 12.5,
              borderBottom: `1px solid ${C.border}`,
            }}
          >
            <span className="break-words" style={{ color: C.text }}>
              {r.label}
            </span>
            <span style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
              {fmtINR(r.amount)}
            </span>
          </div>
        ))}
      </div>
      <div
        className="flex justify-between gap-3"
        style={{
          padding: "9px 12px",
          background: C.brandLight,
          borderTop: `2px solid ${BEETROOT}`,
          fontSize: 12.5,
          fontWeight: 800,
          color: BEETROOT,
        }}
      >
        <span>{totalLabel}</span>
        <span style={{ whiteSpace: "nowrap" }}>{fmtINR(total)}</span>
      </div>
    </div>
  );
}

function PayslipModal({ payroll, directory, onClose }) {
  if (!payroll) return null;
  const orgName = payroll.organisationSnapshot?.name || "";
  const orgLogoUrl = payroll.organisationSnapshot?.logoUrl || "";
  const orgEmail = payroll.organisationSnapshot?.email || "";
  const orgPhone = payroll.organisationSnapshot?.phone || "";
  const orgDetails = getOrgDetailLines(payroll.organisationSnapshot);
  const snap = payroll.employeeSnapshot || {};
  const person = directory.byId.get(String(payroll.employee));
  const name =
    snap.name ||
    person?.name ||
    resolveName(directory, payroll.employee, payroll.employeeModel);
  const employeeId = snap.employeeId || person?.empid || "—";
  const department = snap.department || "—";
  const designation = snap.designation || "—";
  const bankName = snap.bankName || "—";
  const accountNumber = snap.accountNumber || "—";
  const att = payroll.attendance || {};
  const { earnings, deductions, employerContribution } =
    getPayslipLineItems(payroll);
  const hasDeductions = deductions.length > 0;
  const period = `${MONTH_NAMES[payroll.month - 1]} ${payroll.year}`;
  const orgInitials =
    orgName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0])
      .join("")
      .toUpperCase() || "C";

  const employeeDetails = [
    ["Employee Name", name],
    ["Employee ID", employeeId],
    ["Department", departmentLabel(department)],
    ["Designation", designation],
    ["Bank Name", bankName],
    ["Account Number", accountNumber],
  ];
  const attendanceCells = [
    ["Calendar Days", att.calendarDays ?? att.daysInMonth ?? "—"],
    ["Working Days", att.workingDays ?? "—"],
    ["Paid Days", att.paidDays ?? "—"],
    ["LOP Days", att.lopDays ?? "—"],
  ];

  const sectionTitle = (text) => (
    <div
      style={{
        background: C.brandLight,
        color: BEETROOT,
        fontSize: 11,
        fontWeight: 800,
        letterSpacing: 0.8,
        textTransform: "uppercase",
        padding: "7px 14px",
        borderBottom: `1px solid ${C.border}`,
      }}
    >
      {text}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-[998] flex items-center justify-center p-3 sm:p-4 overscroll-contain"
      style={{ background: "rgba(0,0,0,0.45)" }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="overscroll-contain"
        style={{
          background: "#fff",
          borderRadius: 14,
          maxWidth: 780,
          width: "100%",
          maxHeight: "92vh",
          overflowY: "auto",
          borderTop: `6px solid ${BEETROOT}`,
        }}
      >
        <div className="p-4 sm:p-6">
          {/* Company header */}
          <div
            style={{
              borderRadius: 12,
              padding: 18,
              color: "#fff",
              background: `linear-gradient(125deg, ${C.brand} 0%, ${BEETROOT} 100%)`,
              boxShadow: "0 8px 22px rgba(115,0,66,.14)",
            }}
          >
            <div className="grid grid-cols-1 items-center gap-x-4 gap-y-3 sm:grid-cols-[minmax(0,1fr)_190px]">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-[78px] w-[82px] shrink-0 items-center justify-center rounded-xl bg-white p-2 shadow-sm">
                  {orgLogoUrl ? (
                    <img
                      src={orgLogoUrl}
                      alt="Company logo"
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <span
                      style={{ color: BEETROOT, fontSize: 25, fontWeight: 850 }}
                    >
                      {orgInitials}
                    </span>
                  )}
                </div>
                <div className="min-w-0 border-l-2 border-white/50 pl-3">
                  <h2
                    className="break-words"
                    style={{
                      margin: 0,
                      fontSize: 19,
                      fontWeight: 800,
                      color: "#fff",
                      lineHeight: 1.2,
                    }}
                  >
                    {orgName || "Company"}
                  </h2>
                  {orgDetails.map((line, i) => (
                    <p
                      key={i}
                      className="break-words"
                      style={{
                        margin: "5px 0 0",
                        fontSize: 11.5,
                        color: "#f6dcea",
                        lineHeight: 1.45,
                      }}
                    >
                      {line}
                    </p>
                  ))}
                  {(orgEmail || orgPhone) && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {orgEmail && (
                        <span
                          className="inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-1"
                          style={{
                            background: "#ffffff26",
                            borderColor: "#ffffff88",
                            fontSize: 9.5,
                            lineHeight: 1.3,
                            whiteSpace: "nowrap",
                          }}
                        >
                          <b style={{ color: "#ffd9ec" }}>Email</b>
                          {orgEmail}
                        </span>
                      )}
                      {orgPhone && (
                        <span
                          className="inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-1"
                          style={{
                            background: "#ffffff26",
                            borderColor: "#ffffff88",
                            fontSize: 9.5,
                            lineHeight: 1.3,
                            whiteSpace: "nowrap",
                          }}
                        >
                          <b style={{ color: "#ffd9ec" }}>Phone</b>
                          {orgPhone}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <div className="min-w-0">
                <div className="flex items-center justify-end gap-2">
                  {payroll.status === "paid" && (
                    <GhostButton
                      onClick={() =>
                        downloadPayslip({
                          payroll,
                          name,
                          employeeId,
                          department,
                          designation,
                          bankName,
                          accountNumber,
                          orgName,
                        })
                      }
                    >
                      Download PDF
                    </GhostButton>
                  )}
                  <button
                    onClick={onClose}
                    aria-label="Close payslip"
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 9,
                      border: "1px solid #ffffff66",
                      background: "#ffffff1c",
                      fontSize: 21,
                      lineHeight: 1,
                      cursor: "pointer",
                      color: "#fff",
                    }}
                  >
                    ×
                  </button>
                </div>
                <div className="mt-3 flex items-center justify-end gap-2">
                  <span
                    style={{
                      fontSize: 20,
                      fontWeight: 800,
                      letterSpacing: 1.7,
                      color: "#fff",
                    }}
                  >
                    PAYSLIP
                  </span>
                  {statusBadge(payroll.status)}
                </div>
                <div
                  className="mt-2 flex items-center justify-center gap-2 rounded-lg border px-2.5 py-2"
                  style={{ borderColor: "#ffffff66", background: "#ffffff1c" }}
                >
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="3" y="5" width="18" height="16" rx="2" />
                    <path d="M16 3v4M8 3v4M3 10h18" />
                  </svg>
                  <span
                    className="text-left"
                    style={{
                      fontSize: 10.5,
                      lineHeight: 1.25,
                      color: "#f6dcea",
                    }}
                  >
                    For the month of
                    <strong
                      className="block"
                      style={{ marginTop: 2, fontSize: 12.5, color: "#fff" }}
                    >
                      {period}
                    </strong>
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Employee details */}
          <div
            style={{
              border: `1px solid ${C.border}`,
              borderRadius: 10,
              marginTop: 16,
              overflow: "hidden",
            }}
          >
            {sectionTitle("Employee Details")}
            <div className="grid grid-cols-1 sm:grid-cols-2">
              {employeeDetails.map(([label, value]) => (
                <div
                  key={label}
                  className="flex gap-2"
                  style={{
                    padding: "7px 14px",
                    fontSize: 12.5,
                    borderBottom: `1px solid ${C.border}`,
                  }}
                >
                  <span
                    style={{ color: C.muted, minWidth: 108, flexShrink: 0 }}
                  >
                    {label}
                  </span>
                  <span
                    className="break-words"
                    style={{ fontWeight: 700, color: C.text }}
                  >
                    {value}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Attendance */}
          <div
            style={{
              border: `1px solid ${C.border}`,
              borderRadius: 10,
              marginTop: 14,
              overflow: "hidden",
            }}
          >
            {sectionTitle("Attendance Summary")}
            <div className="grid grid-cols-2 sm:grid-cols-4">
              {attendanceCells.map(([label, value]) => (
                <div
                  key={label}
                  style={{
                    padding: "10px 14px",
                    borderRight: `1px solid ${C.border}`,
                  }}
                >
                  <div
                    style={{
                      fontSize: 10.5,
                      color: C.muted,
                      textTransform: "uppercase",
                      letterSpacing: 0.4,
                    }}
                  >
                    {label}
                  </div>
                  <div
                    style={{
                      fontSize: 15,
                      fontWeight: 800,
                      color: C.text,
                      marginTop: 2,
                    }}
                  >
                    {value}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Earnings | Deductions (Deductions only when there is any) */}
          <div
            className={`grid grid-cols-1 ${hasDeductions ? "sm:grid-cols-2" : ""} gap-4`}
            style={{ marginTop: 14 }}
          >
            <PayslipTable
              title="Earnings"
              rows={earnings}
              totalLabel="GROSS EARNINGS"
              total={payroll.earnings?.totalEarnings}
            />
            {hasDeductions && (
              <PayslipTable
                title="Deductions"
                rows={deductions}
                totalLabel="TOTAL DEDUCTIONS"
                total={payroll.deductions?.totalDeductions}
              />
            )}
          </div>

          {/* Net pay */}
          <div
            className="flex items-center justify-between gap-4 flex-wrap"
            style={{
              marginTop: 14,
              padding: "14px 18px",
              background: C.brandLight,
              border: `1px solid ${BEETROOT}`,
              borderRadius: 10,
            }}
          >
            <div className="min-w-0">
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 800,
                  letterSpacing: 1,
                  color: BEETROOT,
                }}
              >
                NET PAY
              </div>
              <div
                className="break-words"
                style={{ fontSize: 11.5, color: C.muted, marginTop: 3 }}
              >
                {amountInWords(payroll.netSalary)}
              </div>
            </div>
            <div
              style={{
                fontSize: 24,
                fontWeight: 800,
                color: BEETROOT,
                whiteSpace: "nowrap",
              }}
            >
              {fmtINR(payroll.netSalary)}
            </div>
          </div>

          {/* Employer contributions */}
          {employerContribution.length > 0 && (
            <div
              style={{
                border: `1px solid ${C.border}`,
                borderRadius: 10,
                marginTop: 14,
                overflow: "hidden",
              }}
            >
              {sectionTitle(
                "Employer Contributions (not deducted from salary)",
              )}
              {employerContribution.map((r, i) => (
                <div
                  key={`ec-${i}-${r.label}`}
                  className="flex justify-between gap-3"
                  style={{
                    padding: "7px 14px",
                    fontSize: 12.5,
                    borderBottom: `1px solid ${C.border}`,
                  }}
                >
                  <span style={{ color: C.text }}>{r.label}</span>
                  <span style={{ fontWeight: 600 }}>{fmtINR(r.amount)}</span>
                </div>
              ))}
            </div>
          )}

          {att.manualEntry && (
            <p
              style={{
                fontSize: 11.5,
                color: C.muted,
                marginTop: 12,
                marginBottom: 0,
              }}
            >
              Paid Days entered manually for this pay run.
            </p>
          )}
          {payroll.remarks && (
            <p
              className="break-words"
              style={{
                fontSize: 12,
                color: C.muted,
                marginTop: 8,
                marginBottom: 0,
              }}
            >
              <strong>Remarks:</strong> {payroll.remarks}
            </p>
          )}

          <p
            style={{
              fontSize: 10.5,
              color: C.muted,
              textAlign: "center",
              marginTop: 18,
              marginBottom: 0,
              paddingTop: 10,
              borderTop: `1px dashed ${C.border}`,
            }}
          >
            This is a system-generated payslip and does not require a signature.
          </p>
        </div>
      </div>
    </div>
  );
}

function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Delete",
  onConfirm,
  onCancel,
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[999] flex items-center justify-center p-3 sm:p-4"
      style={{ background: "rgba(0,0,0,0.45)" }}
      onClick={onCancel}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="p-5 sm:p-6"
        style={{
          background: "#fff",
          borderRadius: 16,
          maxWidth: 380,
          width: "100%",
          textAlign: "center",
        }}
      >
        <div
          style={{
            width: 48,
            height: 48,
            borderRadius: "50%",
            margin: "0 auto 14px",
            background: C.redBg,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path
              d="M4 7h16M9 7V4h6v3m1 0l-.8 12.4A2 2 0 0114.2 21H9.8a2 2 0 01-2-1.6L7 7"
              stroke={C.red}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <h3
          style={{
            margin: "0 0 6px",
            fontSize: 16,
            fontWeight: 700,
            color: C.text,
          }}
        >
          {title}
        </h3>
        <p
          style={{
            margin: "0 0 20px",
            fontSize: 13,
            color: C.muted,
            lineHeight: 1.5,
          }}
        >
          {message}
        </p>
        <div className="flex gap-2.5">
          <button
            onClick={onCancel}
            style={{
              flex: 1,
              padding: "10px 14px",
              borderRadius: 10,
              border: `1px solid ${C.border}`,
              background: "#fff",
              color: C.text,
              fontSize: 13.5,
              fontWeight: 700,
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            style={{
              flex: 1,
              padding: "10px 14px",
              borderRadius: 10,
              border: "none",
              background: C.red,
              color: "#fff",
              fontSize: 13.5,
              fontWeight: 700,
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function getPaidAndBalance(p) {
  const total = roundINR(p.netSalary);
  const paid = p.status === "paid" ? total : 0;
  const balance = total - paid;
  return { total, paid, balance };
}

function isBulkSelectable(status) {
  return Boolean(BULK_ACTIONS[status]);
}

// Keep bulk actions narrow and predictable:
// - only generated rows can be bulk-deleted
// - only approved rows can be bulk-paid
// - on-hold and paid rows stay out of bulk selection entirely
const BULK_ACTIONS = {
  generated: ["approve", "hold", "delete"],
  approved: ["paid", "hold"],
};

function buildPayrollExportRows(payrolls, directory) {
  const perRecord = payrolls.map((p) => {
    const { earnings, deductions, employerContribution } =
      getPayslipLineItems(p);
    const { total, paid, balance } = getPaidAndBalance(p);
    const snap = p.employeeSnapshot || {};
    const person = directory.byId.get(String(p.employee));
    return {
      p,
      name:
        snap.name ||
        person?.name ||
        resolveName(directory, p.employee, p.employeeModel),
      employeeId: snap.employeeId || person?.empid || "—",
      department: departmentLabel(snap.department || person?.department || "—"),
      designation: snap.designation || person?.designation || "—",
      bankName: snap.bankName || "",
      accountNumber: snap.accountNumber || "",
      earnMap: Object.fromEntries(
        earnings.map((e) => [e.label, roundINR(e.amount)]),
      ),
      dedMap: Object.fromEntries(
        deductions.map((d) => [d.label, roundINR(d.amount)]),
      ),
      empMap: Object.fromEntries(
        employerContribution.map((c) => [c.label, roundINR(c.amount)]),
      ),
      earnings,
      deductions,
      employerContribution,
      total,
      paid,
      balance,
    };
  });

  const earningKeys = [
    ...new Set(perRecord.flatMap((r) => r.earnings.map((e) => e.label))),
  ];
  const deductionKeys = [
    ...new Set(perRecord.flatMap((r) => r.deductions.map((d) => d.label))),
  ];
  const employerKeys = [
    ...new Set(
      perRecord.flatMap((r) => r.employerContribution.map((c) => c.label)),
    ),
  ];

  const header = [
    "Employee",
    "Employee ID",
    "Bank Name",
    "Account Number",
    "Department",
    "Designation",
    "Month",
    "Year",
    "Status",
    ...earningKeys.map((k) => `Earning: ${k}`),
    "Gross Earnings",
    ...deductionKeys.map((k) => `Deduction: ${k}`),
    "Total Deductions",
    ...employerKeys.map((k) => `Employer: ${k}`),
    "Total",
    "Paid",
    "Balance",
  ];

  const rows = perRecord.map((r) => [
    r.name,
    r.employeeId,
    r.bankName,
    r.accountNumber,
    r.department,
    r.designation,
    MONTH_NAMES[r.p.month - 1],
    r.p.year,
    r.p.status,
    ...earningKeys.map((k) => r.earnMap[k] ?? ""),
    roundINR(r.p.earnings?.totalEarnings),
    ...deductionKeys.map((k) => r.dedMap[k] ?? ""),
    roundINR(r.p.deductions?.totalDeductions),
    ...employerKeys.map((k) => r.empMap[k] ?? ""),
    r.total,
    r.paid,
    r.balance,
  ]);

  const sumOf = (fn) => perRecord.reduce((s, r) => s + (Number(fn(r)) || 0), 0);
  const totalsRow = [
    "TOTAL",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    ...earningKeys.map((k) => sumOf((r) => r.earnMap[k])),
    sumOf((r) => roundINR(r.p.earnings?.totalEarnings)),
    ...deductionKeys.map((k) => sumOf((r) => r.dedMap[k])),
    sumOf((r) => roundINR(r.p.deductions?.totalDeductions)),
    ...employerKeys.map((k) => sumOf((r) => r.empMap[k])),
    sumOf((r) => r.total),
    sumOf((r) => r.paid),
    sumOf((r) => r.balance),
  ];

  return [header, ...rows, totalsRow];
}

function csvEscape(val) {
  const s = String(val ?? "");
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function exportPayrollCSV(payrolls, directory) {
  const table = buildPayrollExportRows(payrolls, directory);
  const csv = table.map((row) => row.map(csvEscape).join(",")).join("\r\n");

  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `Payroll Sheet - ${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/* Wide-table wrapper: sirf HORIZONTAL internal scroll.
   Koi fixed height / vertical scrollbar nahi hai, isliye page par sirf ek hi
   vertical scrollbar rehti hai (page ki apni). Horizontal scrollbar table ke
   neeche, content ke andar rehti hai — browser-level nahi. */
function ScrollTable({ children }) {
  return (
    <div
      className="w-full max-w-full overflow-x-auto overscroll-x-contain"
      style={{
        border: `1px solid ${C.border}`,
        borderRadius: 10,
      }}
    >
      {children}
    </div>
  );
}

function RecordsTab({ notify, directory }) {
  const now = new Date();
  const [filters, setFilters] = useState({
    month: "",
    year: String(now.getFullYear()),
    employeeModel: "",
    status: "",
  });
  const { data, isLoading } = useListPayrolls({
    month: filters.month || undefined,
    year: filters.year || undefined,
    employeeModel: filters.employeeModel || undefined,
    status: filters.status || undefined,
  });
  const { mutate: updateStatus } = useUpdatePayrollStatus();
  const { mutate: removePayroll } = useDeletePayroll();
  const { mutate: bulkUpdateStatus, isPending: bulkStatusPending } =
    useBulkUpdatePayrollStatus();
  const { mutate: bulkDelete, isPending: bulkDeletePending } =
    useBulkDeletePayroll();
  const [selected, setSelected] = useState(null);
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  // A to Z by the name shown in the row. Names that can't be found go to the bottom.
  const payrolls = useMemo(() => {
    const nameOf = (p) =>
      p.employeeSnapshot?.name || directory.byId.get(String(p.employee))?.name;
    return [...(data?.payrolls || [])].sort((a, b) => {
      const nameA = nameOf(a);
      const nameB = nameOf(b);
      if (!nameA || !nameB) return Number(!nameA) - Number(!nameB);
      return nameA.localeCompare(nameB, "en", { sensitivity: "base" });
    });
  }, [data, directory]);

  const selectableIds = useMemo(
    () => payrolls.filter((p) => isBulkSelectable(p.status)).map((p) => p._id),
    [payrolls],
  );

  useEffect(() => {
    setSelectedIds(new Set());
  }, [filters.month, filters.year, filters.employeeModel, filters.status]);

  useEffect(() => {
    setSelectedIds((prev) => {
      const allowed = new Set(selectableIds);
      const next = new Set([...prev].filter((id) => allowed.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [selectableIds]);

  const allSelected =
    selectableIds.length > 0 &&
    selectableIds.every((id) => selectedIds.has(id));
  const someSelected = selectedIds.size > 0 && !allSelected;

  const selectedStatuses = [...selectedIds]
    .map((id) => payrolls.find((row) => row._id === id)?.status)
    .filter(Boolean);
  const isPureOnHold =
    selectedStatuses.length > 0 &&
    selectedStatuses.every((s) => s === "on_hold");
  const selectedActions =
    selectedStatuses.length === 0
      ? []
      : selectedStatuses.reduce((common, status, idx) => {
          const actions = BULK_ACTIONS[status] || [];
          return idx === 0
            ? actions
            : common.filter((a) => actions.includes(a));
        }, []);

  const toggleSelectAll = () => {
    setSelectedIds(allSelected ? new Set() : new Set(selectableIds));
  };

  const toggleSelectOne = (id, status) => {
    if (!isBulkSelectable(status)) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const summary = useMemo(() => {
    return payrolls.reduce(
      (acc, p) => {
        const { total, paid, balance } = getPaidAndBalance(p);
        acc.total += total;
        acc.paid += paid;
        acc.balance += balance;
        return acc;
      },
      { total: 0, paid: 0, balance: 0 },
    );
  }, [payrolls]);

  const handleStatus = (id, status) => {
    updateStatus(
      { id, status },
      {
        onSuccess: () =>
          notify(`Marked as ${status.replace("_", " ")}`, "success"),
        onError: (err) => notify(getErrorMessage(err), "error"),
      },
    );
  };

  const handleDelete = (p) => {
    if (p.status !== "generated") return;
    setConfirmTarget(p);
  };

  const confirmDelete = () => {
    if (!confirmTarget) return;
    const id = confirmTarget._id;
    setConfirmTarget(null);
    removePayroll(id, {
      onSuccess: () => notify("Payroll record deleted", "success"),
      onError: (err) => notify(getErrorMessage(err), "error"),
    });
  };

  const handleBulkStatus = (status) => {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    bulkUpdateStatus(
      { ids, status },
      {
        onSuccess: (data) => {
          notify(
            `${data.modified} record${data.modified === 1 ? "" : "s"} marked as ${status.replace("_", " ")}`,
            "success",
          );
          setSelectedIds(new Set());
        },
        onError: (err) => notify(getErrorMessage(err), "error"),
      },
    );
  };

  const confirmBulkDelete = () => {
    const ids = [...selectedIds];
    setBulkDeleteOpen(false);
    if (ids.length === 0) return;
    bulkDelete(ids, {
      onSuccess: (data) => {
        const skippedNote = data.skippedCount
          ? `, ${data.skippedCount} skipped`
          : "";
        notify(
          `${data.deletedCount} record${data.deletedCount === 1 ? "" : "s"} deleted${skippedNote}`,
          "success",
        );
        setSelectedIds(new Set());
      },
      onError: (err) => notify(getErrorMessage(err), "error"),
    });
  };

  return (
    <Card
      title="Payroll Records"
      right={
        <div className="flex items-center gap-2 flex-wrap">
          <Select
            value={filters.month}
            onChange={(e) =>
              setFilters((p) => ({ ...p, month: e.target.value }))
            }
            style={{ maxWidth: 140 }}
          >
            <option value="">All Months</option>
            {MONTH_NAMES.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </Select>
          <TextInput
            type="number"
            value={filters.year}
            onChange={(e) =>
              setFilters((p) => ({ ...p, year: e.target.value }))
            }
            style={{ maxWidth: 100 }}
          />
          <Select
            value={filters.employeeModel}
            onChange={(e) =>
              setFilters((p) => ({ ...p, employeeModel: e.target.value }))
            }
            style={{ maxWidth: 140 }}
          >
            <option value="">All Types</option>
            {directory.visibleModels.map((m) => (
              <option key={m} value={m}>
                {MODEL_LABEL[m]}
              </option>
            ))}
          </Select>
          <Select
            value={filters.status}
            onChange={(e) =>
              setFilters((p) => ({ ...p, status: e.target.value }))
            }
            style={{ maxWidth: 140 }}
          >
            <option value="">All Statuses</option>
            <option value="generated">Generated</option>
            <option value="approved">Approved</option>
            <option value="paid">Paid</option>
            <option value="on_hold">On Hold</option>
          </Select>
          <button
            className="flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl border-2 text-xs sm:text-sm font-semibold transition-all w-full sm:w-auto sm:ml-auto"
            style={{
              borderColor: "#085041",
              color: "#085041",
              background: "transparent",
              opacity: payrolls.length === 0 ? 0.5 : 1,
              cursor: payrolls.length === 0 ? "not-allowed" : "pointer",
            }}
            onMouseEnter={(e) => {
              if (payrolls.length === 0) return;
              e.currentTarget.style.background = "#085041";
              e.currentTarget.style.color = "#fff";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = "transparent";
              e.currentTarget.style.color = "#085041";
            }}
            onClick={() => exportPayrollCSV(payrolls, directory)}
            disabled={payrolls.length === 0}
          >
            <FaFileExcel size={12} />
            <span>Export CSV</span>
          </button>
        </div>
      }
    >
      {isLoading ? (
        <div
          className="flex items-center gap-2"
          style={{ color: C.muted, fontSize: 13 }}
        >
          <Spinner size={14} color={C.brand} /> Loading…
        </div>
      ) : payrolls.length === 0 ? (
        <p style={{ color: C.muted, fontSize: 13 }}>
          No payroll records found for these filters.
        </p>
      ) : (
        <>
          <div className="flex gap-3 flex-wrap" style={{ marginBottom: 16 }}>
            <div
              style={{
                flex: "1 1 160px",
                background: C.brandLight,
                borderRadius: 10,
                padding: "12px 14px",
              }}
            >
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: C.muted,
                  textTransform: "uppercase",
                  letterSpacing: 0.4,
                }}
              >
                Total ({payrolls.length} record
                {payrolls.length === 1 ? "" : "s"})
              </div>
              <div
                style={{
                  fontSize: 18,
                  fontWeight: 800,
                  color: C.brandDark,
                  marginTop: 2,
                }}
              >
                {fmtINR(summary.total)}
              </div>
            </div>
            <div
              style={{
                flex: "1 1 160px",
                background: C.greenBg,
                borderRadius: 10,
                padding: "12px 14px",
              }}
            >
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: C.muted,
                  textTransform: "uppercase",
                  letterSpacing: 0.4,
                }}
              >
                Paid
              </div>
              <div
                style={{
                  fontSize: 18,
                  fontWeight: 800,
                  color: C.green,
                  marginTop: 2,
                }}
              >
                {fmtINR(summary.paid)}
              </div>
            </div>
            <div
              style={{
                flex: "1 1 160px",
                background: summary.balance > 0 ? C.redBg : C.blueBg,
                borderRadius: 10,
                padding: "12px 14px",
              }}
            >
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: C.muted,
                  textTransform: "uppercase",
                  letterSpacing: 0.4,
                }}
              >
                Balance
              </div>
              <div
                style={{
                  fontSize: 18,
                  fontWeight: 800,
                  color: summary.balance > 0 ? C.red : C.blue,
                  marginTop: 2,
                }}
              >
                {fmtINR(summary.balance)}
              </div>
            </div>
          </div>
          {selectedIds.size > 0 && (
            <div
              className="flex items-center gap-2 flex-wrap"
              style={{
                marginBottom: 14,
                padding: "10px 14px",
                borderRadius: 10,
                background: C.brandLight,
              }}
            >
              <span
                style={{ fontSize: 13, fontWeight: 700, color: C.brandDark }}
              >
                {selectedIds.size} selected
              </span>
              {selectedActions.includes("approve") && (
                <GhostButton
                  disabled={bulkStatusPending}
                  onClick={() => handleBulkStatus("approved")}
                >
                  {isPureOnHold ? "Resume All" : "Approve All"}
                </GhostButton>
              )}
              {selectedActions.includes("hold") && (
                <GhostButton
                  disabled={bulkStatusPending}
                  onClick={() => handleBulkStatus("on_hold")}
                >
                  Hold All
                </GhostButton>
              )}
              {selectedActions.includes("paid") && (
                <GhostButton
                  disabled={bulkStatusPending}
                  onClick={() => handleBulkStatus("paid")}
                >
                  Mark Paid All
                </GhostButton>
              )}
              {selectedActions.includes("delete") && (
                <GhostButton
                  disabled={bulkDeletePending}
                  onClick={() => setBulkDeleteOpen(true)}
                  style={{ color: C.red, borderColor: C.red }}
                >
                  Delete All
                </GhostButton>
              )}
              {selectedActions.length === 0 && (
                <span style={{ fontSize: 12.5, color: C.muted }}>
                  No common bulk action for this mix of statuses
                </span>
              )}
              <button
                onClick={() => setSelectedIds(new Set())}
                style={{
                  marginLeft: "auto",
                  fontSize: 12.5,
                  color: C.muted,
                  background: "transparent",
                  border: "none",
                  cursor: "pointer",
                  textDecoration: "underline",
                }}
              >
                Clear selection
              </button>
            </div>
          )}
          <ScrollTable>
            <table
              className="w-full"
              style={{ borderCollapse: "collapse", minWidth: 1060 }}
            >
              <thead>
                <tr
                  style={{
                    textAlign: "left",
                    fontSize: 11.5,
                    color: C.muted,
                    textTransform: "uppercase",
                    letterSpacing: 0.4,
                  }}
                >
                  <th style={{ padding: "6px 10px" }}>
                    <input
                      type="checkbox"
                      checked={allSelected}
                      disabled={selectableIds.length === 0}
                      ref={(el) => {
                        if (el) el.indeterminate = someSelected;
                      }}
                      onChange={toggleSelectAll}
                    />
                  </th>
                  <th style={{ padding: "6px 10px" }}>Employee</th>
                  <th style={{ padding: "6px 10px" }}>Period</th>
                  <th style={{ padding: "6px 10px" }}>Total</th>
                  <th style={{ padding: "6px 10px" }}>Paid</th>
                  <th style={{ padding: "6px 10px" }}>Balance</th>
                  <th style={{ padding: "6px 10px" }}>Status</th>
                  <th style={{ padding: "6px 10px" }}></th>
                </tr>
              </thead>
              <tbody>
                {payrolls.map((p) => (
                  <tr
                    key={p._id}
                    style={{ borderTop: `1px solid ${C.border}` }}
                  >
                    <td style={{ padding: "8px 10px" }}>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(p._id)}
                        disabled={!isBulkSelectable(p.status)}
                        title={
                          !isBulkSelectable(p.status)
                            ? "Only generated and approved payrolls can be bulk-selected"
                            : ""
                        }
                        onChange={() => toggleSelectOne(p._id, p.status)}
                      />
                    </td>
                    <td
                      style={{
                        padding: "8px 10px",
                        fontSize: 13,
                        fontWeight: 600,
                        color: C.text,
                      }}
                    >
                      {p.employeeSnapshot?.name
                        ? `${p.employeeSnapshot.name}${p.employeeSnapshot.employeeId ? ` (${p.employeeSnapshot.employeeId})` : ""}`
                        : resolveName(directory, p.employee, p.employeeModel)}
                    </td>
                    <td
                      style={{
                        padding: "8px 10px",
                        fontSize: 12.5,
                        color: C.muted,
                      }}
                    >
                      {MONTH_NAMES[p.month - 1]} {p.year}
                    </td>
                    {(() => {
                      const { total, paid, balance } = getPaidAndBalance(p);
                      return (
                        <>
                          <td
                            style={{
                              padding: "8px 10px",
                              fontSize: 13,
                              fontWeight: 700,
                              color: C.brandDark,
                            }}
                          >
                            {fmtINR(total)}
                          </td>
                          <td
                            style={{
                              padding: "8px 10px",
                              fontSize: 13,
                              fontWeight: 600,
                              color: C.green,
                            }}
                          >
                            {fmtINR(paid)}
                          </td>
                          <td
                            style={{
                              padding: "8px 10px",
                              fontSize: 13,
                              fontWeight: 600,
                              color: balance > 0 ? C.red : C.muted,
                            }}
                          >
                            {fmtINR(balance)}
                          </td>
                        </>
                      );
                    })()}
                    <td style={{ padding: "8px 10px" }}>
                      {statusBadge(p.status)}
                    </td>
                    <td style={{ padding: "8px 10px", whiteSpace: "nowrap" }}>
                      <GhostButton
                        onClick={() => setSelected(p)}
                        style={{ marginRight: 8 }}
                      >
                        View Payslip
                      </GhostButton>
                      {p.status === "paid" && (
                        <GhostButton
                          onClick={() => {
                            const snap = p.employeeSnapshot || {};
                            const person = directory.byId.get(
                              String(p.employee),
                            );
                            downloadPayslip({
                              payroll: p,
                              name:
                                snap.name ||
                                person?.name ||
                                resolveName(
                                  directory,
                                  p.employee,
                                  p.employeeModel,
                                ),
                              employeeId:
                                snap.employeeId || person?.empid || "—",
                              department: snap.department || "—",
                              designation: snap.designation || "—",
                              bankName: snap.bankName || "—",
                              accountNumber: snap.accountNumber || "—",
                              orgName: p.organisationSnapshot?.name || "",
                            });
                          }}
                          style={{ marginRight: 8 }}
                        >
                          Download PDF
                        </GhostButton>
                      )}
                      {p.status === "generated" && (
                        <GhostButton
                          onClick={() => handleStatus(p._id, "approved")}
                          style={{ marginRight: 8 }}
                        >
                          Approve
                        </GhostButton>
                      )}
                      {p.status === "approved" && (
                        <GhostButton
                          onClick={() => handleStatus(p._id, "paid")}
                          style={{ marginRight: 8 }}
                        >
                          Mark Paid
                        </GhostButton>
                      )}
                      {p.status !== "on_hold" && p.status !== "paid" && (
                        <GhostButton
                          onClick={() => handleStatus(p._id, "on_hold")}
                          style={{ marginRight: 8 }}
                        >
                          Hold
                        </GhostButton>
                      )}
                      {p.status === "on_hold" && (
                        <GhostButton
                          onClick={() => handleStatus(p._id, "approved")}
                          style={{ marginRight: 8 }}
                        >
                          Resume
                        </GhostButton>
                      )}
                      {p.status === "generated" && (
                        <GhostButton
                          onClick={() => handleDelete(p)}
                          style={{ color: C.red, borderColor: C.red }}
                        >
                          Delete
                        </GhostButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollTable>
        </>
      )}

      <PayslipModal
        payroll={selected}
        directory={directory}
        onClose={() => setSelected(null)}
      />
      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title="Delete this payroll record?"
        message={
          confirmTarget
            ? `This will permanently delete the ${MONTH_NAMES[confirmTarget.month - 1]} ${confirmTarget.year} payroll for ${confirmTarget.employeeSnapshot?.name || resolveName(directory, confirmTarget.employee, confirmTarget.employeeModel)}. This cannot be undone.`
            : ""
        }
        onConfirm={confirmDelete}
        onCancel={() => setConfirmTarget(null)}
      />
      <ConfirmDialog
        open={bulkDeleteOpen}
        title={`Delete ${selectedIds.size} selected record${selectedIds.size === 1 ? "" : "s"}?`}
        message="This will permanently delete the selected payroll records. This cannot be undone."
        onConfirm={confirmBulkDelete}
        onCancel={() => setBulkDeleteOpen(false)}
      />
    </Card>
  );
}

const EXIT_TYPE_LABEL = {
  resigned: "Resigned",
  fired: "Fired",
  terminated: "Terminated",
};

function FnFFormModal({
  open,
  mode,
  person,
  record,
  onClose,
  onSaved,
  notify,
}) {
  const { mutate: generate, isPending: generating } = useGenerateFnF();
  const { mutate: update, isPending: updating } = useUpdateFnF();

  const [form, setForm] = useState({
    lastWorkingDay: "",
    leaveEncashment: 0,
    gratuity: 0,
    bonus: 0,
    otherEarnings: 0,
    deductions: 0,
    otherDeductions: 0,
    pan: "",
    bankAccountNumber: "",
    bankName: "",
    remarks: "",
  });

  useEffect(() => {
    if (mode === "edit" && record) {
      const namedAmount = (particular) =>
        (record.otherIncome?.items || []).find(
          (i) => i.particular === particular,
        )?.amount || 0;
      setForm({
        lastWorkingDay: record.dateOfLeaving
          ? record.dateOfLeaving.slice(0, 10)
          : "",
        leaveEncashment: namedAmount("Leave Encashment"),
        gratuity: namedAmount("Gratuity"),
        bonus: namedAmount("Bonus"),
        otherEarnings: namedAmount("Other Earnings"),
        deductions: record.deductions?.recoveries || 0,
        otherDeductions: record.deductions?.other || 0,
        pan: record.employeeSnapshot?.pan || "",
        bankAccountNumber: record.employeeSnapshot?.bankAccountNumber || "",
        bankName: record.employeeSnapshot?.bankName || "",
        remarks: record.remarks || "",
      });
    } else if (mode === "generate" && person) {
      setForm({
        lastWorkingDay: "",
        leaveEncashment: 0,
        gratuity: 0,
        bonus: 0,
        otherEarnings: 0,
        deductions: 0,
        otherDeductions: 0,
        pan: person.pan || "",
        bankAccountNumber: person.bankAccountNumber || "",
        bankName: person.bankName || "",
        remarks: "",
      });
    } else {
      setForm({
        lastWorkingDay: "",
        leaveEncashment: 0,
        gratuity: 0,
        bonus: 0,
        otherEarnings: 0,
        deductions: 0,
        otherDeductions: 0,
        pan: "",
        bankAccountNumber: "",
        bankName: "",
        remarks: "",
      });
    }
  }, [mode, record, person, open]);

  if (!open) return null;

  const set = (key) => (e) => setForm((p) => ({ ...p, [key]: e.target.value }));

  // Generate mode gets this straight from the eligible-list flag the backend
  // already computes. Edit mode (record already exists) derives the same
  // thing from the saved snapshot, since bankInfoMissing isn't part of the record.
  const bankInfoMissing =
    mode === "generate"
      ? Boolean(person?.bankInfoMissing)
      : !(
          record?.employeeSnapshot?.pan &&
          record?.employeeSnapshot?.bankAccountNumber &&
          record?.employeeSnapshot?.bankName
        );

  const submit = () => {
    if (mode === "generate") {
      generate(
        { employee: person._id, employeeModel: person.employeeModel, ...form },
        {
          onSuccess: () => {
            notify("Full & Final generated", "success");
            onSaved();
          },
          onError: (err) => notify(getErrorMessage(err), "error"),
        },
      );
    } else {
      update(
        { id: record._id, data: form },
        {
          onSuccess: () => {
            notify("Full & Final updated", "success");
            onSaved();
          },
          onError: (err) => notify(getErrorMessage(err), "error"),
        },
      );
    }
  };

  const pending = generating || updating;
  const name =
    mode === "generate" ? person?.name : record?.employeeSnapshot?.name;

  return (
    <div
      className="fixed inset-0 z-[999] flex items-center justify-center p-3 sm:p-4"
      style={{ background: "rgba(0,0,0,0.45)" }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="p-5 sm:p-6"
        style={{
          background: "#fff",
          borderRadius: 16,
          maxWidth: 520,
          width: "100%",
          maxHeight: "90vh",
          overflowY: "auto",
        }}
      >
        <h3
          style={{
            margin: "0 0 4px",
            fontSize: 16,
            fontWeight: 800,
            color: C.text,
          }}
        >
          {mode === "generate" ? "Generate Full & Final" : "Edit Full & Final"}
        </h3>
        <p style={{ margin: "0 0 16px", fontSize: 12.5, color: C.muted }}>
          {name}
        </p>

        {mode === "generate" && (
          <p
            style={{
              margin: "0 0 14px",
              fontSize: 12,
              color: C.muted,
              background: C.brandLight,
              padding: "8px 10px",
              borderRadius: 8,
            }}
          >
            Pending salary from any unpaid regular payroll months is added in
            automatically. Fill in the rest below — everything stays editable
            until this is approved.
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Last Working Day">
            <TextInput
              type="date"
              value={form.lastWorkingDay}
              onChange={set("lastWorkingDay")}
            />
          </Field>
          <Field label="Leave Encashment (₹)">
            <TextInput
              type="number"
              value={form.leaveEncashment}
              onChange={set("leaveEncashment")}
            />
          </Field>
          <Field label="Gratuity (₹)">
            <TextInput
              type="number"
              value={form.gratuity}
              onChange={set("gratuity")}
            />
          </Field>
          <Field label="Bonus (₹)">
            <TextInput
              type="number"
              value={form.bonus}
              onChange={set("bonus")}
            />
          </Field>
          <Field label="Other Earnings (₹)">
            <TextInput
              type="number"
              value={form.otherEarnings}
              onChange={set("otherEarnings")}
            />
          </Field>
          <Field label="Deductions / Recoveries (₹)">
            <TextInput
              type="number"
              value={form.deductions}
              onChange={set("deductions")}
            />
          </Field>
          <Field label="Other Deductions (₹)">
            <TextInput
              type="number"
              value={form.otherDeductions}
              onChange={set("otherDeductions")}
            />
          </Field>
          {bankInfoMissing ? (
            <>
              <Field label="PAN">
                <TextInput type="text" value={form.pan} onChange={set("pan")} />
              </Field>
              <Field label="Bank Account Number">
                <TextInput
                  type="text"
                  value={form.bankAccountNumber}
                  onChange={set("bankAccountNumber")}
                />
              </Field>
              <Field label="Bank Name">
                <TextInput
                  type="text"
                  value={form.bankName}
                  onChange={set("bankName")}
                />
              </Field>
            </>
          ) : (
            <div
              className="sm:col-span-2"
              style={{
                fontSize: 12.5,
                color: C.text,
                background: C.brandLight,
                padding: "10px 12px",
                borderRadius: 8,
                display: "flex",
                flexWrap: "wrap",
                gap: "4px 20px",
              }}
            >
              <span>
                <strong>Bank Name:</strong> {form.bankName}
              </span>
              <span>
                <strong>A/C No:</strong> {form.bankAccountNumber}
              </span>
              <span style={{ color: C.muted, fontStyle: "italic" }}>
                Auto-filled from employee profile
              </span>
            </div>
          )}
        </div>
        <div style={{ marginTop: 12 }}>
          <Field label="Remarks">
            <textarea
              value={form.remarks}
              onChange={set("remarks")}
              rows={2}
              className="min-w-0"
              style={{ ...inputStyle, resize: "vertical" }}
            />
          </Field>
        </div>

        <div className="flex gap-2.5" style={{ marginTop: 20 }}>
          <button
            onClick={onClose}
            style={{
              flex: 1,
              padding: "10px 14px",
              borderRadius: 10,
              border: `1px solid ${C.border}`,
              background: "#fff",
              color: C.text,
              fontSize: 13.5,
              fontWeight: 700,
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            Cancel
          </button>
          <PrimaryButton loading={pending} onClick={submit} style={{ flex: 1 }}>
            {mode === "generate" ? "Generate" : "Save Changes"}
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}

function fmtDate(d) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-GB");
}

function FnFSlipSection({ title, rows, total, totalLabel = "Total" }) {
  return (
    <div style={{ marginTop: 14 }}>
      <div
        style={{
          fontSize: 12.5,
          fontWeight: 800,
          color: C.brandDark,
          textTransform: "uppercase",
          letterSpacing: 0.3,
          marginBottom: 4,
        }}
      >
        {title}
      </div>
      <table
        className="w-full"
        style={{ borderCollapse: "collapse", fontSize: 13 }}
      >
        <tbody>
          {rows.map(([label, amt], i) => (
            <tr key={i} style={{ borderTop: `1px solid ${C.border}` }}>
              <td style={{ padding: "5px 4px", color: C.text }}>{label}</td>
              <td
                style={{
                  padding: "5px 4px",
                  textAlign: "right",
                  color: C.text,
                  whiteSpace: "nowrap",
                }}
              >
                {fmtINR(amt)}
              </td>
            </tr>
          ))}
          <tr style={{ borderTop: `1px solid ${C.border}` }}>
            <td style={{ padding: "5px 4px", fontWeight: 800, color: C.text }}>
              {totalLabel}
            </td>
            <td
              style={{
                padding: "5px 4px",
                textAlign: "right",
                fontWeight: 800,
                color: C.text,
                whiteSpace: "nowrap",
              }}
            >
              {fmtINR(total)}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

async function downloadFnFSlip(fnf) {
  const income = fnf.income || { basic: 0, hra: 0, allowances: [], total: 0 };
  const otherIncome = fnf.otherIncome || { items: [], total: 0 };
  const holding = fnf.holding || {
    salaryOnHold: 0,
    reimbursementOnHold: 0,
    assetRecovery: 0,
    total: 0,
  };
  const deductions = fnf.deductions || {
    pf: 0,
    professionalTax: 0,
    tds: 0,
    recoveries: 0,
    other: 0,
    total: 0,
  };

  const incomeRows = [
    ["Basic Salary", income.basic],
    ["House Rent Allowance", income.hra],
    ...(income.allowances || []).map((a) => [a.name, a.amount]),
  ];
  const otherIncomeRows = (otherIncome.items || []).map((i) => [
    i.particular,
    i.amount,
  ]);
  const holdingRows = [
    ["Salary payable on hold", holding.salaryOnHold],
    ["Reimbursement payable on hold", holding.reimbursementOnHold],
    ["Asset Recovery", holding.assetRecovery],
  ];
  const deductionRows = [
    ["Provident Fund", deductions.pf],
    ["Professional Tax", deductions.professionalTax],
    ["TDS", deductions.tds],
    ["Deductions / Recoveries", deductions.recoveries || 0],
    ["Other Deductions", deductions.other],
  ];

  const rowsHtml = (rows) =>
    rows
      .map(
        ([label, amt]) =>
          `<tr><td>${label}</td><td class="amt">${fmtINR(amt)}</td></tr>`,
      )
      .join("");
  const sectionHtml = (title, rows, total, totalLabel = "Total") => `
  <table>
    <thead><tr><th>${title}</th><th class="amt">Amount</th></tr></thead>
    <tbody>
      ${rowsHtml(rows)}
      <tr class="total-row"><td>${totalLabel}</td><td class="amt">${fmtINR(total)}</td></tr>
    </tbody>
  </table>`;

  const orgName = fnf.organisationSnapshot?.name || "";
  const name = fnf.employeeSnapshot?.name || "";
  const monthLabel = fnf.settlementMonth
    ? `${MONTH_NAMES[fnf.settlementMonth - 1]}, ${String(fnf.settlementYear).slice(-2)}`
    : "—";

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${orgName ? orgName + " - " : ""}Full & Final Settlement - ${name}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #2a1a16; padding: 32px; max-width: 700px; margin: 0 auto; background: #fff; }
  h1 { font-size: 18px; margin: 0 0 4px; text-align: center; }
  .org { font-size: 14px; font-weight: 700; color: #CD166E; margin: 0 0 2px; text-align: center; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 18px; }
  th { text-align: left; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.4px; color: #8a7a74; padding: 4px 0; border-bottom: 1px solid #ede5e0; }
  td { font-size: 13px; padding: 5px 0; border-bottom: 1px solid #f3ede9; }
  td.amt, th.amt { text-align: right; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 16px; margin-bottom: 20px; font-size: 13px; }
  .grid .lbl { color: #8a7a74; }
  .total-row td { font-weight: 700; border-top: 2px solid #2a1a16; border-bottom: none; }
  .net { display: flex; justify-content: space-between; align-items: center; padding: 14px 0; border-top: 2px solid #2a1a16; border-bottom: 2px solid #2a1a16; margin: 18px 0; }
  .net .lbl { font-size: 14px; font-weight: 700; }
  .net .val { font-size: 18px; font-weight: 800; }
  .remarks { font-size: 12.5px; color: #8a7a74; margin-top: 10px; }
</style>
</head>
<body>
  ${orgName ? `<p class="org">${orgName}</p>` : ""}
  <h1>Full & Final Settlement Statement</h1>

  <div class="grid">
    <div><span class="lbl">Employee Name: </span>${name}</div>
    <div><span class="lbl">Employee ID: </span>${fnf.employeeSnapshot?.employeeId || "—"}</div>
    <div><span class="lbl">Designation: </span>${fnf.employeeSnapshot?.designation || "—"}</div>
    <div><span class="lbl">Department: </span>${departmentLabel(fnf.employeeSnapshot?.department)}</div>
    <div><span class="lbl">PAN: </span>${fnf.employeeSnapshot?.pan || "—"}</div>
    <div><span class="lbl">Date of Joining: </span>${fmtDate(fnf.dateOfJoining)}</div>
    <div><span class="lbl">Date of Resignation: </span>${fmtDate(fnf.dateOfResignation)}</div>
    <div><span class="lbl">Date of Leaving: </span>${fmtDate(fnf.dateOfLeaving)}</div>
    <div><span class="lbl">Total Days in ${monthLabel}: </span>${fnf.totalDaysInMonth ?? "—"}</div>
    <div><span class="lbl">Payable Days in ${monthLabel}: </span>${fnf.payableDaysInMonth ?? "—"}</div>
    <div><span class="lbl">Bank Account Number: </span>${fnf.employeeSnapshot?.bankAccountNumber || "—"}</div>
    <div><span class="lbl">Bank Name: </span>${fnf.employeeSnapshot?.bankName || "—"}</div>
  </div>

  ${sectionHtml("Income", incomeRows, income.total)}
  ${sectionHtml("Other Income", otherIncomeRows, otherIncome.total)}
  ${sectionHtml("Holding", holdingRows, holding.total)}
  ${sectionHtml("Deductions", deductionRows, deductions.total)}

  <div class="net">
    <span class="lbl">NET AMOUNT PAYABLE</span>
    <span class="val">${fmtINR(fnf.netPayable)}</span>
  </div>

  ${fnf.remarks ? `<p class="remarks">${fnf.remarks}</p>` : ""}
</body>
</html>`;

  await htmlToPdfDownload(html, `FnF Statement - ${safeFileName(name)}.pdf`);
}

function FnFSlipModal({ fnf, onClose }) {
  if (!fnf) return null;
  const canDownload = fnf.status === "approved" || fnf.status === "paid";

  const income = fnf.income || { basic: 0, hra: 0, allowances: [], total: 0 };
  const otherIncome = fnf.otherIncome || { items: [], total: 0 };
  const holding = fnf.holding || {
    salaryOnHold: 0,
    reimbursementOnHold: 0,
    assetRecovery: 0,
    total: 0,
  };
  const deductions = fnf.deductions || {
    pf: 0,
    professionalTax: 0,
    tds: 0,
    recoveries: 0,
    other: 0,
    total: 0,
  };

  const incomeRows = [
    ["Basic Salary", income.basic],
    ["House Rent Allowance", income.hra],
    ...(income.allowances || []).map((a) => [a.name, a.amount]),
  ];

  const otherIncomeRows = (otherIncome.items || []).map((i) => [
    i.particular,
    i.amount,
  ]);

  const holdingRows = [
    ["Salary payable on hold", holding.salaryOnHold],
    ["Reimbursement payable on hold", holding.reimbursementOnHold],
    ["Asset Recovery", holding.assetRecovery],
  ];

  const deductionRows = [
    ["Provident Fund", deductions.pf],
    ["Professional Tax", deductions.professionalTax],
    ["TDS", deductions.tds],
    ["Deductions / Recoveries", deductions.recoveries || 0],
    ["Other Deductions", deductions.other],
  ];

  const monthLabel = fnf.settlementMonth
    ? `${MONTH_NAMES[fnf.settlementMonth - 1]}, ${String(fnf.settlementYear).slice(-2)}`
    : "—";

  return (
    <div
      className="fixed inset-0 z-[999] flex items-center justify-center p-3 sm:p-4"
      style={{ background: "rgba(0,0,0,0.45)" }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="p-5 sm:p-6"
        style={{
          background: "#fff",
          borderRadius: 16,
          maxWidth: 560,
          width: "100%",
          maxHeight: "90vh",
          overflowY: "auto",
        }}
      >
        <div className="flex items-center justify-between mb-3 gap-3">
          <div>
            {fnf.organisationSnapshot?.name && (
              <p
                style={{
                  margin: "0 0 2px",
                  fontSize: 13,
                  fontWeight: 700,
                  color: C.brand,
                }}
              >
                {fnf.organisationSnapshot.name}
              </p>
            )}
            <h3
              style={{
                margin: 0,
                fontSize: 15,
                fontWeight: 800,
                color: C.brandDark,
              }}
            >
              Full & Final Settlement Statement
            </h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {canDownload && (
              <GhostButton onClick={() => downloadFnFSlip(fnf)}>
                Download PDF
              </GhostButton>
            )}
            <button
              onClick={onClose}
              style={{
                background: "none",
                border: "none",
                fontSize: 20,
                cursor: "pointer",
                color: C.muted,
                flexShrink: 0,
              }}
            >
              ×
            </button>
          </div>
        </div>

        <table
          className="w-full"
          style={{ borderCollapse: "collapse", fontSize: 12.5, color: C.text }}
        >
          <tbody>
            <tr>
              <td style={{ padding: "3px 4px", color: C.muted }}>
                Employee Name
              </td>
              <td style={{ padding: "3px 4px", fontWeight: 600 }}>
                {fnf.employeeSnapshot?.name}
              </td>
              <td style={{ padding: "3px 4px", color: C.muted }}>
                Date of Joining
              </td>
              <td style={{ padding: "3px 4px", fontWeight: 600 }}>
                {fmtDate(fnf.dateOfJoining)}
              </td>
            </tr>
            <tr>
              <td style={{ padding: "3px 4px", color: C.muted }}>
                Employee ID
              </td>
              <td style={{ padding: "3px 4px", fontWeight: 600 }}>
                {fnf.employeeSnapshot?.employeeId}
              </td>
              <td style={{ padding: "3px 4px", color: C.muted }}>
                Date of Resignation
              </td>
              <td style={{ padding: "3px 4px", fontWeight: 600 }}>
                {fmtDate(fnf.dateOfResignation)}
              </td>
            </tr>
            <tr>
              <td style={{ padding: "3px 4px", color: C.muted }}>
                Designation
              </td>
              <td style={{ padding: "3px 4px", fontWeight: 600 }}>
                {fnf.employeeSnapshot?.designation}
              </td>
              <td style={{ padding: "3px 4px", color: C.muted }}>
                Date of Leaving
              </td>
              <td style={{ padding: "3px 4px", fontWeight: 600 }}>
                {fmtDate(fnf.dateOfLeaving)}
              </td>
            </tr>
            <tr>
              <td style={{ padding: "3px 4px", color: C.muted }}>Department</td>
              <td style={{ padding: "3px 4px", fontWeight: 600 }}>
                {departmentLabel(fnf.employeeSnapshot?.department)}
              </td>
              <td style={{ padding: "3px 4px", color: C.muted }}>
                Total Days in {monthLabel}
              </td>
              <td style={{ padding: "3px 4px", fontWeight: 600 }}>
                {fnf.totalDaysInMonth}
              </td>
            </tr>
            <tr>
              <td style={{ padding: "3px 4px", color: C.muted }}>PAN</td>
              <td style={{ padding: "3px 4px", fontWeight: 600 }}>
                {fnf.employeeSnapshot?.pan || "—"}
              </td>
              <td style={{ padding: "3px 4px", color: C.muted }}>
                Payable Days in {monthLabel}
              </td>
              <td style={{ padding: "3px 4px", fontWeight: 600 }}>
                {fnf.payableDaysInMonth}
              </td>
            </tr>
            <tr>
              <td style={{ padding: "3px 4px", color: C.muted }}>
                Bank Account Number
              </td>
              <td style={{ padding: "3px 4px", fontWeight: 600 }}>
                {fnf.employeeSnapshot?.bankAccountNumber || "—"}
              </td>
              <td></td>
              <td></td>
            </tr>
            <tr>
              <td style={{ padding: "3px 4px", color: C.muted }}>Bank Name</td>
              <td style={{ padding: "3px 4px", fontWeight: 600 }}>
                {fnf.employeeSnapshot?.bankName || "—"}
              </td>
              <td></td>
              <td></td>
            </tr>
          </tbody>
        </table>

        <FnFSlipSection title="Income" rows={incomeRows} total={income.total} />
        <FnFSlipSection
          title="Other Income"
          rows={otherIncomeRows}
          total={otherIncome.total}
        />
        <FnFSlipSection
          title="Holding"
          rows={holdingRows}
          total={holding.total}
        />
        <FnFSlipSection
          title="Deductions"
          rows={deductionRows}
          total={deductions.total}
        />

        <div
          className="flex justify-between"
          style={{
            padding: "14px 4px 4px",
            fontSize: 16,
            fontWeight: 800,
            borderTop: `2px solid ${C.text}`,
            marginTop: 14,
          }}
        >
          <span>Net Amount Payable</span>
          <span style={{ color: C.brandDark }}>{fmtINR(fnf.netPayable)}</span>
        </div>

        <div style={{ marginTop: 12 }}>{statusBadge(fnf.status)}</div>
        {fnf.remarks && (
          <p style={{ fontSize: 12.5, color: C.muted, marginTop: 10 }}>
            {fnf.remarks}
          </p>
        )}
      </div>
    </div>
  );
}

function FnFTab({ notify }) {
  const { data: eligibleData, isLoading: eligibleLoading } =
    useListEligibleForFnF();
  const [statusFilter, setStatusFilter] = useState("");
  const { data: recordsData, isLoading: recordsLoading } = useListFnF({
    status: statusFilter || undefined,
  });

  const { mutate: updateStatus } = useUpdateFnFStatus();
  const { mutate: removeFnF } = useDeleteFnF();

  const [formModal, setFormModal] = useState(null); // { mode: 'generate'|'edit', person?, record? }
  const [viewSlip, setViewSlip] = useState(null);
  const [confirmTarget, setConfirmTarget] = useState(null);

  const people = (eligibleData?.people || []).filter((p) => !p.fnfStatus);
  const records = recordsData?.records || [];

  const handleStatus = (id, status) => {
    updateStatus(
      { id, status },
      {
        onSuccess: () =>
          notify(`Marked as ${status.replace("_", " ")}`, "success"),
        onError: (err) => notify(getErrorMessage(err), "error"),
      },
    );
  };

  const confirmDelete = () => {
    if (!confirmTarget) return;
    const id = confirmTarget._id;
    setConfirmTarget(null);
    removeFnF(id, {
      onSuccess: () => notify("Full & Final record deleted", "success"),
      onError: (err) => notify(getErrorMessage(err), "error"),
    });
  };

  return (
    <>
      <Card
        title="Eligible for Full & Final"
        subtitle="People whose working status is resigned, fired, or terminated — their regular monthly payroll no longer generates. Settle them here, once."
      >
        {eligibleLoading ? (
          <div
            className="flex items-center gap-2"
            style={{ color: C.muted, fontSize: 13 }}
          >
            <Spinner size={14} color={C.brand} /> Loading…
          </div>
        ) : people.length === 0 ? (
          <p style={{ color: C.muted, fontSize: 13 }}>
            No one is currently pending Full & Final settlement.
          </p>
        ) : (
          <div className="overflow-x-auto overscroll-x-contain -mx-1">
            <table
              className="w-full"
              style={{ borderCollapse: "collapse", minWidth: 640 }}
            >
              <thead>
                <tr
                  style={{
                    textAlign: "left",
                    fontSize: 11.5,
                    color: C.muted,
                    textTransform: "uppercase",
                    letterSpacing: 0.4,
                  }}
                >
                  <th style={{ padding: "6px 10px" }}>Name</th>
                  <th style={{ padding: "6px 10px" }}>Type</th>
                  <th style={{ padding: "6px 10px" }}>Exit Reason</th>
                  <th style={{ padding: "6px 10px" }}></th>
                </tr>
              </thead>
              <tbody>
                {people.map((p) => (
                  <tr
                    key={p._id}
                    style={{ borderTop: `1px solid ${C.border}` }}
                  >
                    <td
                      style={{
                        padding: "8px 10px",
                        fontSize: 13,
                        fontWeight: 600,
                        color: C.text,
                      }}
                    >
                      {p.name} ({p.employeeId})
                    </td>
                    <td
                      style={{
                        padding: "8px 10px",
                        fontSize: 12.5,
                        color: C.muted,
                      }}
                    >
                      {MODEL_LABEL[p.employeeModel] || p.employeeModel}
                    </td>
                    <td style={{ padding: "8px 10px" }}>
                      <Badge color={C.red} bg={C.redBg}>
                        {EXIT_TYPE_LABEL[p.workingStatus] || p.workingStatus}
                      </Badge>
                    </td>
                    <td style={{ padding: "8px 10px" }}>
                      <PrimaryButton
                        onClick={() =>
                          setFormModal({ mode: "generate", person: p })
                        }
                        style={{
                          padding: "7px 14px",
                          minHeight: 32,
                          fontSize: 12.5,
                        }}
                      >
                        Generate F&F
                      </PrimaryButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        title="Full & Final Records"
        right={
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{ maxWidth: 160 }}
          >
            <option value="">All Statuses</option>
            <option value="generated">Generated</option>
            <option value="approved">Approved</option>
            <option value="paid">Paid</option>
            <option value="on_hold">On Hold</option>
          </Select>
        }
      >
        {recordsLoading ? (
          <div
            className="flex items-center gap-2"
            style={{ color: C.muted, fontSize: 13 }}
          >
            <Spinner size={14} color={C.brand} /> Loading…
          </div>
        ) : records.length === 0 ? (
          <p style={{ color: C.muted, fontSize: 13 }}>
            No Full & Final records yet.
          </p>
        ) : (
          <div className="overflow-x-auto overscroll-x-contain -mx-1">
            <table
              className="w-full"
              style={{ borderCollapse: "collapse", minWidth: 820 }}
            >
              <thead>
                <tr
                  style={{
                    textAlign: "left",
                    fontSize: 11.5,
                    color: C.muted,
                    textTransform: "uppercase",
                    letterSpacing: 0.4,
                  }}
                >
                  <th style={{ padding: "6px 10px" }}>Name</th>
                  <th style={{ padding: "6px 10px" }}>Exit Reason</th>
                  <th style={{ padding: "6px 10px" }}>Net Payable</th>
                  <th style={{ padding: "6px 10px" }}>Status</th>
                  <th style={{ padding: "6px 10px" }}></th>
                </tr>
              </thead>
              <tbody>
                {records.map((f) => (
                  <tr
                    key={f._id}
                    style={{ borderTop: `1px solid ${C.border}` }}
                  >
                    <td
                      style={{
                        padding: "8px 10px",
                        fontSize: 13,
                        fontWeight: 600,
                        color: C.text,
                      }}
                    >
                      {f.employeeSnapshot?.name} (
                      {f.employeeSnapshot?.employeeId})
                    </td>
                    <td
                      style={{
                        padding: "8px 10px",
                        fontSize: 12.5,
                        color: C.muted,
                      }}
                    >
                      {EXIT_TYPE_LABEL[f.exitType] || f.exitType}
                    </td>
                    <td
                      style={{
                        padding: "8px 10px",
                        fontSize: 13,
                        fontWeight: 700,
                        color: C.brandDark,
                      }}
                    >
                      {fmtINR(f.netPayable)}
                    </td>
                    <td style={{ padding: "8px 10px" }}>
                      {statusBadge(f.status)}
                    </td>
                    <td style={{ padding: "8px 10px", whiteSpace: "nowrap" }}>
                      <GhostButton
                        onClick={() => setViewSlip(f)}
                        style={{ marginRight: 8 }}
                      >
                        View
                      </GhostButton>
                      {f.status === "generated" && (
                        <GhostButton
                          onClick={() =>
                            setFormModal({ mode: "edit", record: f })
                          }
                          style={{ marginRight: 8 }}
                        >
                          Edit
                        </GhostButton>
                      )}
                      {f.status === "generated" && (
                        <GhostButton
                          onClick={() => handleStatus(f._id, "approved")}
                          style={{ marginRight: 8 }}
                        >
                          Approve
                        </GhostButton>
                      )}
                      {f.status === "approved" && (
                        <GhostButton
                          onClick={() => handleStatus(f._id, "paid")}
                          style={{ marginRight: 8 }}
                        >
                          Mark Paid
                        </GhostButton>
                      )}
                      {f.status !== "on_hold" && f.status !== "paid" && (
                        <GhostButton
                          onClick={() => handleStatus(f._id, "on_hold")}
                          style={{ marginRight: 8 }}
                        >
                          Hold
                        </GhostButton>
                      )}
                      {f.status === "on_hold" && (
                        <GhostButton
                          onClick={() => handleStatus(f._id, "approved")}
                          style={{ marginRight: 8 }}
                        >
                          Resume
                        </GhostButton>
                      )}
                      {f.status === "generated" && (
                        <GhostButton
                          onClick={() => setConfirmTarget(f)}
                          style={{ color: C.red, borderColor: C.red }}
                        >
                          Delete
                        </GhostButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <FnFFormModal
        open={Boolean(formModal)}
        mode={formModal?.mode}
        person={formModal?.person}
        record={formModal?.record}
        notify={notify}
        onClose={() => setFormModal(null)}
        onSaved={() => setFormModal(null)}
      />
      <FnFSlipModal fnf={viewSlip} onClose={() => setViewSlip(null)} />
      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title="Delete this Full & Final record?"
        message={
          confirmTarget
            ? `This will permanently delete the Full & Final settlement for ${confirmTarget.employeeSnapshot?.name}. This cannot be undone.`
            : ""
        }
        onConfirm={confirmDelete}
        onCancel={() => setConfirmTarget(null)}
      />
    </>
  );
}

const TAB_ICONS = {
  payslipSetup: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
      <path
        d="M5 3h14v18l-3-2-4 2-4-2-3 2V3z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M8 8h8M8 12h8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  ),
  schedule: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
      <rect
        x="3"
        y="5"
        width="18"
        height="16"
        rx="3"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M3 10h18M8 3v4M16 3v4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  ),
  statutory: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
      <path
        d="M12 3l8 4v5c0 5-3.5 8.5-8 9-4.5-.5-8-4-8-9V7l8-4z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M9 12l2 2 4-4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  components: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
      <rect
        x="3"
        y="3"
        width="7"
        height="7"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="2"
      />
      <rect
        x="14"
        y="3"
        width="7"
        height="7"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="2"
      />
      <rect
        x="3"
        y="14"
        width="7"
        height="7"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="2"
      />
      <rect
        x="14"
        y="14"
        width="7"
        height="7"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="2"
      />
    </svg>
  ),
  claims: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
      <path
        d="M7 3h8l4 4v14H7V3z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M9 12h6M9 16h6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  ),
  structures: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
      <path
        d="M3 20V10M9 20V4M15 20v-7M21 20V8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  ),
  generate: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
      <path
        d="M12 2v4M12 18v4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M2 12h4M18 12h4M4.9 19.1l2.8-2.8M16.3 7.7l2.8-2.8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  ),
  records: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
      <path
        d="M4 4h16v16H4V4z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M8 9h8M8 13h8M8 17h5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  ),
  fnf: (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
      <path
        d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75M9 11a4 4 0 100-8 4 4 0 000 8z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
};

export default function Payroll() {
  const [tab, setTab] = useState(TABS[0].key);
  const [toast, setToast] = useState({ message: "", type: "" });
  const notify = (message, type = "success") => setToast({ message, type });
  const directory = useEmployeeDirectory();

  return (
    <div
      className="w-full min-w-0 max-w-full p-3 sm:p-6 lg:p-8 box-border"
      // overflowX "clip" hides sideways overflow without making this div a scroll container.
      // `contain: inline-size` stops wide children (tables) from stretching this
      // div / the parent layout, which is what caused the browser-level horizontal scrollbar.
      style={{ background: C.page, overflowX: "clip", contain: "inline-size" }}
    >
      <style>{`
        @keyframes payroll-spin { to { transform: rotate(360deg); } }
        @keyframes payroll-slideIn { from { transform: translateX(12px); opacity: 0; } to { transform: translateX(0); opacity: 1; } }
        @keyframes payroll-fadeUp { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
        .payroll-hide-scroll { scrollbar-width: none; -ms-overflow-style: none; }
        .payroll-hide-scroll::-webkit-scrollbar { display: none; }
      `}</style>

      <Toast
        message={toast.message}
        type={toast.type}
        onClose={() => setToast({ message: "", type: "" })}
      />

      <div className="max-w-[1200px] mx-auto min-w-0">
        <div className="mb-6 flex items-center gap-3">
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 12,
              flexShrink: 0,
              background: `linear-gradient(135deg, ${C.brand}, ${C.brandDark})`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              boxShadow: `0 6px 16px -6px ${C.brand}88`,
            }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <path
                d="M12 1v22M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"
                stroke="#fff"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div>
            <h1
              className="text-lg sm:text-xl lg:text-[22px]"
              style={{
                fontWeight: 800,
                margin: 0,
                color: C.text,
                letterSpacing: -0.3,
              }}
            >
              Payroll
            </h1>
            <p
              style={{
                fontSize: 13,
                color: C.muted,
                marginTop: 2,
                marginBottom: 0,
              }}
            >
              Configure policy, manage salary structures, and generate payslips
            </p>
          </div>
        </div>

        <div
          className="flex gap-1.5 mb-6 flex-wrap overflow-x-auto"
          style={{
            background: C.surface,
            border: `1px solid ${C.border}`,
            borderRadius: 14,
            padding: 6,
            boxShadow: "0 1px 2px rgba(42,26,22,0.04)",
          }}
        >
          {TABS.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className="whitespace-nowrap flex items-center gap-1.5"
                style={{
                  padding: "9px 14px",
                  border: "none",
                  cursor: "pointer",
                  fontSize: 13,
                  fontWeight: 700,
                  fontFamily: "inherit",
                  borderRadius: 10,
                  color: active ? "#fff" : C.muted,
                  background: active
                    ? `linear-gradient(135deg, ${C.brand}, ${C.brandDark})`
                    : "transparent",
                  boxShadow: active ? `0 4px 12px -4px ${C.brand}99` : "none",
                  transition: "background .18s, color .18s, box-shadow .18s",
                }}
                onMouseEnter={(e) => {
                  if (!active) e.currentTarget.style.background = C.brandLight;
                }}
                onMouseLeave={(e) => {
                  if (!active) e.currentTarget.style.background = "transparent";
                }}
              >
                <span style={{ display: "flex", opacity: active ? 1 : 0.7 }}>
                  {TAB_ICONS[t.key]}
                </span>
                {t.label}
              </button>
            );
          })}
        </div>

        <div key={tab} style={{ animation: "payroll-fadeUp .22s ease" }}>
          {tab === "payslipSetup" && <PayslipSetupTab notify={notify} />}
          {tab === "schedule" && <PayScheduleTab notify={notify} />}
          {tab === "statutory" && <StatutoryTab notify={notify} />}
          {tab === "components" && <ComponentsTab notify={notify} />}
          {tab === "claims" && <ClaimsTab notify={notify} />}
          {tab === "structures" && (
            <StructuresTab notify={notify} directory={directory} />
          )}
          {tab === "generate" && (
            <GenerateTab notify={notify} directory={directory} />
          )}
          {tab === "records" && (
            <RecordsTab notify={notify} directory={directory} />
          )}
          {tab === "fnf" && <FnFTab notify={notify} />}
        </div>
      </div>
    </div>
  );
}
