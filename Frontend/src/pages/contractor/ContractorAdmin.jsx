import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { FaCheckSquare, FaRegSquare, FaDownload, FaSearch } from "react-icons/fa";
import {
  useContractors,
  useContractor,
  useUpdateChecklistItem,
  useRenewContract,
  useConvertContractor,
  useGenerateContractorInvoice,
  useAgreements,
  useSendAgreement,
  useVoidAgreement,
  useAdminInvoices,
  usePayoutSummary,
  useApproveInvoiceAdmin,
  useRejectInvoiceAdmin,
  usePayInvoice,
} from "../../auth/server-state/contractor/contractor.hook";
import {
  downloadAgreementPdfAdmin,
  downloadCompletionLetter,
  exportInvoicesCsv,
  previewAgreement,
} from "../../auth/api/contractor/contractor.api";
import {
  Btn,
  DaysLeftPill,
  Empty,
  Field,
  Modal,
  ProgressBar,
  StatCard,
  StatusPill,
  Tabs,
  RATE_LABEL,
  downloadBlob,
  errMsg,
  fmtDate,
  fmtMoney,
  fullName,
  inputCls,
} from "./contractorShared";

const UNIT_LABEL = { hourly: "hours", daily: "days", monthly: "months", fixed: "milestone" };
const ENDED = ["expired", "ended", "terminated"];

const previousMonth = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  return [
    new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10),
    new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10),
  ];
};

const run = (mutation, payload, successMsg, onDone) =>
  mutation.mutate(payload, {
    onSuccess: (res) => {
      toast.success(res?.message || successMsg);
      onDone?.(res);
    },
    onError: (e) => toast.error(errMsg(e)),
  });

function RenewModal({ contractor, onClose }) {
  const renew = useRenewContract();
  const c = contractor.contract || {};
  const [f, setF] = useState({
    endDate: "",
    startDate: "",
    rateType: c.rateType || "monthly",
    rate: c.rate ?? "",
    tdsPercent: c.tdsPercent ?? 10,
    scope: c.scope || "",
    note: "",
    sendAgreement: true,
  });
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  const submit = () =>
    run(
      renew,
      {
        id: contractor._id,
        endDate: f.endDate,
        ...(f.startDate && { startDate: f.startDate }),
        rateType: f.rateType,
        rate: Number(f.rate),
        tdsPercent: Number(f.tdsPercent),
        scope: f.scope,
        note: f.note,
        sendAgreement: f.sendAgreement,
      },
      "Contract renewed",
      onClose
    );

  return (
    <Modal
      title={`Renew contract: ${fullName(contractor)}`}
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn variant="accent" disabled={!f.endDate || !f.rate || renew.isPending} onClick={submit}>Renew contract</Btn>
        </>
      }
    >
      <p className="mb-3 text-xs text-[#993556]">
        Current term: {fmtDate(c.startDate)} to {fmtDate(c.endDate)}. The new term starts the day after the current end date unless you set a start date.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="New end date *"><input type="date" value={f.endDate} onChange={set("endDate")} className={inputCls} /></Field>
        <Field label="New start date (optional)"><input type="date" value={f.startDate} onChange={set("startDate")} className={inputCls} /></Field>
        <Field label="Rate type">
          <select value={f.rateType} onChange={set("rateType")} className={inputCls}>
            <option value="hourly">Hourly</option>
            <option value="daily">Daily</option>
            <option value="monthly">Monthly</option>
            <option value="fixed">Fixed fee</option>
          </select>
        </Field>
        <Field label="Rate (₹)"><input type="number" min="0" value={f.rate} onChange={set("rate")} className={inputCls} /></Field>
        <Field label="TDS %"><input type="number" min="0" max="30" value={f.tdsPercent} onChange={set("tdsPercent")} className={inputCls} /></Field>
        <Field label="Note (internal)"><input value={f.note} onChange={set("note")} className={inputCls} /></Field>
        <Field label="Scope of work" span2><textarea rows={3} value={f.scope} onChange={set("scope")} className={inputCls} /></Field>
      </div>
      <label className="mt-3 flex items-center gap-2 text-xs text-[#730042]">
        <input type="checkbox" checked={f.sendAgreement} onChange={set("sendAgreement")} />
        Send a renewal addendum for e-signature
      </label>
    </Modal>
  );
}

