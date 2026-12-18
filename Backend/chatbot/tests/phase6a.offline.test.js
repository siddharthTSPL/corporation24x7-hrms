const test = require("node:test");
const assert = require("node:assert");

process.env.CHATBOT_ENABLED = "true";
process.env.SUPPORT_EMAIL = "support@example.com";
process.env.FRONTEND_URL = "https://app.example.com";

const runner = require("../tools/runner");
const { getRegistry } = require("../tools");
const { quickTool, mentionsOtherPerson } = require("../core/quickTools");
const { processMessage } = require("../core/pipeline");
const { extractRange } = require("../tools/attendance/extractDates");
const { createAttendanceRepo } = require("../tools/attendance/attendanceRepo");
const { createProfileRepo } = require("../tools/profile/profileRepo");

const NOW = new Date("2026-12-15T05:30:00Z");
const makeCtx = (over = {}) => ({ userId: "u1", orgId: "o1", empId: "u1", role: "employee", accountType: "User", sessionId: "s1", lang: "hinglish", now: () => NOW, ...over });

const ci = (h, m) => new Date(Date.UTC(2026, 11, 15, h - 5 - (m < 30 ? 0 : 0), m - 30 < 0 ? m + 30 : m - 30));
const rec = (over = {}) => ({ key: "2026-12-15", checkIn: new Date("2026-12-15T04:40:00Z"), checkOut: null, status: "absent", source: "manual", isLate: false, lateMinutes: 0, lateCountInMonth: 0, latePenalty: false, activeMinutes: 20, idleMinutes: 0, overtimeMinutes: 0, checkoutRemark: null, autoCheckedOut: false, ...over });
const hrow = (key, status, over = {}) => ({ key, status, leaveType: null, isLwpDay: false, holidayName: null, synthetic: false, source: "system", checkIn: null, checkOut: null, isLate: false, lateMinutes: 0, latePenalty: false, activeMinutes: 0, idleMinutes: 0, overtimeMinutes: 0, checkoutRemark: null, ...over });

const calls = [];
const attRepo = (over = {}) => ({
  getRecord: async (ctx, key) => { calls.push(["getRecord", ctx.userId, ctx.orgId, key]); return rec(); },
  listRecords: async () => [rec({ key: "2026-12-14", checkOut: new Date("2026-12-14T13:30:00Z"), activeMinutes: 480, overtimeMinutes: 30 }), rec({ key: "2026-12-15", activeMinutes: 60 })],
  getHistory: async (ctx, from, to) => { calls.push(["getHistory", ctx.userId, from, to]); return [
    hrow("2026-12-01", "present", { checkIn: new Date("2026-12-01T04:40:00Z"), checkOut: new Date("2026-12-01T13:30:00Z"), activeMinutes: 500 }),
    hrow("2026-12-02", "present", { isLate: true, lateMinutes: 20, checkIn: new Date("2026-12-02T05:10:00Z"), checkOut: new Date("2026-12-02T13:30:00Z"), activeMinutes: 450 }),
    hrow("2026-12-03", "half_day", { checkIn: new Date("2026-12-03T04:40:00Z"), checkOut: new Date("2026-12-03T08:00:00Z"), activeMinutes: 190 }),
    hrow("2026-12-04", "absent", { synthetic: true, source: null }),
    hrow("2026-12-05", "week_off", { synthetic: true }),
    hrow("2026-12-06", "week_off", { synthetic: true }),
    hrow("2026-12-07", "leave", { leaveType: "sl", synthetic: true }),
    hrow("2026-12-08", "present", { checkIn: new Date("2026-12-08T04:40:00Z") }),
    hrow("2026-12-09", "holiday", { holidayName: "Founders Day", synthetic: true }),
    hrow("2026-12-10", "absent", { checkOut: new Date("2026-12-10T13:00:00Z") }),
  ]; },
  getShift: async () => ({ name: "General Shift", startTime: "10:00", endTime: "19:00", graceMinutes: 15, earlyBufferMinutes: 60, lateCheckinCutoffMinutes: 60, isDefault: true, isFallback: false }),
  ...over,
});
const leaveRepo = (over = {}) => ({
  getDayTypes: async (ctx, s, e) => ({ [s]: { type: "working", name: null }, "2026-12-19": { type: "week_off", name: null }, "2026-12-20": { type: "week_off", name: null }, ...(over.dayTypes || {}) }),
  listLeaves: async () => over.leaves || [],
});
const profRepo = (over = {}) => ({
  getProfile: async () => ({ empId: "E-101", name: "Asha Verma", email: "asha@x.com", phone: "9876543210", designation: "Developer", department: "Engineering", location: "Mathura", employeeType: "Regular Employee", joiningKey: "2024-09-10", birthKey: "1995-12-20", manager: { name: "Ravi Kumar", designation: "Manager" }, teamLead: null, working: true }),
  getDates: async () => ({ name: "Asha", joiningKey: "2024-12-15", birthKey: "1995-02-29".replace("29", "28") }),
  listTeam: async () => ({ manager: { name: "Ravi Kumar", designation: "Manager" }, members: [{ name: "Neha", designation: "QA", department: "Eng", isTeamLead: true }, { name: "Om", designation: "Dev", department: "Eng", isTeamLead: false }], kind: "peers", truncated: false }),
  ...over,
});
const deps = (a, l, p) => ({ attendanceRepo: attRepo(a), leaveRepo: leaveRepo(l), profileRepo: profRepo(p) });
const run = (toolName, utterance, o = {}) => runner.run({ toolName, ctx: o.ctx || makeCtx(), utterance, lang: o.lang || "hinglish", deps: o.deps || deps() });

