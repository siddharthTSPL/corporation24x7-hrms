import { useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import {
  FaCheckCircle,
  FaRegCircle,
  FaDownload,
  FaFileSignature,
  FaPlus,
  FaExclamationTriangle,
} from "react-icons/fa";
import { useAuth } from "../../auth/store/getmeauth/getmeauth";
import {
  useMyOverview,
  useMyAgreements,
  useSignAgreement,
  useDeclineAgreement,
  useMyInvoices,
  useCreateMyInvoice,
  useDeleteMyInvoice,
  useSubmitMyInvoice,
} from "../../auth/server-state/contractor/contractor.hook";
import {
  downloadMyAgreementPdf,
  previewMyInvoice,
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
  fmtDateTime,
  fmtMoney,
  inputCls,
} from "./contractorShared";

const UNIT_LABEL = { hourly: "hours", daily: "days", monthly: "months", fixed: "milestone" };

const previousMonth = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const start = new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10);
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return [start, end];
};

function AgreementModal({ agreement, signerHint, onClose }) {
  const sign = useSignAgreement();
  const decline = useDeclineAgreement();
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const pending = agreement.status === "PENDING";

  const onSign = () =>
    sign.mutate(
      { id: agreement._id, signerName: name, consent },
      {
        onSuccess: () => {
          toast.success("Agreement signed");
          onClose();
        },
        onError: (e) => toast.error(errMsg(e)),
      }
    );

  const onDecline = () =>
    decline.mutate(
      { id: agreement._id, reason },
      {
        onSuccess: () => {
          toast.success("Agreement declined");
          onClose();
        },
        onError: (e) => toast.error(errMsg(e)),
      }
    );

  return (
    <Modal
      wide
      title={agreement.title}
      onClose={onClose}
      footer={
        pending ? (
          declining ? (
            <>
              <Btn variant="ghost" onClick={() => setDeclining(false)}>Back</Btn>
              <Btn variant="danger" disabled={!reason.trim() || decline.isPending} onClick={onDecline}>
                Confirm decline
              </Btn>
            </>
          ) : (
            <>
              <Btn variant="ghost" onClick={() => setDeclining(true)}>Decline</Btn>
              <Btn variant="accent" disabled={!name.trim() || !consent || sign.isPending} onClick={onSign}>
                <FaFileSignature /> Sign electronically
              </Btn>
            </>
          )
        ) : (
          <Btn variant="ghost" onClick={onClose}>Close</Btn>
        )
      }
    >
      <div className="max-h-[42vh] overflow-y-auto whitespace-pre-wrap rounded-lg border border-[#F4C0D1] bg-[#F9F8F2] p-4 text-[13px] leading-relaxed text-[#3b2030]">
        {agreement.body}
      </div>
      {agreement.status === "SIGNED" && (
        <p className="mt-3 text-xs text-[#085041]">
          Signed by {agreement.signerName} on {fmtDateTime(agreement.signedAt)} IST.
        </p>
      )}
      {pending && !declining && (
        <div className="mt-4 grid gap-3">
          <Field label="Type your full name to sign" hint={`Enter it exactly as: ${signerHint}`}>
            <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder={signerHint} />
          </Field>
          <label className="flex items-start gap-2 text-xs text-[#730042]">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />
            I have read and agree to this document. I understand typing my name is my legally binding electronic signature.
          </label>
        </div>
      )}
      {pending && declining && (
        <div className="mt-4">
          <Field label="Reason for declining">
            <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} />
          </Field>
        </div>
      )}
    </Modal>
  );
}

