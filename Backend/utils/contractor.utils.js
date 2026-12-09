const RATE_TYPES = ["hourly", "daily", "monthly", "fixed"];
const CONTRACTOR_KINDS = ["individual", "agency"];
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const GST_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const parseDate = (value) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const sanitizeContract = (input) => {
  const source = input && typeof input === "object" ? input : {};
  const out = {};

  if (source.contractorKind !== undefined) {
    if (!CONTRACTOR_KINDS.includes(source.contractorKind))
      return { error: "Invalid contractor type" };
    out.contractorKind = source.contractorKind;
  }

  if (source.vendorName !== undefined)
    out.vendorName = String(source.vendorName || "").trim().slice(0, 150);

  if (source.gstNumber !== undefined) {
    const gst = String(source.gstNumber || "").trim().toUpperCase();
    if (gst && !GST_REGEX.test(gst)) return { error: "Invalid GST number" };
    out.gstNumber = gst;
  }

  if (source.startDate !== undefined) {
    const start = parseDate(source.startDate);
    if (!start) return { error: "Valid contract start date is required" };
    out.startDate = start;
  }

  if (source.endDate !== undefined) {
    const end = parseDate(source.endDate);
    if (!end) return { error: "Valid contract end date is required" };
    out.endDate = end;
  }

  if (source.rateType !== undefined) {
    if (!RATE_TYPES.includes(source.rateType))
      return { error: "Invalid rate type" };
    out.rateType = source.rateType;
  }

  if (source.rate !== undefined) {
    const rate = Number(source.rate);
    if (!Number.isFinite(rate) || rate <= 0)
      return { error: "Contract rate must be greater than 0" };
    out.rate = rate;
  }

  if (source.tdsPercent !== undefined && source.tdsPercent !== "") {
    const tds = Number(source.tdsPercent);
    if (!Number.isFinite(tds) || tds < 0 || tds > 30)
      return { error: "TDS percent must be between 0 and 30" };
    out.tdsPercent = tds;
  }

  if (source.scope !== undefined)
    out.scope = String(source.scope || "").trim().slice(0, 2000);

  return { value: out };
};

const completenessError = (contract) => {
  if (!contract.startDate) return "Contract start date is required";
  if (!contract.endDate) return "Contract end date is required";
  if (contract.endDate <= contract.startDate)
    return "Contract end date must be after the start date";
  if (!contract.rateType) return "Contract rate type is required";
  if (!contract.rate) return "Contract rate is required";
  if (contract.contractorKind === "agency" && !contract.vendorName)
    return "Vendor / agency name is required for agency contractors";
  return null;
};

const prepareNewContractor = ({ contract, pan_number }) => {
  const pan = String(pan_number || "").trim().toUpperCase();
  if (!PAN_REGEX.test(pan))
    return { error: "A valid PAN number is required for contractors" };

  const sanitized = sanitizeContract(contract);
  if (sanitized.error) return { error: sanitized.error };

  const merged = {
    contractorKind: "individual",
    currency: "INR",
    tdsPercent: 10,
    status: "active",
    ...sanitized.value,
  };

  const error = completenessError(merged);
  if (error) return { error };

  return { contract: merged };
};

const prepareContractUpdate = (existing, input) => {
  const sanitized = sanitizeContract(input);
  if (sanitized.error) return { error: sanitized.error };

  const merged = { ...(existing || {}), ...sanitized.value };
  const error = completenessError(merged);
  if (error) return { error };

  const set = {};
  for (const [key, value] of Object.entries(sanitized.value)) {
    set[`contract.${key}`] = value;
  }
  return { set };
};

const prepareRenewal = (existing, input) => {
  const current = existing || {};
  const body = input && typeof input === "object" ? input : {};

  const sanitized = sanitizeContract({
    ...(body.rateType !== undefined && { rateType: body.rateType }),
    ...(body.rate !== undefined && { rate: body.rate }),
    ...(body.tdsPercent !== undefined && { tdsPercent: body.tdsPercent }),
    ...(body.scope !== undefined && { scope: body.scope }),
    endDate: body.endDate,
    ...(body.startDate && { startDate: body.startDate }),
  });
  if (sanitized.error) return { error: sanitized.error };

  const currentEnd = parseDate(current.endDate);
  const defaultStart = currentEnd
    ? new Date(currentEnd.getTime() + 24 * 60 * 60 * 1000)
    : null;
  const startDate = sanitized.value.startDate || defaultStart;
  if (!startDate) return { error: "Valid renewal start date is required" };

  const merged = { ...current, ...sanitized.value, startDate };
  const error = completenessError(merged);
  if (error) return { error };

  const snapshot = {
    startDate: current.startDate,
    endDate: current.endDate,
    rateType: current.rateType,
    rate: current.rate,
    scope: current.scope,
  };

  const set = {
    "contract.startDate": startDate,
    "contract.endDate": sanitized.value.endDate,
    "contract.status": "active",
    "contract.alertsSent": [],
  };
  for (const key of ["rateType", "rate", "tdsPercent", "scope"]) {
    if (sanitized.value[key] !== undefined) set[`contract.${key}`] = sanitized.value[key];
  }

  return { set, snapshot, merged };
};

const formatContractDate = (value) => {
  const date = parseDate(value);
  return date ? date.toISOString().slice(0, 10) : "";
};

module.exports = {
  prepareNewContractor,
  prepareContractUpdate,
  prepareRenewal,
  formatContractDate,
};
