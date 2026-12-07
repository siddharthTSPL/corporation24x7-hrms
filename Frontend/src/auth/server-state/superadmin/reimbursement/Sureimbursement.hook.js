import {
  getPendingReimbursements,
  approveReimbursement,
  rejectReimbursement,
  bulkApproveReimbursements,
  bulkRejectReimbursements,
  markReimbursementPaid,
  getAllReimbursements,
  applyReimbursement,
  updateReimbursement,
  deleteReimbursement,
  getMyReimbursements,
} from "../../../api/superadmin/reimbursement/Sureimbursement.api";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

// ---- Reviewing Admin claims ----
export const useGetPendingReimbursements = () => {
  return useQuery({
    queryKey: ["superadmin-pending-reimbursements"],
    queryFn: getPendingReimbursements,
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });
};

const invalidateAll = (queryClient) => {
  // Refresh Pending Review Queue
  queryClient.invalidateQueries({
    queryKey: ["superadmin-pending-reimbursements"],
  });

  // Refresh All Claims
  queryClient.invalidateQueries({
    queryKey: ["superadmin-all-reimbursements"],
  });

  // Refresh SuperAdmin's My Claims
  queryClient.invalidateQueries({
    queryKey: ["superadmin-my-reimbursements"],
  });
};

export const useApproveReimbursement = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: approveReimbursement,
    onSuccess: () => invalidateAll(queryClient),
  });
};

export const useRejectReimbursement = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: rejectReimbursement,
    onSuccess: () => invalidateAll(queryClient),
  });
};

export const useBulkApproveReimbursements = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: bulkApproveReimbursements,
    onSuccess: () => invalidateAll(queryClient),
  });
};

export const useBulkRejectReimbursements = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: bulkRejectReimbursements,
    onSuccess: () => invalidateAll(queryClient),
  });
};

export const useMarkReimbursementPaid = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: markReimbursementPaid,
    onSuccess: () => invalidateAll(queryClient),
  });
};

// ---- Org-wide visibility: Employee + Manager + Admin claims, any status ----
export const useGetAllReimbursements = (filters) => {
  return useQuery({
    queryKey: ["superadmin-all-reimbursements", filters?.status || "any", filters?.submitterModel || "any"],
    queryFn: () => getAllReimbursements(filters),
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });
};

// ---- SuperAdmin's own reimbursement claims ----

export const useGetMyReimbursements = () => {
  return useQuery({
    queryKey: ["superadmin-my-reimbursements"],
    queryFn: getMyReimbursements,
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });
};

export const useApplyReimbursement = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: applyReimbursement,
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["superadmin-my-reimbursements"],
      });

      queryClient.invalidateQueries({
        queryKey: ["superadmin-all-reimbursements"],
      });

      queryClient.invalidateQueries({
        queryKey: ["superadmin-pending-reimbursements"],
      });
    },
  });
};

export const useUpdateReimbursement = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, data }) => updateReimbursement(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["superadmin-my-reimbursements"],
      });
      queryClient.invalidateQueries({
        queryKey: ["superadmin-all-reimbursements"],
      });
    },
  });
};

export const useDeleteReimbursement = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteReimbursement,
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["superadmin-my-reimbursements"],
      });
      queryClient.invalidateQueries({
        queryKey: ["superadmin-all-reimbursements"],
      });
    },
  });
};