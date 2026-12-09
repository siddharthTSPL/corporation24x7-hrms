const mongoose = require("mongoose");
const User = require("../Models/user.model");
const AssetModel = require("../Models/asset.model");
const ContractAgreement = require("../Models/contractagreement.model");
const ContractorInvoice = require("../Models/contractorinvoice.model");
const assignDefaultLeave = require("../automatic/bydefaultleaveset");
const { assignDefaultPermissions } = require("../utils/Onboardingdefaults.utils");
const { canOnboardUser, incrementActiveUserCount } = require("../utils/Licensecheck");
const { logAudit } = require("../utils/auditLog.utils");
const { prepareRenewal } = require("../utils/contractor.utils");
const { renderPdf } = require("../utils/contractorPdf.utils");
const { parseISTDateOnly, endOfISTDay, getISTDateParts, istDateFromYMD } = require("../utils/Istdate.utils");
const {
  hashBody,
  fmtDate,
  fmtMoney,
  fullName,
  buildAgreement,
  buildCompletionLetter,
} = require("../utils/contractorDocs.utils");
const {
  CHECKLIST_DEFS,
  getOrgAdmins,
  getOrgName,
  notify,
  contractorRecipient,
  managerRecipient,
  ensureChecklist,
  buildChecklistView,
  issueAgreement,
  computeAmounts,
  clipToContract,
  unitsFor,
  findOverlap,
  buildInvoice,
  generateInvoiceForPeriod,
  contractDaysLeft,
} = require("../utils/contractorFlow.utils");

const fail = (message, statusCode = 400) =>
  Object.assign(new Error(message), { statusCode });

const wrap = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

const isId = (v) => mongoose.Types.ObjectId.isValid(v);

const adminActor = (req) => ({
  id: req.admin._id,
  model: req.actorModel || "Admin",
  name:
    `${req.admin.f_name || ""} ${req.admin.l_name || ""}`.trim() ||
    req.admin.organisation_name ||
    "",
});

const CONTRACTOR_SELECT =
  "empid uid f_name l_name work_email personal_contact department designation profile_image working_status status Under_manager organisation_id workerType contract pan_number date_of_joining office_location";

const loadContractor = async (organisation_id, id) => {
  if (!isId(id)) throw fail("Invalid contractor id");
  const contractor = await User.findOne({
    _id: id,
    organisation_id,
    workerType: "contractor",
  }).select(CONTRACTOR_SELECT);
  if (!contractor) throw fail("Contractor not found", 404);
  return contractor;
};

const effectiveStatus = (c, now = new Date()) => {
  const status = c.contract?.status;
  const daysLeft = contractDaysLeft(c.contract, now);
  if (status === "terminated") return "terminated";
  if (status === "expired" || (daysLeft !== null && daysLeft < 0)) return "expired";
  if (c.working_status && c.working_status !== "working") return "ended";
  if (daysLeft !== null && daysLeft <= 30) return "expiring";
  return "active";
};

const decorate = (c) => ({
  ...c,
  daysLeft: contractDaysLeft(c.contract),
  effectiveStatus: effectiveStatus(c),
});

const agreementPdfBuffer = async (agreement, contractor) => {
  const signed = agreement.status === "SIGNED";
  const footer = signed
    ? [
        `Electronically signed by: ${agreement.signerName}`,
        `Signed on: ${new Date(agreement.signedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`,
        `IP address: ${agreement.signerIp || "-"}`,
        `Document fingerprint (SHA-256): ${agreement.bodyHash}`,
      ]
    : [`Status: ${agreement.status} - not yet signed`, `Document fingerprint (SHA-256): ${agreement.bodyHash}`];
  return renderPdf({
    title: agreement.title,
    subtitle: `Contractor: ${fullName(contractor)} | Employee ID: ${contractor.empid}`,
    body: agreement.body,
    footerLines: footer,
  });
};

const sendPdf = (res, buffer, filename) => {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(buffer);
};

exports.listContractors = wrap(async (req, res) => {
  const organisation_id = req.admin.organisation_id;
  const contractors = await User.find({ organisation_id, workerType: "contractor" })
    .select(CONTRACTOR_SELECT)
    .populate("Under_manager", "f_name l_name")
    .sort({ createdAt: -1 })
    .lean();

  const ids = contractors.map((c) => c._id);
  const [agreementStats, checklists] = await Promise.all([
    ContractAgreement.aggregate([
      { $match: { organisation_id: new mongoose.Types.ObjectId(organisation_id), contractor: { $in: ids }, kind: { $in: ["CONTRACT", "NDA", "RENEWAL"] } } },
      { $group: { _id: { c: "$contractor", s: "$status" }, n: { $sum: 1 } } },
    ]),
    Promise.all(contractors.map((c) => buildChecklistView(c).catch(() => null))),
  ]);

  const pendingMap = {};
  for (const row of agreementStats) {
    if (row._id.s === "PENDING") pendingMap[String(row._id.c)] = row.n;
  }

  const rows = contractors.map((c, i) => ({
    ...decorate(c),
    pendingAgreements: pendingMap[String(c._id)] || 0,
    checklist: checklists[i]
      ? { done: checklists[i].done, total: checklists[i].total, percent: checklists[i].percent }
      : null,
  }));

  const summary = {
    total: rows.length,
    active: rows.filter((r) => r.effectiveStatus === "active").length,
    expiring: rows.filter((r) => r.effectiveStatus === "expiring").length,
    expired: rows.filter((r) => ["expired", "ended", "terminated"].includes(r.effectiveStatus)).length,
  };

  res.status(200).json({ success: true, summary, contractors: rows });
});

