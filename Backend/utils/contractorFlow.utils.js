const User = require("../Models/user.model");
const AdminModel = require("../Models/Admin.model");
const SuperAdminModel = require("../Models/superadmin.model");
const ContractAgreement = require("../Models/contractagreement.model");
const ContractorChecklist = require("../Models/contractorchecklist.model");
const ContractorInvoice = require("../Models/contractorinvoice.model");
const Timesheet = require("../Models/Timesheet.model");
const TimeLog = require("../Models/Timelog.model");
const { createNotification } = require("./Notification.utils");
const { sendEmail } = require("./nodemailer.utils");
const { buildAgreement, hashBody, fullName } = require("./contractorDocs.utils");
const {
  startOfISTDay,
  endOfISTDay,
  getISTDateParts,
  istDateFromYMD,
  toISTKey,
} = require("./Istdate.utils");

const PORTAL_BASE = process.env.TORCHX_TALENT_URL || "https://torchxsuite.com/talent";
const DAY_MS = 24 * 60 * 60 * 1000;

const CHECKLIST_DEFS = [
  { key: "contract_signed", label: "Contract e-signed", auto: true },
  { key: "nda_signed", label: "NDA e-signed", auto: true },
  { key: "manager_assigned", label: "Reporting manager assigned", auto: true },
  { key: "identity_docs", label: "ID proof and PAN card collected", auto: false },
  { key: "bank_verified", label: "Bank details verified", auto: false },
  { key: "system_access", label: "Work email and system access provisioned", auto: false },
  { key: "asset_allocated", label: "Assets allocated (if required)", auto: false },
  { key: "kickoff", label: "Orientation / kickoff completed", auto: false },
];

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

const emailHtml = ({ heading, lines = [], ctaLabel, ctaPath }) => `
<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;border:1px solid #eee;border-radius:10px;overflow:hidden">
  <div style="background:#730042;color:#fff;padding:16px 20px;font-size:18px;font-weight:bold">${heading}</div>
  <div style="padding:20px;color:#333;font-size:14px;line-height:1.6">
    ${lines.map((l) => `<p style="margin:0 0 10px">${l}</p>`).join("")}
    ${ctaLabel && ctaPath ? `<p style="margin-top:18px"><a href="${PORTAL_BASE}${ctaPath}" style="background:#CD166E;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:bold">${ctaLabel}</a></p>` : ""}
  </div>
</div>`;

const safeEmail = async ({ to, subject, html }) => {
  if (!to) return;
  try {
    await sendEmail({ to, subject, html });
  } catch (err) {
    console.error(`[contractor] email failed (${subject} -> ${to}):`, err.message);
  }
};

const getOrgAdmins = async (organisation_id) => {
  const [admins, superAdmin] = await Promise.all([
    AdminModel.find({ organisation_id, working_status: "working" })
      .select("_id work_email")
      .lean(),
    SuperAdminModel.findById(organisation_id).select("_id email organisation_name").lean(),
  ]);
  const out = admins.map((a) => ({ model: "Admin", id: a._id, email: a.work_email }));
  if (superAdmin) out.push({ model: "SuperAdmin", id: superAdmin._id, email: superAdmin.email });
  return out;
};

const getOrgName = async (organisation_id) => {
  const superAdmin = await SuperAdminModel.findById(organisation_id)
    .select("organisation_name")
    .lean();
  return superAdmin?.organisation_name || "";
};

const notify = async ({
  organisation_id,
  recipients,
  type = "general",
  title,
  message,
  link = null,
  priority = "medium",
  email = true,
  ctaLabel,
  ctaPath,
}) => {
  for (const r of recipients.filter(Boolean)) {
    try {
      await createNotification({
        recipientModel: r.model,
        recipientId: r.id,
        organisation_id,
        type,
        title,
        message,
        link,
        priority,
      });
    } catch (err) {
      console.error("[contractor] notification failed:", err.message);
    }
    if (email && r.email) {
      await safeEmail({
        to: r.email,
        subject: title,
        html: emailHtml({ heading: title, lines: [message], ctaLabel, ctaPath }),
      });
    }
  }
};

const contractorRecipient = (contractor) => ({
  model: "User",
  id: contractor._id,
  email: contractor.work_email,
});

