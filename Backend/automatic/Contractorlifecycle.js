const cron = require("node-cron");
const User = require("../Models/user.model");
const ContractAgreement = require("../Models/contractagreement.model");
const ContractorInvoice = require("../Models/contractorinvoice.model");
const { decrementActiveUserCount } = require("../utils/Licensecheck");
const { endOfISTDay, getISTDateParts } = require("../utils/Istdate.utils");
const { fmtDate, fullName } = require("../utils/contractorDocs.utils");
const {
  getOrgAdmins,
  notify,
  contractorRecipient,
  managerRecipient,
  contractDaysLeft,
  generateInvoiceForPeriod,
  monthRange,
} = require("../utils/contractorFlow.utils");
const { hasPendingAssets } = require("../controllers/contractor.controller");

const ALERT_THRESHOLDS = [30, 15, 7];
const SELECT =
  "_id organisation_id empid f_name l_name work_email Under_manager contract working_status";

const activeContractors = () =>
  User.find({
    workerType: "contractor",
    working_status: "working",
    "contract.status": { $nin: ["expired", "terminated", "converted"] },
    "contract.endDate": { $exists: true },
  }).select(SELECT);

const runContractorExpiryAlerts = async () => {
  try {
    const contractors = await activeContractors();
    let alerted = 0;
    for (const c of contractors) {
      const daysLeft = contractDaysLeft(c.contract);
      if (daysLeft === null || daysLeft < 0) continue;
      const sent = c.contract.alertsSent || [];
      const due = ALERT_THRESHOLDS.filter((t) => daysLeft <= t && !sent.includes(t));
      if (!due.length) continue;

      const endLabel = fmtDate(c.contract.endDate);
      const dayWord = daysLeft === 1 ? "day" : "days";
      const [admins, manager] = await Promise.all([
        getOrgAdmins(c.organisation_id),
        managerRecipient(c),
      ]);

      await notify({
        organisation_id: c.organisation_id,
        recipients: [contractorRecipient(c)],
        type: "system",
        title: daysLeft === 0 ? "Your contract ends today" : `Your contract ends in ${daysLeft} ${dayWord}`,
        message: `Your contract ends on ${endLabel}. Please raise your final invoices and speak to your manager about renewal.`,
        link: "/contractor-portal",
        priority: daysLeft <= 7 ? "high" : "medium",
        ctaLabel: "Open contractor portal",
        ctaPath: "/contractor-portal",
      });
      await notify({
        organisation_id: c.organisation_id,
        recipients: [...admins, manager],
        type: "system",
        title: `Contract expiring: ${fullName(c)} (${c.empid})`,
        message: `${fullName(c)}'s contract ends on ${endLabel} (${daysLeft} ${dayWord} left). Renew or convert to avoid losing access.`,
        link: "/contractors",
        priority: daysLeft <= 7 ? "high" : "medium",
        ctaLabel: "Review contract",
        ctaPath: "/contractors",
      });

      await User.updateOne(
        { _id: c._id },
        { $addToSet: { "contract.alertsSent": { $each: due } } }
      );
      alerted += 1;
    }
    if (alerted) console.log(`[Contractor Lifecycle] expiry alerts sent for ${alerted} contractor(s)`);
  } catch (err) {
    console.error("[Contractor Lifecycle] expiry alerts failed:", err.message);
  }
};

const finalizeInvoice = async (c) => {
  const lastInvoice = await ContractorInvoice.findOne({
    organisation_id: c.organisation_id,
    contractor: c._id,
    status: { $ne: "REJECTED" },
  })
    .sort({ periodEnd: -1 })
    .select("periodEnd")
    .lean();

  const termStart = c.contract.startDate;
  const from = lastInvoice ? new Date(lastInvoice.periodEnd.getTime() + 1) : termStart;
  const to = endOfISTDay(c.contract.endDate);
  if (!from || from > to) return null;

  const result = await generateInvoiceForPeriod({
    contractor: c,
    start: from,
    end: to,
    actor: { id: c._id, model: "User", name: "System" },
    status: "SUBMITTED",
    description: "Final settlement generated automatically at contract end",
  });
  return result.invoice || null;
};

