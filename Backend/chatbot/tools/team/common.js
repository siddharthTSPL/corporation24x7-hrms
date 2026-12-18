const { z, nowFrom, dateKey, repoFrom: leaveRepoFrom } = require("../leave/common");
const { getDefaultRepo } = require("./teamRepo");
const { L } = require("../i18n");

const TEAM_ROLES = ["manager", "admin"];
const repoFrom = (deps) => (deps && deps.teamRepo) || getDefaultRepo();

const emptyTeamText = (ctx, lang) =>
  ctx.role === "admin"
    ? L(lang, "Aapke scope me abhi koi active team member nahi mila.", "I couldn't find any active people in your scope right now.", "आपके दायरे में अभी कोई सक्रिय सदस्य नहीं मिला।")
    : L(lang, "Aapki team me abhi koi active member nahi mila.", "I couldn't find any active members in your team right now.", "आपकी टीम में अभी कोई सक्रिय सदस्य नहीं मिला।");

const scopeNote = (ctx, truncated, lang) => {
  const base = ctx.role === "admin" ? L(lang, "Aapke reporting scope ke log.", "People in your reporting scope.", "आपके रिपोर्टिंग दायरे के लोग।") : L(lang, "Aapko report karne wale log.", "People who report to you.", "आपको रिपोर्ट करने वाले लोग।");
  return truncated ? `${base} ${L(lang, "Sirf pehle 300 log gine gaye.", "Only the first 300 people were counted.", "सिर्फ़ पहले 300 लोग गिने गए।")}` : base;
};

const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
const nameMatches = (person, query) => norm(person.name).includes(norm(query));
const cleanName = (v) => String(v || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);

module.exports = { z, nowFrom, dateKey, leaveRepoFrom, TEAM_ROLES, repoFrom, emptyTeamText, scopeNote, nameMatches, cleanName, L };
