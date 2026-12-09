import { useState } from "react";
import toast from "react-hot-toast";
import {
  useManagerInvoices,
  useApproveManagerInvoice,
  useRejectManagerInvoice,
} from "../../auth/server-state/contractor/contractor.hook";
import {
  Btn,
  Empty,
  Field,
  Modal,
  StatusPill,
  Tabs,
  errMsg,
  fmtDate,
  fmtMoney,
  fullName,
  inputCls,
} from "./contractorShared";

const UNIT_LABEL = { hourly: "hours", daily: "days", monthly: "months", fixed: "milestone" };

export default function ContractorInvoicesManager() {
  const [tab, setTab] = useState("pending");
  const [rejecting, setRejecting] = useState(null);
  const [reason, setReason] = useState("");
  const { data, isLoading } = useManagerInvoices(tab === "pending" ? { status: "SUBMITTED" } : {});
  const approve = useApproveManagerInvoice();
  const reject = useRejectManagerInvoice();
  const invoices = data?.invoices || [];

  const onApprove = (inv) =>
    approve.mutate(
      { id: inv._id },
      {
        onSuccess: () => toast.success("Invoice approved"),
        onError: (e) => toast.error(errMsg(e)),
      }
    );

  const onReject = () =>
    reject.mutate(
      { id: rejecting._id, reason },
      {
        onSuccess: () => {
          toast.success("Invoice rejected");
          setRejecting(null);
          setReason("");
        },
        onError: (e) => toast.error(errMsg(e)),
      }
    );

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      <div>
        <h1 className="text-xl font-bold text-[#730042]">Contractor Invoices</h1>
        <p className="text-sm text-[#993556]">Review invoices raised by contractors on your team. Approved invoices go to HR for final approval and payment.</p>
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "pending", label: "Awaiting my approval" },
          { key: "all", label: "All invoices" },
        ]}
      />
      {isLoading ? (
        <p className="text-sm text-[#993556]">Loading...</p>
      ) : invoices.length === 0 ? (
        <Empty>{tab === "pending" ? "Nothing waiting for your approval." : "No contractor invoices yet."}</Empty>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#F4C0D1] bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F9F8F2] text-[11px] uppercase tracking-wider text-[#993556]">
              <tr>
                {["Contractor", "Invoice", "Period", "Units", "Gross", "Net", "Status", ""].map((h) => (
                  <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => (
                <tr key={inv._id} className="border-t border-[#F4C0D1]/60 text-[#3b2030]">
                  <td className="px-3 py-2.5">
                    <p className="font-semibold text-[#730042]">{fullName(inv.contractor)}</p>
                    <p className="text-[11px] text-[#993556]">{inv.contractor?.empid}</p>
                  </td>
                  <td className="px-3 py-2.5">{inv.invoiceNumber}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap">{fmtDate(inv.periodStart)} - {fmtDate(inv.periodEnd)}</td>
                  <td className="px-3 py-2.5">{inv.units} {UNIT_LABEL[inv.rateType]}</td>
                  <td className="px-3 py-2.5">{fmtMoney(inv.grossAmount)}</td>
                  <td className="px-3 py-2.5 font-semibold">{fmtMoney(inv.netPayable)}</td>
                  <td className="px-3 py-2.5"><StatusPill status={inv.status} /></td>
                  <td className="px-3 py-2.5">
                    {inv.status === "SUBMITTED" && (
                      <div className="flex justify-end gap-1.5">
                        <Btn variant="accent" disabled={approve.isPending} onClick={() => onApprove(inv)}>Approve</Btn>
                        <Btn variant="ghost" onClick={() => setRejecting(inv)}>Reject</Btn>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {rejecting && (
        <Modal
          title={`Reject ${rejecting.invoiceNumber}`}
          onClose={() => setRejecting(null)}
          footer={
            <>
              <Btn variant="ghost" onClick={() => setRejecting(null)}>Cancel</Btn>
              <Btn variant="danger" disabled={!reason.trim() || reject.isPending} onClick={onReject}>Reject invoice</Btn>
            </>
          }
        >
          <Field label="Reason">
            <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={inputCls} />
          </Field>
        </Modal>
      )}
    </div>
  );
}
