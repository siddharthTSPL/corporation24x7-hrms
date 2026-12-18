const { z, PERSONAL_ROLES, nowFrom, repoFrom, accessFrom } = require("./common");
const { istTodayKey, weekdayOf, addDays, formatKey } = require("../../core/dateParser");
const { minutesText } = require("../attendance/text");
const { L } = require("../i18n");

const WEEKS = 4;

const mondayOf = (key) => {
  const wd = weekdayOf(key);
  return addDays(key, wd === 0 ? -6 : 1 - wd);
};

const STATUS = {
  draft: { hinglish: "Draft (submit nahi hua)", english: "Draft (not submitted)", hindi: "ड्राफ्ट (सबमिट नहीं हुआ)" },
  pending_manager: { hinglish: "Manager approval pending", english: "Pending manager approval", hindi: "मैनेजर अप्रूवल लंबित" },
  pending_reporting_manager: { hinglish: "Reporting manager approval pending", english: "Pending reporting manager approval", hindi: "रिपोर्टिंग मैनेजर अप्रूवल लंबित" },
  pending_coadmin: { hinglish: "Co-admin approval pending", english: "Pending co-admin approval", hindi: "को-एडमिन अप्रूवल लंबित" },
  pending_admin: { hinglish: "Admin approval pending", english: "Pending admin approval", hindi: "एडमिन अप्रूवल लंबित" },
  pending_superadmin: { hinglish: "Super admin approval pending", english: "Pending super admin approval", hindi: "सुपर एडमिन अप्रूवल लंबित" },
  approved: { hinglish: "Approved", english: "Approved", hindi: "अप्रूव्ड" },
  rejected: { hinglish: "Rejected", english: "Rejected", hindi: "रिजेक्टेड" },
};
const statusText = (s, lang) => (STATUS[s] ? STATUS[s][lang] || STATUS[s].hinglish : String(s || ""));

module.exports = {
  name: "get_timesheet_status",
  description: "Shows the status of the user's own timesheet for this week and the last few weeks (draft, pending approval, approved, rejected) with logged hours.",
  roles: PERSONAL_ROLES,
  params: z.object({}).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  validate: async (ctx, p, deps) => {
    const access = accessFrom(deps);
    const [perm, plan] = await Promise.all([access.permission(ctx, "timesheet.can_access", { legacyDefault: true }), access.plan(ctx)]);
    if (perm && plan) return { ok: true };
    return {
      ok: false,
      code: "ROLE_NOT_ALLOWED",
      message: { hinglish: "Timesheet aapke account ya organisation ke plan me available nahi hai. Zarurat ho to apne admin se baat kijiye.", english: "Timesheet isn't available for your account or your organisation's plan. Please talk to your admin if you need it.", hindi: "टाइमशीट आपके अकाउंट या ऑर्गनाइज़ेशन के प्लान में उपलब्ध नहीं है। ज़रूरत हो तो अपने एडमिन से बात कीजिए।" },
    };
  },
  execute: async (ctx, p, deps) => {
    const todayKey = istTodayKey(nowFrom(ctx));
    const thisWeek = mondayOf(todayKey);
    const sheets = await repoFrom(deps).listTimesheets(ctx, { fromKey: addDays(thisWeek, -7 * (WEEKS - 1)), limit: WEEKS + 1 });
    return { ok: true, data: { thisWeek, sheets } };
  },
  format: (result, lang) => {
    const { thisWeek, sheets } = result.data;
    const current = sheets.find((s) => s.weekKey === thisWeek) || null;
    const weekRange = (k) => `${formatKey(k, { withDay: false })} - ${formatKey(addDays(k, 6), { withDay: false })}`;
    let text;
    if (!current) {
      text = L(lang, `Is hafte (${weekRange(thisWeek)}) ka timesheet abhi submit nahi hua hai.`, `Your timesheet for this week (${weekRange(thisWeek)}) hasn't been submitted yet.`, `इस हफ़्ते (${weekRange(thisWeek)}) की टाइमशीट अभी सबमिट नहीं हुई है।`);
    } else {
      text = L(lang, `Is hafte (${weekRange(thisWeek)}) ka timesheet: ${statusText(current.status, lang)}, ${minutesText(current.totalMinutes, lang)} logged.`, `Your timesheet for this week (${weekRange(thisWeek)}): ${statusText(current.status, lang)}, ${minutesText(current.totalMinutes, lang)} logged.`, `इस हफ़्ते (${weekRange(thisWeek)}) की टाइमशीट: ${statusText(current.status, lang)}, ${minutesText(current.totalMinutes, lang)} लॉग।`);
      if (current.status === "rejected" && current.remarks) text += L(lang, " Rejection ka reason card me hai.", " The rejection reason is in the card.", " रिजेक्शन का कारण कार्ड में है।");
    }
    if (!sheets.length) return { text };
    const columns = [L(lang, "Week", "Week", "हफ़्ता"), L(lang, "Status", "Status", "स्थिति"), L(lang, "Logged", "Logged", "लॉग"), L(lang, "Overtime", "Overtime", "ओवरटाइम")];
    const rows = sheets.map((s) => [weekRange(s.weekKey), statusText(s.status, lang), minutesText(s.totalMinutes, lang), s.overtimeMinutes ? minutesText(s.overtimeMinutes, lang) : "-"]);
    const rejected = sheets.find((s) => s.status === "rejected" && s.remarks);
    const footnote = rejected ? L(lang, `Reject reason (${weekRange(rejected.weekKey)}): ${rejected.remarks.slice(0, 160)}`, `Reject reason (${weekRange(rejected.weekKey)}): ${rejected.remarks.slice(0, 160)}`, `रिजेक्ट कारण (${weekRange(rejected.weekKey)}): ${rejected.remarks.slice(0, 160)}`) : undefined;
    return { text, card: { type: "table", data: { title: L(lang, "My timesheets", "My timesheets", "मेरी टाइमशीट"), columns, rows, footnote } } };
  },
};
