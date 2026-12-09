const crypto = require("crypto");

const RATE_LABEL = {
  hourly: "per hour",
  daily: "per day",
  monthly: "per month",
  fixed: "as a fixed fee",
};

const fmtDate = (value) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
};

const fmtMoney = (value) =>
  `INR ${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

const fullName = (user) =>
  `${user?.f_name || ""} ${user?.l_name || ""}`.trim() || "the Contractor";

const hashBody = (body) =>
  crypto.createHash("sha256").update(String(body), "utf8").digest("hex");

const buildContractBody = ({ orgName, contractor, contract, renewal = false }) => {
  const name = fullName(contractor);
  const company = orgName || "the Company";
  const isAgency = contract.contractorKind === "agency";
  const party = isAgency
    ? `${contract.vendorName || "the Vendor"} (the "Contractor"), represented by ${name}`
    : `${name} (the "Contractor")`;

  return [
    `${renewal ? "CONTRACT RENEWAL ADDENDUM" : "INDEPENDENT CONTRACTOR AGREEMENT"}`,
    `This agreement is made between ${company} (the "Company") and ${party}.`,
    `1. Engagement\nThe Company engages the Contractor as ${contractor?.designation || "a consultant"} in the ${contractor?.department || "relevant"} function. The Contractor shall perform the services described below and any further tasks agreed in writing.`,
    `2. Scope of Work\n${contract.scope || "As discussed and agreed between the parties from time to time."}`,
    `3. Term\nThis engagement starts on ${fmtDate(contract.startDate)} and ends on ${fmtDate(contract.endDate)}, unless renewed in writing or terminated earlier in accordance with this agreement.`,
    `4. Fees and Payment\nThe Company shall pay ${fmtMoney(contract.rate)} ${RATE_LABEL[contract.rateType] || ""}. The Contractor shall raise invoices for services rendered, which are payable after approval. Tax Deducted at Source (TDS) at ${contract.tdsPercent ?? 10}% shall be deducted as per applicable law.${contract.gstNumber ? ` GST will be charged extra as applicable (GSTIN ${contract.gstNumber}).` : ""}`,
    `5. Independent Status\nThe Contractor is an independent contractor and not an employee of the Company. The Contractor is not entitled to leave, provident fund, ESI, gratuity, bonus or any other employee benefit, and is responsible for their own taxes and statutory dues.`,
    `6. Confidentiality and Intellectual Property\nThe Contractor shall keep all non-public information of the Company confidential during and after the term. All work product created under this agreement belongs to the Company, and the Contractor assigns all related rights to the Company.`,
    `7. Termination\nEither party may terminate this agreement by giving 15 days' written notice. The Company may terminate immediately for breach of confidentiality or misconduct. On termination or expiry, the Contractor shall return all Company assets and data, and the Company shall pay for services properly rendered up to that date.`,
    `8. Governing Law\nThis agreement is governed by the laws of India. Disputes shall be subject to the jurisdiction of the courts at the Company's registered location.`,
    `By signing electronically below, the Contractor confirms that they have read, understood and agree to be bound by this agreement.`,
  ].join("\n\n");
};

const buildNdaBody = ({ orgName, contractor }) => {
  const name = fullName(contractor);
  const company = orgName || "the Company";
  return [
    "NON-DISCLOSURE AGREEMENT",
    `This Non-Disclosure Agreement is made between ${company} (the "Company") and ${name} (the "Recipient").`,
    `1. Confidential Information\nConfidential Information means all business, technical, financial, customer, employee and product information disclosed to the Recipient, in any form, that is not publicly available.`,
    `2. Obligations\nThe Recipient shall use Confidential Information only for the purpose of the engagement, shall not disclose it to any third party, and shall protect it with at least the same care used for their own confidential information.`,
    `3. Exclusions\nThese obligations do not apply to information that is public through no fault of the Recipient, was lawfully known to the Recipient before disclosure, or is required to be disclosed by law.`,
    `4. Return of Materials\nOn request or at the end of the engagement, the Recipient shall return or destroy all Confidential Information and confirm this in writing.`,
    `5. Duration\nThese obligations continue for three years after the engagement ends.`,
    `By signing electronically below, the Recipient agrees to be bound by this Non-Disclosure Agreement.`,
  ].join("\n\n");
};

const AGREEMENT_TITLES = {
  CONTRACT: "Independent Contractor Agreement",
  NDA: "Non-Disclosure Agreement",
  RENEWAL: "Contract Renewal Addendum",
};

const buildAgreement = ({ kind, orgName, contractor, contract }) => {
  const body =
    kind === "NDA"
      ? buildNdaBody({ orgName, contractor })
      : buildContractBody({ orgName, contractor, contract, renewal: kind === "RENEWAL" });
  return { title: AGREEMENT_TITLES[kind] || "Agreement", body };
};

const buildCompletionLetter = ({ orgName, contractor, contract }) => {
  const name = fullName(contractor);
  return [
    "CONTRACT COMPLETION CERTIFICATE",
    `Date: ${fmtDate(new Date())}`,
    "To whom it may concern,",
    `This is to certify that ${name} (ID ${contractor?.empid || "-"}) was engaged by ${orgName || "the Company"} as ${contractor?.designation || "a consultant"} in the ${contractor?.department || "relevant"} function on an independent contractor basis from ${fmtDate(contract?.startDate)} to ${fmtDate(contract?.endDate)}.`,
    `${contract?.scope ? `Scope of engagement: ${contract.scope}\n\n` : ""}During the engagement the contractor completed the assigned work as per the terms of the agreement. This certificate is issued on request and does not constitute an employment relationship.`,
    `We wish ${name} the very best in future endeavours.`,
    `Authorised Signatory\n${orgName || "the Company"}`,
  ].join("\n\n");
};

module.exports = {
  fmtDate,
  fmtMoney,
  fullName,
  hashBody,
  buildAgreement,
  buildCompletionLetter,
};
