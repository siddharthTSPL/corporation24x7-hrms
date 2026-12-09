const express = require("express");
const asyncHandler = require("../middleware/errorhandling/asynchandler");
const authemployee = require("../middleware/auth/employee.middleware");
const managermiddleware = require("../middleware/auth/manager.middleware");
const adminDelegatedAccess = require("../middleware/auth/adminDelegatedAccess.middleware");
const c = require("../controllers/contractor.controller");

const router = express.Router();
const onboardingAccess = adminDelegatedAccess("onboarding");

router.get("/admin/contractors", onboardingAccess, c.listContractors);
router.get("/admin/contractors/:id", onboardingAccess, c.getContractor);
router.put("/admin/contractors/:id/checklist/:key", onboardingAccess, c.updateChecklistItem);
router.post("/admin/contractors/:id/renew", onboardingAccess, c.renewContract);
router.post("/admin/contractors/:id/convert", onboardingAccess, c.convertToEmployee);
router.get("/admin/contractors/:id/completion-letter", onboardingAccess, c.completionLetter);
router.post("/admin/contractors/:id/invoices/generate", onboardingAccess, c.generateInvoiceAdmin);

router.get("/admin/agreements", onboardingAccess, c.listAgreements);
router.get("/admin/agreements/preview", onboardingAccess, c.previewAgreement);
router.post("/admin/agreements", onboardingAccess, c.sendAgreement);
router.get("/admin/agreements/:agreementId", onboardingAccess, c.getAgreementAdmin);
router.get("/admin/agreements/:agreementId/pdf", onboardingAccess, c.agreementPdfAdmin);
router.post("/admin/agreements/:agreementId/void", onboardingAccess, c.voidAgreement);

router.get("/admin/invoices", onboardingAccess, c.listInvoicesAdmin);
router.get("/admin/invoices/export", onboardingAccess, c.exportInvoices);
router.get("/admin/invoices/summary", onboardingAccess, c.payoutSummary);
router.post("/admin/invoices/:invoiceId/approve", onboardingAccess, c.approveInvoiceAdmin);
router.post("/admin/invoices/:invoiceId/reject", onboardingAccess, c.rejectInvoiceAdmin);
router.post("/admin/invoices/:invoiceId/pay", onboardingAccess, c.payInvoice);

router.get("/me/overview", authemployee, c.myOverview);
router.get("/me/checklist", authemployee, c.myChecklist);
router.get("/me/agreements", authemployee, c.myAgreements);
router.post("/me/agreements/:agreementId/sign", authemployee, c.signAgreement);
router.post("/me/agreements/:agreementId/decline", authemployee, c.declineAgreement);
router.get("/me/agreements/:agreementId/pdf", authemployee, c.myAgreementPdf);
router.get("/me/invoices", authemployee, c.myInvoices);
router.get("/me/invoices/preview", authemployee, c.previewMyInvoice);
router.post("/me/invoices", authemployee, c.createMyInvoice);
router.put("/me/invoices/:invoiceId", authemployee, c.updateMyInvoice);
router.delete("/me/invoices/:invoiceId", authemployee, c.deleteMyInvoice);
router.post("/me/invoices/:invoiceId/submit", authemployee, c.submitMyInvoice);

router.get("/manager/invoices", managermiddleware, c.managerListInvoices);
router.post("/manager/invoices/:invoiceId/approve", managermiddleware, c.managerApproveInvoice);
router.post("/manager/invoices/:invoiceId/reject", managermiddleware, c.managerRejectInvoice);

module.exports = router;