function ConvertModal({ contractor, onClose }) {
  const convert = useConvertContractor();
  const [f, setF] = useState({
    designation: contractor.designation || "",
    department: contractor.department || "",
    employeeType: "Regular Employee",
    date_of_joining: new Date().toISOString().slice(0, 10),
  });
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  return (
    <Modal
      title={`Convert to employee: ${fullName(contractor)}`}
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn
            variant="accent"
            disabled={convert.isPending}
            onClick={() => run(convert, { id: contractor._id, ...f }, "Converted to employee", onClose)}
          >
            Convert
          </Btn>
        </>
      }
    >
      <p className="mb-3 rounded-lg bg-[#FAEEDA] p-3 text-xs text-[#633806]">
        All existing data stays. Leave balance and standard employee access are set up, and pending contract documents are voided. Salary structure and payroll must be set up separately.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Designation"><input value={f.designation} onChange={set("designation")} className={inputCls} /></Field>
        <Field label="Department"><input value={f.department} onChange={set("department")} className={inputCls} /></Field>
        <Field label="Employee type">
          <select value={f.employeeType} onChange={set("employeeType")} className={inputCls}>
            <option>Regular Employee</option>
            <option>Team Lead</option>
          </select>
        </Field>
        <Field label="Date of joining"><input type="date" value={f.date_of_joining} onChange={set("date_of_joining")} className={inputCls} /></Field>
      </div>
    </Modal>
  );
}

function SendAgreementModal({ contractor, onClose }) {
  const send = useSendAgreement();
  const [kind, setKind] = useState("CONTRACT");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let live = true;
    setLoading(true);
    previewAgreement({ contractorId: contractor._id, kind })
      .then((res) => {
        if (!live) return;
        setTitle(res.title);
        setBody(res.body);
      })
      .catch((e) => toast.error(errMsg(e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [kind, contractor._id]);

  return (
    <Modal
      wide
      title={`Send agreement: ${fullName(contractor)}`}
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn
            variant="accent"
            disabled={loading || !body.trim() || send.isPending}
            onClick={() => run(send, { contractorId: contractor._id, kind, title, body }, "Agreement sent", onClose)}
          >
            Send for e-signature
          </Btn>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Document type">
          <select value={kind} onChange={(e) => setKind(e.target.value)} className={inputCls}>
            <option value="CONTRACT">Contractor agreement</option>
            <option value="NDA">Non-disclosure agreement</option>
            <option value="RENEWAL">Renewal addendum</option>
          </select>
        </Field>
        <Field label="Title"><input value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} /></Field>
        <Field label="Content (editable before sending)" span2>
          <textarea rows={14} value={loading ? "Loading template..." : body} onChange={(e) => setBody(e.target.value)} className={inputCls} />
        </Field>
      </div>
      <p className="mt-2 text-[11px] text-[#993556]">Any pending document of the same type is replaced. The signed copy is locked with a SHA-256 fingerprint.</p>
    </Modal>
  );
}

function GenerateInvoiceModal({ contractor, onClose }) {
  const gen = useGenerateContractorInvoice();
  const [[s, e]] = useState(previousMonth);
  const [f, setF] = useState({ periodStart: s, periodEnd: e, autoSubmit: false });
  const set = (k) => (ev) => setF((x) => ({ ...x, [k]: ev.target.type === "checkbox" ? ev.target.checked : ev.target.value }));
  const fixed = contractor.contract?.rateType === "fixed";

  return (
    <Modal
      title={`Generate invoice: ${fullName(contractor)}`}
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn variant="accent" disabled={fixed || gen.isPending} onClick={() => run(gen, { id: contractor._id, ...f }, "Invoice generated", onClose)}>
            Generate
          </Btn>
        </>
      }
    >
      {fixed ? (
        <p className="text-sm text-[#993556]">Fixed-fee contracts are invoiced by the contractor for each milestone.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Period start"><input type="date" value={f.periodStart} onChange={set("periodStart")} className={inputCls} /></Field>
          <Field label="Period end"><input type="date" value={f.periodEnd} onChange={set("periodEnd")} className={inputCls} /></Field>
          <label className="flex items-center gap-2 text-xs text-[#730042] sm:col-span-2">
            <input type="checkbox" checked={f.autoSubmit} onChange={set("autoSubmit")} />
            Submit on the contractor's behalf (skips the draft step)
          </label>
          <p className="text-[11px] text-[#993556] sm:col-span-2">
            Amount comes from approved timesheets (hourly/daily) or is prorated (monthly). Periods already invoiced are skipped.
          </p>
        </div>
      )}
    </Modal>
  );
}

