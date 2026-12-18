const { z, reject } = require("../leave/writeCommon");
const { getDefaultRepo } = require("./requestRepo");
const { L } = require("../i18n");

const PHONE_RE = /(?<![\d])(?:\+?91[\s-]?)?(\d{5}[\s-]?\d{5})(?![\d])/;
const SENSITIVE_RE = /\b(bank|account|ifsc|pan|aadhaar|aadhar|uan|passport)\b|बैंक|आधार|पैन/i;
const EMERGENCY_RE = /\b(emergency|aapatkal|apatkal)\b|इमरजेंसी|आपात/i;
const PERSONAL_RE = /\b(personal|mobile|phone|number|contact)\b|फोन|फ़ोन|मोबाइल|नंबर/i;

const repoFrom = (deps) => (deps && deps.requestRepo) || getDefaultRepo();
const mask = (n) => (n ? `******${String(n).slice(-4)}` : "-");
const fieldLabel = (field, lang) => (field === "emergency" ? L(lang, "Emergency contact", "Emergency contact", "इमरजेंसी कॉन्टैक्ट") : L(lang, "Mobile number", "Mobile number", "मोबाइल नंबर"));

const extract = (text) => {
  const s = String(text || "");
  if (SENSITIVE_RE.test(s)) return {};
  const out = {};
  if (EMERGENCY_RE.test(s)) out.field = "emergency";
  else if (PERSONAL_RE.test(s)) out.field = "personal";
  const number = PHONE_RE.exec(s);
  if (number) out.mobile = number[1].replace(/[\s-]/g, "");
  return out;
};

module.exports = {
  name: "request_profile_update",
  description: "Updates the user's own mobile number or emergency contact number after they confirm. No other profile field can be changed.",
  roles: ["employee"],
  params: z.object({ field: z.enum(["personal", "emergency"]).optional(), mobile: z.string().max(20).optional() }).strict(),
  required: ["field", "mobile"],
  askFor: {
    field: { hinglish: "Kya badalna hai: mobile number ya emergency contact? (bank, PAN, Aadhaar chat se nahi badalte, app ki Settings use kijiye)", english: "What should I change: mobile number or emergency contact? (bank, PAN and Aadhaar can't be changed in chat; use Settings in the app)", hindi: "क्या बदलना है: मोबाइल नंबर या इमरजेंसी कॉन्टैक्ट? (बैंक, PAN, आधार चैट से नहीं बदलते, ऐप की Settings इस्तेमाल कीजिए)" },
    mobile: { hinglish: "Naya 10 digit number batayiye.", english: "Please tell me the new 10-digit number.", hindi: "नया 10 अंकों का नंबर बताइए।" },
  },
  risk: "write",
  confirm: true,
  extract,
  redactParams: (p) => ({ ...p, mobile: mask(p.mobile) }),
  validate: async (ctx, p, deps) => {
    if (!/^[0-9]{10}$/.test(p.mobile)) return reject("VALIDATION_FAILED", "Number 10 digit ka hona chahiye. Dobara batayiye.", "The number must have 10 digits. Please send it again.", "नंबर 10 अंकों का होना चाहिए। दोबारा बताइए।", { askAgain: true, askKey: "mobile" });
    const contacts = await repoFrom(deps).getContacts(ctx);
    if (!contacts) return reject("NOT_FOUND", "Aapki profile nahi mili. Please HR se sampark kijiye.", "I couldn't find your profile. Please contact HR.", "आपकी प्रोफ़ाइल नहीं मिली। कृपया HR से संपर्क करें।");
    const old = contacts[p.field];
    if (old === p.mobile) return reject("DUPLICATE_REQUEST", "Ye number pehle se saved hai.", "That number is already saved.", "यह नंबर पहले से सेव है।");
    return { ok: true, data: { old: mask(old), key: old } };
  },
  confirmDetails: (ctx, p, lang, data) => ({
    title: L(lang, "Number update karna hai?", "Update this number?", "नंबर अपडेट करना है?"),
    details: [
      { label: L(lang, "Field", "Field", "फ़ील्ड"), value: fieldLabel(p.field, lang) },
      { label: L(lang, "Current", "Current", "अभी"), value: data.old },
      { label: L(lang, "New", "New", "नया"), value: p.mobile },
    ],
  }),
  execute: async (ctx, p, deps) => {
    const done = await repoFrom(deps).updateContact(ctx, p.field, p.mobile);
    if (!done) return { ok: false, code: "NOT_FOUND", message: { hinglish: "Number update nahi ho paya. App ki Settings se try kijiye.", english: "I couldn't update the number. Please try from Settings in the app.", hindi: "नंबर अपडेट नहीं हो पाया। ऐप की Settings से कोशिश कीजिए।" } };
    return { ok: true, data: { field: p.field, mobile: mask(p.mobile) } };
  },
  format: (result, lang) => {
    const { field, mobile } = result.data;
    return { text: L(lang, `Aapka ${fieldLabel(field, lang)} update ho gaya: ${mobile}.`, `Your ${fieldLabel(field, lang).toLowerCase()} has been updated to ${mobile}.`, `आपका ${fieldLabel(field, lang)} अपडेट हो गया: ${mobile}।`) };
  },
};
