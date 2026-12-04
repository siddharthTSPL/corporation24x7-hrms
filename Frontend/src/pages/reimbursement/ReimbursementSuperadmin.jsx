import ReimbursementBase from "./ReimbursementBase";

import {
  useGetMyReimbursements,
  useApplyReimbursement,
  useUpdateReimbursement,
  useDeleteReimbursement,
  useGetPendingReimbursements,
  useGetAllReimbursements,
  useApproveReimbursement,
  useRejectReimbursement,
  useBulkApproveReimbursements,
  useBulkRejectReimbursements,
  useMarkReimbursementPaid,
} from "../../auth/server-state/superadmin/reimbursement/Sureimbursement.hook";

export default function ReimbursementSuperadmin() {
  // SuperAdmin's own claims
  const myClaims = useGetMyReimbursements();

  const applyMutation = useApplyReimbursement();
  const updateMutation = useUpdateReimbursement();
  const deleteMutation = useDeleteReimbursement();

  // Review functionality
  const pending = useGetPendingReimbursements();
  const all = useGetAllReimbursements();

  const approve = useApproveReimbursement();
  const reject = useRejectReimbursement();
  const bulkApprove = useBulkApproveReimbursements();
  const bulkReject = useBulkRejectReimbursements();
  const markPaid = useMarkReimbursementPaid();

  return (
    <ReimbursementBase
      roleLabel="Submit your own reimbursement claims and review claims across your organisation."
      canApply={true}
      myClaims={myClaims}
      applyMutation={applyMutation}
      updateMutation={updateMutation}
      deleteMutation={deleteMutation}
      enableBulkActions
      reviewQueue={{
        pending,
        all,
        approve,
        reject,
        markPaid,
        bulkApprove,
        bulkReject,
      }}
    />
  );
}
