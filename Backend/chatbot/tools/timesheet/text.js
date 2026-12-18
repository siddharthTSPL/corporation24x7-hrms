const { weekdayOf, addDays, formatKey } = require("../../core/dateParser");
const { L } = require("../i18n");

const mondayOf = (key) => {
  const wd = weekdayOf(key);
  return addDays(key, wd === 0 ? -6 : 1 - wd);
};

const weekRange = (key) => `${formatKey(key, { withDay: false })} - ${formatKey(addDays(key, 6), { withDay: false })}`;

const STATUS = {
  draft: { hinglish: "Draft", english: "Draft", hindi: "ड्राफ्ट" },
  pending_manager: { hinglish: "Manager approval pending", english: "Pending manager approval", hindi: "मैनेजर अप्रूवल लंबित" },
  pending_reporting_manager: { hinglish: "Reporting manager approval pending", english: "Pending reporting manager approval", hindi: "रिपोर्टिंग मैनेजर अप्रूवल लंबित" },
  pending_coadmin: { hinglish: "Co-admin approval pending", english: "Pending co-admin approval", hindi: "को-एडमिन अप्रूवल लंबित" },
  pending_admin: { hinglish: "Admin approval pending", english: "Pending admin approval", hindi: "एडमिन अप्रूवल लंबित" },
  pending_superadmin: { hinglish: "Super admin approval pending", english: "Pending super admin approval", hindi: "सुपर एडमिन अप्रूवल लंबित" },
  approved: { hinglish: "Approved", english: "Approved", hindi: "अप्रूव्ड" },
  rejected: { hinglish: "Rejected", english: "Rejected", hindi: "रिजेक्टेड" },
};
const statusText = (s, lang) => (STATUS[s] ? STATUS[s][lang] || STATUS[s].hinglish : String(s || ""));

const approverText = (status, lang) => {
  if (status === "approved") return L(lang, "Auto-approved (koi approver set nahi)", "Auto-approved (no approver is set)", "ऑटो-अप्रूव्ड (कोई अप्रूवर सेट नहीं)");
  if (status === "pending_manager") return L(lang, "Aapke reporting manager", "Your reporting manager", "आपके रिपोर्टिंग मैनेजर");
  if (status === "pending_reporting_manager") return L(lang, "Reporting manager", "Reporting manager", "रिपोर्टिंग मैनेजर");
  if (status === "pending_superadmin") return L(lang, "Super admin", "Super admin", "सुपर एडमिन");
  return L(lang, "Approving admin(s)", "Approving admin(s)", "अप्रूविंग एडमिन");
};

module.exports = { mondayOf, weekRange, statusText, approverText, STATUS };
