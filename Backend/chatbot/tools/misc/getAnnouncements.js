const { z, PERSONAL_ROLES, nowFrom, repoFrom, accessFrom } = require("./common");
const { formatKey } = require("../../core/dateParser");
const { L } = require("../i18n");

const LIMIT = 5;
const PREVIEW = 140;

const preview = (text) => {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  return s.length > PREVIEW ? `${s.slice(0, PREVIEW - 1)}…` : s;
};

module.exports = {
  name: "get_announcements",
  description: "Lists the latest active company announcements meant for the user's role (title, date, short preview).",
  roles: PERSONAL_ROLES,
  params: z.object({}).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  validate: async (ctx, p, deps) => {
    const allowed = await accessFrom(deps).permission(ctx, "announcements.can_view_announcements", { legacyDefault: false });
    if (allowed) return { ok: true };
    return {
      ok: false,
      code: "ROLE_NOT_ALLOWED",
      message: { hinglish: "Announcements dekhne ki permission aapke account me nahi hai. Zarurat ho to apne admin se baat kijiye.", english: "Your account doesn't have permission to view announcements. Please talk to your admin if you need it.", hindi: "आपके अकाउंट में अनाउंसमेंट देखने की परमिशन नहीं है। ज़रूरत हो तो अपने एडमिन से बात कीजिए।" },
    };
  },
  execute: async (ctx, p, deps) => ({ ok: true, data: { items: await repoFrom(deps).listAnnouncements(ctx, { now: nowFrom(ctx), limit: LIMIT }) } }),
  format: (result, lang) => {
    const { items } = result.data;
    if (!items.length) return { text: L(lang, "Abhi koi active announcement nahi hai.", "There are no active announcements right now.", "अभी कोई एक्टिव अनाउंसमेंट नहीं है।") };
    const text = L(
      lang,
      `${items.length} latest announcement${items.length === 1 ? "" : "s"} hain. Sabse naya: ${items[0].title}. Poori list neeche hai.`,
      `Here ${items.length === 1 ? "is the latest announcement" : `are the ${items.length} latest announcements`}. Newest: ${items[0].title}. The full list is below.`,
      `${items.length} नवीनतम अनाउंसमेंट हैं। सबसे नया: ${items[0].title}। पूरी सूची नीचे है।`,
    );
    const badge = (p) => (p === "high" ? L(lang, "Important", "Important", "ज़रूरी") : p === "medium" ? L(lang, "Medium", "Medium", "मध्यम") : undefined);
    const cardItems = items.map((x) => ({ title: x.title, subtitle: preview(x.message), meta: x.dateKey ? formatKey(x.dateKey, { withDay: false }) : "", badge: badge(x.priority) }));
    return { text, card: { type: "list", data: { title: L(lang, "Announcements", "Announcements", "अनाउंसमेंट"), items: cardItems } } };
  },
};