test("registry: Part A tools are registered", () => {
  ["get_today_attendance", "get_attendance_summary", "get_missing_punches", "get_working_hours", "get_my_profile", "get_team_members", "get_birthdays_anniversaries", "get_shift_timing"].forEach((n) => assert.ok(getRegistry().get(n), n));
});

test("extractRange: kal/parson mean the past for attendance, dates stay as typed", () => {
  const ctx = makeCtx();
  assert.deepStrictEqual(extractRange("kal ki attendance", ctx), { startDate: "2026-12-14", endDate: "2026-12-14" });
  assert.deepStrictEqual(extractRange("parson ka", ctx), { startDate: "2026-12-13", endDate: "2026-12-13" });
  assert.deepStrictEqual(extractRange("is mahine", ctx), { startDate: "2026-12-01", endDate: "2026-12-31" });
  assert.deepStrictEqual(extractRange("10 dec ko", ctx), { startDate: "2026-12-10", endDate: "2026-12-10" });
  assert.deepStrictEqual(extractRange("31 feb", ctx), { dateInvalid: true });
  assert.deepStrictEqual(extractRange("hello", ctx), {});
});

test("today attendance: checked in, still open", async () => {
  const r = await run("get_today_attendance", "aaj ki attendance");
  assert.strictEqual(r.status, "ok");
  assert.match(r.reply, /10:10 AM/);
  assert.match(r.reply, /check-out abhi baaki/i);
  assert.strictEqual(r.card.type, "keyvalue");
});

test("today attendance: checked out shows active time and status", async () => {
  const d = deps({ getRecord: async () => rec({ checkOut: new Date("2026-12-15T13:30:00Z"), status: "present", activeMinutes: 510, isLate: true, lateMinutes: 12 }) });
  const r = await run("get_today_attendance", "x", { deps: d, lang: "english" });
  assert.match(r.reply, /checked out at 7:00 PM/);
  assert.match(r.reply, /late by 12 min/);
  assert.match(r.reply, /8h 30m/);
});

test("today attendance: holiday, week off, leave and not-yet-checked-in reasons", async () => {
  const none = { getRecord: async () => null };
  assert.match((await run("get_today_attendance", "x", { deps: deps(none, { dayTypes: { "2026-12-15": { type: "holiday", name: "Diwali" } } }) })).reply, /holiday hai: Diwali/);
  assert.match((await run("get_today_attendance", "x", { deps: deps(none, { dayTypes: { "2026-12-15": { type: "week_off" } } }) })).reply, /week off/);
  assert.match((await run("get_today_attendance", "x", { deps: deps(none, { leaves: [{ leaveType: "sl" }] }) })).reply, /approved leave/);
  const r = await run("get_today_attendance", "x", { deps: deps(none) });
  assert.match(r.reply, /check-in nahi hua/);
  assert.match(r.reply, /10:00 AM - 7:00 PM/);
});

test("attendance summary: month counts, late, absent dates", async () => {
  const r = await run("get_attendance_summary", "is mahine ki attendance");
  assert.strictEqual(r.status, "ok");
  assert.match(r.reply, /December 2026/);
  assert.match(r.reply, /Present 3, Half day 1, Absent 2, Leave 1, Late 1 baar/);
  assert.match(r.reply, /Absent dates: 4 Dec 2026, 10 Dec 2026/);
  const items = Object.fromEntries(r.card.data.items.map((i) => [i.label, i.value]));
  assert.strictEqual(items["Week off"], 2);
  assert.strictEqual(items["Holiday"], 1);
  const call = calls.filter((c) => c[0] === "getHistory").pop();
  assert.deepStrictEqual(call.slice(2), ["2026-12-01", "2026-12-15"]);
});

