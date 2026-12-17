import React, { useEffect, useState } from "react";

const MAX = 500;

/**
 * Asks for a mandatory reason before a leave is rejected (same rule as timesheets).
 *   <RejectReasonModal open={!!target} onClose={...} onConfirm={(reason) => ...} loading={bool} />
 */
const RejectReasonModal = ({ open, onClose, onConfirm, loading = false, title = "Reject Leave", subtitle }) => {
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && !loading && onClose?.();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, loading, onClose]);

  if (!open) return null;
  const trimmed = reason.trim();

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center px-4"
      style={{ background: "rgba(28,16,40,0.46)", backdropFilter: "blur(5px)" }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !loading) onClose?.();
      }}
    >
      <div
        className="w-full max-w-[460px] rounded-[22px] bg-white shadow-[0_24px_70px_rgba(28,16,40,0.24)] border border-[#E8DDF0] overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reject-reason-title"
      >
        <div className="px-5 sm:px-6 pt-6 pb-4 flex items-start gap-3">
          <div className="w-11 h-11 rounded-[14px] flex items-center justify-center shrink-0 bg-[#FEF2F2]">
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="9" stroke="#DC2626" strokeWidth="1.7" />
              <path d="M9 9l6 6M15 9l-6 6" stroke="#DC2626" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </div>
          <div className="min-w-0 flex-1">
            <h3 id="reject-reason-title" className="m-0 text-[17px] font-bold text-[#1C1028]">
              {title}
            </h3>
            <p className="m-0 mt-1.5 text-[13px] leading-[1.6] text-[#75647F]">
              {subtitle || "Provide a reason for rejection. The applicant will see it."}
            </p>
          </div>
        </div>

        <div className="px-5 sm:px-6 pb-5">
          <label className="block text-[11px] font-semibold text-[#6B5080] uppercase tracking-[0.5px] mb-1.5">
            Reason <span className="text-[#CD166E]">*</span>
          </label>
          <textarea
            autoFocus
            value={reason}
            maxLength={MAX}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Enter reason…"
            className="w-full px-3.5 py-2.5 rounded-[12px] text-[13px] text-[#1C1028] outline-none resize-y leading-relaxed focus:ring-[3px] focus:ring-[rgba(139,58,138,0.10)]"
            style={{ background: "#FDFBFF", border: "1.5px solid #E2D8EE", minHeight: 96 }}
          />
          <div className="text-[10px] text-[#9B8BAE] mt-1 text-right">
            {reason.length}/{MAX}
          </div>
        </div>

        <div className="px-5 sm:px-6 py-4 bg-[#FCFAFE] border-t border-[#F0EAF8] flex flex-col-reverse sm:flex-row justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            className="px-5 py-2.5 rounded-[11px] text-[13px] font-semibold text-[#6B1A4A] bg-[#F4EEF9] border-[1.5px] border-[#DFD0EC] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm?.(trimmed)}
            disabled={!trimmed || loading}
            className="px-5 py-2.5 rounded-[11px] text-[13px] font-semibold text-white border-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ background: "linear-gradient(135deg,#B91C1C,#DC2626)", boxShadow: "0 4px 14px rgba(220,38,38,0.25)" }}
          >
            {loading ? "Rejecting…" : "Reject"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default RejectReasonModal;