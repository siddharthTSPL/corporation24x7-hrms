import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "../../api/contractor/contractor.api";

const ROOT = "contractor";

const useRefreshingMutation = (mutationFn, extraKeys = []) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [ROOT] });
      extraKeys.forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));
    },
  });
};

export const useContractors = () =>
  useQuery({ queryKey: [ROOT, "admin", "list"], queryFn: api.getContractors });

export const useContractor = (id) =>
  useQuery({
    queryKey: [ROOT, "admin", "detail", id],
    queryFn: () => api.getContractor(id),
    enabled: Boolean(id),
  });

export const useUpdateChecklistItem = () => useRefreshingMutation(api.updateChecklistItem);
export const useRenewContract = () => useRefreshingMutation(api.renewContract, ["employees", "auth"]);
export const useConvertContractor = () =>
  useRefreshingMutation(api.convertContractor, ["employees", "auth"]);
export const useGenerateContractorInvoice = () =>
  useRefreshingMutation(api.generateContractorInvoice);

export const useAgreements = (params) =>
  useQuery({
    queryKey: [ROOT, "admin", "agreements", params],
    queryFn: () => api.getAgreements(params),
  });
export const useSendAgreement = () => useRefreshingMutation(api.sendAgreement);
export const useVoidAgreement = () => useRefreshingMutation(api.voidAgreement);

export const useAdminInvoices = (params) =>
  useQuery({
    queryKey: [ROOT, "admin", "invoices", params],
    queryFn: () => api.getAdminInvoices(params),
  });
export const usePayoutSummary = (params) =>
  useQuery({
    queryKey: [ROOT, "admin", "summary", params],
    queryFn: () => api.getPayoutSummary(params),
  });
export const useApproveInvoiceAdmin = () => useRefreshingMutation(api.approveInvoiceAdmin);
export const useRejectInvoiceAdmin = () => useRefreshingMutation(api.rejectInvoiceAdmin);
export const usePayInvoice = () => useRefreshingMutation(api.payInvoice);

export const useMyOverview = (enabled = true) =>
  useQuery({ queryKey: [ROOT, "me", "overview"], queryFn: api.getMyOverview, enabled });
export const useMyAgreements = () =>
  useQuery({ queryKey: [ROOT, "me", "agreements"], queryFn: api.getMyAgreements });
export const useSignAgreement = () => useRefreshingMutation(api.signAgreement);
export const useDeclineAgreement = () => useRefreshingMutation(api.declineAgreement);
export const useMyInvoices = () =>
  useQuery({ queryKey: [ROOT, "me", "invoices"], queryFn: api.getMyInvoices });
export const useCreateMyInvoice = () => useRefreshingMutation(api.createMyInvoice);
export const useUpdateMyInvoice = () => useRefreshingMutation(api.updateMyInvoice);
export const useDeleteMyInvoice = () => useRefreshingMutation(api.deleteMyInvoice);
export const useSubmitMyInvoice = () => useRefreshingMutation(api.submitMyInvoice);

export const useManagerInvoices = (params) =>
  useQuery({
    queryKey: [ROOT, "manager", "invoices", params],
    queryFn: () => api.getManagerInvoices(params),
  });
export const useApproveManagerInvoice = () => useRefreshingMutation(api.approveManagerInvoice);
export const useRejectManagerInvoice = () => useRefreshingMutation(api.rejectManagerInvoice);