exports.getContractor = wrap(async (req, res) => {
  const organisation_id = req.admin.organisation_id;
  const contractor = await loadContractor(organisation_id, req.params.id);
  const [agreements, checklist, invoices] = await Promise.all([
    ContractAgreement.find({ organisation_id, contractor: contractor._id })
      .select("-body")
      .sort({ createdAt: -1 })
      .lean(),
    buildChecklistView(contractor),
    ContractorInvoice.find({ organisation_id, contractor: contractor._id })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean(),
  ]);
  const populated = await User.findById(contractor._id)
    .select(CONTRACTOR_SELECT)
    .populate("Under_manager", "f_name l_name")
    .lean();
  res.status(200).json({
    success: true,
    contractor: decorate(populated),
    agreements,
    checklist,
    invoices,
  });
});

exports.previewAgreement = wrap(async (req, res) => {
  const organisation_id = req.admin.organisation_id;
  const { contractorId, kind } = req.query;
  if (!["CONTRACT", "NDA", "RENEWAL"].includes(kind)) throw fail("Invalid agreement type");
  const contractor = await loadContractor(organisation_id, contractorId);
  const orgName = await getOrgName(organisation_id);
  const built = buildAgreement({ kind, orgName, contractor, contract: contractor.contract || {} });
  res.status(200).json({ success: true, ...built });
});

exports.sendAgreement = wrap(async (req, res) => {
  const organisation_id = req.admin.organisation_id;
  const { contractorId, kind, body, title } = req.body;
  if (!["CONTRACT", "NDA", "RENEWAL"].includes(kind)) throw fail("Invalid agreement type");
  const contractor = await loadContractor(organisation_id, contractorId);
  if (contractor.working_status !== "working") throw fail("Contractor account is not active");

  await ContractAgreement.updateMany(
    { organisation_id, contractor: contractor._id, kind, status: "PENDING" },
    { $set: { status: "VOID", voidedAt: new Date() } }
  );

  const actor = adminActor(req);
  const agreement = await issueAgreement({ contractor, kind, actor, body, title });
  await logAudit({
    organisation_id,
    module: "contractor",
    action: "agreement.sent",
    actor,
    target: { id: contractor._id, model: "User", name: fullName(contractor) },
    meta: { kind, agreementId: agreement._id },
  });
  res.status(201).json({ success: true, message: "Agreement sent for e-signature", agreement });
});

exports.listAgreements = wrap(async (req, res) => {
  const organisation_id = req.admin.organisation_id;
  const filter = { organisation_id };
  if (req.query.contractorId) {
    if (!isId(req.query.contractorId)) throw fail("Invalid contractor id");
    filter.contractor = req.query.contractorId;
  }
  if (req.query.status) filter.status = req.query.status;
  const agreements = await ContractAgreement.find(filter)
    .select("-body")
    .populate("contractor", "f_name l_name empid")
    .sort({ createdAt: -1 })
    .limit(300)
    .lean();
  res.status(200).json({ success: true, agreements });
});

exports.getAgreementAdmin = wrap(async (req, res) => {
  const organisation_id = req.admin.organisation_id;
  const agreement = await ContractAgreement.findOne({ _id: req.params.agreementId, organisation_id }).lean();
  if (!agreement) throw fail("Agreement not found", 404);
  res.status(200).json({ success: true, agreement });
});

exports.voidAgreement = wrap(async (req, res) => {
  const organisation_id = req.admin.organisation_id;
  const agreement = await ContractAgreement.findOne({ _id: req.params.agreementId, organisation_id });
  if (!agreement) throw fail("Agreement not found", 404);
  if (agreement.status !== "PENDING") throw fail("Only pending agreements can be voided");
  agreement.status = "VOID";
  agreement.voidedAt = new Date();
  await agreement.save();
  res.status(200).json({ success: true, message: "Agreement voided" });
});

exports.agreementPdfAdmin = wrap(async (req, res) => {
  const organisation_id = req.admin.organisation_id;
  const agreement = await ContractAgreement.findOne({ _id: req.params.agreementId, organisation_id });
  if (!agreement) throw fail("Agreement not found", 404);
  const contractor = await User.findById(agreement.contractor).select("f_name l_name empid");
  sendPdf(res, await agreementPdfBuffer(agreement, contractor), `${agreement.kind.toLowerCase()}-${contractor.empid}.pdf`);
});

