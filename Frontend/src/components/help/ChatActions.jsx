import { useCallback, useEffect, useState } from "react";

const TYPES = ["Travel", "Food", "Medical", "Internet", "Office Supplies", "Training", "Other"];
const wrap = "mt-2 rounded-xl border border-[#F4C0D1] bg-white p-3 text-xs space-y-2";
const field = "w-full border border-gray-200 rounded-lg px-2 py-1.5";
const primary = "px-3 py-1.5 rounded-lg bg-[#730042] text-white font-medium disabled:opacity-50";
const secondary = "px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 font-medium disabled:opacity-50";

const call = async (url, options = {}) => {
  const res = await fetch(url, { credentials: "include", ...options });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.success === false) throw new Error(body.message || "Something went wrong");
  return body;
};

export function ClaimForm({ api, data }) {
  const [form, setForm] = useState({
    reimbursementType: data.claimType || TYPES[0],
    amountClaimed: data.amount || "",
    expenseDate: data.expenseDate || "",
    description: "",
  });
  const [files, setFiles] = useState([]);
  const [agreed, setAgreed] = useState(false);
  const [state, setState] = useState({ busy: false, done: "", error: "" });
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const ready = form.amountClaimed > 0 && form.expenseDate && form.description.trim() && files.length > 0 && files.length <= 5 && agreed;

  const submit = async () => {
    setState({ busy: true, done: "", error: "" });
    const body = new FormData();
    Object.entries(form).forEach(([k, v]) => body.append(k, v));
    body.append("reimbursementPolicyAcknowledged", "true");
    files.forEach((f) => body.append("receipts", f));
    try {
      const out = await call(`${api}/reimbursement/${data.role}/apply`, { method: "POST", body });
      const claim = out.reimbursement || out.claim;
      setState({ busy: false, done: `Claim ${claim?.claimNumber || ""} submit ho gaya.`, error: "" });
    } catch (e) {
      setState({ busy: false, done: "", error: e.message });
    }
  };

  if (state.done) return <div className={wrap}>{state.done}</div>;

  return (
    <div className={wrap}>
      <select aria-label="Type" className={field} value={form.reimbursementType} onChange={set("reimbursementType")}>
        {TYPES.map((t) => <option key={t}>{t}</option>)}
      </select>
      <input aria-label="Amount" type="number" min="1" placeholder="Amount (₹)" className={field} value={form.amountClaimed} onChange={set("amountClaimed")} />
      <input aria-label="Expense date" type="date" className={field} value={form.expenseDate} onChange={set("expenseDate")} />
      <input aria-label="Description" placeholder="Description" maxLength={1000} className={field} value={form.description} onChange={set("description")} />
      <input aria-label="Bill" type="file" multiple accept="image/*,application/pdf" className={field} onChange={(e) => setFiles([...e.target.files])} />
      <label className="flex gap-2 text-gray-600">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        Ye claim company policy ke hisaab se sahi hai.
      </label>
      {state.error && <div className="text-red-600">{state.error}</div>}
      <button className={primary} disabled={!ready || state.busy} onClick={submit}>{state.busy ? "Submitting..." : "Submit claim"}</button>
    </div>
  );
}

function ClaimItem({ api, role, claim, canDecide, onDone }) {
  const [seen, setSeen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const decide = async (decision) => {
    setBusy(true);
    setError("");
    try {
      await call(`${api}/reimbursement/${role}/${decision}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: claim._id, reason }),
      });
      onDone(claim._id);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <div className={wrap}>
      <div className="font-semibold text-[#730042]">{claim.employeeName} · ₹{claim.amountClaimed}</div>
      <div className="text-gray-600">{claim.reimbursementType} · {new Date(claim.expenseDate).toLocaleDateString("en-IN")} · {claim.claimNumber}</div>
      <div className="text-gray-600">{claim.description}</div>
      <div className="flex flex-wrap gap-2">
        {[...(claim.receipts || []), ...(claim.supportingDocuments || [])].map((r, i) => (
          <a key={r.fileId || r.url} href={r.url} target="_blank" rel="noreferrer" onClick={() => setSeen(true)} className="underline text-[#9B2554]">
            {r.originalName || `Bill ${i + 1}`}
          </a>
        ))}
      </div>
      {canDecide && (
        <>
          <input aria-label="Reject reason" placeholder="Reject karne ka reason" className={field} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex gap-2">
            <button className={primary} disabled={busy || !seen} title={seen ? "" : "Pehle bill kholiye"} onClick={() => decide("approve")}>Approve</button>
            <button className={secondary} disabled={busy || reason.trim().length < 3} onClick={() => decide("reject")}>Reject</button>
          </div>
        </>
      )}
      {error && <div className="text-red-600">{error}</div>}
    </div>
  );
}

export function ClaimsReview({ api, data }) {
  const [claims, setClaims] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    call(`${api}/reimbursement/${data.role}/pending`)
      .then((j) => setClaims(j.reimbursements || []))
      .catch((e) => setError(e.message));
  }, [api, data.role]);

  const remove = useCallback((id) => setClaims((list) => list.filter((c) => c._id !== id)), []);

  if (error) return <div className={wrap}>{error}</div>;
  if (!claims) return <div className={wrap}>Loading...</div>;
  if (!claims.length) return <div className={wrap}>Koi pending claim nahi hai.</div>;
  return claims.map((c) => <ClaimItem key={c._id} api={api} role={data.role} claim={c} canDecide={data.canDecide} onDone={remove} />);
}

export function Reminders({ api, onPick, disabled }) {
  const [items, setItems] = useState([]);

  useEffect(() => {
    call(`${api}/chatbot/reminders`)
      .then((j) => setItems(j.items || []))
      .catch(() => setItems([]));
  }, [api]);

  return items.map((r) => (
    <button key={r.prompt} disabled={disabled} onClick={() => onPick(r.prompt)} className="w-full text-left text-xs px-3 py-2 rounded-xl border border-amber-200 bg-amber-50 text-amber-800">
      {r.text}
    </button>
  ));
}