test("attendance summary: single day, future day and too-long range", async () => {
  const single = await run("get_attendance_summary", "7 dec ko attendance", { deps: deps({ getHistory: async () => [hrow("2026-12-07", "leave", { leaveType: "sl" })] }) });
  assert.match(single.reply, /leave par the \(Sick Leave/);
  const future = await run("get_attendance_summary", "20 dec ki attendance");
  assert.strictEqual(future.status, "rejected");
  const long = await run("get_attendance_summary", "x", { deps: deps() });
  assert.strictEqual(long.status, "ok");
  const tooLong = await run("get_attendance_summary", "1 sep se 15 dec", { lang: "english" });
  assert.strictEqual(tooLong.status, "rejected");
  assert.match(tooLong.reply, /62 days/);
  const bad = await run("get_attendance_summary", "31 feb ki attendance");
  assert.strictEqual(bad.status, "rejected");
});

test("missing punches: lists missed checkout and no-punch days, skips today, off days and leave", async () => {
  const r = await run("get_missing_punches", "kin dino punch miss hua");
  assert.strictEqual(r.status, "ok");
  assert.match(r.reply, /3 din punch missing/);
  const rows = r.card.data.rows;
  assert.deepStrictEqual(rows.map((x) => x[1]), ["Koi punch nahi", "Check-out nahi hua", "Check-in nahi hua"]);
  const call = calls.filter((c) => c[0] === "getHistory").pop();
  assert.strictEqual(call[3], "2026-12-14");
  const clean = await run("get_missing_punches", "x", { deps: deps({ getHistory: async () => [hrow("2026-12-01", "present", { checkIn: new Date(), checkOut: new Date() })] }), lang: "english" });
  assert.match(clean.reply, /No missing punches/);
});

test("working hours: today open session, past day, range with overtime", async () => {
  const today = await run("get_working_hours", "aaj kitne ghante kaam kiya");
  assert.match(today.reply, /active time 1 ghante hai/);
  const range = await run("get_working_hours", "is hafte ke working hours", { deps: deps({ listRecords: async () => [rec({ key: "2026-12-14", checkOut: new Date("2026-12-14T13:30:00Z"), activeMinutes: 480, overtimeMinutes: 30 }), rec({ key: "2026-12-15" })] }) });
  assert.match(range.reply, /8 ghante/);
  assert.match(range.reply, /Overtime: 30 min/);
  assert.match(range.reply, /1 din ka check-out record nahi/);
});

test("profile: overview masks phone, never exposes aadhaar/bank; single field answers", async () => {
  const all = await run("get_my_profile", "meri profile dikhao");
  const flat = JSON.stringify(all);
  assert.ok(!flat.includes("9876543210"));
  assert.ok(flat.includes("XXXXXX3210"));
  assert.ok(!/aadhaar|pan_number|account_number|password/i.test(flat));
  assert.match((await run("get_my_profile", "mera reporting manager kaun hai")).reply, /Ravi Kumar \(Manager\)/);
  const doj = await run("get_my_profile", "mera doj kab hai", { lang: "english" });
  assert.match(doj.reply, /10 Sep 2024/);
  assert.match(doj.reply, /2 years 3 months/);
  const dob = await run("get_my_profile", "meri date of birth", { lang: "english" });
  assert.ok(!/1995/.test(dob.reply));
});

test("team members: manager line, names and list card", async () => {
  const r = await run("get_team_members", "meri team");
  assert.match(r.reply, /Ravi Kumar/);
  assert.match(r.reply, /Neha, Om/);
  assert.strictEqual(r.card.type, "list");
  assert.strictEqual(r.card.data.items[0].badge, "Team Lead");
  assert.ok(!JSON.stringify(r.card).includes("@"));
});

test("birthdays: own dates only, colleagues refused, anniversary today, Feb 29 safe", async () => {
  const r = await run("get_birthdays_anniversaries", "mera birthday kab hai");
  assert.match(r.reply, /28 February/);
  assert.match(r.reply, /aaj hi hai, 2 saal poore/);
  const other = await run("get_birthdays_anniversaries", "aaj kiska birthday hai");
  assert.strictEqual(other.status, "rejected");
  assert.match(other.reply, /privacy/);
});

test("shift timing: grace, check-in window, upcoming week offs; fallback shift ok", async () => {
  const r = await run("get_shift_timing", "meri shift kya hai");
  assert.match(r.reply, /General Shift, 10:00 AM se 7:00 PM/);
  assert.match(r.reply, /10:15 AM tak check-in on time/);
  assert.match(r.reply, /19 Dec 2026 \(Sat\), 20 Dec 2026 \(Sun\)/);
  assert.ok(r.card.data.items.some((i) => i.label === "Check-in opens" && /9:00 AM/.test(i.value)));
});

test("roles: superadmin denied, every tool is self-scoped via ctx only", async () => {
  const names = ["get_today_attendance", "get_attendance_summary", "get_missing_punches", "get_working_hours", "get_my_profile", "get_team_members", "get_birthdays_anniversaries", "get_shift_timing"];
  for (const n of names) {
    const r = await run(n, "x", { ctx: makeCtx({ role: "superadmin" }) });
    assert.strictEqual(r.status, "denied", n);
  }
  calls.length = 0;
  await runner.run({ toolName: "get_attendance_summary", ctx: makeCtx({ userId: "me", orgId: "myorg" }), routeParams: { employeeId: "victim", userId: "victim" }, utterance: "attendance", lang: "english", deps: deps() });
  assert.ok(calls.every((c) => c[1] === "me"));
});

test("pipeline: attendance quick path needs no LLM; others' data refused with no data call", async () => {
  const d = { route: async () => { throw new Error("LLM must not be called"); }, bump: async () => 1, reset: async () => 0, saveCollecting: async () => null, logUnanswered: async () => null, toolDeps: deps() };
  const ok = await processMessage(makeCtx(), null, "aaj ki attendance", d);
  assert.strictEqual(ok.tool, "get_today_attendance");
  assert.strictEqual(ok.status, "ok");
  assert.ok(ok.card);
  for (const msg of ["Rahul ki attendance dikhao", "team ki attendance", "aaj kaun absent hai"]) {
    calls.length = 0;
    const r = await processMessage(makeCtx(), null, msg, { ...d, route: async () => ({ ok: true, route: { intent: "query", tool: "get_today_attendance", topic: null, params: {}, emotion: "neutral", language: "hinglish", confidence: 0.9, lowConfidence: false } }) });
    assert.strictEqual(r.errorCode, "ROLE_NOT_ALLOWED", msg);
    assert.strictEqual(calls.length, 0, msg);
  }
});

test("quickTool: howto phrasing is not hijacked", () => {
  const now = NOW;
  for (const m of ["doj kaha badlu", "attendance sahi kaise karwau", "checkout bhool gaya kaise sahi karu", "shift change karna hai"]) assert.strictEqual(quickTool(m, { now }), null, m);
  assert.strictEqual(quickTool("december ki attendance", { now }).tool, "get_attendance_summary");
  assert.strictEqual(mentionsOtherPerson("is mahine ki attendance"), false);
  assert.strictEqual(mentionsOtherPerson("meri team ki attendance"), true);
});

test("repos: queries are always scoped by ctx org + user (+role for attendance)", async () => {
  const seen = [];
  const fake = (name) => ({
    find: (f) => { seen.push([name, f]); const q = { select: () => q, sort: () => q, limit: () => q, lean: async () => [] }; return q; },
    findOne: (f) => { seen.push([name, f]); const q = { select: () => q, lean: async () => null }; return q; },
  });
  const repo = createAttendanceRepo({ models: { Attendance: fake("Attendance"), Shift: fake("Shift"), User: fake("User"), Manager: fake("Manager"), Admin: fake("Admin") }, historyFill: async () => [] });
  const ctx = makeCtx({ userId: "U", orgId: "O", role: "manager" });
  await repo.getRecord(ctx, "2026-12-15");
  await repo.listRecords(ctx, "2026-12-01", "2026-12-15");
  await repo.getHistory(ctx, "2026-12-01", "2026-12-15");
  await repo.getShift(ctx);
  seen.filter(([n]) => n === "Attendance").forEach(([, f]) => { assert.strictEqual(f.organisation_id, "O"); assert.strictEqual(f.employee, "U"); assert.strictEqual(f.role, "manager"); });
  seen.filter(([n]) => n === "Manager").forEach(([, f]) => { assert.strictEqual(f._id, "U"); assert.strictEqual(f.organisation_id, "O"); });
  const prof = createProfileRepo({ models: { User: fake("User"), Manager: fake("Manager"), Admin: fake("Admin"), SuperAdmin: fake("SuperAdmin") } });
  seen.length = 0;
  await prof.listTeam(makeCtx({ userId: "U", orgId: "O", role: "admin" }));
  seen.filter(([n]) => n !== "SuperAdmin").forEach(([n, f]) => assert.strictEqual(f.organisation_id, "O", n));
});
