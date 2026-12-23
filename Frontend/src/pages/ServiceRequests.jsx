import { useCallback, useEffect, useState } from "react";
import axios from "axios";

const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || "http://localhost:5000/", withCredentials: true });
const empty = { kind: "asset", item: "", startKey: "", endKey: "", reason: "" };
const label = { on_duty: "On-duty", asset: "Asset", document: "Document" };
const summary = (r) => (r.kind === "on_duty" ? `${r.startKey}${r.endKey !== r.startKey ? ` to ${r.endKey}` : ""}` : r.item);

export default function ServiceRequests() {
  const [form, setForm] = useState(empty);
  const [data, setData] = useState({ mine: [], pending: [], role: "" });
  const [msg, setMsg] = useState("");

  const load = useCallback(() => api.get("service-requests").then((r) => setData(r.data)).catch((e) => setMsg(e.response?.data?.message || "Could not load")), []);
  useEffect(() => { load(); }, [load]);

  const run = async (request, done) => {
    try {
      await request();
      setMsg(done);
      load();
    } catch (e) {
      setMsg(e.response?.data?.message || "Something went wrong");
    }
  };

  const input = (key, type, placeholder) => (
    <input aria-label={placeholder} type={type} placeholder={placeholder} className="border rounded p-2" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
  );

  const row = (r, actions) => (
    <li key={r._id} className="border rounded p-3 flex flex-wrap gap-3 items-center">
      <span>{actions && <b>{r.requester?.f_name} {r.requester?.l_name} · </b>}{label[r.kind]} · {summary(r)}{r.reason && ` · ${r.reason}`}</span>
      {actions ? ["approve", "reject"].map((d) => (
        <button key={d} className="border rounded px-3 py-1 capitalize" onClick={() => run(() => api.put(`service-requests/${r._id}`, { decision: d }), "Saved")}>{d}</button>
      )) : <b className="capitalize">{r.status}</b>}
    </li>
  );

  return (
    <div className="max-w-3xl mx-auto p-4 space-y-4">
      <h1 className="text-xl font-semibold">Requests</h1>
      {msg && <p role="status">{msg}</p>}
      {data.role && data.role !== "SuperAdmin" && (
        <div className="grid gap-2 sm:grid-cols-2">
          <select aria-label="Request type" className="border rounded p-2" value={form.kind} onChange={(e) => setForm({ ...empty, kind: e.target.value })}>
            {Object.entries(label).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          {form.kind === "on_duty" ? <>{input("startKey", "date", "From")}{input("endKey", "date", "To")}</> : input("item", "text", form.kind === "asset" ? "Which asset" : "Which document")}
          {input("reason", "text", "Reason")}
          <button className="border rounded p-2 sm:col-span-2" onClick={() => run(async () => { await api.post("service-requests", form); setForm(empty); }, "Request sent")}>Send request</button>
        </div>
      )}
      {data.role && data.role !== "User" && (<><h2 className="font-semibold">Pending approvals</h2><ul className="space-y-2">{data.pending.map((r) => row(r, true))}</ul></>)}
      {data.role && data.role !== "SuperAdmin" && (<><h2 className="font-semibold">My requests</h2><ul className="space-y-2">{data.mine.map((r) => row(r, false))}</ul></>)}
    </div>
  );
}
