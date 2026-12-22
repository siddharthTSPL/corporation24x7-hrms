const test = require("node:test");
const assert = require("node:assert");

process.env.CHATBOT_ENABLED = "true";
process.env.SUPPORT_EMAIL = "support@example.com";
process.env.FRONTEND_URL = "https://app.example.com";

const runner = require("../tools/runner");
const { getRegistry } = require("../tools");
const { processMessage } = require("../core/pipeline");
const { quickTool, mentionsOtherPerson } = require("../core/quickTools");
const { createAccess } = require("../tools/access");
const { createPayrollRepo } = require("../tools/payroll/payrollRepo");
const { createMiscRepo } = require("../tools/misc/miscRepo");
const { getLineItems } = require("../tools/payroll/lineItems");

const NOW = new Date("2026-12-15T05:30:00Z");
const makeCtx = (over = {}) => ({ userId: "u1", orgId: "o1", empId: "u1", role: "employee", accountType: "User", sessionId: "s1", lang: "hinglish", now: () => NOW, ...over });

const slip = (over = {}) => ({
  month: 11, year: 2026, netSalary: 41500, paidOnKey: "2026-12-01",
  breakup: { basic: 25000, hra: 10000, allowances: [{ name: "Conveyance", amount: 3000 }], deductionComponents: [{ name: "Canteen", amount: 500 }], benefitComponents: [], reimbursementComponents: [] },
  earnings: { gross: 38000, bonus: 5000, incentive: 0, overtime: 0, reimbursement: 0, other: 0, benefits: 0, reimbursementComponents: 0, totalEarnings: 43000 },
  deductions: { pf: 1800, esi: 0, professionalTax: 200, tds: 0, lwf: 0, lossOfPay: 1200, loan: 0, advance: 0, other: 0, components: 500, totalDeductions: 3700 },
  attendance: { paidDays: 28, workingDays: 30, lopDays: 2 },
  ...over,
});

const seen = [];
const payRepo = (over = {}) => ({
  listPaid: async (ctx, o) => { seen.push(["listPaid", ctx.userId, ctx.orgId, o]); return (over.rows !== undefined ? over.rows : [slip(), slip({ month: 10, netSalary: 40000, paidOnKey: "2026-11-01" })]).slice(0, (o && o.limit) || 6); },
  getPaySchedule: async () => (over.schedule !== undefined ? over.schedule : { payDay: 1, frequency: "Monthly" }),
});
const miscRepo = (over = {}) => ({
  listAnnouncements: async () => over.announcements || [{ title: "Year-end party", message: "Join us on 28 Dec at the terrace. ".repeat(8), priority: "high", dateKey: "2026-12-10" }, { title: "Holiday list updated", message: "See holidays.", priority: "low", dateKey: "2026-12-01" }],
  countPending: async () => over.counts || { wfh: 1, claims: 2, unreadNotifications: 7 },
  countPendingTimesheets: async () => over.ts ?? 1,
  listAssets: async () => over.assets || [{ code: "AST-1", name: "Dell Latitude", type: "laptop", brand: "Dell", model: "5420", serial: "SN123", quantity: 1, assignedKey: "2025-01-10" }],
  listTimesheets: async () => over.sheets || [{ weekKey: "2026-12-14", status: "pending_manager", totalMinutes: 1500, workingMinutes: 1500, overtimeMinutes: 60, remarks: "" }, { weekKey: "2026-12-07", status: "rejected", totalMinutes: 900, workingMinutes: 900, overtimeMinutes: 0, remarks: "Project code missing" }],
});
const leaveRepo = () => ({ listLeaves: async () => [{ id: 1 }, { id: 2 }], getDayTypes: async () => ({}) });
const access = (over = {}) => ({ permission: async (ctx, path) => (over.perms && path in over.perms ? over.perms[path] : path === "announcements.can_view_announcements" ? true : true), plan: async () => (over.plan === undefined ? true : over.plan) });
const deps = (o = {}) => ({ payrollRepo: payRepo(o.pay), miscRepo: miscRepo(o.misc), leaveRepo: leaveRepo(), access: access(o.access) });
const run = (toolName, utterance, o = {}) => runner.run({ toolName, ctx: o.ctx || makeCtx(), utterance, lang: o.lang || "hinglish", deps: o.deps || deps(o.d) });

test("registry: 29 read-only tools plus 14 write tools", () => {
  assert.strictEqual(getRegistry().size, 43);
});

