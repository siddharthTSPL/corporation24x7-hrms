const { z, reject } = require("../leave/writeCommon");
const { nowFrom } = require("../leave/common");
const { accessFrom } = require("../access");
const { dateToKey, formatKey } = require("../../core/dateParser");
const { getDefaultWriter } = require("./ticketWriter");
const { L, sanitizeText, KIND_CATEGORIES, ALL_CATEGORIES, TYPE_LABELS, CATEGORY_LABELS, STATUS_LABELS, pickCategory, isSensitiveTopic, categoryList, label, shorten, restrictedText } = require("./common");

const PLACEHOLDER = "-";
const CANCEL_RE = /^\s*(cancel|nahi|nahin|no|rehne\s*do|skip|stop)\s*[.!]*\s*$/i;
const writerFrom = (deps) => (deps && deps.ticketWriter) || getDefaultWriter();

const categoryEnum = z.enum([...ALL_CATEGORIES, "restricted"]);

const baseShape = () => ({
  category: categoryEnum.optional(),
  title: z.string().max(200).optional(),
  description: z.string().max(5000).optional(),
});

const askCommon = {
  title: {
    hinglish: "Ticket ka chhota sa title kya likhoon? (jaise 'Laptop bahut slow hai')",
    english: "What short title should I give the ticket? (e.g. 'Laptop is very slow')",
    hindi: "टिकट का छोटा सा टाइटल क्या लिखूँ? (जैसे 'लैपटॉप बहुत स्लो है')",
  },
  description: {
    hinglish: "Ab poori detail likhiye: kya hua aur kab se. Kisi ki phone, bank ya ID jaisi personal details mat likhiye.",
    english: "Now please write the details: what happened and since when. Please don't include anyone's phone, bank or ID details.",
    hindi: "अब पूरी जानकारी लिखिए: क्या हुआ और कब से। किसी का फ़ोन, बैंक या ID जैसी निजी जानकारी मत लिखिए।",
  },
};

const extractFields = (text, hint) => {
  const s = String(text || "");
  const asking = hint && hint.asking;
  const fromUser = !!(hint && hint.source === "user");
  if (isSensitiveTopic(s)) {
    if (asking === "title" && fromUser) return { title: sanitizeText(s, 200) };
    if (asking === "description" && fromUser) return { description: sanitizeText(s, 5000) };
    return { category: "restricted", title: PLACEHOLDER, description: PLACEHOLDER };
  }
  if (asking === "title" && fromUser && !CANCEL_RE.test(s)) return { title: sanitizeText(s, 200) };
  if (asking === "description" && fromUser && !CANCEL_RE.test(s)) return { description: sanitizeText(s, 5000) };
  const category = pickCategory(s, { asking: asking === "category" });
  return category ? { category } : {};
};

const fromRouteFields = (routeParams) => {
  const out = {};
  if (!routeParams || typeof routeParams !== "object") return out;
  const title = typeof routeParams.title === "string" ? sanitizeText(routeParams.title, 200) : "";
  const description = typeof routeParams.description === "string" ? sanitizeText(routeParams.description, 5000) : "";
  if (title.length >= 5) out.title = title;
  if (description.length >= 10) out.description = description;
  return out;
};

const validateTicket = async (ctx, p, deps, kind) => {
  const access = accessFrom(deps);
  const [perm, plan] = await Promise.all([access.permission(ctx, "tickets.can_raise_ticket", { legacyDefault: false }), access.plan(ctx)]);
  if (!perm || !plan) {
    return reject("ROLE_NOT_ALLOWED", "TorchX Voice aapke account ya organisation ke plan me available nahi hai. Zarurat ho to apne admin se baat kijiye.", "TorchX Voice isn't available for your account or your organisation's plan. Please talk to your admin if you need it.", "TorchX Voice आपके अकाउंट या ऑर्गनाइज़ेशन के प्लान में उपलब्ध नहीं है। ज़रूरत हो तो अपने एडमिन से बात कीजिए।");
  }

  const title = sanitizeText(p.title, 200);
  const description = sanitizeText(p.description, 5000);

  if (p.category === "restricted" || isSensitiveTopic(`${title} ${description}`)) {
    return reject("VALIDATION_FAILED", restrictedText.hinglish, restrictedText.english, restrictedText.hindi);
  }

  if (!p.category || !KIND_CATEGORIES[kind].includes(p.category)) {
    return reject(
      "VALIDATION_FAILED",
      `Is type ke liye ye categories hoti hain: ${categoryList(kind, "hinglish")}. Inme se ek chuniye.`,
      `These categories are available for this type: ${categoryList(kind, "english")}. Please pick one.`,
      `इस प्रकार के लिए ये श्रेणियाँ हैं: ${categoryList(kind, "hindi")}। इनमें से एक चुनिए।`,
      { askAgain: true, askKey: "category" },
    );
  }
  if (title.length < 5) return reject("VALIDATION_FAILED", "Title thoda detail me likhiye (kam se kam 5 akshar).", "Please give a slightly longer title (at least 5 characters).", "टाइटल थोड़ा विस्तार से लिखिए (कम से कम 5 अक्षर)।", { askAgain: true, askKey: "title" });
  if (description.length < 10) return reject("VALIDATION_FAILED", "Detail thodi aur likhiye (kam se kam 10 akshar).", "Please write a few more details (at least 10 characters).", "जानकारी थोड़ी और लिखिए (कम से कम 10 अक्षर)।", { askAgain: true, askKey: "description" });

  const anonymous = kind !== "complaint" && p.anonymous === true;
  if (!anonymous) {
    const dup = await writerFrom(deps).findOpenDuplicate(ctx, { type: kind, title });
    if (dup) {
      return reject("DUPLICATE_REQUEST", `Isi title ka aapka ticket pehle se open hai: ${dup.ticketNumber}. Naya banane ki zarurat nahi.`, `You already have an open ticket with this title: ${dup.ticketNumber}. There's no need to create another.`, `इसी टाइटल का आपका टिकट पहले से खुला है: ${dup.ticketNumber}। नया बनाने की ज़रूरत नहीं।`);
    }
  }
  return { ok: true, data: { type: kind, category: p.category, title, description, anonymous } };
};

