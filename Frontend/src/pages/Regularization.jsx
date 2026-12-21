import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import axios from "axios";

const api = axios.create({ baseURL: import.meta.env.VITE_API_URL || "http://localhost:5000/", withCredentials: true });
const empty = { date: "", checkIn: "", checkOut: "", reason: "" };
const time = (d) => new Date(d).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

export default function Regularization() {
  const { role } = useParams();
  const [form, setForm] = useState(empty);
  const [data, setData] = useState({ mine: [], pending: [] });
  const [msg, setMsg] = useState("");

  const load = useCallback(() => api.get(`regularization/${role}`).then((r) => setData(r.data)).catch((e) => setMsg(e.response?.data?.message || "Could not load")), [role]);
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

  const row = (r, actions) => (
    <li key={r._id} className="border rounded p-3 flex flex-wrap gap-3 items-center">
      <span>{actions && <b>{r.requester?.f_name} {r.requester?.l_name} · </b>}{r.dateKey} · {time(r.checkIn)} – {time(r.checkOut)}{new Date(r.checkOut).toDateString() !== new Date(r.checkIn).toDateString() && " (next day)"} · {r.reason}</span>
      {actions ? ["approve", "reject"].map((d) => (
        <button key={d} className="border rounded px-3 py-1 capitalize" onClick={() => run(() => api.put(`regularization/${role}/${r._id}`, { decision: d }), "Saved")}>{d}</button>
      )) : <b className="capitalize">{r.status}</b>}
    </li>
  );

  return (
    <div className="max-w-3xl mx-auto p-4 space-y-4">
      <h1 className="text-xl font-semibold">Attendance Regularization</h1>
      {msg && <p role="status">{msg}</p>}
      {role !== "superadmin" && (
        <div className="grid gap-2 sm:grid-cols-4">
          {["date", "checkIn", "checkOut", "reason"].map((k) => (
            <input key={k} aria-label={k} placeholder={k} className="border rounded p-2" type={k === "date" ? "date" : k === "reason" ? "text" : "time"} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
          ))}
          <button className="border rounded p-2 sm:col-span-4" onClick={() => run(async () => { await api.post(`regularization/${role}`, form); setForm(empty); }, "Request sent")}>Send request</button>
        </div>
      )}
      {role !== "employee" && (<><h2 className="font-semibold">Pending approvals</h2><ul className="space-y-2">{data.pending.map((r) => row(r, true))}</ul></>)}
      {role !== "superadmin" && (<><h2 className="font-semibold">My requests</h2><ul className="space-y-2">{data.mine.map((r) => row(r, false))}</ul></>)}
    </div>
  );
}
