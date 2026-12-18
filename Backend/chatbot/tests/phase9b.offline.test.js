const test = require("node:test");
const assert = require("node:assert");

process.env.CHATBOT_ENABLED = "true";
process.env.SUPPORT_EMAIL = "support@example.com";

const runner = require("../tools/runner");
const { getRegistry } = require("../tools");

const NOW = new Date("2026-12-15T05:30:00Z");
const makeCtx = (over = {}) => ({ userId: "m1", orgId: "o1", empId: "m1", role: "manager", accountType: "Manager", sessionId: "s1", lang: "hinglish", now: () => NOW, ...over });
const ADMIN = { role: "admin", userId: "a1", accountType: "Admin" };

const PEOPLE = [
  { id: "u1", roleKey: "employee", name: "Rahul Sharma", department: "Engineering", designation: "Dev" },
  { id: "u2", roleKey: "employee", name: "Priya Singh", department: "Engineering", designation: "QA" },
  { id: "u3", roleKey: "employee", name: "Amit Verma", department: "Sales", designation: "Exec" },
  { id: "m2", roleKey: "manager", name: "Neha Gupta", department: "Sales", designation: "Lead" },
];
const ADMIN_PEOPLE = [...PEOPLE, { id: "a2", roleKey: "admin", name: "Kiran Rao", department: "HR", designation: "HR" }];

const setup = (o = {}) => {
  const calls = [];
  const deps = {
    teamRepo: {
      getPeople: async (ctx) => { calls.push(["getPeople", ctx.role]); return { people: o.empty ? [] : ctx.role === "admin" ? ADMIN_PEOPLE : PEOPLE, truncated: !!o.truncated }; },
      dayRecords: async (ctx, people, key) => {
        calls.push(["dayRecords", key]);
        return {
          rows: new Map(Object.entries(o.rows || { u1: { checkIn: "2026-12-15T04:10:00Z", isLate: true, lateMinutes: 25 }, u2: { checkIn: "2026-12-15T03:40:00Z", isLate: false } })),
          leaves: new Map(Object.entries(o.leaves || { u3: { leaveType: "sl", isHalfDay: false } })),
        };
      },
      listLeaves: async (ctx, people, from, to) => { calls.push(["listLeaves", from, to]); return o.leaveRows || [{ personId: "u3", leaveType: "sl", startKey: "2026-12-16", endKey: "2026-12-17", days: 2, status: "approved_manager" }, { personId: "u1", leaveType: "el", startKey: "2026-12-20", endKey: "2026-12-20", days: 1, status: "pending_manager" }, { personId: "zz", leaveType: "el", startKey: "2026-12-20", endKey: "2026-12-20", days: 1, status: "approved_manager" }]; },
      listBalances: async (ctx, people) => { calls.push(["listBalances", people.length]); return [{ employee: "u1", EL: { yearlyEntitled: 12, accrued: 10, availed: 4 }, SL: { yearlyEntitled: 6, entitled: 6, availed: 1 }, ML: 0, PL: 0, lwp: 1 }, { employee: "u2", EL: { yearlyEntitled: 12, accrued: 10, availed: 0 }, SL: { yearlyEntitled: 6, entitled: 6, availed: 0 } }]; },
      lateRows: async (ctx, people, from, to) => { calls.push(["lateRows", from, to]); return o.lateRows || [{ employee: "u1", lateMinutes: 20 }, { employee: "u1", lateMinutes: 30 }, { employee: "u2", lateMinutes: 10 }, { employee: "zz", lateMinutes: 99 }]; },
      absentSummaries: async (ctx, people, month, year) => { calls.push(["absentSummaries", month, year]); return [{ employee: "u2", absentDays: 3 }, { employee: "u3", absentDays: 1 }, { employee: "u1", absentDays: 0 }, { employee: "zz", absentDays: 9 }]; },
    },
    leaveRepo: { getDayTypes: async (ctx, a) => ({ [a]: o.dayType || { type: "working", name: null } }) },
    access: { permission: async (ctx, path) => (o.perm && path in o.perm ? o.perm[path] : false), plan: async () => true },
  };
  const start = (toolName, utterance, ctx, lang, routeParams) => runner.run({ toolName, ctx: makeCtx(ctx), utterance, lang, routeParams, deps });
  const answer = (r, utterance, lang) => runner.resume({ collecting: r.collecting, ctx: makeCtx(), utterance, lang, deps });
  return { calls, deps, start, answer };
};

