import {
  applyReimbursement,
  updateReimbursement,
  deleteReimbursement,
  getMyReimbursements,
  getManagerPendingReimbursements,
  getManagerAllReimbursements,
  approveManagerReimbursement,
  rejectManagerReimbursement,
} from "../../../api/managerapi/reimbursement/Mareimbursement.api";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

export const useGetMyReimbursements = () => {
  return useQuery({
    queryKey: ["manager-reimbursements"],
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
      queryClient.invalidateQueries({ queryKey: ["manager-reimbursements"] });
    },
  });
};

export const useUpdateReimbursement = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }) => updateReimbursement(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["manager-reimbursements"] });
    },
  });
};

export const useDeleteReimbursement = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteReimbursement,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["manager-reimbursements"] });
    },
  });
};

export const useGetManagerPendingReimbursements = () => {
  return useQuery({
    queryKey: ["manager-reimbursements-pending"],
    queryFn: getManagerPendingReimbursements,
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });
};

export const useGetManagerAllReimbursements = (status) => {
  return useQuery({
    queryKey: ["manager-reimbursements-all", status || "all"],
    queryFn: () => getManagerAllReimbursements(status),
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });
};

export const useApproveManagerReimbursement = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: approveManagerReimbursement,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["manager-reimbursements-pending"] });
      queryClient.invalidateQueries({ queryKey: ["manager-reimbursements-all"] });
    },
  });
};

export const useRejectManagerReimbursement = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: rejectManagerReimbursement,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["manager-reimbursements-pending"] });
      queryClient.invalidateQueries({ queryKey: ["manager-reimbursements-all"] });
    },
  });
};