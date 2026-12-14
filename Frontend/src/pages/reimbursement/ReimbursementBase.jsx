import { useState, useMemo } from "react";
import * as XLSX from "xlsx";
import { useAuth } from "../../auth/store/getmeauth/getmeauth";
import { downloadCsv } from "../dashboard/Exportcsv";
import { DEPT_FULL_FORMS } from "../employee/EmployeeTable";

// ---------------------------------------------------------------------------
// Shared design tokens — mirrors pages/payroll/Payroll.jsx so this module
// doesn't introduce a visually inconsistent look.
// ---------------------------------------------------------------------------
const C = {
  brand: "#CD166E",
  brandDark: "#730042",
  brandLight: "rgba(205,22,110,0.08)",
  green: "#1D9E75",
  greenBg: "#e8f5e9",
  purple: "#6D28D9",
  purpleBg: "#EDE9FE",
  amber: "#BA7517",
  amberBg: "#faeeda",
  red: "#E24B4A",
  redBg: "#fcebeb",
  slate: "#6b7280",
  slateBg: "#f1f2f4",
  surface: "#ffffff",
  page: "#F9F8F2",
  border: "#ede5e0",
  text: "#2a1a16",
  muted: "#b0948a",
  mutedMid: "#c9bab5",
};

const TYPES = [
  "Travel",
  "Food",
  "Medical",
  "Internet",
  "Office Supplies",
  "Training",
  "Other",
];
const PAYMENT_METHODS = ["Bank Transfer", "UPI", "Cash", "Cheque"];

const STATUS_META = {
  draft: { label: "Draft", bg: C.slateBg, color: C.slate },
  submitted: { label: "Pending Review", bg: C.amberBg, color: C.amber },
  approved: { label: "Approved", bg: C.purpleBg, color: C.purple },
  rejected: { label: "Rejected", bg: C.redBg, color: C.red },
  paid: { label: "Paid", bg: C.greenBg, color: C.green },
};

function fmtMoney(n, currency = "INR") {
  const num = Number(n) || 0;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(num);
  } catch {
    return `${currency} ${num.toFixed(2)}`;
  }
}