const ALL_PERMS = { "reports.can_view_reports": true, "reports.can_view_hr_reports": true, "reports.can_view_attendance_reports": true };
const TOOLS = ["get_team_attendance_today", "get_team_leave_calendar", "get_team_balance", "get_report_summary"];

test("registry: four read-only team tools for manager and admin", () => {
  const reg = getRegistry();
  TOOLS.forEach((n) => {
    assert.ok(reg.isReadOnly(n), n);
    assert.deepStrictEqual(reg.get(n).roles, ["manager", "admin"]);
  });
});

test("employees cannot use any team tool", async () => {
  for (const name of TOOLS) {
    const r = await setup().start(name, "team", { role: "employee", userId: "u1", accountType: "User" });
    assert.strictEqual(r.status, "denied", name);
    assert.strictEqual(r.errorCode, "ROLE_NOT_ALLOWED");
  }
});

test("team attendance today: counts, attention rows ordered, scope by role", async () => {
  const s = setup();
  const r = await s.start("get_team_attendance_today", "meri team ki aaj ki attendance dikhao");
  assert.strictEqual(r.status, "ok");
  assert.match(r.reply, /4 logon me se 2 ne check-in kiya \(1 late\), 1 leave par hain aur 1 ka abhi check-in nahi hua/);
  assert.deepStrictEqual(r.card.data.rows.map((x) => x[0]), ["Neha Gupta", "Amit Verma", "Rahul Sharma"]);
  assert.strictEqual(r.card.data.rows[0][1], "Check-in nahi");
  assert.match(r.card.data.rows[2][2], /\+25 min/);
  assert.deepStrictEqual(s.calls[0], ["getPeople", "manager"]);
  const a = setup();
  const ar = await a.start("get_team_attendance_today", "team attendance", ADMIN);
  assert.match(ar.reply, /5 logon me se/);
  assert.deepStrictEqual(a.calls[0], ["getPeople", "admin"]);
});

test("team attendance today: holiday or week off skips the not-checked-in list; half-day leave still counts as checked in", async () => {
  const hol = await setup({ dayType: { type: "holiday", name: "Christmas" } }).start("get_team_attendance_today", "team attendance");
  assert.match(hol.reply, /holiday: Christmas/);
  assert.ok(!hol.card.data.rows.some((x) => x[1] === "Check-in nahi"));
  const half = await setup({ leaves: { u3: { leaveType: "half_day_sl", isHalfDay: true } }, rows: { u1: { checkIn: "2026-12-15T04:00:00Z" }, u2: { checkIn: "2026-12-15T04:00:00Z" }, u3: { checkIn: "2026-12-15T04:00:00Z" } } }).start("get_team_attendance_today", "team attendance");
  assert.match(half.reply, /3 ne check-in kiya/);
});

test("team attendance today: empty team and english/hindi", async () => {
  const empty = await setup({ empty: true }).start("get_team_attendance_today", "team attendance");
  assert.match(empty.reply, /koi active member nahi/);
  const en = await setup().start("get_team_attendance_today", "team attendance", undefined, "english");
  assert.match(en.reply, /out of 4 people, 2 checked in/);
  const hi = await setup().start("get_team_attendance_today", "team attendance", undefined, "hindi");
  assert.match(hi.reply, /4 लोगों में से 2 ने चेक-इन किया/);
});

