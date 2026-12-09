import { api } from "../adminapi/auth/ad.auth.api";

const get = async (url, params) => (await api.get(url, { params })).data;
const post = async (url, body) => (await api.post(url, body)).data;
const put = async (url, body) => (await api.put(url, body)).data;
const del = async (url) => (await api.delete(url)).data;
const blob = async (url, params) =>
  (await api.get(url, { params, responseType: "blob" })).data;

export const getContractors = () => get("contractor/admin/contractors");
export const getContractor = (id) => get(`contractor/admin/contractors/${id}`);
export const updateChecklistItem = ({ id, key, ...body }) =>
  put(`contractor/admin/contractors/${id}/checklist/${key}`, body);
export const renewContract = ({ id, ...body }) =>
  post(`contractor/admin/contractors/${id}/renew`, body);
export const convertContractor = ({ id, ...body }) =>
  post(`contractor/admin/contractors/${id}/convert`, body);
export const downloadCompletionLetter = (id) =>
  blob(`contractor/admin/contractors/${id}/completion-letter`);
export const generateContractorInvoice = ({ id, ...body }) =>
  post(`contractor/admin/contractors/${id}/invoices/generate`, body);

export const getAgreements = (params) => get("contractor/admin/agreements", params);
export const previewAgreement = (params) => get("contractor/admin/agreements/preview", params);
export const sendAgreement = (body) => post("contractor/admin/agreements", body);
export const getAgreementAdmin = (id) => get(`contractor/admin/agreements/${id}`);
export const voidAgreement = (id) => post(`contractor/admin/agreements/${id}/void`);
export const downloadAgreementPdfAdmin = (id) =>
  blob(`contractor/admin/agreements/${id}/pdf`);

export const getAdminInvoices = (params) => get("contractor/admin/invoices", params);
export const getPayoutSummary = (params) => get("contractor/admin/invoices/summary", params);
export const exportInvoicesCsv = (params) => blob("contractor/admin/invoices/export", params);
export const approveInvoiceAdmin = ({ id, ...body }) =>
  post(`contractor/admin/invoices/${id}/approve`, body);
export const rejectInvoiceAdmin = ({ id, ...body }) =>
  post(`contractor/admin/invoices/${id}/reject`, body);
export const payInvoice = ({ id, ...body }) =>
  post(`contractor/admin/invoices/${id}/pay`, body);

export const getMyOverview = () => get("contractor/me/overview");
export const getMyAgreements = () => get("contractor/me/agreements");
export const signAgreement = ({ id, ...body }) =>
  post(`contractor/me/agreements/${id}/sign`, body);
export const declineAgreement = ({ id, ...body }) =>
  post(`contractor/me/agreements/${id}/decline`, body);
export const downloadMyAgreementPdf = (id) => blob(`contractor/me/agreements/${id}/pdf`);
export const getMyInvoices = () => get("contractor/me/invoices");
export const previewMyInvoice = (params) => get("contractor/me/invoices/preview", params);
export const createMyInvoice = (body) => post("contractor/me/invoices", body);
export const updateMyInvoice = ({ id, ...body }) => put(`contractor/me/invoices/${id}`, body);
export const deleteMyInvoice = (id) => del(`contractor/me/invoices/${id}`);
export const submitMyInvoice = (id) => post(`contractor/me/invoices/${id}/submit`);

export const getManagerInvoices = (params) => get("contractor/manager/invoices", params);
export const approveManagerInvoice = ({ id, ...body }) =>
  post(`contractor/manager/invoices/${id}/approve`, body);
export const rejectManagerInvoice = ({ id, ...body }) =>
  post(`contractor/manager/invoices/${id}/reject`, body);
