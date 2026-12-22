const { z, reject, dateLabel } = require("../leave/writeCommon");
const { pickDates } = require("../leave/writeExtract");
const { statusLabel, daysText } = require("../leave/text");
const { getDefaultWriter, cancellableFor } = require("./wfhWriter");
const { L } = require("../i18n");

const writerFrom = (deps) => (deps && deps.wfhWriter) || getDefaultWriter();
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const span = (x) => (x.startKey === x.endKey ? dateLabel(x.startKey) : `${dateLabel(x.startKey)} - ${dateLabel(x.endKey)}`);

module.exports = {
  name: "cancel_wfh",
  description: "Cancels one of the user's own pending Work From Home requests on a given date, after the user confirms.",
  roles: ["employee", "manager", "admin"],
  params: z.object({ startDate: dateKey.optional(), dateInvalid: z.boolean().optional() }).strict(),
  required: ["startDate"],
  askFor: {
    startDate: { hinglish: "Kaun sa WFH cancel karna hai? Uski date batayiye (jaise 'kal' ya '20 Dec').", english: "Which WFH do you want to cancel? Tell me its date (e.g. 'tomorrow' or '20 Dec').", hindi: "कौन सा WFH कैंसल करना है? उसकी तारीख बताइए (जैसे 'कल' या '20 Dec')।" },
  },
  risk: "write",
  confirm: true,
  extract: (text, ctx) => pickDates(text, ctx, { single: true }),
  validate: async (ctx, p, deps) => {
    if (p.dateInvalid) return reject("VALIDATION_FAILED", "Ye date sahi nahi lag rahi. Dobara likhiye, jaise '20 Dec'.", "That date doesn't look valid. Please try again, e.g. '20 Dec'.", "यह तारीख सही नहीं लग रही। दोबारा लिखिए, जैसे '20 Dec'।");

    const matching = await writerFrom(deps).findOwnWfh(ctx, p.startDate, p.startDate);
    if (!matching.length) return reject("NOT_FOUND", `${dateLabel(p.startDate)} ke liye aapka koi WFH nahi mila.`, `I couldn't find any WFH of yours for ${dateLabel(p.startDate)}.`, `${dateLabel(p.startDate)} के लिए आपका कोई WFH नहीं मिला।`);

    const cancellable = matching.filter((x) => cancellableFor(ctx.role).includes(x.status));
    if (!cancellable.length) {
      const x = matching[0];
      return reject("VALIDATION_FAILED", `Aapke WFH (${span(x)}) ka status "${statusLabel(x.status, "hinglish")}" hai, ise chatbot se cancel nahi kar sakte. Apne manager ya HR se baat kijiye.`, `Your WFH (${span(x)}) is "${statusLabel(x.status, "english")}" and can't be cancelled through the chatbot. Please talk to your manager or HR.`, `आपके WFH (${span(x)}) का स्टेटस "${statusLabel(x.status, "hindi")}" है, इसे चैटबॉट से कैंसल नहीं कर सकते। अपने मैनेजर या HR से बात कीजिए।`);
    }
    if (cancellable.length > 1) return reject("VALIDATION_FAILED", "Is date par ek se zyada pending WFH hain. Please app se cancel kijiye.", "There are several pending WFH requests on this date. Please cancel from the app.", "इस तारीख पर एक से ज़्यादा लंबित WFH हैं। कृपया ऐप से कैंसल कीजिए।");

    const target = cancellable[0];
    return { ok: true, data: { wfhId: target.id, key: target.id, wfh: target } };
  },
  confirmDetails: (ctx, p, lang, data) => ({
    title: L(lang, "WFH cancel karna hai?", "Cancel this WFH?", "यह WFH कैंसल करना है?"),
    details: [
      { label: L(lang, "Dates", "Dates", "तारीखें"), value: span(data.wfh) },
      { label: L(lang, "Days", "Days", "दिन"), value: daysText(data.wfh.days, lang) },
      { label: L(lang, "Reason", "Reason", "कारण"), value: data.wfh.reason || "-" },
      { label: L(lang, "Status", "Status", "स्थिति"), value: statusLabel(data.wfh.status, lang) },
    ],
  }),
  execute: async (ctx, p, deps) => {
    const done = await writerFrom(deps).deleteOwnPending(ctx, deps.validated.wfhId);
    if (!done) return { ok: false, code: "NOT_FOUND", message: { hinglish: "Ye WFH ab cancel nahi ho sakta, shayad uska status badal gaya hai.", english: "This WFH can't be cancelled any more; its status may have changed.", hindi: "यह WFH अब कैंसल नहीं हो सकता, शायद इसका स्टेटस बदल गया है।" } };
    return { ok: true, data: { wfh: deps.validated.wfh } };
  },
  format: (result, lang) => {
    const x = result.data.wfh;
    return {
      text: L(lang, `Aapka WFH (${span(x)}) cancel kar diya gaya.`, `Your WFH (${span(x)}) has been cancelled.`, `आपका WFH (${span(x)}) कैंसल कर दिया गया।`),
      card: { type: "keyvalue", data: { title: L(lang, "WFH cancelled", "WFH cancelled", "WFH कैंसल"), items: [{ label: L(lang, "Dates", "Dates", "तारीखें"), value: span(x) }] } },
    };
  },
};
