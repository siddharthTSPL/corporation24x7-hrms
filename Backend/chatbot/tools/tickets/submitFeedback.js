const { z, baseShape, askCommon, extractFields, fromRouteFields, validateTicket, confirmLines, executeTicket, formatTicket, redactTicketParams } = require("./ticketCore");
const { L, sanitizeText } = require("./common");

const GRIEVANCE_RE = /\b(grievances?|shikayat|shikaayat)\b|शिकायत/i;
const SUGGESTION_RE = /\b(suggestions?|suggest|idea|sujhav|sujhaav)\b|सुझाव/i;
const ANON_RE = /\b(anonymous(?:ly)?|bina\s*naam|gumnaam|naam\s*(?:mat|na|nahi)\s*(?:batao|dikhao|likho|bataiye))\b|गुमनाम|बिना\s*नाम/i;

const pickKind = (text) => {
  const s = String(text || "");
  if (GRIEVANCE_RE.test(s)) return "grievance";
  if (SUGGESTION_RE.test(s)) return "suggestion";
  return "";
};

module.exports = {
  name: "submit_feedback",
  description: "Submits a suggestion or a grievance (feedback) to HR through TorchX Voice for the user after they confirm. Can be anonymous if the user asks. Sensitive matters (harassment, fraud, threats, safety) are never taken in chat.",
  roles: ["employee"],
  params: z.object({ kind: z.enum(["suggestion", "grievance"]).optional(), ...baseShape(), anonymous: z.boolean().optional() }).strict(),
  required: ["kind", "category", "title", "description"],
  askFor: {
    kind: {
      hinglish: "Aap suggestion (sujhav) dena chahte hain ya grievance (shikayat) darj karna chahte hain?",
      english: "Would you like to give a suggestion or raise a grievance?",
      hindi: "आप सुझाव देना चाहते हैं या शिकायत (ग्रीवेंस) दर्ज करना चाहते हैं?",
    },
    category: {
      hinglish: "Ye kis bare me hai? Process, Technology/tools, Policy, Culture, Benefits, Training, Salary, Workload, Manager, Unfair treatment ya Other?",
      english: "What is it about? Process, Technology/tools, Policy, Culture, Benefits, Training, Salary, Workload, Manager, Unfair treatment or Other?",
      hindi: "यह किस बारे में है? प्रोसेस, टेक्नोलॉजी/टूल्स, पॉलिसी, कल्चर, बेनिफ़िट्स, ट्रेनिंग, सैलरी, वर्कलोड, मैनेजर, अनुचित व्यवहार या अन्य?",
    },
    title: askCommon.title,
    description: askCommon.description,
  },
  risk: "write",
  confirm: true,
  extract: (text, ctx, hint) => {
    const out = extractFields(text, hint);
    if (out.category === "restricted") return { ...out, kind: "suggestion" };
    const asking = hint && hint.asking;
    const kind = pickKind(text);
    if (kind && asking !== "title" && asking !== "description") out.kind = kind;
    if (ANON_RE.test(String(text || "")) && asking !== "title" && asking !== "description") out.anonymous = true;
    return out;
  },
  fromRoute: (routeParams) => {
    const out = fromRouteFields(routeParams);
    if (routeParams && routeParams.anonymous === true) out.anonymous = true;
    if (routeParams && typeof routeParams.kind === "string") {
      const k = pickKind(sanitizeText(routeParams.kind, 40));
      if (k) out.kind = k;
    }
    return out;
  },
  redactParams: redactTicketParams,
  validate: (ctx, p, deps) => validateTicket(ctx, p, deps, p.kind),
  confirmDetails: (ctx, p, lang, data) => ({
    title: data.type === "grievance" ? L(lang, "Grievance bhejni hai?", "Submit this grievance?", "ग्रीवेंस भेजनी है?") : L(lang, "Suggestion bhejna hai?", "Submit this suggestion?", "सुझाव भेजना है?"),
    details: confirmLines(ctx, p, lang, data),
  }),
  execute: (ctx, p, deps) => executeTicket(ctx, deps),
  format: formatTicket,
};
