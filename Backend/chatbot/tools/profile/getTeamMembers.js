const { z, PERSONAL_ROLES, repoFrom } = require("./common");
const { L } = require("../i18n");

const PREVIEW_NAMES = 5;

module.exports = {
  name: "get_team_members",
  description: "Lists the user's reporting manager and teammates (names, designation, department only). For managers and admins it lists the people who report to them.",
  roles: PERSONAL_ROLES,
  params: z.object({}).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  validate: async () => ({ ok: true }),
  execute: async (ctx, p, deps) => {
    const team = await repoFrom(deps).listTeam(ctx);
    if (!team) {
      return {
        ok: false,
        code: "NOT_FOUND",
        message: { hinglish: "Aapki team ki jaankari nahi mili. Please HR se sampark kijiye.", english: "I couldn't find your team information. Please contact HR.", hindi: "आपकी टीम की जानकारी नहीं मिली। कृपया HR से संपर्क करें।" },
      };
    }
    return { ok: true, data: team };
  },
  format: (result, lang, ctx) => {
    const { manager, members, kind, truncated } = result.data;
    const managerText = manager ? `${manager.name}${manager.designation ? ` (${manager.designation})` : ""}` : "";
    const managerLine = managerText
      ? L(lang, `Aapke reporting manager: ${managerText}.`, `Your reporting manager is ${managerText}.`, `आपके रिपोर्टिंग मैनेजर: ${managerText}।`)
      : L(lang, "Aapke liye abhi koi reporting manager set nahi hai.", "No reporting manager is set for you right now.", "आपके लिए अभी कोई रिपोर्टिंग मैनेजर सेट नहीं है।");

    if (!members.length) {
      const none = kind === "reports"
        ? L(lang, "Abhi aapko koi report nahi karta.", "Nobody reports to you right now.", "अभी आपको कोई रिपोर्ट नहीं करता।")
        : L(lang, "Aapke manager ke under aapke alawa koi aur active member nahi mila.", "I couldn't find any other active member under your manager.", "आपके मैनेजर के अंतर्गत आपके अलावा कोई और सक्रिय सदस्य नहीं मिला।");
      return { text: kind === "reports" ? `${none} ${managerLine}` : `${managerLine} ${none}` };
    }

    const preview = members.slice(0, PREVIEW_NAMES).map((x) => x.name).join(", ");
    const more = members.length > PREVIEW_NAMES ? ` +${members.length - PREVIEW_NAMES}` : "";
    const countText = `${members.length}${truncated ? "+" : ""}`;
    const text = kind === "reports"
      ? L(lang, `Aapko ${countText} log report karte hain: ${preview}${more}. ${managerLine}`, `${countText} people report to you: ${preview}${more}. ${managerLine}`, `आपको ${countText} लोग रिपोर्ट करते हैं: ${preview}${more}। ${managerLine}`)
      : L(lang, `${managerLine} Aapki team me ${countText} aur log hain: ${preview}${more}.`, `${managerLine} ${countText} other people are in your team: ${preview}${more}.`, `${managerLine} आपकी टीम में ${countText} और लोग हैं: ${preview}${more}।`);
    const items = members.map((x) => ({ title: x.name, subtitle: [x.designation, x.department].filter(Boolean).join(" · "), badge: x.isTeamLead ? L(lang, "Team Lead", "Team Lead", "टीम लीड") : undefined }));
    const title = kind === "reports" ? L(lang, "Mujhe report karne wale", "People reporting to me", "मुझे रिपोर्ट करने वाले") : L(lang, "Meri team", "My team", "मेरी टीम");
    return { text, card: { type: "list", data: { title, items } } };
  },
};
