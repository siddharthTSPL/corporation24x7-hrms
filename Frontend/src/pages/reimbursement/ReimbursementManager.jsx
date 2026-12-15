import ReimbursementBase from "./ReimbursementBase";
import {
  useGetMyReimbursements,
  useApplyReimbursement,
  useUpdateReimbursement,
  useDeleteReimbursement,
  useGetManagerPendingReimbursements,
  useGetManagerAllReimbursements,
  useApproveManagerReimbursement,
  useRejectManagerReimbursement,
} from "../../auth/server-state/manager/managerreimbursement/Managerreimbursement.hook";

export default function ReimbursementManager() {
  const myClaims = useGetMyReimbursements();
  const applyMutation = useApplyReimbursement();
  const updateMutation = useUpdateReimbursement();
  const deleteMutation = useDeleteReimbursement();

  const pending = useGetManagerPendingReimbursements();
  const all = useGetManagerAllReimbursements();
  const approve = useApproveManagerReimbursement();
  const reject = useRejectManagerReimbursement();

  return (
    <ReimbursementBase
      roleLabel="Submit your reimbursement claims (sent to your reporting manager) and review team claims routed to you."
      canApply
      myClaims={myClaims}
      applyMutation={applyMutation}
      updateMutation={updateMutation}
      deleteMutation={deleteMutation}
      reviewQueue={{ pending, all, approve, reject }}
    />
  );
}