exports.updateChecklistItem = wrap(async (req, res) => {
  const organisation_id = req.admin.organisation_id;
  const contractor = await loadContractor(organisation_id, req.params.id);
  const { key } = req.params;
  const def = CHECKLIST_DEFS.find((d) => d.key === key);
  if (!def) throw fail("Unknown checklist item", 404);
  if (def.auto) throw fail("This item updates automatically");

  const { done, note } = req.body;
  const actor = adminActor(req);
  const doc = await ensureChecklist(contractor);
  let item = doc.items.find((i) => i.key === key);
  if (!item) {
    doc.items.push({ key });
    item = doc.items[doc.items.length - 1];
  }
  if (done !== undefined) {
    item.done = Boolean(done);
    item.doneAt = item.done ? new Date() : undefined;
    item.doneBy = item.done ? actor.id : undefined;
    item.doneByModel = item.done ? actor.model : undefined;
  }
  if (note !== undefined) item.note = String(note || "").trim().slice(0, 300);
  await doc.save();

  res.status(200).json({ success: true, checklist: await buildChecklistView(contractor) });
});

const reactivate = async (contractor, organisation_id) => {
  if (contractor.working_status === "working") return;
  if (contractor.contract?.status === "terminated")
    throw fail("This contract was terminated. Onboard the contractor again instead.");
  const license = await canOnboardUser(organisation_id);
  if (!license.allowed) throw fail(license.message, 403);
  await incrementActiveUserCount(organisation_id);
  await User.updateOne(
    { _id: contractor._id },
    { $set: { working_status: "working", status: "active" } }
  );
};

exports.renewContract = wrap(async (req, res) => {
  const organisation_id = req.admin.organisation_id;
  const contractor = await loadContractor(organisation_id, req.params.id);
  if (contractor.contract?.status === "converted") throw fail("Contractor was already converted");

  const prepared = prepareRenewal(contractor.contract?.toObject?.() || contractor.contract, req.body);
  if (prepared.error) throw fail(prepared.error);

  await reactivate(contractor, organisation_id);

  const actor = adminActor(req);
  const note = String(req.body.note || "").trim().slice(0, 300);
  await User.updateOne(
    { _id: contractor._id },
    {
      $set: prepared.set,
      $push: {
        "contract.history": {
          ...prepared.snapshot,
          note,
          renewedAt: new Date(),
          renewedBy: actor.id,
          renewedByModel: actor.model,
        },
      },
    }
  );

  const refreshed = await User.findById(contractor._id).select(CONTRACTOR_SELECT);
  let agreement = null;
  if (req.body.sendAgreement !== false) {
    agreement = await issueAgreement({ contractor: refreshed, kind: "RENEWAL", actor });
  }

  await notify({
    organisation_id,
    recipients: [contractorRecipient(refreshed)],
    type: "system",
    title: "Your contract has been renewed",
    message: `Your contract now runs until ${fmtDate(refreshed.contract.endDate)}.`,
    link: "/contractor-portal",
    ctaLabel: "Open contractor portal",
    ctaPath: "/contractor-portal",
  });
  await logAudit({
    organisation_id,
    module: "contractor",
    action: "contract.renewed",
    actor,
    target: { id: contractor._id, model: "User", name: fullName(contractor) },
    meta: { endDate: refreshed.contract.endDate, rate: refreshed.contract.rate },
  });

  res.status(200).json({
    success: true,
    message: "Contract renewed",
    contract: refreshed.contract,
    agreement,
  });
});

exports.convertToEmployee = wrap(async (req, res) => {
  const organisation_id = req.admin.organisation_id;
  const contractor = await loadContractor(organisation_id, req.params.id);
  if (contractor.contract?.status === "converted") throw fail("Contractor was already converted");

  const { designation, department, Under_manager, date_of_joining, employeeType } = req.body;
  if (employeeType && !["Regular Employee", "Team Lead"].includes(employeeType))
    throw fail("Invalid employee type");
  if (Under_manager) {
    const Manager = require("../Models/manager.model");
    const exists = await Manager.findOne({ _id: Under_manager, organisation_id }).select("_id").lean();
    if (!exists) throw fail("Assigned manager not found in this organisation", 404);
  }

  await reactivate(contractor, organisation_id);

  const actor = adminActor(req);
  const joining = date_of_joining ? parseISTDateOnly(date_of_joining) : new Date();
  if (Number.isNaN(joining.getTime())) throw fail("Invalid joining date");

  await User.updateOne(
    { _id: contractor._id },
    {
      $set: {
        workerType: "employee",
        "contract.status": "converted",
        "contract.convertedAt": new Date(),
        date_of_joining: joining,
        ...(designation && { designation: String(designation).trim() }),
        ...(department && { department: String(department).trim() }),
        ...(Under_manager && { Under_manager }),
        ...(employeeType && { employeeType, isTeamLead: employeeType === "Team Lead" }),
      },
    }
  );

  const converted = await User.findById(contractor._id);
  await assignDefaultLeave(converted, false);
  await assignDefaultPermissions(
    converted._id,
    converted.role || "employee",
    organisation_id,
    actor.id,
    actor.model,
    null,
    undefined
  );
  await ContractAgreement.updateMany(
    { organisation_id, contractor: contractor._id, status: "PENDING" },
    { $set: { status: "VOID", voidedAt: new Date() } }
  );

  await notify({
    organisation_id,
    recipients: [contractorRecipient(converted)],
    type: "system",
    title: "Welcome aboard as a full-time employee",
    message: "Your contractor engagement has been converted to full-time employment. Please log in again to see your updated access.",
    priority: "high",
  });
  await logAudit({
    organisation_id,
    module: "contractor",
    action: "contractor.converted",
    actor,
    target: { id: contractor._id, model: "User", name: fullName(contractor) },
    meta: { designation, department, employeeType },
  });

  res.status(200).json({ success: true, message: "Contractor converted to employee" });
});