test("team leave calendar: default next 14 days, only people in scope, pending marked", async () => {
  const s = setup();
  const r = await s.start("get_team_leave_calendar", "team me kaun leave par hai");
  assert.strictEqual(r.status, "ok");
  assert.deepStrictEqual(s.calls.find((c) => c[0] === "listLeaves"), ["listLeaves", "2026-12-15", "2026-12-28"]);
  assert.deepStrictEqual(r.card.data.rows.map((x) => x[0]), ["Amit Verma", "Rahul Sharma"]);
  assert.strictEqual(r.card.data.rows[1][4], "Pending");
  assert.match(r.reply, /1 pending approval/);
  const none = await setup({ leaveRows: [] }).start("get_team_leave_calendar", "team leaves");
  assert.match(none.reply, /kisi ki leave nahi/);
});

test("team leave calendar: date phrase, bad ranges", async () => {
  const s = setup();
  await s.start("get_team_leave_calendar", "20 dec ko team me kaun leave par hai");
  assert.deepStrictEqual(s.calls.find((c) => c[0] === "listLeaves"), ["listLeaves", "2026-12-20", "2026-12-20"]);
  const bad = await setup().start("get_team_leave_calendar", "x", undefined, undefined, undefined);
  assert.strictEqual(bad.status, "ok");
  const long = await runner.run({ toolName: "get_team_leave_calendar", ctx: makeCtx(), utterance: "1 jan se 31 mar tak team leaves", deps: setup().deps });
  assert.strictEqual(long.status, "rejected");
  assert.match(long.reply, /62 din/);
});

test("team balance: team table, one person card, not found, several matches", async () => {
  const team = await setup().start("get_team_balance", "team ka leave balance dikhao");
  assert.strictEqual(team.status, "ok");
  assert.strictEqual(team.card.data.rows.length, 4);
  assert.deepStrictEqual(team.card.data.rows[0], ["Rahul Sharma", "6", "5", "-", "-", "1"]);
  assert.deepStrictEqual(team.card.data.rows[2], ["Amit Verma", "-", "-", "-", "-", "-"]);

  const one = await setup().start("get_team_balance", "Rahul ka leave balance", undefined, undefined, { employee: "rahul" });
  assert.strictEqual(one.card.type, "keyvalue");
  assert.match(one.reply, /Rahul Sharma: EL 6 din bacha hai \(4 liya\), SL 5 din bacha hai/);
  assert.ok(one.card.data.items.some((i) => i.label === "LWP" && i.value === "1"));

  const missing = await setup().start("get_team_balance", "balance", undefined, undefined, { employee: "zoya" });
  assert.strictEqual(missing.status, "rejected");
  assert.strictEqual(missing.errorCode, "NOT_FOUND");

  const many = await setup().start("get_team_balance", "balance", undefined, undefined, { employee: "ha" });
  assert.strictEqual(many.card.type, "table");
  assert.match(many.reply, /2 log is naam se mile/);

  const nobal = await setup().start("get_team_balance", "balance", undefined, undefined, { employee: "amit" });
  assert.match(nobal.reply, /record nahi mila/);
});

test("report summary: manager needs both reports permissions, admin does not", async () => {
  const none = await setup().start("get_report_summary", "headcount batao");
  assert.strictEqual(none.status, "rejected");
  assert.strictEqual(none.errorCode, "ROLE_NOT_ALLOWED");
  assert.match(none.reply, /Reports permission/);
  const partial = await setup({ perm: { "reports.can_view_reports": true } }).start("get_report_summary", "headcount batao");
  assert.strictEqual(partial.errorCode, "ROLE_NOT_ALLOWED");
  const ok = await setup({ perm: ALL_PERMS }).start("get_report_summary", "headcount batao");
  assert.strictEqual(ok.status, "ok");
  const admin = await setup().start("get_report_summary", "headcount batao", ADMIN);
  assert.strictEqual(admin.status, "ok");
});