const managerRecipient = async (contractor) => {
  if (!contractor.Under_manager) return null;
  const Manager = require("../Models/manager.model");
  const manager = await Manager.findById(contractor.Under_manager)
    .select("_id work_email")
    .lean();
  return manager ? { model: "Manager", id: manager._id, email: manager.work_email } : null;
};

const contractorPermissionOverrides = (perms) => ({
  ...(perms || {}),
  leave: { can_apply_leave: false },
  reimbursement: { can_submit_claim: false },
  payroll: { can_view_own_payslips: false, can_manage_payroll: false },
  review: { can_access: false },
  recruitment: {
    can_view_hiring_requisitions: false,
    can_create_hiring_requisition: false,
    can_view_candidates: false,
    can_add_candidate: false,
  },
  tickets: {
    ...(perms?.tickets || {}),
    can_view_all_tickets: false,
    can_resolve_ticket: false,
  },
  navigation: {
    ...(perms?.navigation || {}),
    can_view_self_service: false,
    can_view_training: false,
  },
  adminAccess: {
    can_manage_policy_management: false,
    can_manage_torchx_management: false,
    can_manage_onboarding: false,
    can_manage_timesheet_admin: false,
    can_manage_asset_management: false,
  },
});

const ensureChecklist = async (contractor) => {
  const existing = await ContractorChecklist.findOne({
    organisation_id: contractor.organisation_id,
    contractor: contractor._id,
  });
  if (existing) return existing;
  return ContractorChecklist.create({
    organisation_id: contractor.organisation_id,
    contractor: contractor._id,
    items: CHECKLIST_DEFS.filter((d) => !d.auto).map((d) => ({ key: d.key })),
  });
};

const buildChecklistView = async (contractor) => {
  const [doc, signed] = await Promise.all([
    ensureChecklist(contractor),
    ContractAgreement.find({
      organisation_id: contractor.organisation_id,
      contractor: contractor._id,
      status: "SIGNED",
      kind: { $in: ["CONTRACT", "NDA"] },
    })
      .select("kind signedAt")
      .lean(),
  ]);

  const signedMap = Object.fromEntries(signed.map((s) => [s.kind, s.signedAt]));
  const manualMap = Object.fromEntries((doc.items || []).map((i) => [i.key, i]));

  const items = CHECKLIST_DEFS.map((def) => {
    if (def.auto) {
      let done = false;
      let doneAt = null;
      if (def.key === "contract_signed") {
        done = Boolean(signedMap.CONTRACT);
        doneAt = signedMap.CONTRACT || null;
      } else if (def.key === "nda_signed") {
        done = Boolean(signedMap.NDA);
        doneAt = signedMap.NDA || null;
      } else if (def.key === "manager_assigned") {
        done = Boolean(contractor.Under_manager);
      }
      return { key: def.key, label: def.label, auto: true, done, doneAt, note: "" };
    }
    const saved = manualMap[def.key] || {};
    return {
      key: def.key,
      label: def.label,
      auto: false,
      done: Boolean(saved.done),
      doneAt: saved.doneAt || null,
      note: saved.note || "",
    };
  });

  const done = items.filter((i) => i.done).length;
  return {
    items,
    done,
    total: items.length,
    percent: Math.round((done / items.length) * 100),
  };
};

const issueAgreement = async ({ contractor, kind, actor, body, title }) => {
  const orgName = await getOrgName(contractor.organisation_id);
  const built = buildAgreement({
    kind,
    orgName,
    contractor,
    contract: contractor.contract || {},
  });
  const finalBody = body && String(body).trim() ? String(body).trim() : built.body;

  const agreement = await ContractAgreement.create({
    organisation_id: contractor.organisation_id,
    contractor: contractor._id,
    kind,
    title: title || built.title,
    body: finalBody,
    bodyHash: hashBody(finalBody),
    termSnapshot: {
      startDate: contractor.contract?.startDate,
      endDate: contractor.contract?.endDate,
      rateType: contractor.contract?.rateType,
      rate: contractor.contract?.rate,
      tdsPercent: contractor.contract?.tdsPercent,
    },
    sentBy: actor?.id,
    sentByModel: actor?.model || "System",
  });

  await notify({
    organisation_id: contractor.organisation_id,
    recipients: [contractorRecipient(contractor)],
    type: "document",
    title: `Please sign: ${agreement.title}`,
    message: `${agreement.title} is waiting for your electronic signature.`,
    link: "/contractor-portal",
    priority: "high",
    ctaLabel: "Review and sign",
    ctaPath: "/contractor-portal",
  });

  return agreement;
};