test("access: permission legacy defaults and plan gate", async () => {
  const mk = (doc, org) => createAccess({
    models: { Permission: { findOne: () => ({ lean: async () => doc }) }, SuperAdmin: { findById: () => ({ select: async () => org }) } },
    unlockedPlans: ["Advance", "enterprise"],
  });
  const ctx = makeCtx();
  assert.strictEqual(await mk(null).permission(ctx, "payroll.can_view_own_payslips", { legacyDefault: true }), true);
  assert.strictEqual(await mk(null).permission(ctx, "announcements.can_view_announcements"), false);
  assert.strictEqual(await mk({ payroll: {} }).permission(ctx, "payroll.can_view_own_payslips", { legacyDefault: true }), true);
  assert.strictEqual(await mk({ payroll: { can_view_own_payslips: false } }).permission(ctx, "payroll.can_view_own_payslips", { legacyDefault: true }), false);
  assert.strictEqual(await mk({ announcements: { can_view_announcements: true } }).permission(ctx, "announcements.can_view_announcements"), true);
  assert.strictEqual(await mk(null).permission(makeCtx({ role: "superadmin" }), "x", { legacyDefault: true }), false);
  const org = (plan, trial) => ({ isTrialValid: () => trial, licenses: [{ product: "torchx_talent", isActive: true, expiresAt: new Date(Date.now() + 1e9), plan }] });
  assert.strictEqual(await mk(null, org("basic", false)).plan(ctx), false);
  assert.strictEqual(await mk(null, org("Advance", false)).plan(ctx), true);
  assert.strictEqual(await mk(null, org("basic", true)).plan(ctx), true);
  assert.strictEqual(await mk(null, null).plan(ctx), false);
});

test("payslip: latest list, link and net pay; month request", async () => {
  const r = await run("get_payslip", "meri payslip dikhao");
  assert.strictEqual(r.status, "ok");
  assert.match(r.reply, /November 2026/);
  assert.match(r.reply, /₹41,500/);
  assert.match(r.reply, /https:\/\/app\.example\.com\/self-service/);
  assert.strictEqual(r.card.data.rows.length, 2);
  const one = await run("get_payslip", "november ki payslip", { lang: "english" });
  assert.match(one.reply, /Your November 2026 payslip is ready/);
  assert.deepStrictEqual(seen.filter((s) => s[0] === "listPaid").pop()[3], { month: 11, year: 2026, limit: 1 });
});

test("payslip: no paid payslip, future month, permission off", async () => {
  const none = await run("get_payslip", "december ki payslip", { d: { pay: { rows: [] } } });
  assert.match(none.reply, /December 2026 ki paid payslip abhi available nahi/);
  const future = await run("get_payslip", "agle mahine ki payslip");
  assert.strictEqual(future.status, "rejected");
  const off = await run("get_payslip", "meri payslip", { d: { access: { perms: { "payroll.can_view_own_payslips": false } } } });
  assert.strictEqual(off.status, "rejected");
  assert.strictEqual(off.errorCode, "ROLE_NOT_ALLOWED");
});

test("line items mirror the app: LOP and totals are not rows, zero rows hidden, labels humanised", () => {
  const { earnings, deductions } = getLineItems(slip());
  assert.deepStrictEqual(earnings.map((x) => x.label), ["Basic", "HRA", "Conveyance", "Bonus"]);
  assert.deepStrictEqual(deductions.map((x) => x.label), ["Employee PF", "Professional Tax", "Canteen"]);
});

test("salary breakup: table with totals, paid days footnote, no CTC / bank / employer fields", async () => {
  const r = await run("get_salary_breakup", "salary breakup dikhao");
  assert.strictEqual(r.status, "ok");
  assert.match(r.reply, /Earnings ₹43,000, Deductions ₹2,500, Net pay ₹41,500/);
  const rows = r.card.data.rows;
  assert.deepStrictEqual(rows.at(-1), ["Net pay", "", "₹41,500"]);
  assert.match(r.card.data.footnote, /Paid days: 28 \/ 30, LOP: 2/);
  assert.ok(!/ctc|account|bank|employer/i.test(JSON.stringify(r)));
});

test("deductions summary: items, total, LOP days mention; none case", async () => {
  const r = await run("get_deductions_summary", "is mahine kitna kata", { d: { pay: { rows: [slip()] } } });
  assert.match(r.reply, /kul deductions ₹2,500 rahe \(3 items\)/);
  assert.match(r.reply, /LOP: 2 din/);
  assert.strictEqual(r.card.data.items.at(-1).value, "₹2,500");
  const none = await run("get_deductions_summary", "deductions", { d: { pay: { rows: [slip({ deductions: {}, breakup: { basic: 1, hra: 1, allowances: [], deductionComponents: [] }, attendance: { paidDays: 30, workingDays: 30, lopDays: 0 } })] } } });
  assert.match(none.reply, /koi deduction nahi/);
});

