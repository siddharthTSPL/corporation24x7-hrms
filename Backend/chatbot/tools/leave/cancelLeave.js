const { z, writerFrom, reject, dateLabel } = require("./writeCommon");
const { pickDates, pickType } = require("./writeExtract");
const { typeLabel, statusLabel, daysText } = require("./text");
const { cancellableFor } = require("./leaveWriter");
const { L } = require("../i18n");

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const range = (x) => (x.startKey === x.endKey ? dateLabel(x.startKey) : `${dateLabel(x.startKey)} - ${dateLabel(x.endKey)}`);

module.exports = {
  name: "cancel_leave",
  description: "Cancels one of the user's own pending leave requests (not yet processed by the manager) on a given date, after the user confirms.",
  roles: ["employee", "manager", "admin"],
  params: z
    .object({
      startDate: dateKey.optional(),
      leaveType: z.enum(["el", "sl", "ml", "pl", "half_day_el", "half_day_sl", "lwp", "comp_off"]).optional(),
      dateInvalid: z.boolean().optional(),
      unsupportedType: z.string().max(30).optional(),
    })
    .strict(),
  required: ["startDate"],
  askFor: {
    startDate: { hinglish: "Kaun si leave cancel karni hai? Uski date batayiye (jaise 'kal' ya '20 Dec').", english: "Which leave do you want to cancel? Tell me its date (e.g. 'tomorrow' or '20 Dec').", hindi: "कौन सी छुट्टी कैंसल करनी है? उसकी तारीख बताइए (जैसे 'कल' या '20 Dec')।" },
  },
  risk: "write",
  confirm: true,
  extract: (text, ctx) => ({ ...pickType(text), ...pickDates(text, ctx, { single: true }) }),
  validate: async (ctx, p, deps) => {
    if (p.dateInvalid) return reject("VALIDATION_FAILED", "Ye date sahi nahi lag rahi. Dobara likhiye, jaise '20 Dec'.", "That date doesn't look valid. Please try again, e.g. '20 Dec'.", "यह तारीख सही नहीं लग रही। दोबारा लिखिए, जैसे '20 Dec'।");
    if (p.unsupportedType) return reject("VALIDATION_FAILED", "Is type ki leave nahi hoti. Leave ka sahi type batayiye ya sirf date batayiye.", "That leave type doesn't exist. Please give a valid type or just the date.", "इस प्रकार की छुट्टी नहीं होती। सही प्रकार बताइए या सिर्फ़ तारीख बताइए।");

    const all = await writerFrom(deps).findOwnLeaves(ctx, p.startDate, p.startDate);
    const matching = p.leaveType ? all.filter((x) => x.leaveType === p.leaveType) : all;
    if (!matching.length) {
      return reject("NOT_FOUND", `${dateLabel(p.startDate)} ke liye aapki koi leave nahi mili.`, `I couldn't find any leave of yours for ${dateLabel(p.startDate)}.`, `${dateLabel(p.startDate)} के लिए आपकी कोई छुट्टी नहीं मिली।`);
    }
    const cancellable = matching.filter((x) => cancellableFor(ctx.role).includes(x.status));
    if (!cancellable.length) {
      const x = matching[0];
      return reject(
        "VALIDATION_FAILED",
        `Aapki ${typeLabel(x.leaveType, "hinglish")} (${range(x)}) ka status "${statusLabel(x.status, "hinglish")}" hai. Jo leave process ya forward ho chuki ho, wo chatbot se cancel nahi hoti. Apne manager ya HR se baat kijiye.`,
        `Your ${typeLabel(x.leaveType, "english")} (${range(x)}) is "${statusLabel(x.status, "english")}". Leave that has been processed or forwarded can't be cancelled through the chatbot. Please talk to your manager or HR.`,
        `आपकी ${typeLabel(x.leaveType, "hindi")} (${range(x)}) का स्टेटस "${statusLabel(x.status, "hindi")}" है। जो छुट्टी प्रोसेस या फ़ॉरवर्ड हो चुकी हो, वह चैटबॉट से कैंसल नहीं होती। अपने मैनेजर या HR से बात कीजिए।`,
      );
    }
    if (cancellable.length > 1) {
      const types = [...new Set(cancellable.map((x) => x.leaveType))];
      if (types.length > 1 && !p.leaveType) {
        const list = types.map((tp) => typeLabel(tp, "hinglish")).join(", ");
        const listEn = types.map((tp) => typeLabel(tp, "english")).join(", ");
        return reject("VALIDATION_FAILED", `Is date par ${cancellable.length} pending leaves hain (${list}). Kaun si cancel karni hai? Type batayiye.`, `There are ${cancellable.length} pending leaves on this date (${listEn}). Which one should I cancel? Tell me the type.`, `इस तारीख पर ${cancellable.length} लंबित छुट्टियाँ हैं (${list})। कौन सी कैंसल करनी है? प्रकार बताइए।`, { askAgain: true, askKey: "leaveType" });
      }
      return reject("VALIDATION_FAILED", "Is date par ek se zyada milti-julti leaves hain. Please app se cancel kijiye.", "There are several similar leaves on this date. Please cancel from the app.", "इस तारीख पर एक से ज़्यादा मिलती-जुलती छुट्टियाँ हैं। कृपया ऐप से कैंसल कीजिए।");
    }
    const target = cancellable[0];
    return { ok: true, data: { leaveId: target.id, key: target.id, leave: target } };
  },
  confirmDetails: (ctx, p, lang, data) => {
    const x = data.leave;
    return {
      title: L(lang, "Leave cancel karni hai?", "Cancel this leave?", "यह छुट्टी कैंसल करनी है?"),
      details: [
        { label: L(lang, "Leave type", "Leave type", "छुट्टी का प्रकार"), value: typeLabel(x.leaveType, lang) },
        { label: L(lang, "Dates", "Dates", "तारीखें"), value: range(x) },
        { label: L(lang, "Days", "Days", "दिन"), value: daysText(x.days, lang) },
        { label: L(lang, "Reason", "Reason", "कारण"), value: x.reason || "-" },
        { label: L(lang, "Status", "Status", "स्थिति"), value: statusLabel(x.status, lang) },
      ],
    };
  },
  execute: async (ctx, p, deps) => {
    const done = await writerFrom(deps).deleteOwnPending(ctx, deps.validated.leaveId);
    if (!done) {
      return { ok: false, code: "NOT_FOUND", message: { hinglish: "Ye leave ab cancel nahi ho sakti, shayad uska status badal gaya hai. Apne manager ya HR se baat kijiye.", english: "This leave can't be cancelled any more; its status may have changed. Please talk to your manager or HR.", hindi: "यह छुट्टी अब कैंसल नहीं हो सकती, शायद इसका स्टेटस बदल गया है। अपने मैनेजर या HR से बात कीजिए।" } };
    }
    return { ok: true, data: { leave: deps.validated.leave } };
  },
  format: (result, lang) => {
    const x = result.data.leave;
    return {
      text: L(lang, `Aapki ${typeLabel(x.leaveType, lang)} (${range(x)}) cancel kar di gayi.`, `Your ${typeLabel(x.leaveType, lang)} (${range(x)}) has been cancelled.`, `आपकी ${typeLabel(x.leaveType, lang)} (${range(x)}) कैंसल कर दी गई।`),
      card: { type: "keyvalue", data: { title: L(lang, "Leave cancelled", "Leave cancelled", "छुट्टी कैंसल"), items: [{ label: L(lang, "Leave type", "Leave type", "छुट्टी का प्रकार"), value: typeLabel(x.leaveType, lang) }, { label: L(lang, "Dates", "Dates", "तारीखें"), value: range(x) }] } },
    };
  },
};
