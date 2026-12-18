const test = require("node:test");
const assert = require("node:assert");

process.env.CHATBOT_ENABLED = "true";

const runner = require("../tools/runner");
const { getRegistry } = require("../tools");
const { escapeRe } = require("../tools/recruitment/recruitmentRepo");

const NOW = new Date("2026-12-15T05:30:00Z");
const makeCtx = (over = {}) => ({ userId: "a1", orgId: "507f1f77bcf86cd799439012", empId: "a1", role: "admin", accountType: "Admin", sessionId: "s1", lang: "english", now: () => NOW, ...over });

const setup = (o = {}) => {
  const calls = [];
  const deps = {
    recruitmentRepo: {
      upcomingRounds: async (ctx, from, to, limit) => { calls.push(["upcoming", from, to, limit]); return o.rounds || [{ candidate: "Rohit Mehra", job: "Backend Developer", round: "Technical", number: 1, at: "2026-12-16T05:00:00.000Z", mode: "Online", minutes: 45, interviewer: "Kiran Rao" }]; },
      findCandidates: async (ctx, f, limit) => { calls.push(["find", f, limit]); return o.people === undefined ? [{ name: "Rohit Mehra", job: "Backend Developer", stage: "INTERVIEW", rounds: [{ number: 1, type: "Technical", at: "2026-12-16T05:00:00.000Z", outcome: "Pending" }] }] : o.people; },
      countByStage: async () => { calls.push(["count"]); return [{ stage: "APPLIED", count: 5 }, { stage: "SELECTED", count: 2 }]; },
    },
    access: { plan: async () => (o.plan === undefined ? true : o.plan), permission: async (ctx, path) => { calls.push(["perm", path]); return o.perm === undefined ? true : o.perm; } },
  };
  return { calls, run: (tool, utterance, ctx, routeParams) => runner.run({ toolName: tool, ctx: makeCtx(ctx), utterance, routeParams, lang: "english", deps }) };
};

test("registry: both recruitment tools are read-only and admin/superadmin only", () => {
  ["get_interview_schedule", "get_candidate_status"].forEach((n) => {
    const t = getRegistry().get(n);
    assert.ok(getRegistry().isReadOnly(n));
    assert.deepStrictEqual(t.roles, ["admin", "superadmin"]);
  });
});

test("employees and managers are denied", async () => {
  for (const role of ["employee", "manager"]) {
    for (const tool of ["get_interview_schedule", "get_candidate_status"]) {
      const r = await setup().run(tool, "interviews", { role });
      assert.strictEqual(r.status, "denied");
      assert.strictEqual(r.errorCode, "ROLE_NOT_ALLOWED");
    }
  }
});

test("admin needs plan and recruitment.can_view_candidates; superadmin bypasses permission only", async () => {
  const noPerm = setup({ perm: false });
  const a = await noPerm.run("get_interview_schedule", "interviews", {});
  assert.strictEqual(a.status, "rejected");
  assert.strictEqual(a.errorCode, "ROLE_NOT_ALLOWED");
  assert.ok(!noPerm.calls.some((c) => c[0] === "upcoming"), "no data read without permission");
  assert.ok(noPerm.calls.some((c) => c[0] === "perm" && c[1] === "recruitment.can_view_candidates"));

  const noPlan = await setup({ plan: false }).run("get_candidate_status", "", { role: "superadmin", accountType: "SuperAdmin" });
  assert.strictEqual(noPlan.status, "rejected");

  const sa = setup({ perm: false });
  const ok = await sa.run("get_candidate_status", "", { role: "superadmin", accountType: "SuperAdmin" });
  assert.strictEqual(ok.status, "ok");
  assert.ok(!sa.calls.some((c) => c[0] === "perm"));
});

test("interview schedule: default next 7 days, table without contact details", async () => {
  const s = setup();
  const r = await s.run("get_interview_schedule", "is hafte kaun se interviews hain", {});
  assert.strictEqual(r.status, "ok");
  const [, from, to] = s.calls.find((c) => c[0] === "upcoming");
  assert.strictEqual(from, "2026-12-14");
  assert.strictEqual(to, "2026-12-20");
  assert.strictEqual(r.card.type, "table");
  const flat = JSON.stringify(r.card) + r.reply;
  assert.ok(flat.includes("Rohit Mehra"));
  assert.ok(!/@|https?:|phone|resume/i.test(flat));
  assert.ok(flat.includes("10:30 AM"), "time shown in IST");
});

test("interview schedule: empty and too-long ranges", async () => {
  const empty = await setup({ rounds: [] }).run("get_interview_schedule", "interviews", {});
  assert.ok(/no interviews/i.test(empty.reply));
  const long = await setup().run("get_interview_schedule", "interviews from 1 dec to 1 march", {});
  assert.strictEqual(long.status, "rejected");
});

test("candidate status: by name, by stage, counts, not found", async () => {
  const byName = setup();
  const a = await byName.run("get_candidate_status", "", {}, { candidate: "Rohit" });
  assert.strictEqual(a.status, "ok");
  assert.ok(a.reply.includes("Rohit Mehra") && a.reply.includes("Interview"));
  assert.deepStrictEqual(byName.calls.find((c) => c[0] === "find")[1], { name: "Rohit", stage: undefined });

  const byStage = setup();
  const b = await byStage.run("get_candidate_status", "how many are in the shortlisted stage", {});
  assert.strictEqual(byStage.calls.find((c) => c[0] === "find")[1].stage, "SHORTLISTED");
  assert.strictEqual(b.status, "ok");

  const counts = await setup().run("get_candidate_status", "hiring pipeline", {});
  assert.ok(counts.reply.includes("7"));
  assert.strictEqual(counts.card.data.rows.length, 2);

  const none = await setup({ people: [] }).run("get_candidate_status", "", {}, { candidate: "Nobody" });
  assert.strictEqual(none.status, "rejected");
  assert.strictEqual(none.errorCode, "NOT_FOUND");
});

test("identity cannot be injected and names are regex-escaped", async () => {
  const s = setup();
  await s.run("get_candidate_status", "", {}, { candidate: "Ro.*", orgId: "OTHER", userId: "X", role: "superadmin" });
  assert.deepStrictEqual(s.calls.find((c) => c[0] === "find")[1].name, "Ro.*");
  assert.strictEqual(escapeRe("Ro.*(a)"), "Ro\\.\\*\\(a\\)");
});
