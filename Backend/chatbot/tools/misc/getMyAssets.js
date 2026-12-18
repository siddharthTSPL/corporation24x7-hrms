const { z, PERSONAL_ROLES, repoFrom } = require("./common");
const { formatKey } = require("../../core/dateParser");
const { L } = require("../i18n");

const TYPE_LABEL = { laptop: "Laptop", desktop: "Desktop", monitor: "Monitor", keyboard: "Keyboard", mouse: "Mouse", headset: "Headset", mobile: "Mobile", tablet: "Tablet", other: "Other" };

module.exports = {
  name: "get_my_assets",
  description: "Lists the company assets (laptop, monitor, mobile etc.) currently assigned to the user and not yet returned.",
  roles: PERSONAL_ROLES,
  params: z.object({}).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  validate: async () => ({ ok: true }),
  execute: async (ctx, p, deps) => ({ ok: true, data: { assets: await repoFrom(deps).listAssets(ctx) } }),
  format: (result, lang) => {
    const { assets } = result.data;
    if (!assets.length) return { text: L(lang, "Abhi aapke naam koi company asset assign nahi hai.", "No company assets are assigned to you right now.", "अभी आपके नाम कोई कंपनी एसेट असाइन नहीं है।") };
    const names = assets.slice(0, 4).map((a) => a.name).join(", ");
    const more = assets.length > 4 ? ` +${assets.length - 4}` : "";
    const text = L(lang, `Aapke paas ${assets.length} asset${assets.length === 1 ? "" : "s"} assigned hain: ${names}${more}.`, `You have ${assets.length} asset${assets.length === 1 ? "" : "s"} assigned: ${names}${more}.`, `आपके पास ${assets.length} एसेट असाइन हैं: ${names}${more}।`);
    const items = assets.map((a) => ({
      title: a.name,
      subtitle: [TYPE_LABEL[a.type] || a.type, [a.brand, a.model].filter(Boolean).join(" "), a.code, a.serial ? `S/N ${a.serial}` : ""].filter(Boolean).join(" · "),
      meta: [a.quantity > 1 ? `Qty ${a.quantity}` : "", a.assignedKey ? formatKey(a.assignedKey, { withDay: false }) : ""].filter(Boolean).join(" · "),
    }));
    return { text, card: { type: "list", data: { title: L(lang, "My assets", "My assets", "मेरे एसेट"), items } } };
  },
};