exports.completionLetter = wrap(async (req, res) => {
  const organisation_id = req.admin.organisation_id;
  const contractor = await User.findOne({
    _id: req.params.id,
    organisation_id,
    "contract.startDate": { $exists: true },
  }).select(CONTRACTOR_SELECT);
  if (!contractor) throw fail("Contractor not found", 404);
  if (contractor.workerType === "contractor" && contractor.working_status === "working" && contractDaysLeft(contractor.contract) >= 0)
    throw fail("Completion letter is available once the contract has ended");
  const orgName = await getOrgName(organisation_id);
  const body = buildCompletionLetter({ orgName, contractor, contract: contractor.contract });
  const buffer = await renderPdf({
    title: "Contract Completion Certificate",
    subtitle: `${fullName(contractor)} | ${contractor.empid}`,
    body: body.split("\n\n").slice(1).join("\n\n"),
  });
  sendPdf(res, buffer, `completion-${contractor.empid}.pdf`);
});

const invoiceFilter = (req) => {
  const filter = { organisation_id: req.admin.organisation_id };
  if (req.query.status) filter.status = req.query.status;
  if (req.query.contractorId && isId(req.query.contractorId)) filter.contractor = req.query.contractorId;
  if (req.query.from || req.query.to) {
    filter.periodEnd = {};
    if (req.query.from) filter.periodEnd.$gte = parseISTDateOnly(req.query.from);
    if (req.query.to) filter.periodEnd.$lte = endOfISTDay(parseISTDateOnly(req.query.to));
  }
  return filter;
};

exports.listInvoicesAdmin = wrap(async (req, res) => {
  const invoices = await ContractorInvoice.find(invoiceFilter(req))
    .populate("contractor", "f_name l_name empid pan_number")
    .sort({ createdAt: -1 })
    .limit(500)
    .lean();
  res.status(200).json({ success: true, invoices });
});

const loadInvoice = async (organisation_id, id) => {
  if (!isId(id)) throw fail("Invalid invoice id");
  const invoice = await ContractorInvoice.findOne({ _id: id, organisation_id });
  if (!invoice) throw fail("Invoice not found", 404);
  return invoice;
};

const pushHistory = (invoice, actor, action, note = "") => {
  invoice.history.push({ action, by: actor.id, byModel: actor.model, byName: actor.name || "", note, at: new Date() });
};

const notifyInvoiceContractor = async (invoice, title, message) => {
  const contractor = await User.findById(invoice.contractor).select("_id work_email organisation_id");
  if (!contractor) return;
  await notify({
    organisation_id: invoice.organisation_id,
    recipients: [contractorRecipient(contractor)],
    type: "payroll",
    title,
    message,
    link: "/contractor-portal",
    ctaLabel: "View invoices",
    ctaPath: "/contractor-portal",
  });
};

exports.approveInvoiceAdmin = wrap(async (req, res) => {
  const invoice = await loadInvoice(req.admin.organisation_id, req.params.invoiceId);
  if (!["SUBMITTED", "MANAGER_APPROVED"].includes(invoice.status))
    throw fail("Only submitted invoices can be approved");
  invoice.status = "APPROVED";
  invoice.approvedAt = new Date();
  pushHistory(invoice, adminActor(req), "APPROVED", req.body.note);
  await invoice.save();
  await notifyInvoiceContractor(invoice, `Invoice ${invoice.invoiceNumber} approved`, `Your invoice for ${fmtMoney(invoice.netPayable)} has been approved and is queued for payment.`);
  res.status(200).json({ success: true, message: "Invoice approved", invoice });
});

exports.rejectInvoiceAdmin = wrap(async (req, res) => {
  const invoice = await loadInvoice(req.admin.organisation_id, req.params.invoiceId);
  const reason = String(req.body.reason || "").trim();
  if (!reason) throw fail("Rejection reason is required");
  if (!["SUBMITTED", "MANAGER_APPROVED", "APPROVED"].includes(invoice.status))
    throw fail("This invoice cannot be rejected");
  invoice.status = "REJECTED";
  invoice.rejectedAt = new Date();
  invoice.rejectionReason = reason.slice(0, 500);
  pushHistory(invoice, adminActor(req), "REJECTED", reason);
  await invoice.save();
  await notifyInvoiceContractor(invoice, `Invoice ${invoice.invoiceNumber} rejected`, `Reason: ${reason}`);
  res.status(200).json({ success: true, message: "Invoice rejected", invoice });
});