test("report summary: headcount by department", async () => {
  const r = await setup({ perm: ALL_PERMS }).start("get_report_summary", "department wise headcount batao");
  assert.match(r.reply, /4 active log hain: 3 employees, 1 managers, 0 admins/);
  assert.deepStrictEqual(r.card.data.rows[0], ["Engineering", "2"]);
  assert.deepStrictEqual(r.card.data.rows[1], ["Sales", "2"]);
  const a = await setup().start("get_report_summary", "headcount", ADMIN);
  assert.match(a.reply, /5 active log hain: 3 employees, 1 managers, 1 admins/);
});

test("report summary: late-comers this month, top list ignores people outside scope", async () => {
  const s = setup({ perm: ALL_PERMS });
  const r = await s.start("get_report_summary", "is mahine kitne log late aaye");
  assert.deepStrictEqual(s.calls.find((c) => c[0] === "lateRows"), ["lateRows", "2026-12-01", "2026-12-15"]);
  assert.match(r.reply, /4 logon me se 2 log late aaye \(kul 3 late entries\)/);
  assert.deepStrictEqual(r.card.data.rows[0], ["Rahul Sharma", "2", "50 min"]);
  assert.strictEqual(r.card.data.rows.length, 2);
  const none = await setup({ perm: ALL_PERMS, lateRows: [] }).start("get_report_summary", "late kaun aaya");
  assert.match(none.reply, /koi late nahi aaya/);
});

test("report summary: absent today, a past holiday, and a whole month", async () => {
  const today = await setup({ perm: ALL_PERMS, leaves: {}, rows: { u1: { checkIn: "2026-12-15T04:10:00Z" } } }).start("get_report_summary", "aaj kitne log absent hain");
  assert.match(today.reply, /3 ka abhi tak check-in nahi hua/);
  assert.deepStrictEqual(today.card.data.rows.map((x) => x[0]), ["Priya Singh", "Amit Verma", "Neha Gupta"]);
  const withLeave = await setup({ perm: ALL_PERMS }).start("get_report_summary", "aaj absent kaun hai");
  assert.match(withLeave.reply, /4 logon me se 1 ka abhi tak check-in nahi hua/);
  const hol = await setup({ perm: ALL_PERMS, dayType: { type: "week_off", name: null } }).start("get_report_summary", "aaj absent kaun hai");
  assert.match(hol.reply, /week off/);
  const month = await setup({ perm: ALL_PERMS }).start("get_report_summary", "is mahine ke absentees batao");
  assert.match(month.reply, /2026-12 me 4 logon me se 2 log absent rahe \(kul 4 din\)/);
  assert.deepStrictEqual(month.card.data.rows[0], ["Priya Singh", "3"]);
});

test("report summary: asks which report when missing, takes the answer, rejects mixed months", async () => {
  const s = setup({ perm: ALL_PERMS });
  let r = await s.start("get_report_summary", "team ki report chahiye");
  assert.strictEqual(r.status, "ask");
  assert.match(r.reply, /Kaunsi report/);
  r = await s.answer(r, "headcount");
  assert.strictEqual(r.status, "ok");
  const mixed = await setup({ perm: ALL_PERMS }).start("get_report_summary", "absent report 20 nov se 5 dec tak");
  assert.strictEqual(mixed.status, "rejected");
  assert.match(mixed.reply, /ek poore mahine/);
  const future = await setup({ perm: ALL_PERMS }).start("get_report_summary", "kal late kaun aayega", undefined, undefined, { report: "late" });
  assert.ok(["ok", "rejected"].includes(future.status));
});

test("english replies for balance and reports", async () => {
  const en = await setup({ perm: ALL_PERMS }).start("get_report_summary", "headcount", undefined, "english");
  assert.match(en.reply, /There are 4 active people in your scope/);
  const bal = await setup().start("get_team_balance", "balance", undefined, "english", { employee: "priya" });
  assert.match(bal.reply, /Priya Singh: EL 10 days left/);
});
