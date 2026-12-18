const { z, PERSONAL_ROLES, repoFrom, leaveRepoFrom, accessFrom } = require("./common");
const { L } = require("../i18n");

module.exports = {
  name: "get_pending_items",
  description: "Shows the user's own pending items: their leave, WFH, reimbursement and timesheet requests waiting for approval, and unread notifications. Does not show other people's approvals.",
  roles: PERSONAL_ROLES,
  params: z.object({}).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  validate: async () => ({ ok: true }),
  execute: async (ctx, p, deps) => {
    const repo = repoFrom(deps);
    const access = accessFrom(deps);
    const [leaves, counts, timesheetOn] = await Promise.all([
      leaveRepoFrom(deps).listLeaves(ctx, { bucket: "pending", limit: 50 }),
      repo.countPending(ctx),
      Promise.all([access.permission(ctx, "timesheet.can_access", { legacyDefault: true }), access.plan(ctx)]).then(([a, b]) => a && b),
    ]);
    const timesheets = timesheetOn ? await repo.countPendingTimesheets(ctx) : 0;
    return { ok: true, data: { leaves: leaves.length, wfh: counts.wfh, claims: counts.claims, timesheets, unreadNotifications: counts.unreadNotifications } };
  },
  format: (result, lang) => {
    const d = result.data;
    const rows = [
      [L(lang, "Leave requests pending", "Leave requests pending", "लंबित छुट्टी रिक्वेस्ट"), d.leaves],
      [L(lang, "WFH requests pending", "WFH requests pending", "लंबित WFH रिक्वेस्ट"), d.wfh],
      [L(lang, "Reimbursement claims pending", "Reimbursement claims pending", "लंबित रीइम्बर्समेंट क्लेम"), d.claims],
      [L(lang, "Timesheets pending approval", "Timesheets pending approval", "अप्रूवल के लिए लंबित टाइमशीट"), d.timesheets],
      [L(lang, "Unread notifications", "Unread notifications", "अनपढ़ी नोटिफ़िकेशन"), d.unreadNotifications],
    ].filter((r) => r[1] > 0);
    if (!rows.length) {
      return { text: L(lang, "Aapka koi request pending nahi hai aur koi unread notification bhi nahi.", "You have no pending requests and no unread notifications.", "आपकी कोई रिक्वेस्ट पेंडिंग नहीं है और कोई अनपढ़ी नोटिफ़िकेशन भी नहीं।") };
    }
    const text = L(
      lang,
      `Aapke pending items: ${rows.map((r) => `${r[0]} ${r[1]}`).join(", ")}. Ye aapki apni requests hain, jo approval ka intezaar kar rahi hain.`,
      `Your pending items: ${rows.map((r) => `${r[0]}: ${r[1]}`).join(", ")}. These are your own requests waiting for approval.`,
      `आपके पेंडिंग आइटम: ${rows.map((r) => `${r[0]} ${r[1]}`).join(", ")}। ये आपकी अपनी रिक्वेस्ट हैं जो अप्रूवल का इंतज़ार कर रही हैं।`,
    );
    return { text, card: { type: "keyvalue", data: { title: L(lang, "My pending items", "My pending items", "मेरे पेंडिंग आइटम"), items: rows.map((r) => ({ label: r[0], value: r[1] })) } } };
  },
};