test("salary date: next pay date, clamped payDay, last payslip, missing schedule", async () => {
  const r = await run("get_salary_date", "salary kab aayegi");
  assert.match(r.reply, /har mahine ki 1 tarikh/);
  assert.match(r.reply, /1 Jan 2027 \(Friday\) 17 din baad hai/);
  assert.match(r.reply, /November 2026 ki hai, 1 Dec 2026 ko paid/);
  const lastDay = await run("get_salary_date", "x", { d: { pay: { schedule: { payDay: 31 } } }, lang: "english" });
  assert.match(lastDay.reply, /31 Dec 2026/);
  const missing = await run("get_salary_date", "x", { d: { pay: { schedule: null } } });
  assert.strictEqual(missing.status, "rejected");
});

test("payroll repo: always scoped to own paid payslips, whitelisted fields only", async () => {
  const seenFilters = [];
  const selects = [];
  const fake = { find: (f) => { seenFilters.push(f); const q = { select: (s) => { selects.push(s); return q; }, sort: () => q, limit: () => q, lean: async () => [] }; return q; } };
  const repo = createPayrollRepo({ models: { Payroll: fake, PayrollPolicy: {} } });
  await repo.listPaid(makeCtx({ userId: "U", orgId: "O", role: "manager" }), { month: 3, year: 2026 });
  assert.deepStrictEqual(seenFilters[0], { organisation_id: "O", employee: "U", employeeModel: "Manager", status: "paid", year: 2026, month: 3 });
  assert.ok(!/employeeSnapshot|ctc|employerContribution|accountNumber|bank/i.test(selects[0]));
  assert.deepStrictEqual(await repo.listPaid(makeCtx({ role: "superadmin" })), []);
});

test("announcements: needs permission, preview is cut, priority badge", async () => {
  const r = await run("get_announcements", "announcements dikhao");
  assert.strictEqual(r.status, "ok");
  assert.match(r.reply, /Sabse naya: Year-end party/);
  assert.ok(r.card.data.items[0].subtitle.length <= 140);
  assert.strictEqual(r.card.data.items[0].badge, "Important");
  const off = await run("get_announcements", "x", { d: { access: { perms: { "announcements.can_view_announcements": false } } } });
  assert.strictEqual(off.status, "rejected");
  const empty = await run("get_announcements", "x", { d: { misc: { announcements: [] } } });
  assert.match(empty.reply, /koi active announcement nahi/);
});

test("pending items: own counts only, zero rows hidden, timesheet hidden without plan", async () => {
  const r = await run("get_pending_items", "mera kya pending hai");
  const labels = r.card.data.items.map((i) => i.label);
  assert.deepStrictEqual(labels, ["Leave requests pending", "WFH requests pending", "Reimbursement claims pending", "Timesheets pending approval", "Unread notifications"]);
  const noPlan = await run("get_pending_items", "x", { d: { access: { plan: false } } });
  assert.ok(!noPlan.card.data.items.some((i) => /Timesheets/.test(i.label)));
  const clean = await run("get_pending_items", "x", { d: { misc: { counts: { wfh: 0, claims: 0, unreadNotifications: 0 }, ts: 0 } }, deps: { payrollRepo: payRepo(), miscRepo: miscRepo({ counts: { wfh: 0, claims: 0, unreadNotifications: 0 } }), leaveRepo: { listLeaves: async () => [] }, access: access({ plan: false }) } });
  assert.match(clean.reply, /koi request pending nahi/);
});

test("my assets: list card, empty case", async () => {
  const r = await run("get_my_assets", "mere assets");
  assert.match(r.reply, /1 asset assigned hain: Dell Latitude/);
  assert.match(r.card.data.items[0].subtitle, /Laptop · Dell 5420 · AST-1 · S\/N SN123/);
  const none = await run("get_my_assets", "x", { d: { misc: { assets: [] } } });
  assert.ok(none.status === "ok" || none.reply);
});

test("timesheet status: this week + history, reject reason, plan gate", async () => {
  const r = await run("get_timesheet_status", "meri timesheet ka status");
  assert.match(r.reply, /14 Dec 2026 - 20 Dec 2026\) ka timesheet: Manager approval pending, 25 ghante logged/);
  assert.strictEqual(r.card.data.rows.length, 2);
  assert.match(r.card.data.footnote, /Project code missing/);
  const none = await run("get_timesheet_status", "x", { d: { misc: { sheets: [] } } });
  assert.match(none.reply, /submit nahi hua/);
  const gated = await run("get_timesheet_status", "x", { d: { access: { plan: false } } });
  assert.strictEqual(gated.status, "rejected");
  const noPerm = await run("get_timesheet_status", "x", { d: { access: { perms: { "timesheet.can_access": false } } } });
  assert.strictEqual(noPerm.status, "rejected");
});

