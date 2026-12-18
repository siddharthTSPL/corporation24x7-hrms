const mongoose = require("mongoose");

const defaultModels = () => ({
  Candidate: require("../../../Models/candidate.model"),
  Requisition: require("../../../Models/Hiringrequisition.model"),
  Admin: require("../../../Models/Admin.model"),
});

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const IST = "+05:30";
const startOfKey = (key) => new Date(`${key}T00:00:00${IST}`);
const endOfKey = (key) => new Date(new Date(`${key}T00:00:00${IST}`).getTime() + 24 * 3600 * 1000);

const createRecruitmentRepo = ({ models } = {}) => {
  let m = models || null;
  const M = () => (m = m || defaultModels());
  const org = (ctx) => new mongoose.Types.ObjectId(ctx.orgId);

  const jobTitles = async (ctx, ids) => {
    const unique = [...new Set(ids.filter(Boolean).map(String))];
    if (!unique.length) return new Map();
    const rows = await M().Requisition.find({ _id: { $in: unique }, organisation_id: org(ctx) }).select("job_title").lean();
    return new Map(rows.map((r) => [String(r._id), r.job_title || ""]));
  };

  const interviewerNames = async (ctx, ids) => {
    const unique = [...new Set(ids.filter(Boolean).map(String))];
    if (!unique.length) return new Map();
    const rows = await M().Admin.find({ _id: { $in: unique }, organisation_id: org(ctx) }).select("f_name l_name").lean();
    return new Map(rows.map((r) => [String(r._id), `${r.f_name || ""} ${r.l_name || ""}`.trim()]));
  };

  return {
    upcomingRounds: async (ctx, fromKey, toKey, limit) => {
      const rows = await M().Candidate.aggregate([
        { $match: { organisation_id: org(ctx), current_stage: { $nin: ["REJECTED", "OFFER_REJECTED", "JOINED"] } } },
        { $unwind: "$interview_rounds" },
        { $match: { "interview_rounds.scheduled_at": { $gte: startOfKey(fromKey), $lt: endOfKey(toKey) }, "interview_rounds.outcome": "Pending" } },
        { $sort: { "interview_rounds.scheduled_at": 1 } },
        { $limit: limit },
        { $project: { _id: 0, candidate: "$full_name", requisitionId: "$requisition_id", round: "$interview_rounds.round_type", number: "$interview_rounds.round_number", at: "$interview_rounds.scheduled_at", mode: "$interview_rounds.mode", minutes: "$interview_rounds.duration_minutes", conductedBy: "$interview_rounds.conducted_by" } },
      ]);
      const [titles, names] = await Promise.all([jobTitles(ctx, rows.map((r) => r.requisitionId)), interviewerNames(ctx, rows.map((r) => r.conductedBy))]);
      return rows.map((r) => ({ candidate: r.candidate, job: titles.get(String(r.requisitionId)) || "", round: r.round || "", number: r.number || null, at: r.at ? new Date(r.at).toISOString() : null, mode: r.mode || "", minutes: r.minutes || null, interviewer: names.get(String(r.conductedBy)) || "" }));
    },

    findCandidates: async (ctx, { name, stage }, limit) => {
      const filter = { organisation_id: org(ctx) };
      if (name) filter.full_name = { $regex: escapeRe(name), $options: "i" };
      if (stage) filter.current_stage = stage;
      const rows = await M().Candidate.find(filter).select("full_name requisition_id current_stage interview_rounds createdAt").sort({ createdAt: -1 }).limit(limit).lean();
      const titles = await jobTitles(ctx, rows.map((r) => r.requisition_id));
      return rows.map((r) => ({
        name: r.full_name,
        job: titles.get(String(r.requisition_id)) || "",
        stage: r.current_stage,
        rounds: (r.interview_rounds || []).map((x) => ({ number: x.round_number, type: x.round_type, at: x.scheduled_at ? new Date(x.scheduled_at).toISOString() : null, outcome: x.outcome || "Pending" })),
      }));
    },

    countByStage: async (ctx) => {
      const rows = await M().Candidate.aggregate([{ $match: { organisation_id: org(ctx) } }, { $group: { _id: "$current_stage", count: { $sum: 1 } } }]);
      return rows.map((r) => ({ stage: r._id, count: r.count }));
    },
  };
};

let defaultRepo = null;
const getDefaultRepo = () => {
  if (!defaultRepo) defaultRepo = createRecruitmentRepo();
  return defaultRepo;
};

module.exports = { createRecruitmentRepo, getDefaultRepo, escapeRe };