function fmtDate(d) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function toLocalDateInput(d) {
  if (!d) return "";
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return "";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getErrorMessage(e) {
  return e?.response?.data?.message || e?.message || "Something went wrong";
}

function fmtDateTime(d) {
  if (!d) return "";
  return new Date(d).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function claimAmountSummary(claims) {
  const totals = claims.reduce((acc, claim) => {
    const currency = claim?.currency || "INR";
    acc[currency] = (acc[currency] || 0) + (Number(claim?.amountClaimed) || 0);
    return acc;
  }, {});
  const entries = Object.entries(totals);
  if (!entries.length) return fmtMoney(0, "INR");
  return entries
    .map(([currency, amount]) => fmtMoney(amount, currency))
    .join(" + ");
}

const CLAIM_CSV_COLUMNS = [
  { key: "claimNumber", label: "Claim Number" },
  { key: "employeeName", label: "Employee" },
  { key: "empid", label: "Employee ID" },
  { key: "submitterModel", label: "Submitted By Role" },
  { key: "department", label: "Department" },
  { key: "designation", label: "Designation" },
  { key: "reimbursementType", label: "Reimbursement Type" },
  { key: "description", label: "Description" },
  { key: "expenseDate", label: "Expense Date" },
  { key: "amountClaimed", label: "Amount Claimed" },
  { key: "currency", label: "Currency" },
  { key: "project", label: "Project / Client" },
  { key: "costCenter", label: "Cost Center" },
  { key: "paymentMethod", label: "Payment Method" },
  { key: "statusLabel", label: "Status" },
  { key: "submissionDate", label: "Submitted On" },
  { key: "approvedAt", label: "Approved On" },
  { key: "rejectedAt", label: "Rejected On" },
  { key: "paidAt", label: "Paid On" },
  { key: "approverComments", label: "Approver Comments" },
  { key: "rejectionReason", label: "Rejection Reason" },
  { key: "financeNotes", label: "Finance Notes" },
  { key: "paymentReference", label: "Payment Reference" },
  { key: "description", label: "Description" },
];

function buildClaimCsvRows(claims) {
  const sorted = [...claims].sort((a, b) => {
    const bd = new Date(b.expenseDate || b.createdAt || 0).getTime();
    const ad = new Date(a.expenseDate || a.createdAt || 0).getTime();
    return bd - ad;
  });

  const rows = sorted.map((claim) => ({
    claimNumber: claim.claimNumber || "",
    employeeName: claim.employeeName || "",
    empid: claim.empid || "",
    submitterModel: claim.submitterModel || "",
    department: DEPT_FULL_FORMS[claim.department] || claim.department || "",
    designation: claim.designation || "",
    reimbursementType: claim.reimbursementType || "",
    expenseDate: fmtDate(claim.expenseDate),
    amountClaimed: (Number(claim.amountClaimed) || 0).toFixed(2),
    currency: claim.currency || "INR",
    project: claim.project || "",
    costCenter: claim.costCenter || "",
    paymentMethod: claim.paymentMethod || "",
    statusLabel: STATUS_META[claim.status]?.label || claim.status || "",
    submissionDate: fmtDateTime(claim.submissionDate || claim.createdAt),
    approvedAt: fmtDateTime(claim.approvedAt),
    rejectedAt: fmtDateTime(claim.rejectedAt),
    paidAt: fmtDateTime(claim.paidAt),
    approverComments: claim.approverComments || "",
    rejectionReason: claim.rejectionReason || "",
    financeNotes: claim.financeNotes || "",
    paymentReference: claim.paymentReference || "",
    description: claim.description || "",
  }));

  const totalsByCurrency = sorted.reduce((acc, claim) => {
    const currency = claim.currency || "INR";
    acc[currency] = (acc[currency] || 0) + (Number(claim.amountClaimed) || 0);
    return acc;
  }, {});

  Object.entries(totalsByCurrency).forEach(([currency, total]) => {
    rows.push({
      claimNumber: "TOTAL",
      employeeName: "",
      empid: "",
      submitterModel: "",
      department: "",
      designation: "",
      reimbursementType: "",
      expenseDate: "",
      amountClaimed: total.toFixed(2),
      currency,
      project: "",
      costCenter: "",
      paymentMethod: "",
      statusLabel: `${sorted.length} claim${sorted.length === 1 ? "" : "s"}`,
      submissionDate: "",
      approvedAt: "",
      rejectedAt: "",
      paidAt: "",
      approverComments: "",
      rejectionReason: "",
      financeNotes: "",
      paymentReference: "",
      description: "",
    });
  });

  return rows;
}

const DEFAULT_CLAIM_FILTERS = {
  search: "",
  role: "",
  department: "",
  designation: "",
  type: "",
  paymentMethod: "",
  currency: "",
  amountMin: "",
  amountMax: "",
  dateFrom: "",
  dateTo: "",
  sortBy: "newest",
};

const SUBMITTER_ROLES = ["Employee", "Manager", "Admin"];

function getUniqueValues(claims, key) {
  return Array.from(
    new Set((claims || []).map((c) => c?.[key]).filter(Boolean)),
  ).sort((a, b) => String(a).localeCompare(String(b)));
}

function sortClaims(claims, sortBy) {
  const sorted = [...claims];
  switch (sortBy) {
    case "oldest":
      sorted.sort(
        (a, b) =>
          new Date(a.expenseDate || a.createdAt || 0) -
          new Date(b.expenseDate || b.createdAt || 0),
      );
      break;
    case "amount_desc":
      sorted.sort(
        (a, b) =>
          (Number(b.amountClaimed) || 0) - (Number(a.amountClaimed) || 0),
      );
      break;
    case "amount_asc":
      sorted.sort(
        (a, b) =>
          (Number(a.amountClaimed) || 0) - (Number(b.amountClaimed) || 0),
      );
      break;
    case "newest":
    default:
      sorted.sort(
        (a, b) =>
          new Date(b.expenseDate || b.createdAt || 0) -
          new Date(a.expenseDate || a.createdAt || 0),
      );
  }
  return sorted;
}

function applyClaimFilters(claims, filters) {
  const f = { ...DEFAULT_CLAIM_FILTERS, ...filters };
  const result = (claims || []).filter((c) => {
    if (f.search) {
      const q = f.search.trim().toLowerCase();
      const hay =
        `${c.employeeName || ""} ${c.empid || ""} ${c.claimNumber || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (f.role && c.submitterModel !== f.role) return false;
    if (f.department && c.department !== f.department) return false;
    if (f.designation && c.designation !== f.designation) return false;
    if (f.type && c.reimbursementType !== f.type) return false;
    if (f.paymentMethod && c.paymentMethod !== f.paymentMethod) return false;
    if (f.currency && (c.currency || "INR") !== f.currency) return false;

    const amount = Number(c.amountClaimed) || 0;
    if (
      f.amountMin !== "" &&
      f.amountMin != null &&
      amount < Number(f.amountMin)
    )
      return false;
    if (
      f.amountMax !== "" &&
      f.amountMax != null &&
      amount > Number(f.amountMax)
    )
      return false;

    if (f.dateFrom) {
      const d = new Date(c.expenseDate);
      if (isNaN(d) || d < new Date(f.dateFrom)) return false;
    }
    if (f.dateTo) {
      const d = new Date(c.expenseDate);
      const to = new Date(f.dateTo);
      to.setHours(23, 59, 59, 999);
      if (isNaN(d) || d > to) return false;
    }
    return true;
  });

  return sortClaims(result, f.sortBy);
}

function countActiveClaimFilters(filters) {
  const f = { ...DEFAULT_CLAIM_FILTERS, ...filters };
  let n = 0;
  if (f.search) n++;
  if (f.role) n++;
  if (f.department) n++;
  if (f.designation) n++;
  if (f.type) n++;
  if (f.paymentMethod) n++;
  if (f.currency) n++;
  if (f.amountMin !== "") n++;
  if (f.amountMax !== "") n++;
  if (f.dateFrom) n++;
  if (f.dateTo) n++;
  return n;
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
        animation: "reimb-spin 0.7s linear infinite",
        flexShrink: 0,
      }}
    />
  );
}

function StatusBadge({ status }) {
  const meta = STATUS_META[status] || STATUS_META.draft;
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "3px 10px",
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 600,
        background: meta.bg,
        color: meta.color,
        whiteSpace: "nowrap",
      }}
    >
      {meta.label}
    </span>
  );
}

function Btn({
  children,
  onClick,
  variant = "primary",
  disabled,
  loading,
  type = "button",
  style,
  ...rest
}) {
  const variants = {
    primary: {
      background: C.brand,
      color: "#fff",
      border: `1px solid ${C.brand}`,
    },
    outline: {
      background: "#fff",
      color: C.brand,
      border: `1px solid ${C.brand}`,
    },
    green: {
      background: C.green,
      color: "#fff",
      border: `1px solid ${C.green}`,
    },
    red: { background: C.red, color: "#fff", border: `1px solid ${C.red}` },
    ghost: {
      background: "transparent",
      color: C.text,
      border: `1px solid ${C.border}`,
    },
  };
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      {...rest}
      style={{
        ...variants[variant],
        padding: "8px 16px",
        borderRadius: 8,
        fontSize: 13,
        fontWeight: 600,
        cursor: disabled || loading ? "not-allowed" : "pointer",
        opacity: disabled ? 0.55 : 1,
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        transition: "opacity .15s",
        ...style,
      }}
    >
      {loading && (
        <Spinner
          color={
            variant === "outline" || variant === "ghost" ? C.brand : "#fff"
          }
        />
      )}
      {children}
    </button>
  );
}

function Field({ label, required, children }) {
  return (
    <label
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        fontSize: 13,
        color: C.text,
      }}
    >
      <span style={{ fontWeight: 600 }}>
        {label} {required && <span style={{ color: C.red }}>*</span>}
      </span>
      {children}
    </label>
  );
}

const inputStyle = {
  padding: "9px 12px",
  borderRadius: 8,
  border: `1px solid ${C.border}`,
  fontSize: 13,
  color: C.text,
  background: "#fff",
  outline: "none",
  width: "100%",
  boxSizing: "border-box",
};

function Modal({ title, onClose, children, width = 460 }) {
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(42,26,22,0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#fff",
          borderRadius: 14,
          width,
          maxWidth: "100%",
          maxHeight: "88vh",
          overflowY: "auto",
          padding: 24,
          boxShadow: "0 20px 60px rgba(42,26,22,0.25)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 16,
          }}
        >
          <h3 style={{ margin: 0, fontSize: 16, color: C.brandDark }}>
            {title}
          </h3>
          <button
            onClick={onClose}
            style={{
              background: "none",
              border: "none",
              fontSize: 18,
              cursor: "pointer",
              color: C.muted,
            }}
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function AttachmentChipList({ items, color, bg, onRemove }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 4 }}>
      {items.map((item, i) => (
        <span
          key={item.fileId || i}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            fontSize: 12,
            color,
            background: bg,
            padding: "4px 6px 4px 10px",
            borderRadius: 6,
          }}
        >
          <a
            href={item.url}
            target="_blank"
            rel="noreferrer"
            style={{ color, textDecoration: "none" }}
            title="Open attachment"
          >
            📎 {item.originalName || `File ${i + 1}`}
          </a>
          <button
            type="button"
            onClick={() => onRemove(item.fileId)}
            title="Remove attachment"
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              color,
              fontWeight: 700,
              fontSize: 13,
              lineHeight: 1,
              padding: 0,
            }}
          >
            ✕
          </button>
        </span>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Apply / Edit claim form
// ---------------------------------------------------------------------------
function ClaimForm({
  onSubmit,
  submitting,
  initial,
  onCancel,
  bankDetailsAvailable = true,
}) {
  const [form, setForm] = useState({
    reimbursementType: initial?.reimbursementType || "Travel",
    expenseDate: initial?.expenseDate ? initial.expenseDate.slice(0, 10) : "",
    amountClaimed: initial?.amountClaimed || "",
    currency: initial?.currency || "INR",
    description: initial?.description || "",
    project: initial?.project || "",
    costCenter: initial?.costCenter || "",
    paymentMethod: initial?.paymentMethod || "Bank Transfer",
    reimbursementPolicyAcknowledged:
      initial?.reimbursementPolicyAcknowledged || false,
  });
  const [receipts, setReceipts] = useState([]);
  const [supportingDocuments, setSupportingDocuments] = useState([]);
  const [existingReceipts, setExistingReceipts] = useState(
    initial?.receipts || [],
  );
  const [existingSupportingDocuments, setExistingSupportingDocuments] =
    useState(initial?.supportingDocuments || []);
  const [error, setError] = useState("");

  const update = (key) => (e) => {
    const val =
      e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [key]: val }));
    if (key === "reimbursementPolicyAcknowledged" && val) {
      setError("");
    }
  };

  const removeExistingReceipt = (fileId) =>
    setExistingReceipts((list) => list.filter((r) => r.fileId !== fileId));
  const removeExistingSupportingDocument = (fileId) =>
    setExistingSupportingDocuments((list) =>
      list.filter((r) => r.fileId !== fileId),
    );

  const buildFormData = (status) => {
    const fd = new FormData();
    Object.entries(form).forEach(([k, v]) => fd.append(k, v));
    fd.append("status", status);
    receipts.forEach((f) => fd.append("receipts", f));
    supportingDocuments.forEach((f) => fd.append("supportingDocuments", f));
    if (initial) {
      const removedReceiptIds = (initial.receipts || [])
        .filter((r) => !existingReceipts.some((e) => e.fileId === r.fileId))
        .map((r) => r.fileId)
        .filter(Boolean);
      const removedSupportingDocumentIds = (initial.supportingDocuments || [])
        .filter(
          (r) =>
            !existingSupportingDocuments.some((e) => e.fileId === r.fileId),
        )
        .map((r) => r.fileId)
        .filter(Boolean);
      if (removedReceiptIds.length)
        fd.append("removeReceiptIds", JSON.stringify(removedReceiptIds));
      if (removedSupportingDocumentIds.length)
        fd.append(
          "removeSupportingDocumentIds",
          JSON.stringify(removedSupportingDocumentIds),
        );
    }
    return fd;
  };

  const totalReceiptsAfterSave = existingReceipts.length + receipts.length;

  const handleSubmit = (status) => async () => {
    setError("");
    if (status === "submitted") {
      if (!bankDetailsAvailable) {
        setError(
          "Bank details is not available. Please add your bank details in Settings before submitting a reimbursement claim.",
        );
        return;
      }
      if (!form.expenseDate || !form.amountClaimed || !form.description) {
        setError("Expense date, amount, and description are required.");
        return;
      }
      if (totalReceiptsAfterSave === 0) {
        setError("Attach at least one receipt/invoice to submit.");
        return;
      }
      if (!form.reimbursementPolicyAcknowledged) {
        setError(
          "Please check the checkbox to acknowledge and agree to the company's reimbursement policy.",
        );
        return;
      }
    }
    try {
      await onSubmit(buildFormData(status), status);
    } catch (e) {
      setError(getErrorMessage(e));
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {!bankDetailsAvailable && (
        <div
          style={{
            background: C.amberBg,
            color: C.amber,
            padding: "10px 12px",
            borderRadius: 8,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          Bank details is not available. Please add your bank details in
          Settings before submitting a claim. You can still save this as a
          draft.
        </div>
      )}
      {error && (
        <div
          style={{
            background: C.redBg,
            color: C.red,
            padding: "8px 12px",
            borderRadius: 8,
            fontSize: 13,
          }}
        >
          {error}
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <Field label="Reimbursement Type" required>
          <select
            style={inputStyle}
            value={form.reimbursementType}
            onChange={update("reimbursementType")}
          >
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Expense Date" required>
          <input
            type="date"
            style={inputStyle}
            value={form.expenseDate}
            onChange={update("expenseDate")}
          />
        </Field>
        <Field label="Amount Claimed" required>
          <input
            type="number"
            min="0"
            step="0.01"
            style={inputStyle}
            value={form.amountClaimed}
            onChange={update("amountClaimed")}
            placeholder="0.00"
          />
        </Field>
        <Field label="Currency">
          <input
            style={inputStyle}
            value={form.currency}
            onChange={update("currency")}
            placeholder="INR"
          />
        </Field>
        <Field label="Project / Client">
          <input
            style={inputStyle}
            value={form.project}
            onChange={update("project")}
            placeholder="Optional"
          />
        </Field>
        <Field label="Cost Center">
          <input
            style={inputStyle}
            value={form.costCenter}
            onChange={update("costCenter")}
            placeholder="Optional"
          />
        </Field>
        <Field label="Preferred Payment Method">
          <select
            style={inputStyle}
            value={form.paymentMethod}
            onChange={update("paymentMethod")}
          >
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <Field label="Description / Purpose of Expense" required>
        <textarea
          style={{ ...inputStyle, minHeight: 70, resize: "vertical" }}
          value={form.description}
          onChange={update("description")}
          placeholder="What was this expense for?"
        />
      </Field>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
        <Field
          label="Upload Receipt(s) / Invoice(s)"
          required={!initial && existingReceipts.length === 0}
        >
          {existingReceipts.length > 0 && (
            <AttachmentChipList
              items={existingReceipts}
              color={C.brand}
              bg={C.brandLight}
              onRemove={removeExistingReceipt}
            />
          )}
          <input
            type="file"
            multiple
            accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"
            style={inputStyle}
            onChange={(e) => setReceipts(Array.from(e.target.files || []))}
          />
          {receipts.length > 0 && (
            <span style={{ fontSize: 12, color: C.muted }}>
              {receipts.length} new file(s) to add
            </span>
          )}
        </Field>
        <Field label="Supporting Documents">
          {existingSupportingDocuments.length > 0 && (
            <AttachmentChipList
              items={existingSupportingDocuments}
              color={C.purple}
              bg={C.purpleBg}
              onRemove={removeExistingSupportingDocument}
            />
          )}
          <input
            type="file"
            multiple
            accept="image/*,.pdf,.doc,.docx,.xls,.xlsx"
            style={inputStyle}
            onChange={(e) =>
              setSupportingDocuments(Array.from(e.target.files || []))
            }
          />
          {supportingDocuments.length > 0 && (
            <span style={{ fontSize: 12, color: C.muted }}>
              {supportingDocuments.length} new file(s) to add
            </span>
          )}
        </Field>
      </div>

      <label
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          fontSize: 13,
          color: C.text,
        }}
      >
        <input
          type="checkbox"
          checked={form.reimbursementPolicyAcknowledged}
          onChange={update("reimbursementPolicyAcknowledged")}
        />
        I acknowledge and agree to the company&apos;s reimbursement policy
      </label>

      <div
        style={{
          display: "flex",
          gap: 10,
          justifyContent: "flex-end",
          marginTop: 4,
        }}
      >
        {onCancel && (
          <Btn variant="ghost" onClick={onCancel}>
            Cancel
          </Btn>
        )}
        <Btn
          variant="outline"
          onClick={handleSubmit("draft")}
          loading={submitting === "draft"}
        >
          Save as Draft
        </Btn>
        <Btn
          variant="primary"
          onClick={handleSubmit("submitted")}
          loading={submitting === "submitted"}
          disabled={!bankDetailsAvailable}
        >
          Submit Claim
        </Btn>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Claim detail (read-only) — used inside modals for review / viewing
// ---------------------------------------------------------------------------
function ClaimDetail({ claim }) {
  const row = (label, value) =>
    value !== undefined && value !== null && value !== "" ? (
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          fontSize: 13,
          padding: "6px 0",
          borderBottom: `1px solid ${C.border}`,
        }}
      >
        <span style={{ color: C.muted }}>{label}</span>
        <span style={{ color: C.text, fontWeight: 600, textAlign: "right" }}>
          {value}
        </span>
      </div>
    ) : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      {row("Claim Number", claim.claimNumber)}
      {row("Employee", claim.employeeName)}
      {row("Employee ID", claim.empid)}
      {row("Department", DEPT_FULL_FORMS[claim.department] || claim.department)}
      {row("Designation", claim.designation)}
      {row("Email", claim.email)}
      {row(
        "Reporting Manager",
        claim.reportingManager
          ? `${claim.reportingManager.f_name} ${claim.reportingManager.l_name}`
          : null,
      )}
      {row(
        "Manager Contact",
        claim.reportingManager?.work_email ||
          claim.reportingManager?.personal_contact,
      )}
      {row("Type", claim.reimbursementType)}
      {row("Expense Date", fmtDate(claim.expenseDate))}
      {row("Amount", fmtMoney(claim.amountClaimed, claim.currency))}
      {row("Project / Client", claim.project)}
      {row("Cost Center", claim.costCenter)}
      {row("Payment Method", claim.paymentMethod)}
      {row("Submitted On", fmtDate(claim.submissionDate || claim.createdAt))}
      {(claim.bankAccount?.bankName || claim.bankAccount?.accountNumber) && (
        <div style={{ padding: "10px 0 4px" }}>
          <div
            style={{
              color: C.muted,
              fontSize: 13,
              marginBottom: 4,
              fontWeight: 600,
            }}
          >
            Bank Details
          </div>
          {row("Bank Name", claim.bankAccount?.bankName)}
          {row("Account Holder Name", claim.bankAccount?.accountHolderName)}
          {row("Account Number", claim.bankAccount?.accountNumber)}
          {row("IFSC Code", claim.bankAccount?.ifscCode)}
        </div>
      )}
      <div style={{ padding: "10px 0 6px", fontSize: 13 }}>
        <div style={{ color: C.muted, marginBottom: 4 }}>Description</div>
        <div style={{ color: C.text }}>{claim.description}</div>
      </div>
      {claim.receipts?.length > 0 && (
        <div style={{ padding: "8px 0" }}>
          <div style={{ color: C.muted, fontSize: 13, marginBottom: 6 }}>
            Receipts / Invoices
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {claim.receipts.map((r, i) => (
              <a
                key={i}
                href={r.url}
                target="_blank"
                rel="noreferrer"
                style={{
                  fontSize: 12,
                  color: C.brand,
                  background: C.brandLight,
                  padding: "4px 10px",
                  borderRadius: 6,
                  textDecoration: "none",
                }}
              >
                📎 {r.originalName || `Receipt ${i + 1}`}
              </a>
            ))}
          </div>
        </div>
      )}
      {claim.supportingDocuments?.length > 0 && (
        <div style={{ padding: "8px 0" }}>
          <div style={{ color: C.muted, fontSize: 13, marginBottom: 6 }}>
            Supporting Documents
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {claim.supportingDocuments.map((r, i) => (
              <a
                key={i}
                href={r.url}
                target="_blank"
                rel="noreferrer"
                style={{
                  fontSize: 12,
                  color: C.purple,
                  background: C.purpleBg,
                  padding: "4px 10px",
                  borderRadius: 6,
                  textDecoration: "none",
                }}
              >
                📎 {r.originalName || `Document ${i + 1}`}
              </a>
            ))}
          </div>
        </div>
      )}
      {claim.approverComments &&
        row("Approver Comments", claim.approverComments)}
      {claim.rejectionReason && row("Rejection Reason", claim.rejectionReason)}
      {claim.financeNotes && row("Finance Notes", claim.financeNotes)}
      {claim.paymentReference &&
        row("Payment Reference", claim.paymentReference)}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Claims table
// ---------------------------------------------------------------------------
function ClaimsTable({
  claims,
  onView,
  onEdit,
  onDelete,
  showSubmitter,
  showSerial = false,
  startIndex = 0,
  emptyText,
  selectable = false,
  selectedIds = [],
  onToggleClaim,
  onToggleAll,
}) {
  if (!claims?.length) {
    return (
      <div
        style={{
          padding: "48px 16px",
          textAlign: "center",
          color: C.muted,
          fontSize: 14,
        }}
      >
        {emptyText || "No reimbursement claims yet."}
      </div>
    );
  }
  return (
    <div style={{ overflowX: "auto" }}>
      <table
        style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}
      >
        <thead>
          <tr
            style={{
              textAlign: "left",
              color: C.brandDark,
              borderBottom: `1px solid ${C.border}`,
              background: "#F2EDFF",
            }}
          >
            {selectable && (
              <th style={{ padding: "10px 12px" }}>
                <input
                  type="checkbox"
                  aria-label="Select all visible claims"
                  checked={
                    claims.length > 0 &&
                    claims.every((claim) => selectedIds.includes(claim._id))
                  }
                  onChange={onToggleAll}
                />
              </th>
            )}
            {showSerial && <th style={{ padding: "10px 12px" }}>S.No</th>}
            <th style={{ padding: "10px 12px" }}>Claim #</th>
            {showSubmitter && (
              <th style={{ padding: "10px 12px" }}>Submitted By</th>
            )}
            <th style={{ padding: "10px 12px" }}>Type</th>
            <th style={{ padding: "10px 12px", minWidth: 240 }}>Description</th>
            <th style={{ padding: "10px 12px" }}>Expense Date</th>
            <th style={{ padding: "10px 12px" }}>Amount</th>
            <th style={{ padding: "10px 12px" }}>Status</th>
            <th style={{ padding: "10px 12px" }}></th>
          </tr>
        </thead>
        <tbody>
          {claims.map((c, rowIndex) => (
            <tr
              key={c._id}
              style={{
                borderBottom: `1px solid ${C.border}`,
                background: rowIndex % 2 ? "#fbfaff" : "#fff",
              }}
            >
              {selectable && (
                <td style={{ padding: "10px 12px" }}>
                  <input
                    type="checkbox"
                    aria-label={`Select claim ${c.claimNumber}`}
                    checked={selectedIds.includes(c._id)}
                    onChange={() => onToggleClaim(c._id)}
                  />
                </td>
              )}
              {showSerial && (
                <td style={{ padding: "10px 12px", color: C.muted }}>
                  {startIndex + rowIndex + 1}
                </td>
              )}
              <td
                style={{
                  padding: "10px 12px",
                  fontWeight: 600,
                  color: C.brandDark,
                }}
              >
                {c.claimNumber}
              </td>
              {showSubmitter && (
                <td style={{ padding: "10px 12px" }}>
                  {c.employeeName}
                  <div style={{ fontSize: 11, color: C.muted }}>
                    {c.submitterModel} · {c.empid}
                  </div>
                </td>
              )}
              <td style={{ padding: "10px 12px" }}>{c.reimbursementType}</td>
              <td
                style={{
                  padding: "10px 12px",
                  minWidth: 240,
                  maxWidth: 360,
                  whiteSpace: "normal",
                  lineHeight: 1.45,
                  color: C.text,
                }}
              >
                {c.description || "—"}
              </td>
              <td style={{ padding: "10px 12px" }}>{fmtDate(c.expenseDate)}</td>
              <td style={{ padding: "10px 12px", fontWeight: 600 }}>
                {fmtMoney(c.amountClaimed, c.currency)}
              </td>
              <td style={{ padding: "10px 12px" }}>
                <StatusBadge status={c.status} />
              </td>
              <td style={{ padding: "10px 12px", textAlign: "right" }}>
                <div style={{ display: "inline-flex", gap: 6 }}>
                  <Btn
                    variant="outline"
                    onClick={() => onView(c)}
                    style={{ padding: "5px 12px" }}
                  >
                    View
                  </Btn>
                  {(c.status === "draft" || c.status === "submitted") &&
                    onEdit && (
                      <Btn
                        variant="outline"
                        onClick={() => onEdit(c)}
                        style={{ padding: "5px 12px" }}
                      >
                        Edit
                      </Btn>
                    )}
                  {(c.status === "draft" || c.status === "submitted") &&
                    onDelete && (
                      <Btn
                        variant="red"
                        onClick={() => onDelete(c)}
                        style={{ padding: "5px 12px" }}
                      >
                        Delete
                      </Btn>
                    )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Filter bar
// ---------------------------------------------------------------------------
function FilterBar({ claims, filters, onChange }) {
  const roles = useMemo(() => {
    const extra = getUniqueValues(claims, "submitterModel").filter(
      (r) => !SUBMITTER_ROLES.includes(r),
    );
    return [...SUBMITTER_ROLES, ...extra];
  }, [claims]);
  const departments = useMemo(
    () => getUniqueValues(claims, "department"),
    [claims],
  );
  const designations = useMemo(
    () => getUniqueValues(claims, "designation"),
    [claims],
  );
  const currencies = useMemo(
    () => getUniqueValues(claims, "currency"),
    [claims],
  );
  const activeCount = countActiveClaimFilters(filters);

  const set = (key) => (e) => onChange({ ...filters, [key]: e.target.value });
  const selectStyle = { ...inputStyle, cursor: "pointer" };

  return (
    <div
      style={{
        background: C.slateBg,
        borderRadius: 12,
        border: `1px solid ${C.border}`,
        padding: 14,
        marginBottom: 16,
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <input
          style={{
            ...inputStyle,
            flex: "2 1 220px",
            minWidth: 200,
            background: "#fff",
          }}
          placeholder="Search by name, employee ID, or claim #"
          value={filters.search}
          onChange={set("search")}
        />
        <select
          style={{ ...selectStyle, flex: "1 1 140px", minWidth: 130 }}
          value={filters.role}
          onChange={set("role")}
        >
          <option value="">All Roles</option>
          {roles.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <select
          style={{ ...selectStyle, flex: "1 1 150px", minWidth: 140 }}
          value={filters.department}
          onChange={set("department")}
        >
          <option value="">All Departments</option>
          {departments.map((d) => (
            <option key={d} value={d}>
              {DEPT_FULL_FORMS[d] || d}
            </option>
          ))}
        </select>
        <select
          style={{ ...selectStyle, flex: "1 1 150px", minWidth: 140 }}
          value={filters.designation}
          onChange={set("designation")}
        >
          <option value="">All Designations</option>
          {designations.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <select
          style={{ ...selectStyle, flex: "1 1 150px", minWidth: 140 }}
          value={filters.type}
          onChange={set("type")}
        >
          <option value="">All Types</option>
          {TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select
          style={{ ...selectStyle, flex: "1 1 160px", minWidth: 150 }}
          value={filters.paymentMethod}
          onChange={set("paymentMethod")}
        >
          <option value="">All Payment Methods</option>
          {PAYMENT_METHODS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <select
          style={{ ...selectStyle, flex: "1 1 120px", minWidth: 110 }}
          value={filters.currency}
          onChange={set("currency")}
        >
          <option value="">All Currencies</option>
          {currencies.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <div
        style={{
          display: "flex",
          gap: 10,
          flexWrap: "wrap",
          alignItems: "flex-end",
        }}
      >
        <Field label="Amount Min">
          <input
            type="number"
            min="0"
            step="0.01"
            style={{ ...inputStyle, width: 110, background: "#fff" }}
            value={filters.amountMin}
            onChange={set("amountMin")}
            placeholder="0"
          />
        </Field>
        <Field label="Amount Max">
          <input
            type="number"
            min="0"
            step="0.01"
            style={{ ...inputStyle, width: 110, background: "#fff" }}
            value={filters.amountMax}
            onChange={set("amountMax")}
            placeholder="Any"
          />
        </Field>
        <Field label="Expense From">
          <input
            type="date"
            style={{ ...inputStyle, width: 150, background: "#fff" }}
            value={filters.dateFrom}
            onChange={set("dateFrom")}
          />
        </Field>
        <Field label="Expense To">
          <input
            type="date"
            style={{ ...inputStyle, width: 150, background: "#fff" }}
            value={filters.dateTo}
            onChange={set("dateTo")}
          />
        </Field>
        <Field label="Sort By">
          <select
            style={{ ...selectStyle, width: 170, background: "#fff" }}
            value={filters.sortBy}
            onChange={set("sortBy")}
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
            <option value="amount_desc">Amount: High to Low</option>
            <option value="amount_asc">Amount: Low to High</option>
          </select>
        </Field>
        <Btn
          variant="outline"
          onClick={() => onChange(DEFAULT_CLAIM_FILTERS)}
          style={{ background: "#fff", color: C.brand, height: 38 }}
        >
          Clear Filters{activeCount ? ` (${activeCount})` : ""}
        </Btn>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Decision modal — approve / reject / mark paid
// ---------------------------------------------------------------------------
function DecisionModal({
  claim,
  mode,
  onClose,
  onApprove,
  onReject,
  onMarkPaid,
  deciding,
}) {
  const [comments, setComments] = useState("");
  const [reason, setReason] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const [financeNotes, setFinanceNotes] = useState("");
  const [error, setError] = useState("");

  const run = async (fn) => {
    setError("");
    try {
      await fn();
      onClose();
    } catch (e) {
      setError(getErrorMessage(e));
    }
  };

  return (
    <Modal title={`Claim ${claim.claimNumber}`} onClose={onClose} width={520}>
      <ClaimDetail claim={claim} />
      {error && (
        <div
          style={{
            background: C.redBg,
            color: C.red,
            padding: "8px 12px",
            borderRadius: 8,
            fontSize: 13,
            marginTop: 14,
          }}
        >
          {error}
        </div>
      )}

      {mode === "review" && claim.status === "submitted" && (
        <div
          style={{
            marginTop: 18,
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <Field label="Comments (optional)">
            <textarea
              style={{ ...inputStyle, minHeight: 50 }}
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              placeholder="Approver comments"
            />
          </Field>
          <Field label="Rejection reason (required to reject)">
            <textarea
              style={{ ...inputStyle, minHeight: 50 }}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why is this being rejected?"
            />
          </Field>
          <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
            <Btn
              variant="red"
              loading={deciding === "reject"}
              onClick={() => run(() => onReject({ id: claim._id, reason }))}
            >
              Reject
            </Btn>
            <Btn
              variant="green"
              loading={deciding === "approve"}
              onClick={() => run(() => onApprove({ id: claim._id, comments }))}
              style={{
                background: C.brandDark,
                border: `1px solid ${C.brandDark}`,
              }}
            >
              Approve
            </Btn>
          </div>
        </div>
      )}

      {mode === "review" && claim.status === "approved" && onMarkPaid && (
        <div
          style={{
            marginTop: 18,
            display: "flex",
            flexDirection: "column",
            gap: 10,
          }}
        >
          <Field label="Payment Reference">
            <input
              style={inputStyle}
              value={paymentReference}
              onChange={(e) => setPaymentReference(e.target.value)}
              placeholder="UTR / transaction ID"
            />
          </Field>
          <Field label="Finance Notes">
            <textarea
              style={{ ...inputStyle, minHeight: 50 }}
              value={financeNotes}
              onChange={(e) => setFinanceNotes(e.target.value)}
              placeholder="Optional"
            />
          </Field>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <Btn
              variant="primary"
              loading={deciding === "paid"}
              onClick={() =>
                run(() =>
                  onMarkPaid({ id: claim._id, paymentReference, financeNotes }),
                )
              }
            >
              Mark as Paid
            </Btn>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Base page
// ---------------------------------------------------------------------------
export default function ReimbursementBase({
  roleLabel,
  canApply = true,
  myClaims,
  applyMutation,
  updateMutation,
  deleteMutation,
  enableBulkActions = false,
  reviewQueue,
}) {
  const [tab, setTab] = useState(canApply ? "apply" : "review");
  const [viewClaim, setViewClaim] = useState(null);
  const [viewIsReview, setViewIsReview] = useState(false);
  const [editClaim, setEditClaim] = useState(null);
  const [submitting, setSubmitting] = useState(null);
  const [deciding, setDeciding] = useState(null);
  const [bulkDecision, setBulkDecision] = useState(null);
  const [bulkReason, setBulkReason] = useState("");
  const [deleteConfirmation, setDeleteConfirmation] = useState(null);
  const [selectedClaimIds, setSelectedClaimIds] = useState([]);
  const [reviewFilter, setReviewFilter] = useState("submitted");
  const [banner, setBanner] = useState(null);
  const [isExportHovered, setIsExportHovered] = useState(false);
  const [reviewQueueFilters, setReviewQueueFilters] = useState(
    DEFAULT_CLAIM_FILTERS,
  );
  const [allClaimsFilters, setAllClaimsFilters] = useState(
    DEFAULT_CLAIM_FILTERS,
  );
  const [myClaimsFilters, setMyClaimsFilters] = useState({
    status: "",
    dateFrom: "",
    dateTo: "",
    search: "",
  });
  const [myClaimsPage, setMyClaimsPage] = useState(1);
  const [myClaimsPageSize, setMyClaimsPageSize] = useState(10);

  const { data: authData } = useAuth();
  const person =
    authData?.role === "employee"
      ? authData?.data?.employee
      : authData?.role === "manager"
        ? authData?.data?.manager
        : authData?.role === "admin"
          ? authData?.data?.user
          : authData?.role === "superadmin"
            ? authData?.data?.superAdmin
            : null;
  const bankDetailsAvailable = !!(
    person?.bank_name?.trim() &&
    person?.account_holder_name?.trim() &&
    person?.account_number?.trim() &&
    person?.ifsc_code?.trim()
  );

  const my = myClaims?.data?.reimbursements || [];
  const pending = reviewQueue?.pending?.data?.reimbursements || [];
  const all = reviewQueue?.all?.data?.reimbursements || [];

  const filteredMyClaims = useMemo(() => {
    const { status, dateFrom, dateTo, search } = myClaimsFilters;
    return my
      .filter((claim) => {
        if (status && claim.status !== status) return false;
        if (search) {
          const query = search.trim().toLowerCase();
          const haystack =
            `${claim.claimNumber || ""} ${claim.reimbursementType || ""}`.toLowerCase();
          if (!haystack.includes(query)) return false;
        }
        const expenseDate = toLocalDateInput(claim.expenseDate);
        if (dateFrom && (!expenseDate || expenseDate < dateFrom)) return false;
        if (dateTo && (!expenseDate || expenseDate > dateTo)) return false;
        return true;
      })
      .sort(
        (a, b) =>
          new Date(b.expenseDate || b.createdAt || 0) -
          new Date(a.expenseDate || a.createdAt || 0),
      );
  }, [my, myClaimsFilters]);
  const effectiveMyClaimsPageSize =
    myClaimsPageSize === "all"
      ? Math.max(filteredMyClaims.length, 1)
      : myClaimsPageSize;
  const myClaimsPageCount = Math.max(
    1,
    Math.ceil(filteredMyClaims.length / effectiveMyClaimsPageSize),
  );
  const safeMyClaimsPage = Math.min(myClaimsPage, myClaimsPageCount);
  const visibleMyClaims = filteredMyClaims.slice(
    (safeMyClaimsPage - 1) * effectiveMyClaimsPageSize,
    safeMyClaimsPage * effectiveMyClaimsPageSize,
  );
  const visibleMyClaimPageNumbers = Array.from(
    { length: Math.min(myClaimsPageCount, 5) },
    (_, index) =>
      Math.max(1, Math.min(safeMyClaimsPage - 2, myClaimsPageCount - 4)) +
      index,
  );
  const myClaimsPendingCount = my.filter(
    (claim) => claim.status === "submitted",
  ).length;
  const myClaimsApprovedCount = my.filter(
    (claim) => claim.status === "approved",
  ).length;

  const flash = (msg) => {
    setBanner(msg);
    setTimeout(() => setBanner(null), 3500);
  };

  const handleApply = async (formData, status) => {
    setSubmitting(status);
    try {
      await applyMutation.mutateAsync(formData);
      flash(
        status === "draft"
          ? "Saved as draft."
          : "Reimbursement claim submitted.",
      );
      setTab(canApply ? "mine" : "review");
    } finally {
      setSubmitting(null);
    }
  };

  const handleUpdate = async (formData, status) => {
    setSubmitting(status);
    try {
      await updateMutation.mutateAsync({ id: editClaim._id, data: formData });
      flash("Claim updated.");
      setEditClaim(null);
      setTab("mine");
    } finally {
      setSubmitting(null);
    }
  };

  const handleDelete = async (claim) => {
    setDeleteConfirmation(claim);
  };

  const confirmDelete = async () => {
    if (!deleteConfirmation) return;
    try {
      await deleteMutation.mutateAsync(deleteConfirmation._id);
      flash("Claim deleted.");
      setDeleteConfirmation(null);
    } catch (error) {
      flash(getErrorMessage(error));
    }
  };

  const statusFilteredAll = useMemo(() => {
    if (!reviewFilter) return all;
    return all.filter((c) => c.status === reviewFilter);
  }, [all, reviewFilter]);

  const filteredAll = useMemo(
    () => applyClaimFilters(statusFilteredAll, allClaimsFilters),
    [statusFilteredAll, allClaimsFilters],
  );
  const allClaimsActiveFilterCount = countActiveClaimFilters(allClaimsFilters);
  const allClaimsSummaryAmount = useMemo(
    () => claimAmountSummary(filteredAll),
    [filteredAll],
  );
  const selectedReviewLabel = reviewFilter
    ? STATUS_META[reviewFilter].label
    : "All";
  const allClaimsSummaryLabel = allClaimsActiveFilterCount
    ? `Filtered Total${selectedReviewLabel !== "All" ? ` (${selectedReviewLabel})` : ""}`
    : `${selectedReviewLabel} Total`;

  const filteredPending = useMemo(
    () => applyClaimFilters(pending, reviewQueueFilters),
    [pending, reviewQueueFilters],
  );

  const toggleClaimSelection = (id) =>
    setSelectedClaimIds((current) =>
      current.includes(id)
        ? current.filter((selectedId) => selectedId !== id)
        : [...current, id],
    );
  const toggleAllVisibleClaims = () => {
    const visibleIds = filteredPending.map((claim) => claim._id);
    const allSelected =
      visibleIds.length > 0 &&
      visibleIds.every((id) => selectedClaimIds.includes(id));
    setSelectedClaimIds((current) =>
      allSelected
        ? current.filter((id) => !visibleIds.includes(id))
        : [...new Set([...current, ...visibleIds])],
    );
  };
  const handleBulkDecision = async (decision, reason = "") => {
    if (!selectedClaimIds.length) return;
    const verb = decision === "approve" ? "approve" : "reject";
    setDeciding(`bulk-${decision}`);
    try {
      const mutation =
        decision === "approve"
          ? reviewQueue.bulkApprove
          : reviewQueue.bulkReject;
      const result = await mutation.mutateAsync({
        ids: selectedClaimIds,
        ...(decision === "reject" ? { reason } : {}),
      });
      flash(
        result.message ||
          `${selectedClaimIds.length} claims ${verb === "approve" ? "approved" : "rejected"}.`,
      );
      setSelectedClaimIds(
        (result.results || [])
          .filter((item) => !item.success)
          .map((item) => item.id),
      );
      setBulkDecision(null);
    } catch (error) {
      flash(error?.message || `Unable to ${verb} selected claims.`);
    } finally {
      setDeciding(null);
    }
  };

  const reviewBuckets = useMemo(
    () =>
      ["", "draft", "submitted", "approved", "rejected", "paid"].map(
        (status) => {
          const claims = status
            ? all.filter((claim) => claim.status === status)
            : all;
          return {
            key: status,
            label: status ? STATUS_META[status].label : "All",
            claims,
            count: claims.length,
            totalAmount: claimAmountSummary(claims),
          };
        },
      ),
    [all],
  );

  const selectedReviewBucket =
    reviewBuckets.find((bucket) => bucket.key === reviewFilter) ||
    reviewBuckets[0];

  const handleExportAllClaims = () => {
    if (!filteredAll.length) return;
    const safeLabel = selectedReviewBucket.label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-");
    const filename = `reimbursements-${safeLabel}-${new Date().toISOString().slice(0, 10)}.csv`;
    downloadCsv(filename, CLAIM_CSV_COLUMNS, buildClaimCsvRows(filteredAll));
    flash(`${selectedReviewBucket.label} claims exported.`);
  };

  const handleExportClaims = (claims, label) => {
    if (!claims.length) return;
    const safeLabel = label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const filename = `reimbursements-${safeLabel}-${new Date().toISOString().slice(0, 10)}.csv`;
    downloadCsv(filename, CLAIM_CSV_COLUMNS, buildClaimCsvRows(claims));
    flash(`${label} exported.`);
  };

  const handleExportMyClaims = () => {
    if (!filteredMyClaims.length) return;
    const exportRows = buildClaimCsvRows(filteredMyClaims);
    const worksheet = XLSX.utils.aoa_to_sheet([
      CLAIM_CSV_COLUMNS.map((column) => column.label),
      ...exportRows.map((row) =>
        CLAIM_CSV_COLUMNS.map((column) => row[column.key] ?? ""),
      ),
    ]);
    worksheet["!cols"] = CLAIM_CSV_COLUMNS.map((column) => ({
      wch: Math.max(14, column.label.length + 2),
    }));
    worksheet["!freeze"] = { xSplit: 0, ySplit: 1 };
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "My Claims");
    const dateStamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(workbook, `my-reimbursements-${dateStamp}.xlsx`);
    flash(
      `${filteredMyClaims.length} filtered claim${filteredMyClaims.length === 1 ? "" : "s"} exported.`,
    );
  };

  const tabBtn = (key, label) => (
    <button
      onClick={() => setTab(key)}
      style={{
        padding: "9px 18px",
        borderRadius: 999,
        border: `1px solid ${tab === key ? C.brand : C.border}`,
        background: tab === key ? C.brand : "#fff",
        color: tab === key ? "#fff" : C.text,
        fontSize: 13,
        fontWeight: 600,
        cursor: "pointer",
      }}
    >
      {label}
    </button>
  );

  return (
    <div
      style={{
        background: C.page,
        minHeight: "100vh",
        padding: "28px 32px",
        fontFamily: "inherit",
      }}
    >
      <style>{`@keyframes reimb-spin { to { transform: rotate(360deg); } }`}</style>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 22,
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 22, color: C.brandDark }}>
            Reimbursements
          </h1>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: C.muted }}>
            {roleLabel}
          </p>
        </div>
      </div>

      {banner && (
        <div
          style={{
            background: C.greenBg,
            color: C.green,
            padding: "10px 16px",
            borderRadius: 10,
            fontSize: 13,
            marginBottom: 16,
          }}
        >
          {banner}
        </div>
      )}

      <div
        style={{ display: "flex", gap: 10, marginBottom: 20, flexWrap: "wrap" }}
      >
        {canApply && tabBtn("apply", "Apply Claim")}
        {canApply && tabBtn("mine", "My Claims")}
        {reviewQueue &&
          tabBtn(
            "review",
            `Review Queue${pending.length ? ` (${pending.length})` : ""}`,
          )}
        {reviewQueue && tabBtn("all", "All Claims")}
      </div>

      <div
        style={{
          background: C.surface,
          borderRadius: 16,
          border: `1px solid ${C.border}`,
          padding: 22,
        }}
      >
        {tab === "apply" && canApply && (
          <ClaimForm
            onSubmit={handleApply}
            submitting={submitting}
            bankDetailsAvailable={bankDetailsAvailable}
          />
        )}

        {tab === "mine" && canApply && (
          <>
            {myClaims?.isLoading ? (
              <div style={{ padding: 40, textAlign: "center", color: C.muted }}>
                Loading…
              </div>
            ) : (
              <div
                style={{ display: "flex", flexDirection: "column", gap: 10 }}
              >
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                    gap: 12,
                    marginBottom: 8,
                  }}
                >
                  {[
                    {
                      label: "Total Claims",
                      value: my.length,
                      icon: "▤",
                      tint: "#F2EDFF",
                      accent: "#6D28D9",
                    },
                    {
                      label: "Pending / In Review",
                      value: myClaimsPendingCount,
                      icon: "◷",
                      tint: "#FFF5E8",
                      accent: "#B45309",
                    },
                    {
                      label: "Approved",
                      value: myClaimsApprovedCount,
                      icon: "✓",
                      tint: "#EAF8F0",
                      accent: "#16804A",
                    },
                    {
                      label: "Total Amount",
                      value: claimAmountSummary(my),
                      icon: "₹",
                      tint: "#F5EEFF",
                      accent: C.brandDark,
                    },
                  ].map((card) => (
                    <div
                      key={card.label}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        padding: "14px 16px",
                        borderRadius: 13,
                        border: `1px solid ${card.accent}22`,
                        background: card.tint,
                        minHeight: 72,
                      }}
                    >
                      <span
                        style={{
                          width: 42,
                          height: 42,
                          borderRadius: 50,
                          display: "grid",
                          placeItems: "center",
                          flexShrink: 0,
                          background: "#ffffffbb",
                          color: card.accent,
                          fontSize: 22,
                          fontWeight: 800,
                        }}
                      >
                        {card.icon}
                      </span>
                      <span style={{ minWidth: 0 }}>
                        <span
                          style={{
                            display: "block",
                            fontSize: 12,
                            color: C.muted,
                          }}
                        >
                          {card.label}
                        </span>
                        <strong
                          style={{
                            display: "block",
                            marginTop: 3,
                            color: C.text,
                            fontSize: card.label === "Total Amount" ? 16 : 20,
                            overflowWrap: "anywhere",
                          }}
                        >
                          {card.value}
                        </strong>
                      </span>
                    </div>
                  ))}
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-end",
                    gap: 10,
                    flexWrap: "wrap",
                    padding: 14,
                    border: `1px solid ${C.border}`,
                    borderRadius: 13,
                    background: "#FCFAFF",
                  }}
                >
                  <Field label="Status">
                    <select
                      style={{ ...inputStyle, width: 180, cursor: "pointer" }}
                      value={myClaimsFilters.status}
                      onChange={(e) => {
                        setMyClaimsFilters((current) => ({
                          ...current,
                          status: e.target.value,
                        }));
                        setMyClaimsPage(1);
                      }}
                    >
                      <option value="">All Statuses</option>
                      {Object.entries(STATUS_META).map(([status, meta]) => (
                        <option key={status} value={status}>
                          {meta.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Expense From">
                    <input
                      type="date"
                      style={{ ...inputStyle, width: 160 }}
                      value={myClaimsFilters.dateFrom}
                      onChange={(e) => {
                        setMyClaimsFilters((current) => ({
                          ...current,
                          dateFrom: e.target.value,
                        }));
                        setMyClaimsPage(1);
                      }}
                    />
                  </Field>
                  <Field label="Expense To">
                    <input
                      type="date"
                      style={{ ...inputStyle, width: 160 }}
                      value={myClaimsFilters.dateTo}
                      onChange={(e) => {
                        setMyClaimsFilters((current) => ({
                          ...current,
                          dateTo: e.target.value,
                        }));
                        setMyClaimsPage(1);
                      }}
                    />
                  </Field>
                  <Btn
                    variant="ghost"
                    disabled={
                      !myClaimsFilters.status &&
                      !myClaimsFilters.dateFrom &&
                      !myClaimsFilters.dateTo &&
                      !myClaimsFilters.search
                    }
                    onClick={() => {
                      setMyClaimsFilters({
                        status: "",
                        dateFrom: "",
                        dateTo: "",
                        search: "",
                      });
                      setMyClaimsPage(1);
                    }}
                    style={{ height: 38 }}
                  >
                    Clear Filters
                  </Btn>
                  <input
                    type="search"
                    aria-label="Search by claim number or type"
                    placeholder="Search by claim no., type..."
                    style={{
                      ...inputStyle,
                      width: 230,
                      height: 38,
                      marginLeft: "auto",
                    }}
                    value={myClaimsFilters.search}
                    onChange={(e) => {
                      setMyClaimsFilters((current) => ({
                        ...current,
                        search: e.target.value,
                      }));
                      setMyClaimsPage(1);
                    }}
                  />
                  <div style={{ marginLeft: "auto" }}>
                    <Btn
                      variant="outline"
                      onClick={handleExportMyClaims}
                      disabled={!filteredMyClaims.length}
                      style={{ background: "#fff", color: C.brand }}
                    >
                      Export Excel
                    </Btn>
                  </div>
                </div>
                <div style={{ fontSize: 12, color: C.muted }}>
                  Showing{" "}
                  {filteredMyClaims.length
                    ? (safeMyClaimsPage - 1) * effectiveMyClaimsPageSize + 1
                    : 0}
                  {filteredMyClaims.length
                    ? `–${Math.min(safeMyClaimsPage * effectiveMyClaimsPageSize, filteredMyClaims.length)}`
                    : ""}
                  {` of ${filteredMyClaims.length} filtered claim${filteredMyClaims.length === 1 ? "" : "s"}`}
                </div>
                <ClaimsTable
                  claims={visibleMyClaims}
                  showSerial
                  startIndex={
                    (safeMyClaimsPage - 1) * effectiveMyClaimsPageSize
                  }
                  onView={(c) => {
                    setViewClaim(c);
                    setViewIsReview(false);
                  }}
                  onEdit={(c) => setEditClaim(c)}
                  onDelete={handleDelete}
                  emptyText={
                    my.length
                      ? "No claims match your filters."
                      : "You haven't submitted any claims yet."
                  }
                />
                {filteredMyClaims.length > 0 && (
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 12,
                      flexWrap: "wrap",
                      borderTop: `1px solid ${C.border}`,
                      paddingTop: 12,
                    }}
                  >
                    <label
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                        fontSize: 12,
                        color: C.muted,
                      }}
                    >
                      Rows per page
                      <select
                        style={{ ...inputStyle, width: 82, padding: "6px 8px" }}
                        value={myClaimsPageSize}
                        onChange={(e) => {
                          setMyClaimsPageSize(
                            e.target.value === "all"
                              ? "all"
                              : Number(e.target.value),
                          );
                          setMyClaimsPage(1);
                        }}
                      >
                        {[10, 50, 100].map((size) => (
                          <option key={size} value={size}>
                            {size}
                          </option>
                        ))}
                        <option value="all">All</option>
                      </select>
                    </label>
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <span style={{ fontSize: 12, color: C.muted }}>
                        Page {safeMyClaimsPage} of {myClaimsPageCount}
                      </span>
                      <Btn
                        variant="ghost"
                        disabled={safeMyClaimsPage <= 1}
                        onClick={() =>
                          setMyClaimsPage((page) => Math.max(1, page - 1))
                        }
                        style={{ padding: "6px 10px" }}
                      >
                        Previous
                      </Btn>
                      {visibleMyClaimPageNumbers.map((page) => (
                        <button
                          key={page}
                          onClick={() => setMyClaimsPage(page)}
                          aria-current={
                            safeMyClaimsPage === page ? "page" : undefined
                          }
                          style={{
                            minWidth: 32,
                            height: 32,
                            borderRadius: 8,
                            border: `1px solid ${safeMyClaimsPage === page ? C.brandDark : C.border}`,
                            color: safeMyClaimsPage === page ? "#fff" : C.text,
                            background:
                              safeMyClaimsPage === page ? C.brandDark : "#fff",
                            cursor: "pointer",
                            fontWeight: 700,
                          }}
                        >
                          {page}
                        </button>
                      ))}
                      <Btn
                        variant="ghost"
                        disabled={safeMyClaimsPage >= myClaimsPageCount}
                        onClick={() =>
                          setMyClaimsPage((page) =>
                            Math.min(myClaimsPageCount, page + 1),
                          )
                        }
                        style={{ padding: "6px 10px" }}
                      >
                        Next
                      </Btn>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {tab === "review" && reviewQueue && (
          <>
            {reviewQueue.pending?.isLoading ? (
              <div style={{ padding: 40, textAlign: "center", color: C.muted }}>
                Loading…
              </div>
            ) : (
              <div
                style={{ display: "flex", flexDirection: "column", gap: 10 }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 12,
                    flexWrap: "wrap",
                  }}
                >
                  <span style={{ fontSize: 12, color: C.muted }}>
                    Showing {filteredPending.length} of {pending.length} pending
                    claim{pending.length === 1 ? "" : "s"}
                  </span>
                  <Btn
                    variant="outline"
                    onClick={() =>
                      handleExportClaims(filteredPending, "review-queue")
                    }
                    disabled={!filteredPending.length}
                    style={{ background: "#fff", color: C.brand }}
                  >
                    Export CSV
                  </Btn>
                </div>
                <FilterBar
                  claims={pending}
                  filters={reviewQueueFilters}
                  onChange={(filters) => {
                    setReviewQueueFilters(filters);
                    setSelectedClaimIds([]);
                  }}
                />
                {enableBulkActions && (
                  <div
                    style={{
                      display: "flex",
                      gap: 8,
                      alignItems: "center",
                      flexWrap: "wrap",
                    }}
                  >
                    <span style={{ fontSize: 12, color: C.muted }}>
                      {selectedClaimIds.length} selected
                    </span>
                    <Btn
                      disabled={selectedClaimIds.length < 2 || !!deciding}
                      onClick={() => {
                        setBulkReason("");
                        setBulkDecision("approve");
                      }}
                      style={{
                        background: C.brandDark,
                        border: `1px solid ${C.brandDark}`,
                      }}
                    >
                      Bulk Approve
                    </Btn>
                    <Btn
                      variant="red"
                      disabled={selectedClaimIds.length < 2 || !!deciding}
                      onClick={() => {
                        setBulkReason("");
                        setBulkDecision("reject");
                      }}
                    >
                      Bulk Reject
                    </Btn>
                    {selectedClaimIds.length > 0 && (
                      <Btn
                        variant="ghost"
                        onClick={() => setSelectedClaimIds([])}
                      >
                        Clear selection
                      </Btn>
                    )}
                  </div>
                )}
                <ClaimsTable
                  claims={filteredPending}
                  onView={(c) => {
                    setViewClaim(c);
                    setViewIsReview(true);
                  }}
                  showSubmitter
                  emptyText="Nothing pending review right now."
                  selectable={enableBulkActions}
                  selectedIds={selectedClaimIds}
                  onToggleClaim={toggleClaimSelection}
                  onToggleAll={toggleAllVisibleClaims}
                />
              </div>
            )}
          </>
        )}

        {tab === "all" && reviewQueue && (
          <>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                marginBottom: 16,
                flexWrap: "wrap",
              }}
            >
              <Btn
                variant="outline"
                onClick={handleExportAllClaims}
                disabled={!filteredAll.length || reviewQueue.all?.isLoading}
                onMouseEnter={() => setIsExportHovered(true)}
                onMouseLeave={() => setIsExportHovered(false)}
                style={{
                  background: isExportHovered ? C.brand : "#fff",
                  color: isExportHovered ? "#fff" : C.brand,
                }}
              >
                Export CSV
              </Btn>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  flexWrap: "wrap",
                  marginLeft: "auto",
                }}
              >
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: C.brandDark,
                    background: C.brandLight,
                    padding: "7px 12px",
                    borderRadius: 999,
                  }}
                >
                  {allClaimsSummaryLabel}: {allClaimsSummaryAmount}
                </span>
                <span style={{ fontSize: 12, color: C.muted }}>
                  {filteredAll.length} claim
                  {filteredAll.length === 1 ? "" : "s"}
                </span>
              </div>
            </div>
            <div
              style={{
                display: "flex",
                gap: 8,
                marginBottom: 12,
                flexWrap: "wrap",
              }}
            >
              {["", "draft", "submitted", "approved", "rejected", "paid"].map(
                (s) => (
                  <button
                    key={s || "any"}
                    onClick={() => setReviewFilter(s)}
                    style={{
                      padding: "5px 12px",
                      borderRadius: 999,
                      fontSize: 12,
                      fontWeight: 600,
                      border: `1px solid ${reviewFilter === s ? C.brand : C.border}`,
                      background: reviewFilter === s ? C.brandLight : "#fff",
                      color: reviewFilter === s ? C.brandDark : C.muted,
                      cursor: "pointer",
                    }}
                  >
                    {s ? STATUS_META[s].label : "All"}
                  </button>
                ),
              )}
            </div>
            <div style={{ fontSize: 12, color: C.muted, marginBottom: 8 }}>
              Showing {filteredAll.length} of {statusFilteredAll.length} claim
              {statusFilteredAll.length === 1 ? "" : "s"}
            </div>
            <FilterBar
              claims={statusFilteredAll}
              filters={allClaimsFilters}
              onChange={setAllClaimsFilters}
            />
            {reviewQueue.all?.isLoading ? (
              <div style={{ padding: 40, textAlign: "center", color: C.muted }}>
                Loading…
              </div>
            ) : (
              <ClaimsTable
                claims={filteredAll}
                onView={(c) => {
                  setViewClaim(c);
                  setViewIsReview(true);
                }}
                showSubmitter
                emptyText="No claims found."
              />
            )}
          </>
        )}
      </div>

      {viewClaim && !viewIsReview && (
        <Modal
          title={`Claim ${viewClaim.claimNumber}`}
          onClose={() => {
            setViewClaim(null);
            setViewIsReview(false);
          }}
          width={520}
        >
          <ClaimDetail claim={viewClaim} />
          {(viewClaim.status === "draft" ||
            viewClaim.status === "submitted") && (
            <div
              style={{
                display: "flex",
                gap: 10,
                justifyContent: "flex-end",
                marginTop: 16,
              }}
            >
              <Btn
                variant="red"
                onClick={() => {
                  handleDelete(viewClaim);
                  setViewClaim(null);
                }}
              >
                Delete
              </Btn>
              <Btn
                variant="outline"
                onClick={() => {
                  setEditClaim(viewClaim);
                  setViewClaim(null);
                }}
              >
                Edit &amp; Submit
              </Btn>
            </div>
          )}
        </Modal>
      )}

      {deleteConfirmation && (
        <Modal
          title="Delete reimbursement claim?"
          onClose={() => setDeleteConfirmation(null)}
          width={440}
        >
          <p
            style={{
              margin: "0 0 20px",
              color: C.text,
              fontSize: 14,
              lineHeight: 1.5,
            }}
          >
            Delete claim <strong>{deleteConfirmation.claimNumber}</strong>? This
            action cannot be undone.
          </p>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <Btn variant="ghost" onClick={() => setDeleteConfirmation(null)}>
              Cancel
            </Btn>
            <Btn
              variant="red"
              loading={deleteMutation?.isPending}
              onClick={confirmDelete}
            >
              Delete Claim
            </Btn>
          </div>
        </Modal>
      )}

      {bulkDecision && (
        <Modal
          title={
            bulkDecision === "approve"
              ? "Approve selected claims?"
              : "Reject selected claims?"
          }
          onClose={() => {
            if (!deciding) setBulkDecision(null);
          }}
          width={460}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <p
              style={{
                margin: 0,
                color: C.text,
                fontSize: 14,
                lineHeight: 1.5,
              }}
            >
              {bulkDecision === "approve" ? "Approve" : "Reject"}{" "}
              {selectedClaimIds.length} selected claim
              {selectedClaimIds.length === 1 ? "" : "s"}?
            </p>
            {bulkDecision === "reject" && (
              <Field label="Rejection reason (optional)">
                <textarea
                  style={{ ...inputStyle, minHeight: 82, resize: "vertical" }}
                  value={bulkReason}
                  onChange={(e) => setBulkReason(e.target.value)}
                  placeholder="This reason will be added to each selected claim."
                />
              </Field>
            )}
            <div
              style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}
            >
              <Btn
                variant="ghost"
                disabled={!!deciding}
                onClick={() => setBulkDecision(null)}
              >
                Cancel
              </Btn>
              <Btn
                variant={bulkDecision === "approve" ? "green" : "red"}
                loading={deciding === `bulk-${bulkDecision}`}
                onClick={() => handleBulkDecision(bulkDecision, bulkReason)}
                style={
                  bulkDecision === "approve"
                    ? {
                        background: C.brandDark,
                        border: `1px solid ${C.brandDark}`,
                      }
                    : undefined
                }
              >
                {bulkDecision === "approve"
                  ? "Approve Claims"
                  : "Reject Claims"}
              </Btn>
            </div>
          </div>
        </Modal>
      )}

      {viewClaim && viewIsReview && reviewQueue && (
        <DecisionModal
          claim={viewClaim}
          mode="review"
          onClose={() => {
            setViewClaim(null);
            setViewIsReview(false);
          }}
          onApprove={async (payload) => {
            setDeciding("approve");
            try {
              await reviewQueue.approve.mutateAsync(payload);
              flash("Claim approved.");
            } finally {
              setDeciding(null);
            }
          }}
          onReject={async (payload) => {
            setDeciding("reject");
            try {
              await reviewQueue.reject.mutateAsync(payload);
              flash("Claim rejected.");
            } finally {
              setDeciding(null);
            }
          }}
          onMarkPaid={
            reviewQueue.markPaid
              ? async (payload) => {
                  setDeciding("paid");
                  try {
                    await reviewQueue.markPaid.mutateAsync(payload);
                    flash("Claim marked as paid.");
                  } finally {
                    setDeciding(null);
                  }
                }
              : null
          }
          deciding={deciding}
        />
      )}

      {editClaim && (
        <Modal
          title={`Edit ${editClaim.claimNumber}`}
          onClose={() => setEditClaim(null)}
          width={560}
        >
          <ClaimForm
            initial={editClaim}
            onSubmit={handleUpdate}
            submitting={submitting}
            onCancel={() => setEditClaim(null)}
            bankDetailsAvailable={bankDetailsAvailable}
          />
        </Modal>
      )}
    </div>
  );
}