const bootstrapContractor = async ({ contractor, actor }) => {
  await ensureChecklist(contractor);
  await issueAgreement({ contractor, kind: "CONTRACT", actor });
  await issueAgreement({ contractor, kind: "NDA", actor });
};

const computeAmounts = ({ rate, units, gstPercent = 0, tdsPercent = 0 }) => {
  const grossAmount = round2(Number(rate) * Number(units));
  const gstAmount = round2((grossAmount * gstPercent) / 100);
  const tdsAmount = round2((grossAmount * tdsPercent) / 100);
  return {
    grossAmount,
    gstAmount,
    tdsAmount,
    netPayable: round2(grossAmount + gstAmount - tdsAmount),
  };
};

const prorateMonths = (start, end) => {
  const s = getISTDateParts(start);
  const e = getISTDateParts(end);
  let total = 0;
  let year = s.year;
  let month = s.month;
  while (year < e.year || (year === e.year && month <= e.month)) {
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const firstDay = year === s.year && month === s.month ? s.day : 1;
    const lastDay = year === e.year && month === e.month ? e.day : daysInMonth;
    total += (lastDay - firstDay + 1) / daysInMonth;
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return round2(total);
};

const clipToContract = (contract, start, end) => {
  const termStart = contract?.startDate ? startOfISTDay(contract.startDate) : null;
  const termEnd = contract?.endDate ? endOfISTDay(contract.endDate) : null;
  const from = termStart && termStart > start ? termStart : start;
  const to = termEnd && termEnd < end ? termEnd : end;
  return { from, to, valid: from <= to };
};

const timesheetUsage = async (contractor, start, end) => {
  const sheets = await Timesheet.find({
    organisation_id: contractor.organisation_id,
    owner: contractor._id,
    owner_model: "User",
    status: "approved",
    week_end: { $gte: start },
    week_start: { $lte: end },
  })
    .select("time_logs")
    .lean();

  const logIds = sheets.flatMap((s) => s.time_logs || []);
  if (!logIds.length) return { hours: 0, days: 0, minutes: 0 };

  const logs = await TimeLog.find({
    _id: { $in: logIds },
    log_date: { $gte: start, $lte: end },
  })
    .select("log_date duration_minutes")
    .lean();

  const days = new Set();
  let minutes = 0;
  for (const log of logs) {
    if ((log.duration_minutes || 0) > 0) {
      minutes += log.duration_minutes;
      days.add(toISTKey(log.log_date));
    }
  }
  return { hours: round2(minutes / 60), days: days.size, minutes };
};

const unitsFor = async (contractor, rateType, start, end) => {
  if (rateType === "hourly") return (await timesheetUsage(contractor, start, end)).hours;
  if (rateType === "daily") return (await timesheetUsage(contractor, start, end)).days;
  if (rateType === "monthly") return prorateMonths(start, end);
  return 1;
};

const findOverlap = (contractor, start, end, excludeId) =>
  ContractorInvoice.findOne({
    organisation_id: contractor.organisation_id,
    contractor: contractor._id,
    status: { $ne: "REJECTED" },
    rateType: { $ne: "fixed" },
    periodStart: { $lte: end },
    periodEnd: { $gte: start },
    ...(excludeId && { _id: { $ne: excludeId } }),
  })
    .select("invoiceNumber")
    .lean();

const nextInvoiceNumber = async (organisation_id) => {
  const year = getISTDateParts(new Date()).year;
  const prefix = `CINV-${year}-`;
  const count = await ContractorInvoice.countDocuments({
    organisation_id,
    invoiceNumber: { $regex: `^${prefix}` },
  });
  return { prefix, count };
};

const saveInvoiceWithNumber = async (data) => {
  const { prefix, count } = await nextInvoiceNumber(data.organisation_id);
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    const invoiceNumber = `${prefix}${String(count + attempt).padStart(4, "0")}`;
    try {
      return await ContractorInvoice.create({ ...data, invoiceNumber });
    } catch (err) {
      if (err.code !== 11000) throw err;
    }
  }
  throw new Error("Could not allocate an invoice number, please retry");
};