function ContractorDetail({ id, onClose }) {
  const { data, isLoading } = useContractor(id);
  const checklistMut = useUpdateChecklistItem();
  const voidMut = useVoidAgreement();
  const [modal, setModal] = useState(null);
  const [notes, setNotes] = useState({});

  if (isLoading || !data) {
    return (
      <Modal wide title="Contractor" onClose={onClose}>
        <p className="text-sm text-[#993556]">Loading...</p>
      </Modal>
    );
  }

  const { contractor, agreements, checklist, invoices } = data;
  const c = contractor.contract || {};
  const ended = ENDED.includes(contractor.effectiveStatus);

  const toggle = (item) =>
    run(checklistMut, { id, key: item.key, done: !item.done }, "Checklist updated");
  const saveNote = (item) => {
    const note = notes[item.key];
    if (note === undefined || note === item.note) return;
    run(checklistMut, { id, key: item.key, note }, "Note saved");
  };

  const pdf = async (a) => {
    try {
      downloadBlob(await downloadAgreementPdfAdmin(a._id), `${a.kind.toLowerCase()}-${contractor.empid}.pdf`);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  const letter = async () => {
    try {
      downloadBlob(await downloadCompletionLetter(id), `completion-${contractor.empid}.pdf`);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  return (
    <>
      <Modal wide title={`${fullName(contractor)} · ${contractor.empid}`} onClose={onClose}>
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill status={contractor.effectiveStatus} />
            <DaysLeftPill daysLeft={contractor.daysLeft} />
            <span className="text-xs text-[#993556]">
              {contractor.designation || "-"} · {contractor.department || "-"} · Manager: {contractor.Under_manager ? fullName(contractor.Under_manager) : "Not assigned"}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <Btn variant="accent" onClick={() => setModal("renew")}>Renew</Btn>
            <Btn variant="primary" onClick={() => setModal("convert")}>Convert to employee</Btn>
            <Btn variant="ghost" onClick={() => setModal("agreement")}>Send agreement</Btn>
            <Btn variant="ghost" onClick={() => setModal("invoice")}>Generate invoice</Btn>
            {ended && <Btn variant="ghost" onClick={letter}><FaDownload /> Completion letter</Btn>}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard label="Term" value={`${fmtDate(c.startDate)} to ${fmtDate(c.endDate)}`} />
            <StatCard label="Rate" value={`${fmtMoney(c.rate)} ${RATE_LABEL[c.rateType] || ""}`} />
            <StatCard label="TDS / GST" value={`${c.tdsPercent ?? 10}%${c.gstNumber ? ` · ${c.gstNumber}` : ""}`} />
          </div>
          {(c.contractorKind === "agency" || c.scope) && (
            <div className="rounded-xl border border-[#F4C0D1] bg-white p-4 text-sm text-[#3b2030]">
              {c.contractorKind === "agency" && <p className="mb-1"><b>Agency:</b> {c.vendorName}</p>}
              {c.scope && <p className="whitespace-pre-wrap"><b>Scope:</b> {c.scope}</p>}
            </div>
          )}

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#730042]">Onboarding checklist</h3>
              <span className="text-xs text-[#993556]">{checklist.done}/{checklist.total}</span>
            </div>
            <ProgressBar percent={checklist.percent} />
            <ul className="mt-3 space-y-2">
              {checklist.items.map((i) => (
                <li key={i.key} className="flex flex-wrap items-center gap-2 text-sm text-[#3b2030]">
                  <button
                    type="button"
                    disabled={i.auto || checklistMut.isPending}
                    onClick={() => toggle(i)}
                    className={`text-base ${i.done ? "text-[#1D9E75]" : "text-[#C9A0B3]"} ${i.auto ? "cursor-default" : ""}`}
                  >
                    {i.done ? <FaCheckSquare /> : <FaRegSquare />}
                  </button>
                  <span className="min-w-[200px]">{i.label}{i.auto && <span className="ml-1 text-[10px] text-[#993556]">(auto)</span>}</span>
                  {!i.auto && (
                    <input
                      defaultValue={i.note}
                      onChange={(e) => setNotes((n) => ({ ...n, [i.key]: e.target.value }))}
                      onBlur={() => saveNote(i)}
                      placeholder="Add a note"
                      className="min-w-[160px] flex-1 rounded border border-[#F4C0D1] bg-[#F9F8F2] px-2 py-1 text-xs"
                    />
                  )}
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h3 className="mb-2 text-sm font-bold text-[#730042]">Agreements</h3>
            {agreements.length === 0 ? <p className="text-xs text-[#993556]">None sent yet.</p> : (
              <ul className="space-y-2">
                {agreements.map((a) => (
                  <li key={a._id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#F4C0D1] p-3 text-sm">
                    <span><b className="text-[#730042]">{a.title}</b> <span className="text-xs text-[#993556]">sent {fmtDate(a.sentAt)}{a.signedAt ? ` · signed ${fmtDate(a.signedAt)}` : ""}</span></span>
                    <span className="flex items-center gap-2">
                      <StatusPill status={a.status} />
                      <Btn variant="ghost" onClick={() => pdf(a)}><FaDownload /> PDF</Btn>
                      {a.status === "PENDING" && (
                        <Btn variant="ghost" disabled={voidMut.isPending} onClick={() => run(voidMut, a._id, "Agreement voided")}>Void</Btn>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h3 className="mb-2 text-sm font-bold text-[#730042]">Recent invoices</h3>
            {invoices.length === 0 ? <p className="text-xs text-[#993556]">No invoices yet.</p> : (
              <ul className="space-y-1.5">
                {invoices.map((inv) => (
                  <li key={inv._id} className="flex flex-wrap items-center justify-between gap-2 text-sm text-[#3b2030]">
                    <span>{inv.invoiceNumber} · {fmtDate(inv.periodStart)} - {fmtDate(inv.periodEnd)}</span>
                    <span className="flex items-center gap-2"><b>{fmtMoney(inv.netPayable)}</b><StatusPill status={inv.status} /></span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {c.history?.length > 0 && (
            <section>
              <h3 className="mb-2 text-sm font-bold text-[#730042]">Previous terms</h3>
              <ul className="space-y-1 text-xs text-[#3b2030]">
                {c.history.map((h, i) => (
                  <li key={i}>{fmtDate(h.startDate)} to {fmtDate(h.endDate)} · {fmtMoney(h.rate)} {RATE_LABEL[h.rateType] || ""}{h.note ? ` · ${h.note}` : ""}</li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </Modal>
      {modal === "renew" && <RenewModal contractor={contractor} onClose={() => setModal(null)} />}
      {modal === "convert" && <ConvertModal contractor={contractor} onClose={() => { setModal(null); onClose(); }} />}
      {modal === "agreement" && <SendAgreementModal contractor={contractor} onClose={() => setModal(null)} />}
      {modal === "invoice" && <GenerateInvoiceModal contractor={contractor} onClose={() => setModal(null)} />}
    </>
  );
}

function ContractorsTab() {
  const { data, isLoading } = useContractors();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [openId, setOpenId] = useState(null);

  const rows = useMemo(() => {
    const list = data?.contractors || [];
    const q = search.trim().toLowerCase();
    return list.filter((r) => {
      if (status === "ended" ? !ENDED.includes(r.effectiveStatus) : status !== "all" && r.effectiveStatus !== status) return false;
      if (!q) return true;
      return `${fullName(r)} ${r.empid} ${r.department || ""}`.toLowerCase().includes(q);
    });
  }, [data, search, status]);

  const s = data?.summary;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <StatCard label="Contractors" value={s?.total ?? 0} />
        <StatCard label="Active" value={s?.active ?? 0} tone="text-[#085041]" />
        <StatCard label="Expiring in 30 days" value={s?.expiring ?? 0} tone="text-[#854F0B]" />
        <StatCard label="Ended" value={s?.expired ?? 0} tone="text-[#791F1F]" />
      </div>
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-[220px] flex-1">
          <FaSearch className="absolute left-3 top-3 text-xs text-[#993556]" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, ID, department" className={`${inputCls} pl-8`} />
        </div>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${inputCls} max-w-[200px]`}>
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="expiring">Expiring soon</option>
          <option value="ended">Ended</option>
        </select>
      </div>
      {isLoading ? <p className="text-sm text-[#993556]">Loading...</p> : rows.length === 0 ? (
        <Empty>No contractors found. Add one from Onboarding by choosing Worker Type: Contractor.</Empty>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#F4C0D1] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F9F8F2] text-[11px] uppercase tracking-wider text-[#993556]">
              <tr>{["Contractor", "Contract", "Rate", "Onboarding", "Status", ""].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r._id} className="border-t border-[#F4C0D1]/60 text-[#3b2030]">
                  <td className="px-3 py-2.5">
                    <p className="font-semibold text-[#730042]">{fullName(r)}</p>
                    <p className="text-[11px] text-[#993556]">{r.empid} · {r.department || "-"}</p>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-xs">{fmtDate(r.contract?.startDate)} to {fmtDate(r.contract?.endDate)}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap">{fmtMoney(r.contract?.rate)} <span className="text-[11px] text-[#993556]">{RATE_LABEL[r.contract?.rateType]}</span></td>
                  <td className="px-3 py-2.5 min-w-[130px]">
                    <ProgressBar percent={r.checklist?.percent} />
                    <p className="mt-1 text-[11px] text-[#993556]">
                      {r.checklist ? `${r.checklist.done}/${r.checklist.total}` : "-"}{r.pendingAgreements ? ` · ${r.pendingAgreements} unsigned` : ""}
                    </p>
                  </td>
                  <td className="px-3 py-2.5"><div className="flex flex-wrap gap-1"><StatusPill status={r.effectiveStatus} />{!ENDED.includes(r.effectiveStatus) && <DaysLeftPill daysLeft={r.daysLeft} />}</div></td>
                  <td className="px-3 py-2.5 text-right"><Btn variant="ghost" onClick={() => setOpenId(r._id)}>Manage</Btn></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {openId && <ContractorDetail id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function AgreementsTab() {
  const [status, setStatus] = useState("");
  const { data, isLoading } = useAgreements(status ? { status } : {});
  const voidMut = useVoidAgreement();
  const list = data?.agreements || [];

  const pdf = async (a) => {
    try {
      downloadBlob(await downloadAgreementPdfAdmin(a._id), `${a.kind.toLowerCase()}-${a.contractor?.empid || "doc"}.pdf`);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  return (
    <div className="space-y-4">
      <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${inputCls} max-w-[220px]`}>
        <option value="">All statuses</option>
        <option value="PENDING">Awaiting signature</option>
        <option value="SIGNED">Signed</option>
        <option value="DECLINED">Declined</option>
        <option value="VOID">Void</option>
      </select>
      {isLoading ? <p className="text-sm text-[#993556]">Loading...</p> : list.length === 0 ? <Empty>No agreements found.</Empty> : (
        <div className="overflow-x-auto rounded-xl border border-[#F4C0D1] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F9F8F2] text-[11px] uppercase tracking-wider text-[#993556]">
              <tr>{["Contractor", "Document", "Sent", "Signed", "Status", ""].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {list.map((a) => (
                <tr key={a._id} className="border-t border-[#F4C0D1]/60 text-[#3b2030]">
                  <td className="px-3 py-2.5"><p className="font-semibold text-[#730042]">{fullName(a.contractor)}</p><p className="text-[11px] text-[#993556]">{a.contractor?.empid}</p></td>
                  <td className="px-3 py-2.5">{a.title}</td>
                  <td className="px-3 py-2.5">{fmtDate(a.sentAt)}</td>
                  <td className="px-3 py-2.5">{fmtDate(a.signedAt)}</td>
                  <td className="px-3 py-2.5"><StatusPill status={a.status} />{a.declineReason && <p className="mt-1 text-[11px] text-[#791F1F]">{a.declineReason}</p>}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex justify-end gap-1.5">
                      <Btn variant="ghost" onClick={() => pdf(a)}><FaDownload /> PDF</Btn>
                      {a.status === "PENDING" && <Btn variant="ghost" disabled={voidMut.isPending} onClick={() => run(voidMut, a._id, "Agreement voided")}>Void</Btn>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function PayModal({ invoice, onClose }) {
  const pay = usePayInvoice();
  const [f, setF] = useState({ mode: "BANK_TRANSFER", reference: "", paidOn: new Date().toISOString().slice(0, 10) });
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));
  return (
    <Modal
      title={`Mark ${invoice.invoiceNumber} as paid`}
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn variant="accent" disabled={pay.isPending} onClick={() => run(pay, { id: invoice._id, ...f }, "Marked as paid", onClose)}>Confirm payment</Btn>
        </>
      }
    >
      <p className="mb-3 text-sm text-[#730042]">Net payable: <b>{fmtMoney(invoice.netPayable)}</b> (after {fmtMoney(invoice.tdsAmount)} TDS)</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Payment mode">
          <select value={f.mode} onChange={set("mode")} className={inputCls}>
            <option value="BANK_TRANSFER">Bank transfer</option>
            <option value="UPI">UPI</option>
            <option value="CHEQUE">Cheque</option>
            <option value="CASH">Cash</option>
            <option value="OTHER">Other</option>
          </select>
        </Field>
        <Field label="Paid on"><input type="date" value={f.paidOn} onChange={set("paidOn")} className={inputCls} /></Field>
        <Field label="Reference / UTR" span2><input value={f.reference} onChange={set("reference")} className={inputCls} /></Field>
      </div>
    </Modal>
  );
}

function InvoicesTab() {
  const [status, setStatus] = useState("");
  const [showLedger, setShowLedger] = useState(false);
  const [paying, setPaying] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [reason, setReason] = useState("");
  const { data, isLoading } = useAdminInvoices(status ? { status } : {});
  const summary = usePayoutSummary({});
  const approve = useApproveInvoiceAdmin();
  const reject = useRejectInvoiceAdmin();
  const list = data?.invoices || [];
  const t = summary.data?.totals;

  const exportCsv = async () => {
    try {
      downloadBlob(await exportInvoicesCsv(status ? { status } : {}), "contractor-invoices.csv");
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard label={`FY ${summary.data?.fy || ""} gross`} value={fmtMoney(t?.gross)} />
        <StatCard label="GST" value={fmtMoney(t?.gst)} />
        <StatCard label="TDS deducted" value={fmtMoney(t?.tds)} tone="text-[#854F0B]" />
        <StatCard label="Net approved" value={fmtMoney(t?.net)} />
        <StatCard label="Paid" value={fmtMoney(t?.paid)} tone="text-[#085041]" />
        <StatCard label="Pending payout" value={fmtMoney(t?.pending)} tone="text-[#791F1F]" />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${inputCls} max-w-[240px]`}>
          <option value="">All statuses</option>
          <option value="SUBMITTED">With manager</option>
          <option value="MANAGER_APPROVED">Awaiting final approval</option>
          <option value="APPROVED">Approved, payment due</option>
          <option value="PAID">Paid</option>
          <option value="REJECTED">Rejected</option>
          <option value="DRAFT">Draft</option>
        </select>
        <Btn variant="ghost" onClick={exportCsv}><FaDownload /> Export CSV</Btn>
        <Btn variant="ghost" onClick={() => setShowLedger((v) => !v)}>{showLedger ? "Hide" : "Show"} TDS ledger</Btn>
      </div>

      {showLedger && (
        <div className="overflow-x-auto rounded-xl border border-[#F4C0D1] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F9F8F2] text-[11px] uppercase tracking-wider text-[#993556]">
              <tr>{["Contractor", "PAN", "Gross", "TDS", "Net", "Paid"].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {(summary.data?.byContractor || []).map((r) => (
                <tr key={r.empid} className="border-t border-[#F4C0D1]/60 text-[#3b2030]">
                  <td className="px-3 py-2.5">{r.name} <span className="text-[11px] text-[#993556]">{r.empid}</span></td>
                  <td className="px-3 py-2.5">{r.pan || "-"}</td>
                  <td className="px-3 py-2.5">{fmtMoney(r.gross)}</td>
                  <td className="px-3 py-2.5">{fmtMoney(r.tds)}</td>
                  <td className="px-3 py-2.5">{fmtMoney(r.net)}</td>
                  <td className="px-3 py-2.5">{fmtMoney(r.paid)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {isLoading ? <p className="text-sm text-[#993556]">Loading...</p> : list.length === 0 ? <Empty>No invoices found.</Empty> : (
        <div className="overflow-x-auto rounded-xl border border-[#F4C0D1] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F9F8F2] text-[11px] uppercase tracking-wider text-[#993556]">
              <tr>{["Contractor", "Invoice", "Period", "Units", "Gross", "TDS", "Net", "Status", ""].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {list.map((inv) => (
                <tr key={inv._id} className="border-t border-[#F4C0D1]/60 text-[#3b2030]">
                  <td className="px-3 py-2.5"><p className="font-semibold text-[#730042]">{fullName(inv.contractor)}</p><p className="text-[11px] text-[#993556]">{inv.contractor?.empid}</p></td>
                  <td className="px-3 py-2.5">{inv.invoiceNumber}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-xs">{fmtDate(inv.periodStart)} - {fmtDate(inv.periodEnd)}</td>
                  <td className="px-3 py-2.5">{inv.units} {UNIT_LABEL[inv.rateType]}</td>
                  <td className="px-3 py-2.5">{fmtMoney(inv.grossAmount)}</td>
                  <td className="px-3 py-2.5">{fmtMoney(inv.tdsAmount)}</td>
                  <td className="px-3 py-2.5 font-semibold">{fmtMoney(inv.netPayable)}</td>
                  <td className="px-3 py-2.5"><StatusPill status={inv.status} />{inv.rejectionReason && <p className="mt-1 text-[11px] text-[#791F1F]">{inv.rejectionReason}</p>}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex justify-end gap-1.5">
                      {["SUBMITTED", "MANAGER_APPROVED"].includes(inv.status) && (
                        <Btn variant="accent" disabled={approve.isPending} onClick={() => run(approve, { id: inv._id }, "Invoice approved")}>Approve</Btn>
                      )}
                      {inv.status === "APPROVED" && <Btn variant="accent" onClick={() => setPaying(inv)}>Mark paid</Btn>}
                      {["SUBMITTED", "MANAGER_APPROVED", "APPROVED"].includes(inv.status) && <Btn variant="ghost" onClick={() => setRejecting(inv)}>Reject</Btn>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {paying && <PayModal invoice={paying} onClose={() => setPaying(null)} />}
      {rejecting && (
        <Modal
          title={`Reject ${rejecting.invoiceNumber}`}
          onClose={() => setRejecting(null)}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setRejecting(null)}>Cancel</Btn>
              <Btn
                variant="danger"
                disabled={!reason.trim() || reject.isPending}
                onClick={() => run(reject, { id: rejecting._id, reason }, "Invoice rejected", () => { setRejecting(null); setReason(""); })}
              >
                Reject invoice
              </Btn>
            </>
          }
        >
          <Field label="Reason"><textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} /></Field>
        </Modal>
      )}
    </div>
  );
}

export default function ContractorAdmin() {
  const [tab, setTab] = useState("contractors");
  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6">
      <div>
        <h1 className="text-xl font-bold text-[#730042]">Contractors</h1>
        <p className="text-sm text-[#993556]">
          Manage contractor contracts, e-signatures, onboarding, invoices and payouts. Add new contractors from Onboarding by choosing Worker Type: Contractor.
        </p>
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "contractors", label: "Contractors" },
          { key: "agreements", label: "Agreements" },
          { key: "invoices", label: "Invoices & Payouts" },
        ]}
      />
      {tab === "contractors" && <ContractorsTab />}
      {tab === "agreements" && <AgreementsTab />}
      {tab === "invoices" && <InvoicesTab />}
    </div>
  );
}