exports.payInvoice = wrap(async (req, res) => {
  const invoice = await loadInvoice(req.admin.organisation_id, req.params.invoiceId);
  if (invoice.status !== "APPROVED") throw fail("Only approved invoices can be marked as paid");
  const { mode, reference, paidOn } = req.body;
  if (!["BANK_TRANSFER", "UPI", "CHEQUE", "CASH", "OTHER"].includes(mode)) throw fail("Select a valid payment mode");
  const paidDate = paidOn ? parseISTDateOnly(paidOn) : new Date();
  if (Number.isNaN(paidDate.getTime())) throw fail("Invalid payment date");
  invoice.status = "PAID";
  invoice.paidAt = new Date();
  invoice.payment = { mode, reference: String(reference || "").trim().slice(0, 100), paidOn: paidDate };
  pushHistory(invoice, adminActor(req), "PAID", `${mode}${reference ? ` / ${reference}` : ""}`);
  await invoice.save();
  await notifyInvoiceContractor(invoice, `Payment released for ${invoice.invoiceNumber}`, `${fmtMoney(invoice.netPayable)} has been paid (net of TDS).`);
  res.status(200).json({ success: true, message: "Invoice marked as paid", invoice });
});

exports.generateInvoiceAdmin = wrap(async (req, res) => {
  const organisation_id = req.admin.organisation_id;
  const contractor = await loadContractor(organisation_id, req.params.id);
  const { periodStart, periodEnd, autoSubmit } = req.body;
  if (!periodStart || !periodEnd) throw fail("Period start and end are required");
  const start = parseISTDateOnly(periodStart);
  const end = endOfISTDay(parseISTDateOnly(periodEnd));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start)
    throw fail("Invalid billing period");

  const actor = adminActor(req);
  const result = await generateInvoiceForPeriod({
    contractor,
    start,
    end,
    actor,
    status: autoSubmit ? "SUBMITTED" : "DRAFT",
  });
  if (result.skipped) throw fail(result.skipped);

  await notifyInvoiceContractor(result.invoice, `Invoice ${result.invoice.invoiceNumber} generated`, autoSubmit ? "An invoice was generated and submitted on your behalf." : "A draft invoice was generated for you. Please review and submit it.");
  res.status(201).json({ success: true, message: "Invoice generated", invoice: result.invoice });
});