const buildInvoice = async ({
  contractor,
  start,
  end,
  source,
  units,
  rate,
  rateType,
  description,
  gstPercent,
  status = "DRAFT",
  actor,
}) => {
  const contract = contractor.contract || {};
  const finalRateType = rateType || contract.rateType;
  const finalRate = rate !== undefined ? Number(rate) : Number(contract.rate);
  const finalGst =
    gstPercent !== undefined ? Number(gstPercent) : contract.gstNumber ? 18 : 0;
  const tds = contract.tdsPercent ?? 10;
  const amounts = computeAmounts({
    rate: finalRate,
    units,
    gstPercent: finalGst,
    tdsPercent: tds,
  });

  const now = new Date();
  const history = [
    {
      action: "CREATED",
      by: actor?.id,
      byModel: actor?.model,
      byName: actor?.name || "",
      at: now,
    },
  ];
  if (status === "SUBMITTED") {
    history.push({ action: "SUBMITTED", by: actor?.id, byModel: actor?.model, byName: actor?.name || "", at: now });
  }

  return saveInvoiceWithNumber({
    organisation_id: contractor.organisation_id,
    contractor: contractor._id,
    manager: contractor.Under_manager || null,
    periodStart: start,
    periodEnd: end,
    source,
    rateType: finalRateType,
    rate: finalRate,
    units,
    description: description || "",
    currency: contract.currency || "INR",
    gstPercent: finalGst,
    tdsPercent: tds,
    ...amounts,
    status,
    ...(status === "SUBMITTED" && { submittedAt: now }),
    history,
  });
};

const generateInvoiceForPeriod = async ({ contractor, start, end, actor, status = "DRAFT", source = "AUTO", description }) => {
  const contract = contractor.contract || {};
  if (!contract.rateType || !contract.rate) return { skipped: "Contract rate is not configured" };
  if (contract.rateType === "fixed") return { skipped: "Fixed-fee contracts are invoiced manually" };

  const clipped = clipToContract(contract, start, end);
  if (!clipped.valid) return { skipped: "Period is outside the contract term" };

  const overlap = await findOverlap(contractor, clipped.from, clipped.to);
  if (overlap) return { skipped: `Already invoiced in ${overlap.invoiceNumber}` };

  const units = await unitsFor(contractor, contract.rateType, clipped.from, clipped.to);
  if (!(units > 0)) return { skipped: "No approved billable time in this period" };

  const invoice = await buildInvoice({
    contractor,
    start: clipped.from,
    end: clipped.to,
    source,
    units,
    status,
    actor,
    description,
  });
  return { invoice };
};

const contractLastMoment = (contract) =>
  contract?.endDate ? endOfISTDay(contract.endDate) : null;

const contractDaysLeft = (contract, now = new Date()) => {
  if (!contract?.endDate) return null;
  const endKey = Date.parse(`${toISTKey(contract.endDate)}T00:00:00Z`);
  const nowKey = Date.parse(`${toISTKey(now)}T00:00:00Z`);
  return Math.round((endKey - nowKey) / DAY_MS);
};

const monthRange = (year, month) => ({
  start: istDateFromYMD(year, month, 1),
  end: endOfISTDay(istDateFromYMD(year, month, new Date(Date.UTC(year, month, 0)).getUTCDate())),
});

const actorName = (actor) => actor?.name || "";

module.exports = {
  PORTAL_BASE,
  CHECKLIST_DEFS,
  emailHtml,
  safeEmail,
  getOrgAdmins,
  getOrgName,
  notify,
  contractorRecipient,
  managerRecipient,
  contractorPermissionOverrides,
  ensureChecklist,
  buildChecklistView,
  issueAgreement,
  bootstrapContractor,
  computeAmounts,
  prorateMonths,
  clipToContract,
  timesheetUsage,
  unitsFor,
  findOverlap,
  buildInvoice,
  generateInvoiceForPeriod,
  contractDaysLeft,
  contractLastMoment,
  monthRange,
  actorName,
  fullName,
  round2,
};