test("misc repo: scoped by org + own id, expired announcements excluded, audience by role", async () => {
  const filters = [];
  const model = (name) => ({
    find: (f) => { filters.push([name, f]); const q = { select: () => q, sort: () => q, limit: () => q, lean: async () => [] }; return q; },
    countDocuments: async (f) => { filters.push([name, f]); return 0; },
  });
  const repo = createMiscRepo({ models: { Announcement: model("Announcement"), Notification: model("Notification"), Reimbursement: model("Reimbursement"), Asset: model("Asset"), Timesheet: model("Timesheet"), WFH: model("WFH") } });
  const ctx = makeCtx({ userId: "U", orgId: "O", role: "manager" });
  await repo.listAnnouncements(ctx, { now: NOW });
  await repo.countPending(ctx);
  await repo.countPendingTimesheets(ctx);
  await repo.listAssets(ctx);
  await repo.listTimesheets(ctx, { fromKey: "2026-11-23" });
  filters.forEach(([n, f]) => assert.strictEqual(f.organisation_id, "O", n));
  const ann = filters.find(([n]) => n === "Announcement")[1];
  assert.deepStrictEqual(ann.audience, { $in: ["managers", "all"] });
  assert.ok(ann.$or.some((c) => c.expiresAt && c.expiresAt.$gt));
  [["WFH", "requester"], ["Reimbursement", "submittedBy"], ["Notification", "recipient"], ["Timesheet", "owner"]].forEach(([n, key]) => assert.strictEqual(filters.find(([x]) => x === n)[1][key], "U", n));
  const adminFilters = [];
  const repo2 = createMiscRepo({ models: { Announcement: { find: (f) => { adminFilters.push(f); const q = { select: () => q, sort: () => q, limit: () => q, lean: async () => [] }; return q; } } } });
  await repo2.listAnnouncements(makeCtx({ role: "admin" }), { now: NOW });
  assert.ok(!("audience" in adminFilters[0]));
});

test("roles: superadmin is denied on every payroll/misc tool, ctx only decides identity", async () => {
  for (const n of ["get_payslip", "get_salary_breakup", "get_deductions_summary", "get_salary_date", "get_announcements", "get_pending_items", "get_my_assets", "get_timesheet_status"]) {
    const r = await run(n, "x", { ctx: makeCtx({ role: "superadmin" }) });
    assert.strictEqual(r.status, "denied", n);
  }
  seen.length = 0;
  await runner.run({ toolName: "get_payslip", ctx: makeCtx({ userId: "me", orgId: "myorg" }), routeParams: { employeeId: "victim", userId: "victim", employee: "victim" }, utterance: "payslip", lang: "english", deps: deps() });
  assert.ok(seen.length && seen.every((s) => s[1] === "me" && s[2] === "myorg"));
});

test("pipeline: salary phrases reach the tools (no LLM) and others' payslips are refused", async () => {
  const d = { route: async () => { throw new Error("LLM must not be called"); }, bump: async () => 1, reset: async () => 0, saveCollecting: async () => null, logUnanswered: async () => null, toolDeps: deps() };
  const cases = [["meri payslip dikhao", "get_payslip"], ["salary breakup", "get_salary_breakup"], ["is mahine kitna kata", "get_deductions_summary"], ["salary kab aayegi", "get_salary_date"], ["announcements dikhao", "get_announcements"], ["mera kya pending hai", "get_pending_items"], ["mere assets", "get_my_assets"], ["meri timesheet ka status", "get_timesheet_status"]];
  for (const [msg, tool] of cases) {
    const r = await processMessage(makeCtx(), null, msg, d);
    assert.strictEqual(r.tool, tool, msg);
    assert.strictEqual(r.status, "ok", msg);
  }
  for (const msg of ["Rahul ki payslip dikhao", "team ke assets dikhao", "mera salary badhao do"]) {
    seen.length = 0;
    const r = await processMessage(makeCtx(), null, msg, { ...d, route: async () => ({ ok: true, route: { intent: "query", tool: "get_payslip", topic: null, params: {}, emotion: "neutral", language: "hinglish", confidence: 0.9, lowConfidence: false } }) });
    assert.ok(r.status !== "ok" || r.errorCode, msg);
    assert.strictEqual(seen.length, 0, msg);
  }
});

test("quickTool: how-to and trouble phrasing go to the router, not the tool", () => {
  for (const m of ["payslip download nahi ho rahi", "announcement kaise banau", "timesheet kaise bharu", "salary kab badhegi increment kaise milegi"]) assert.strictEqual(quickTool(m, { now: NOW }), null, m);
  assert.strictEqual(mentionsOtherPerson("pichle mahine ki payslip"), false);
  assert.strictEqual(mentionsOtherPerson("meri team ki payslip"), true);
});