const csvCell = (v) => {
  const s = v === undefined || v === null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

exports.exportInvoices = wrap(async (req, res) => {
  const invoices = await ContractorInvoice.find(invoiceFilter(req))
    .populate("contractor", "f_name l_name empid pan_number")
    .sort({ periodStart: 1 })
    .lean();
  const header = ["Invoice No", "Contractor", "Emp ID", "PAN", "Period Start", "Period End", "Rate Type", "Units", "Rate", "Gross", "GST", "TDS %", "TDS", "Net Payable", "Status", "Paid On", "Payment Mode", "Reference"];
  const rows = invoices.map((i) => [
    i.invoiceNumber,
    fullName(i.contractor),
    i.contractor?.empid,
    i.contractor?.pan_number,
    fmtDate(i.periodStart),
    fmtDate(i.periodEnd),
    i.rateType,
    i.units,
    i.rate,
    i.grossAmount,
    i.gstAmount,
    i.tdsPercent,
    i.tdsAmount,
    i.netPayable,
    i.status,
    i.payment?.paidOn ? fmtDate(i.payment.paidOn) : "",
    i.payment?.mode,
    i.payment?.reference,
  ]);
  const csv = [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="contractor-invoices.csv"');
  res.send(csv);
});

exports.payoutSummary = wrap(async (req, res) => {
  const organisation_id = req.admin.organisation_id;
  const nowYear = getISTDateParts(new Date());
  const defaultFy = nowYear.month >= 4 ? nowYear.year : nowYear.year - 1;
  const fy = Number(req.query.fy) || defaultFy;
  const from = istDateFromYMD(fy, 4, 1);
  const to = endOfISTDay(istDateFromYMD(fy + 1, 3, 31));

  const invoices = await ContractorInvoice.find({
    organisation_id,
    status: { $in: ["SUBMITTED", "MANAGER_APPROVED", "APPROVED", "PAID"] },
    periodEnd: { $gte: from, $lte: to },
  })
    .populate("contractor", "f_name l_name empid pan_number")
    .lean();

  const totals = { gross: 0, gst: 0, tds: 0, net: 0, paid: 0, pending: 0 };
  const byContractor = {};
  for (const inv of invoices) {
    const counted = ["APPROVED", "PAID"].includes(inv.status);
    if (counted) {
      totals.gross += inv.grossAmount;
      totals.gst += inv.gstAmount;
      totals.tds += inv.tdsAmount;
      totals.net += inv.netPayable;
    }
    if (inv.status === "PAID") totals.paid += inv.netPayable;
    else totals.pending += inv.netPayable;

    const key = String(inv.contractor?._id);
    if (!byContractor[key]) {
      byContractor[key] = {
        name: fullName(inv.contractor),
        empid: inv.contractor?.empid,
        pan: inv.contractor?.pan_number || "",
        gross: 0,
        tds: 0,
        net: 0,
        paid: 0,
      };
    }
    if (counted) {
      byContractor[key].gross += inv.grossAmount;
      byContractor[key].tds += inv.tdsAmount;
      byContractor[key].net += inv.netPayable;
    }
    if (inv.status === "PAID") byContractor[key].paid += inv.netPayable;
  }

  const r2 = (n) => Math.round(n * 100) / 100;
  Object.keys(totals).forEach((k) => (totals[k] = r2(totals[k])));
  const rows = Object.values(byContractor).map((r) => ({ ...r, gross: r2(r.gross), tds: r2(r.tds), net: r2(r.net), paid: r2(r.paid) }));

  res.status(200).json({ success: true, fy: `${fy}-${String(fy + 1).slice(2)}`, totals, byContractor: rows });
});

const requireContractor = (req) => {
  const me = req.employee;
  if (!me || me.workerType !== "contractor") throw fail("Only contractors can use this", 403);
  return me;
};

const myContractor = async (req) => {
  const me = requireContractor(req);
  const contractor = await User.findById(me._id).select(CONTRACTOR_SELECT);
  if (!contractor) throw fail("Contractor not found", 404);
  return contractor;
};

exports.myOverview = wrap(async (req, res) => {
  const contractor = await myContractor(req);
  const organisation_id = contractor.organisation_id;
  const [checklist, pending, invoiceStats] = await Promise.all([
    buildChecklistView(contractor),
    ContractAgreement.countDocuments({ organisation_id, contractor: contractor._id, status: "PENDING" }),
    ContractorInvoice.aggregate([
      { $match: { organisation_id: new mongoose.Types.ObjectId(organisation_id), contractor: contractor._id } },
      { $group: { _id: "$status", n: { $sum: 1 }, net: { $sum: "$netPayable" } } },
    ]),
  ]);
  res.status(200).json({
    success: true,
    contract: contractor.contract,
    daysLeft: contractDaysLeft(contractor.contract),
    effectiveStatus: effectiveStatus(contractor),
    pendingAgreements: pending,
    checklist,
    invoiceStats,
  });
});

exports.myChecklist = wrap(async (req, res) => {
  const contractor = await myContractor(req);
  res.status(200).json({ success: true, checklist: await buildChecklistView(contractor) });
});

exports.myAgreements = wrap(async (req, res) => {
  const contractor = await myContractor(req);
  const agreements = await ContractAgreement.find({
    organisation_id: contractor.organisation_id,
    contractor: contractor._id,
    status: { $ne: "VOID" },
  })
    .sort({ createdAt: -1 })
    .lean();
  res.status(200).json({ success: true, agreements });
});

const loadMyAgreement = async (contractor, id) => {
  if (!isId(id)) throw fail("Invalid agreement id");
  const agreement = await ContractAgreement.findOne({
    _id: id,
    organisation_id: contractor.organisation_id,
    contractor: contractor._id,
  });
  if (!agreement) throw fail("Agreement not found", 404);
  return agreement;
};

exports.signAgreement = wrap(async (req, res) => {
  const contractor = await myContractor(req);
  const agreement = await loadMyAgreement(contractor, req.params.agreementId);
  if (agreement.status !== "PENDING") throw fail("This agreement is no longer open for signing");
  if (hashBody(agreement.body) !== agreement.bodyHash) throw fail("Agreement content has changed. Please contact HR.", 409);

  const { signerName, consent } = req.body;
  if (consent !== true) throw fail("Please confirm that you agree to the terms");
  const typed = String(signerName || "").trim().replace(/\s+/g, " ").toLowerCase();
  const expected = fullName(contractor).replace(/\s+/g, " ").toLowerCase();
  if (!typed || typed !== expected) throw fail(`Type your full name exactly as "${fullName(contractor)}" to sign`);

  agreement.status = "SIGNED";
  agreement.signedAt = new Date();
  agreement.signerName = fullName(contractor);
  agreement.signerIp = req.ip || req.headers["x-forwarded-for"] || "";
  agreement.signerUserAgent = String(req.headers["user-agent"] || "").slice(0, 300);
  await agreement.save();

  const admins = await getOrgAdmins(contractor.organisation_id);
  const manager = await managerRecipient(contractor);
  await notify({
    organisation_id: contractor.organisation_id,
    recipients: [...admins, manager],
    type: "document",
    title: `${agreement.title} signed`,
    message: `${fullName(contractor)} (${contractor.empid}) has e-signed the ${agreement.title}.`,
    link: "/contractors",
    ctaLabel: "Open contractors",
    ctaPath: "/contractors",
  });

  res.status(200).json({ success: true, message: "Agreement signed successfully", agreement });
});

exports.declineAgreement = wrap(async (req, res) => {
  const contractor = await myContractor(req);
  const agreement = await loadMyAgreement(contractor, req.params.agreementId);
  if (agreement.status !== "PENDING") throw fail("This agreement is no longer open");
  const reason = String(req.body.reason || "").trim();
  if (!reason) throw fail("Please share a reason for declining");
  agreement.status = "DECLINED";
  agreement.declinedAt = new Date();
  agreement.declineReason = reason.slice(0, 500);
  await agreement.save();

  const admins = await getOrgAdmins(contractor.organisation_id);
  await notify({
    organisation_id: contractor.organisation_id,
    recipients: admins,
    type: "document",
    title: `${agreement.title} declined`,
    message: `${fullName(contractor)} declined the ${agreement.title}. Reason: ${agreement.declineReason}`,
    link: "/contractors",
    priority: "high",
  });
  res.status(200).json({ success: true, message: "Agreement declined" });
});

exports.myAgreementPdf = wrap(async (req, res) => {
  const contractor = await myContractor(req);
  const agreement = await loadMyAgreement(contractor, req.params.agreementId);
  sendPdf(res, await agreementPdfBuffer(agreement, contractor), `${agreement.kind.toLowerCase()}-${contractor.empid}.pdf`);
});

const prepareInvoiceInput = async (contractor, body, excludeId) => {
  const contract = contractor.contract || {};
  if (!contract.rateType || !contract.rate) throw fail("Contract rate is not configured. Contact HR.");
  if (!body.periodStart || !body.periodEnd) throw fail("Billing period is required");
  const rawStart = parseISTDateOnly(body.periodStart);
  const rawEnd = endOfISTDay(parseISTDateOnly(body.periodEnd));
  if (Number.isNaN(rawStart.getTime()) || Number.isNaN(rawEnd.getTime()) || rawEnd < rawStart)
    throw fail("Invalid billing period");

  const clipped = clipToContract(contract, rawStart, rawEnd);
  if (!clipped.valid) throw fail("Billing period is outside your contract term");

  const rateType = contract.rateType;
  let units;
  let rate = Number(contract.rate);
  let source = rateType === "monthly" ? "AUTO" : "TIMESHEET";

  if (rateType === "fixed") {
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw fail("Enter the invoice amount for this fixed-fee milestone");
    units = 1;
    rate = amount;
    source = "MANUAL";
  } else {
    const overlap = await findOverlap(contractor, clipped.from, clipped.to, excludeId);
    if (overlap) throw fail(`This period is already covered by invoice ${overlap.invoiceNumber}`);
    units = await unitsFor(contractor, rateType, clipped.from, clipped.to);
    if (!(units > 0))
      throw fail("No approved timesheet hours found for this period. Get your timesheet approved first.");
  }

  return { start: clipped.from, end: clipped.to, units, rate, rateType, source };
};

exports.previewMyInvoice = wrap(async (req, res) => {
  const contractor = await myContractor(req);
  const input = await prepareInvoiceInput(contractor, req.query);
  const contract = contractor.contract || {};
  const gstPercent = contract.gstNumber ? 18 : 0;
  const tdsPercent = contract.tdsPercent ?? 10;
  res.status(200).json({
    success: true,
    preview: {
      periodStart: input.start,
      periodEnd: input.end,
      rateType: input.rateType,
      rate: input.rate,
      units: input.units,
      gstPercent,
      tdsPercent,
      ...computeAmounts({ rate: input.rate, units: input.units, gstPercent, tdsPercent }),
    },
  });
});

exports.createMyInvoice = wrap(async (req, res) => {
  const contractor = await myContractor(req);
  if (contractor.contract?.status === "converted") throw fail("Invoices are not available after conversion");
  const input = await prepareInvoiceInput(contractor, req.body);
  const invoice = await buildInvoice({
    contractor,
    start: input.start,
    end: input.end,
    source: input.source,
    units: input.units,
    rate: input.rate,
    rateType: input.rateType,
    description: String(req.body.description || "").trim().slice(0, 1000),
    status: "DRAFT",
    actor: { id: contractor._id, model: "User", name: fullName(contractor) },
  });
  res.status(201).json({ success: true, message: "Invoice draft created", invoice });
});

exports.myInvoices = wrap(async (req, res) => {
  const contractor = await myContractor(req);
  const invoices = await ContractorInvoice.find({
    organisation_id: contractor.organisation_id,
    contractor: contractor._id,
  })
    .sort({ createdAt: -1 })
    .lean();
  res.status(200).json({ success: true, invoices });
});

const loadMyInvoice = async (contractor, id) => {
  if (!isId(id)) throw fail("Invalid invoice id");
  const invoice = await ContractorInvoice.findOne({
    _id: id,
    organisation_id: contractor.organisation_id,
    contractor: contractor._id,
  });
  if (!invoice) throw fail("Invoice not found", 404);
  return invoice;
};

exports.updateMyInvoice = wrap(async (req, res) => {
  const contractor = await myContractor(req);
  const invoice = await loadMyInvoice(contractor, req.params.invoiceId);
  if (invoice.status !== "DRAFT") throw fail("Only draft invoices can be edited");
  if (req.body.description !== undefined)
    invoice.description = String(req.body.description || "").trim().slice(0, 1000);
  if (invoice.rateType === "fixed" && req.body.amount !== undefined) {
    const amount = Number(req.body.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw fail("Enter a valid amount");
    invoice.rate = amount;
    Object.assign(
      invoice,
      computeAmounts({ rate: amount, units: invoice.units, gstPercent: invoice.gstPercent, tdsPercent: invoice.tdsPercent })
    );
  }
  await invoice.save();
  res.status(200).json({ success: true, invoice });
});

exports.deleteMyInvoice = wrap(async (req, res) => {
  const contractor = await myContractor(req);
  const invoice = await loadMyInvoice(contractor, req.params.invoiceId);
  if (invoice.status !== "DRAFT") throw fail("Only draft invoices can be deleted");
  await invoice.deleteOne();
  res.status(200).json({ success: true, message: "Draft deleted" });
});

exports.submitMyInvoice = wrap(async (req, res) => {
  const contractor = await myContractor(req);
  const invoice = await loadMyInvoice(contractor, req.params.invoiceId);
  if (invoice.status !== "DRAFT") throw fail("Only draft invoices can be submitted");

  const pendingContract = await ContractAgreement.countDocuments({
    organisation_id: contractor.organisation_id,
    contractor: contractor._id,
    kind: "CONTRACT",
    status: "PENDING",
  });
  if (pendingContract) throw fail("Please sign your contract before submitting invoices");

  invoice.status = "SUBMITTED";
  invoice.submittedAt = new Date();
  invoice.manager = contractor.Under_manager || null;
  pushHistory(invoice, { id: contractor._id, model: "User", name: fullName(contractor) }, "SUBMITTED");
  await invoice.save();

  const manager = await managerRecipient(contractor);
  const recipients = manager ? [manager] : await getOrgAdmins(contractor.organisation_id);
  await notify({
    organisation_id: contractor.organisation_id,
    recipients,
    type: "payroll",
    title: `Contractor invoice ${invoice.invoiceNumber} awaiting approval`,
    message: `${fullName(contractor)} submitted an invoice for ${fmtMoney(invoice.netPayable)} (net of TDS).`,
    link: manager ? "/contractor-invoices" : "/contractors",
    ctaLabel: "Review invoice",
    ctaPath: manager ? "/contractor-invoices" : "/contractors",
  });
  res.status(200).json({ success: true, message: "Invoice submitted", invoice });
});

const managerActor = (req) => ({
  id: req.manager._id,
  model: "Manager",
  name: `${req.manager.f_name || ""} ${req.manager.l_name || ""}`.trim(),
});

exports.managerListInvoices = wrap(async (req, res) => {
  const filter = {
    organisation_id: req.manager.organisation_id,
    manager: req.manager._id,
  };
  if (req.query.status) filter.status = req.query.status;
  const invoices = await ContractorInvoice.find(filter)
    .populate("contractor", "f_name l_name empid")
    .sort({ createdAt: -1 })
    .limit(300)
    .lean();
  res.status(200).json({ success: true, invoices });
});

const loadManagerInvoice = async (req) => {
  if (!isId(req.params.invoiceId)) throw fail("Invalid invoice id");
  const invoice = await ContractorInvoice.findOne({
    _id: req.params.invoiceId,
    organisation_id: req.manager.organisation_id,
    manager: req.manager._id,
  });
  if (!invoice) throw fail("Invoice not found", 404);
  return invoice;
};

exports.managerApproveInvoice = wrap(async (req, res) => {
  const invoice = await loadManagerInvoice(req);
  if (invoice.status !== "SUBMITTED") throw fail("Only submitted invoices can be approved");
  invoice.status = "MANAGER_APPROVED";
  invoice.managerApprovedAt = new Date();
  pushHistory(invoice, managerActor(req), "MANAGER_APPROVED", req.body.note);
  await invoice.save();

  const contractor = await User.findById(invoice.contractor).select("f_name l_name empid");
  const admins = await getOrgAdmins(invoice.organisation_id);
  await notify({
    organisation_id: invoice.organisation_id,
    recipients: admins,
    type: "payroll",
    title: `Invoice ${invoice.invoiceNumber} ready for final approval`,
    message: `${fullName(contractor)} - ${fmtMoney(invoice.netPayable)} approved by manager.`,
    link: "/contractors",
    ctaLabel: "Open contractors",
    ctaPath: "/contractors",
  });
  await notifyInvoiceContractor(invoice, `Invoice ${invoice.invoiceNumber} approved by your manager`, "It now moves to final approval and payment.");
  res.status(200).json({ success: true, message: "Invoice approved", invoice });
});

exports.managerRejectInvoice = wrap(async (req, res) => {
  const invoice = await loadManagerInvoice(req);
  const reason = String(req.body.reason || "").trim();
  if (!reason) throw fail("Rejection reason is required");
  if (invoice.status !== "SUBMITTED") throw fail("Only submitted invoices can be rejected");
  invoice.status = "REJECTED";
  invoice.rejectedAt = new Date();
  invoice.rejectionReason = reason.slice(0, 500);
  pushHistory(invoice, managerActor(req), "REJECTED", reason);
  await invoice.save();
  await notifyInvoiceContractor(invoice, `Invoice ${invoice.invoiceNumber} rejected`, `Reason: ${reason}`);
  res.status(200).json({ success: true, message: "Invoice rejected", invoice });
});

exports.hasPendingAssets = async (organisation_id, userId) =>
  (await AssetModel.countDocuments({
    organisation_id,
    assignments: { $elemMatch: { assigned_to: userId, assigned_to_model: "User", is_returned: false } },
  })) > 0;
