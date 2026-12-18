const { round2 } = require("./common");

const buildBalances = (doc) => {
  const el = doc.EL || {};
  const sl = doc.SL || {};
  return {
    el: { total: round2(el.yearlyEntitled ?? el.entitled ?? 0), used: round2(el.availed), available: Math.max(0, round2((el.accrued || 0) - (el.availed || 0))), accrued: round2(el.accrued) },
    sl: { total: round2(sl.yearlyEntitled ?? sl.entitled ?? 0), used: round2(sl.availed), available: Math.max(0, round2((sl.entitled || 0) - (sl.availed || 0))) },
    ml: round2(doc.ML),
    pl: round2(doc.PL),
    lwp: round2(doc.lwp),
  };
};

module.exports = { buildBalances };