const confirmLines = (ctx, p, lang, data) => {
  const lines = [
    { label: L(lang, "Type", "Type", "प्रकार"), value: label(TYPE_LABELS, data.type, lang) },
    { label: L(lang, "Category", "Category", "श्रेणी"), value: label(CATEGORY_LABELS, data.category, lang) },
    { label: L(lang, "Title", "Title", "टाइटल"), value: data.title },
    { label: L(lang, "Details", "Details", "जानकारी"), value: shorten(data.description, 300) },
  ];
  if (data.type !== "complaint") lines.push({ label: L(lang, "Anonymous", "Anonymous", "गुमनाम"), value: data.anonymous ? L(lang, "Haan", "Yes", "हाँ") : L(lang, "Nahi", "No", "नहीं") });
  lines.push({ label: L(lang, "Priority", "Priority", "प्राथमिकता"), value: L(lang, "Medium (default)", "Medium (default)", "मध्यम (डिफ़ॉल्ट)") });
  lines.push({ label: L(lang, "Note", "Note", "ध्यान दें"), value: L(lang, "Isme kisi ki phone, bank ya ID jaisi personal details nahi honi chahiye.", "It should not contain anyone's phone, bank or ID details.", "इसमें किसी का फ़ोन, बैंक या ID जैसी निजी जानकारी नहीं होनी चाहिए।") });
  return lines;
};

const executeTicket = async (ctx, deps) => {
  const v = deps.validated;
  const res = await writerFrom(deps).createTicket(ctx, v);
  if (!res.ok) {
    return { ok: false, code: res.code || "NOT_FOUND", message: { hinglish: "Ticket nahi ban paya. Please app me TorchX Voice se try kijiye ya HR se baat kijiye.", english: "I couldn't create the ticket. Please try from TorchX Voice in the app or talk to HR.", hindi: "टिकट नहीं बन पाया। कृपया ऐप में TorchX Voice से कोशिश कीजिए या HR से बात कीजिए।" } };
  }
  return { ok: true, data: { ticket: res.ticket, category: v.category, anonymous: v.anonymous } };
};

const formatTicket = (result, lang) => {
  const { ticket, category, anonymous } = result.data;
  const typeText = label(TYPE_LABELS, ticket.type, lang);
  let text = L(
    lang,
    `Aapka ${typeText} submit ho gaya. Ticket number: ${ticket.ticketNumber}. HR team ise dekhegi.`,
    `Your ${typeText} has been submitted. Ticket number: ${ticket.ticketNumber}. The HR team will review it.`,
    `आपका ${typeText} सबमिट हो गया। टिकट नंबर: ${ticket.ticketNumber}। HR टीम इसे देखेगी।`,
  );
  if (anonymous) text += L(lang, " Anonymous hone ki wajah se ye 'My Tickets' me nahi dikhega, isliye ticket number sambhal kar rakhiye.", " Because it is anonymous it won't appear in 'My Tickets', so please keep the ticket number.", " गुमनाम होने की वजह से यह 'My Tickets' में नहीं दिखेगा, इसलिए टिकट नंबर संभालकर रखिए।");
  const items = [
    { label: L(lang, "Ticket number", "Ticket number", "टिकट नंबर"), value: ticket.ticketNumber },
    { label: L(lang, "Type", "Type", "प्रकार"), value: typeText },
    { label: L(lang, "Category", "Category", "श्रेणी"), value: label(CATEGORY_LABELS, category, lang) },
    { label: L(lang, "Status", "Status", "स्थिति"), value: label(STATUS_LABELS, ticket.status, lang) },
  ];
  if (ticket.slaDeadline) items.push({ label: L(lang, "Target date", "Target date", "लक्षित तारीख"), value: formatKey(dateToKey(new Date(ticket.slaDeadline)), { withDay: false }) });
  return { text, card: { type: "keyvalue", data: { title: L(lang, "Ticket submitted", "Ticket submitted", "टिकट सबमिट"), items } } };
};

const redactTicketParams = (p) => ({ ...p, title: shorten(p.title, 40), description: p.description ? `[${String(p.description).length} chars]` : p.description });

module.exports = { z, nowFrom, writerFrom, baseShape, askCommon, extractFields, fromRouteFields, validateTicket, confirmLines, executeTicket, formatTicket, redactTicketParams };