const runContractorExpiry = async () => {
  try {
    const now = new Date();
    const candidates = await User.find({
      workerType: "contractor",
      working_status: "working",
      "contract.status": { $nin: ["terminated", "converted"] },
      "contract.endDate": { $exists: true },
    }).select(SELECT);

    for (const c of candidates) {
      const daysLeft = contractDaysLeft(c.contract, now);
      if (daysLeft === null || daysLeft >= 0) continue;

      try {
        const blocked = await hasPendingAssets(c.organisation_id, c._id);
        const firstTime = c.contract.status !== "expired";

        if (firstTime) {
          await User.updateOne({ _id: c._id }, { $set: { "contract.status": "expired" } });
          await ContractAgreement.updateMany(
            { organisation_id: c.organisation_id, contractor: c._id, status: "PENDING" },
            { $set: { status: "VOID", voidedAt: now } }
          );
          const invoice = await finalizeInvoice(c);
          const [admins, manager] = await Promise.all([getOrgAdmins(c.organisation_id), managerRecipient(c)]);
          await notify({
            organisation_id: c.organisation_id,
            recipients: [...admins, manager],
            type: "system",
            title: `Contract ended: ${fullName(c)} (${c.empid})`,
            message: `${fullName(c)}'s contract ended on ${fmtDate(c.contract.endDate)}.${invoice ? ` A final invoice (${invoice.invoiceNumber}) was submitted for approval.` : ""}${blocked ? " Access stays on until assigned assets are returned." : " Access has been revoked."}`,
            link: "/contractors",
            priority: "high",
            ctaLabel: "Open contractors",
            ctaPath: "/contractors",
          });
        }

        if (!blocked) {
          await User.updateOne(
            { _id: c._id },
            { $set: { working_status: "terminated", status: "inactive" } }
          );
          await decrementActiveUserCount(c.organisation_id);
        }
      } catch (err) {
        console.error(`[Contractor Lifecycle] expiry failed for ${c._id}:`, err.message);
      }
    }
  } catch (err) {
    console.error("[Contractor Lifecycle] expiry run failed:", err.message);
  }
};

const runMonthlyInvoiceDrafts = async () => {
  try {
    const parts = getISTDateParts(new Date());
    const prevMonth = parts.month === 1 ? 12 : parts.month - 1;
    const prevYear = parts.month === 1 ? parts.year - 1 : parts.year;
    const { start, end } = monthRange(prevYear, prevMonth);

    const contractors = await User.find({
      workerType: "contractor",
      working_status: "working",
      "contract.status": { $nin: ["terminated", "converted"] },
      "contract.rateType": { $in: ["hourly", "daily", "monthly"] },
    }).select(SELECT);

    let created = 0;
    for (const c of contractors) {
      try {
        const result = await generateInvoiceForPeriod({
          contractor: c,
          start,
          end,
          actor: { id: c._id, model: "User", name: "System" },
          status: "DRAFT",
          description: "Auto-generated from approved timesheets",
        });
        if (!result.invoice) continue;
        created += 1;
        await notify({
          organisation_id: c.organisation_id,
          recipients: [contractorRecipient(c)],
          type: "payroll",
          title: `Invoice draft ${result.invoice.invoiceNumber} is ready`,
          message: "A draft invoice was prepared from your approved timesheets. Please review and submit it.",
          link: "/contractor-portal",
          ctaLabel: "Review invoice",
          ctaPath: "/contractor-portal",
        });
      } catch (err) {
        console.error(`[Contractor Lifecycle] draft failed for ${c._id}:`, err.message);
      }
    }
    if (created) console.log(`[Contractor Lifecycle] ${created} monthly invoice draft(s) created`);
  } catch (err) {
    console.error("[Contractor Lifecycle] monthly drafts failed:", err.message);
  }
};

cron.schedule("30 0 * * *", runContractorExpiry, { timezone: "Asia/Kolkata" });
cron.schedule("0 9 * * *", runContractorExpiryAlerts, { timezone: "Asia/Kolkata" });
cron.schedule("0 10 1 * *", runMonthlyInvoiceDrafts, { timezone: "Asia/Kolkata" });

module.exports = { runContractorExpiryAlerts, runContractorExpiry, runMonthlyInvoiceDrafts };
