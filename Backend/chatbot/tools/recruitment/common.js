const { z, nowFrom, dateKey } = require("../leave/common");
const { accessFrom } = require("../access");
const { L } = require("../i18n");

const RECRUIT_ROLES = ["admin", "superadmin"];
const PERMISSION = "recruitment.can_view_candidates";

const repoFrom = (deps) => (deps && deps.recruitmentRepo) || require("./recruitmentRepo").getDefaultRepo();

const STAGES = ["APPLIED", "SCREENING", "SHORTLISTED", "INTERVIEW", "HR_ROUND", "SELECTED", "REJECTED", "OFFER_RELEASED", "OFFER_ACCEPTED", "OFFER_REJECTED", "OFFER_EXPIRED", "JOINED"];

const STAGE_LABEL = {
  APPLIED: ["Applied", "Applied", "आवेदन किया"],
  SCREENING: ["Screening", "Screening", "स्क्रीनिंग"],
  SHORTLISTED: ["Shortlisted", "Shortlisted", "शॉर्टलिस्ट"],
  INTERVIEW: ["Interview", "Interview", "इंटरव्यू"],
  HR_ROUND: ["HR Round", "HR Round", "HR राउंड"],
  SELECTED: ["Selected", "Selected", "चयनित"],
  REJECTED: ["Rejected", "Rejected", "अस्वीकृत"],
  OFFER_RELEASED: ["Offer released", "Offer released", "ऑफ़र जारी"],
  OFFER_ACCEPTED: ["Offer accepted", "Offer accepted", "ऑफ़र स्वीकार"],
  OFFER_REJECTED: ["Offer rejected", "Offer rejected", "ऑफ़र अस्वीकार"],
  OFFER_EXPIRED: ["Offer expired", "Offer expired", "ऑफ़र एक्सपायर"],
  JOINED: ["Joined", "Joined", "जॉइन किया"],
};

const stageLabel = (stage, lang) => {
  const row = STAGE_LABEL[stage];
  return row ? L(lang, row[0], row[1], row[2]) : String(stage || "-");
};

const STAGE_WORDS = [
  [/\boffer\s+released\b/i, "OFFER_RELEASED"], [/\boffer\s+accepted\b/i, "OFFER_ACCEPTED"], [/\boffer\s+rejected\b/i, "OFFER_REJECTED"],
  [/\bhr\s+round\b/i, "HR_ROUND"], [/\bshortlist\w*/i, "SHORTLISTED"], [/\bscreening\b/i, "SCREENING"], [/\bapplied\b/i, "APPLIED"],
  [/\bselected\b/i, "SELECTED"], [/\brejected\b/i, "REJECTED"], [/\bjoined\b/i, "JOINED"], [/\binterview\s+stage\b/i, "INTERVIEW"],
];
const stageFromText = (text) => {
  const hit = STAGE_WORDS.find(([re]) => re.test(String(text || "")));
  return hit ? hit[1] : null;
};

const cleanName = (v) => String(v || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);

const gate = async (ctx, deps) => {
  const access = accessFrom(deps);
  const deny = {
    ok: false,
    code: "ROLE_NOT_ALLOWED",
    message: {
      hinglish: "Recruitment aapke plan ya permission me enable nahi hai. Admin se baat kijiye.",
      english: "Recruitment isn't enabled for your plan or permissions. Please talk to your admin.",
      hindi: "रिक्रूटमेंट आपके प्लान या परमिशन में चालू नहीं है। एडमिन से बात कीजिए।",
    },
  };
  if (!(await access.plan(ctx))) return deny;
  if (ctx.role !== "superadmin" && !(await access.permission(ctx, PERMISSION))) return deny;
  return { ok: true };
};

const istText = (iso, lang) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  const date = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" }).format(d);
  const time = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }).format(d).toUpperCase();
  return `${date}, ${time}`;
};

module.exports = { z, nowFrom, dateKey, L, RECRUIT_ROLES, PERMISSION, STAGES, repoFrom, stageLabel, stageFromText, cleanName, gate, istText };