function NewInvoiceModal({ contract, onClose }) {
  const create = useCreateMyInvoice();
  const [[defStart, defEnd]] = useState(previousMonth);
  const [form, setForm] = useState({ periodStart: defStart, periodEnd: defEnd, amount: "", description: "" });
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fixed = contract?.rateType === "fixed";

  const set = (k) => (e) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    setPreview(null);
    setError("");
  };

  const calculate = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await previewMyInvoice({
        periodStart: form.periodStart,
        periodEnd: form.periodEnd,
        ...(fixed && { amount: form.amount }),
      });
      setPreview(res.preview);
    } catch (e) {
      setPreview(null);
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = () =>
    create.mutate(form, {
      onSuccess: () => {
        toast.success("Draft created. Review it and submit for approval.");
        onClose();
      },
      onError: (e) => setError(errMsg(e)),
    });

  return (
    <Modal
      title="New invoice"
      onClose={onClose}
      footer={
        <>
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
          <Btn variant="ghost" disabled={busy || !form.periodStart || !form.periodEnd} onClick={calculate}>
            {busy ? "Calculating..." : "Calculate"}
          </Btn>
          <Btn variant="accent" disabled={!preview || create.isPending} onClick={submit}>
            Create draft
          </Btn>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Period start">
          <input type="date" value={form.periodStart} onChange={set("periodStart")} className={inputCls} />
        </Field>
        <Field label="Period end">
          <input type="date" value={form.periodEnd} onChange={set("periodEnd")} className={inputCls} />
        </Field>
        {fixed && (
          <Field label="Invoice amount (₹)" span2 hint="Fixed-fee contract: enter the amount for this milestone.">
            <input type="number" min="0" value={form.amount} onChange={set("amount")} className={inputCls} />
          </Field>
        )}
        <Field label="Description (optional)" span2>
          <textarea rows={2} value={form.description} onChange={set("description")} className={inputCls} />
        </Field>
      </div>
      {!fixed && (
        <p className="mt-3 text-[11px] text-[#993556]">
          {contract?.rateType === "monthly"
            ? "Monthly contracts are prorated for the days in the selected period."
            : "Amount is calculated from your approved timesheets only."}
        </p>
      )}
      {error && (
        <p className="mt-3 flex items-start gap-2 rounded-lg bg-[#FCEBEB] p-3 text-xs text-[#791F1F]">
          <FaExclamationTriangle className="mt-0.5 shrink-0" /> {error}
        </p>
      )}
      {preview && (
        <div className="mt-4 rounded-xl border border-[#F4C0D1] bg-[#F9F8F2] p-4 text-sm text-[#730042]">
          <div className="flex justify-between"><span>{preview.units} {UNIT_LABEL[preview.rateType]} × {fmtMoney(preview.rate)}</span><b>{fmtMoney(preview.grossAmount)}</b></div>
          {preview.gstPercent > 0 && (
            <div className="mt-1 flex justify-between"><span>GST {preview.gstPercent}%</span><b>+ {fmtMoney(preview.gstAmount)}</b></div>
          )}
          <div className="mt-1 flex justify-between"><span>TDS {preview.tdsPercent}%</span><b>- {fmtMoney(preview.tdsAmount)}</b></div>
          <div className="mt-2 flex justify-between border-t border-[#F4C0D1] pt-2 text-base"><span>Net payable</span><b>{fmtMoney(preview.netPayable)}</b></div>
          <p className="mt-2 text-[11px] text-[#993556]">Period: {fmtDate(preview.periodStart)} to {fmtDate(preview.periodEnd)}</p>
        </div>
      )}
    </Modal>
  );
}

function InvoiceViewModal({ invoice, onClose }) {
  return (
    <Modal title={`Invoice ${invoice.invoiceNumber}`} onClose={onClose} footer={<Btn variant="ghost" onClick={onClose}>Close</Btn>}>
      <div className="mb-3 flex items-center justify-between">
        <StatusPill status={invoice.status} />
        <span className="text-xs text-[#993556]">{fmtDate(invoice.periodStart)} to {fmtDate(invoice.periodEnd)}</span>
      </div>
      <div className="rounded-xl border border-[#F4C0D1] bg-[#F9F8F2] p-4 text-sm text-[#730042]">
        <div className="flex justify-between"><span>{invoice.units} {UNIT_LABEL[invoice.rateType]} × {fmtMoney(invoice.rate)}</span><b>{fmtMoney(invoice.grossAmount)}</b></div>
        {invoice.gstPercent > 0 && <div className="mt-1 flex justify-between"><span>GST {invoice.gstPercent}%</span><b>+ {fmtMoney(invoice.gstAmount)}</b></div>}
        <div className="mt-1 flex justify-between"><span>TDS {invoice.tdsPercent}%</span><b>- {fmtMoney(invoice.tdsAmount)}</b></div>
        <div className="mt-2 flex justify-between border-t border-[#F4C0D1] pt-2 text-base"><span>Net payable</span><b>{fmtMoney(invoice.netPayable)}</b></div>
      </div>
      {invoice.description && <p className="mt-3 text-xs text-[#3b2030]">{invoice.description}</p>}
      {invoice.status === "REJECTED" && (
        <p className="mt-3 rounded-lg bg-[#FCEBEB] p-3 text-xs text-[#791F1F]">Rejected: {invoice.rejectionReason}</p>
      )}
      {invoice.status === "PAID" && invoice.payment && (
        <p className="mt-3 rounded-lg bg-[#E1F5EE] p-3 text-xs text-[#085041]">
          Paid on {fmtDate(invoice.payment.paidOn)} via {invoice.payment.mode?.replace("_", " ")}
          {invoice.payment.reference ? ` (ref ${invoice.payment.reference})` : ""}.
        </p>
      )}
      <h4 className="mt-4 text-[11px] font-semibold uppercase tracking-wider text-[#993556]">Timeline</h4>
      <ul className="mt-2 space-y-1.5">
        {(invoice.history || []).map((h, i) => (
          <li key={i} className="text-xs text-[#3b2030]">
            <b>{h.action.replace("_", " ")}</b> by {h.byName || "system"} · {fmtDateTime(h.at)}
            {h.note ? ` · ${h.note}` : ""}
          </li>
        ))}
      </ul>
    </Modal>
  );
}

export default function ContractorPortal() {
  const { data: auth } = useAuth();
  const me = auth?.data?.employee;
  const isContractor = me?.workerType === "contractor";
  const [tab, setTab] = useState("overview");
  const [openAgreement, setOpenAgreement] = useState(null);
  const [showNew, setShowNew] = useState(false);
  const [viewInvoice, setViewInvoice] = useState(null);

  const overview = useMyOverview(isContractor);
  const agreements = useMyAgreements();
  const invoices = useMyInvoices();
  const removeInvoice = useDeleteMyInvoice();
  const submitInvoice = useSubmitMyInvoice();

  if (!isContractor) {
    return <Empty>The contractor portal is available only for contractor accounts.</Empty>;
  }

  const o = overview.data;
  const contract = o?.contract;
  const signerHint = `${me?.f_name || ""} ${me?.l_name || ""}`.trim();
  const agreementList = agreements.data?.agreements || [];
  const invoiceList = invoices.data?.invoices || [];

  const downloadAgreement = async (a) => {
    try {
      downloadBlob(await downloadMyAgreementPdf(a._id), `${a.kind.toLowerCase()}.pdf`);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const onSubmitInvoice = (inv) =>
    submitInvoice.mutate(inv._id, {
      onSuccess: () => toast.success("Invoice submitted for approval"),
      onError: (e) => toast.error(errMsg(e)),
    });

  const onDeleteInvoice = (inv) => {
    if (!window.confirm(`Delete draft ${inv.invoiceNumber}?`)) return;
    removeInvoice.mutate(inv._id, {
      onSuccess: () => toast.success("Draft deleted"),
      onError: (e) => toast.error(errMsg(e)),
    });
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      <div>
        <h1 className="text-xl font-bold text-[#730042]">Contractor Portal</h1>
        <p className="text-sm text-[#993556]">Your contract, agreements, onboarding and invoices in one place.</p>
      </div>

      {o?.pendingAgreements > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EF9F27] bg-[#FAEEDA] p-4 text-sm text-[#633806]">
          <span>You have {o.pendingAgreements} document{o.pendingAgreements > 1 ? "s" : ""} waiting for your e-signature.</span>
          <Btn variant="primary" onClick={() => setTab("agreements")}>Review and sign</Btn>
        </div>
      )}
      {o?.daysLeft !== null && o?.daysLeft !== undefined && o.daysLeft >= 0 && o.daysLeft <= 30 && (
        <div className="rounded-xl border border-[#F09595] bg-[#FCEBEB] p-4 text-sm text-[#791F1F]">
          Your contract ends on {fmtDate(contract?.endDate)}. Raise your final invoices before then and speak to your manager about renewal.
        </div>
      )}

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "overview", label: "Overview" },
          { key: "agreements", label: "Agreements", badge: o?.pendingAgreements },
          { key: "invoices", label: "Invoices" },
        ]}
      />

      {tab === "overview" && (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Contract period" value={`${fmtDate(contract?.startDate)} to ${fmtDate(contract?.endDate)}`} />
            <div className="rounded-xl border border-[#F4C0D1] bg-white p-4">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#993556]">Status</p>
              <div className="mt-2 flex flex-wrap gap-2"><StatusPill status={o?.effectiveStatus || "active"} /><DaysLeftPill daysLeft={o?.daysLeft} /></div>
            </div>
            <StatCard label="Rate" value={contract?.rate ? `${fmtMoney(contract.rate)} ${RATE_LABEL[contract.rateType] || ""}` : "-"} />
            <StatCard label="TDS / GST" value={`${contract?.tdsPercent ?? 10}% TDS${contract?.gstNumber ? " · GST on" : ""}`} />
          </div>

          {contract?.scope && (
            <div className="rounded-xl border border-[#F4C0D1] bg-white p-4">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#993556]">Scope of work</h3>
              <p className="mt-1 whitespace-pre-wrap text-sm text-[#3b2030]">{contract.scope}</p>
            </div>
          )}

          <div className="rounded-xl border border-[#F4C0D1] bg-white p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#730042]">Onboarding checklist</h3>
              <span className="text-xs text-[#993556]">{o?.checklist?.done}/{o?.checklist?.total} done</span>
            </div>
            <ProgressBar percent={o?.checklist?.percent} />
            <ul className="mt-4 grid gap-2 sm:grid-cols-2">
              {(o?.checklist?.items || []).map((i) => (
                <li key={i.key} className="flex items-start gap-2 text-sm text-[#3b2030]">
                  {i.done ? <FaCheckCircle className="mt-0.5 text-[#1D9E75]" /> : <FaRegCircle className="mt-0.5 text-[#F4C0D1]" />}
                  <span>
                    {i.label}
                    {i.note ? <span className="block text-[11px] text-[#993556]">{i.note}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <p className="text-xs text-[#993556]">
            Log your working hours in <Link to="/employee-timesheet" className="font-semibold text-[#CD166E] underline">Timesheet</Link>. Once your manager approves a week, it counts towards your invoice.
          </p>
        </div>
      )}

      {tab === "agreements" && (
        <div className="space-y-3">
          {agreementList.length === 0 && <Empty>No agreements yet.</Empty>}
          {agreementList.map((a) => (
            <div key={a._id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#F4C0D1] bg-white p-4">
              <div>
                <p className="text-sm font-bold text-[#730042]">{a.title}</p>
                <p className="text-xs text-[#993556]">
                  Sent {fmtDate(a.sentAt)}{a.signedAt ? ` · Signed ${fmtDate(a.signedAt)}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill status={a.status} />
                <Btn variant="ghost" onClick={() => setOpenAgreement(a)}>{a.status === "PENDING" ? "Review and sign" : "View"}</Btn>
                <Btn variant="ghost" onClick={() => downloadAgreement(a)}><FaDownload /> PDF</Btn>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "invoices" && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Btn variant="accent" onClick={() => setShowNew(true)}><FaPlus /> New invoice</Btn>
          </div>
          {invoiceList.length === 0 ? (
            <Empty>No invoices yet. Create one for your latest billing period.</Empty>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#F4C0D1] bg-white">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#F9F8F2] text-[11px] uppercase tracking-wider text-[#993556]">
                  <tr>
                    {["Invoice", "Period", "Units", "Gross", "TDS", "Net", "Status", ""].map((h) => (
                      <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {invoiceList.map((inv) => (
                    <tr key={inv._id} className="border-t border-[#F4C0D1]/60 text-[#3b2030]">
                      <td className="px-3 py-2.5 font-semibold text-[#730042]">{inv.invoiceNumber}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">{fmtDate(inv.periodStart)} - {fmtDate(inv.periodEnd)}</td>
                      <td className="px-3 py-2.5">{inv.units} {UNIT_LABEL[inv.rateType]}</td>
                      <td className="px-3 py-2.5">{fmtMoney(inv.grossAmount)}</td>
                      <td className="px-3 py-2.5">{fmtMoney(inv.tdsAmount)}</td>
                      <td className="px-3 py-2.5 font-semibold">{fmtMoney(inv.netPayable)}</td>
                      <td className="px-3 py-2.5"><StatusPill status={inv.status} /></td>
                      <td className="px-3 py-2.5">
                        <div className="flex justify-end gap-1.5">
                          <Btn variant="ghost" onClick={() => setViewInvoice(inv)}>View</Btn>
                          {inv.status === "DRAFT" && (
                            <>
                              <Btn variant="accent" disabled={submitInvoice.isPending} onClick={() => onSubmitInvoice(inv)}>Submit</Btn>
                              <Btn variant="ghost" onClick={() => onDeleteInvoice(inv)}>Delete</Btn>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {openAgreement && (
        <AgreementModal agreement={openAgreement} signerHint={signerHint} onClose={() => setOpenAgreement(null)} />
      )}
      {showNew && <NewInvoiceModal contract={contract} onClose={() => setShowNew(false)} />}
      {viewInvoice && <InvoiceViewModal invoice={viewInvoice} onClose={() => setViewInvoice(null)} />}
    </div>
  );
}
