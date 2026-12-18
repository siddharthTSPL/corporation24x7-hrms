const { z, PERSONAL_ROLES, repoFrom, maskPhone } = require("./common");
const { istTodayKey, formatKey, parseKey } = require("../../core/dateParser");
const { nowFrom } = require("../leave/common");
const { L } = require("../i18n");

const FIELDS = ["doj", "dob", "designation", "department", "manager", "email", "phone", "location", "empid"];

const FIELD_RULES = [
  { field: "doj", re: /\b(doj|date\s+of\s+joining|joining\s+date|join\s*(?:kiya|hua|hui|kab)|kab\s+join\w*|joining\s+kab|joining)\b/i },
  { field: "dob", re: /\b(dob|date\s+of\s+birth|birth\s*date|janm\s*(?:tithi|din|date))\b/i },
  { field: "manager", re: /\b(reporting\s+manager|my\s+manager|mera\s+manager|manager\s+kaun|boss|who\s+do\s+i\s+report|kisko\s+report|report\s+kisko)\b/i },
  { field: "designation", re: /\b(designation|job\s+title|position|mera\s+pad|post\s+kya)\b/i },
  { field: "department", re: /\b(department|dept|vibhag)\b/i },
  { field: "email", re: /\b(e-?mail|mail\s*id|email\s*id)\b/i },
  { field: "phone", re: /\b(phone|mobile|contact\s+number|phone\s+number|mobile\s+number)\b/i },
  { field: "location", re: /\b(office\s+location|work\s+location|branch|office\s+kahan|location)\b/i },
  { field: "empid", re: /\b(emp\s*id|employee\s*(?:id|code|number)|empid|employee\s+no)\b/i },
];

const extractField = (text) => {
  const s = String(text || "");
  for (const rule of FIELD_RULES) {
    if (rule.re.test(s)) return { field: rule.field };
  }
  return {};
};

const tenureText = (joiningKey, todayKey, lang) => {
  if (!joiningKey || joiningKey > todayKey) return "";
  const j = parseKey(joiningKey);
  const t = parseKey(todayKey);
  let months = (t.y - j.y) * 12 + (t.m - j.m) - (t.d < j.d ? 1 : 0);
  if (months < 0) months = 0;
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (!y && !m) return L(lang, "1 mahine se kam", "less than a month", "1 महीने से कम");
  const yPart = y ? L(lang, `${y} saal`, `${y} year${y === 1 ? "" : "s"}`, `${y} साल`) : "";
  const mPart = m ? L(lang, `${m} mahine`, `${m} month${m === 1 ? "" : "s"}`, `${m} महीने`) : "";
  return [yPart, mPart].filter(Boolean).join(" ");
};

const kv = (label, value) => ({ label, value });

module.exports = {
  name: "get_my_profile",
  description: "Shows the user's own profile: name, employee ID, designation, department, location, reporting manager, joining date, work email and masked phone. Can answer one field (doj, dob, designation, department, manager, email, phone, location, empid).",
  roles: PERSONAL_ROLES,
  params: z.object({ field: z.enum(FIELDS).optional() }).strict(),
  required: [],
  askFor: {},
  risk: "read",
  confirm: false,
  extract: (text) => extractField(text),
  validate: async () => ({ ok: true }),
  execute: async (ctx, p, deps) => {
    const profile = await repoFrom(deps).getProfile(ctx);
    if (!profile) {
      return {
        ok: false,
        code: "NOT_FOUND",
        message: { hinglish: "Aapki profile nahi mili. Please HR se sampark kijiye.", english: "I couldn't find your profile. Please contact HR.", hindi: "आपकी प्रोफ़ाइल नहीं मिली। कृपया HR से संपर्क करें।" },
      };
    }
    const { phone, ...safe } = profile;
    return { ok: true, data: { profile: { ...safe, phoneMasked: maskPhone(phone) }, field: p.field || null, todayKey: istTodayKey(nowFrom(ctx)) } };
  },
  format: (result, lang) => {
    const { profile: p, field, todayKey } = result.data;
    const unknown = L(lang, "profile me nahi hai", "isn't set in your profile", "प्रोफ़ाइल में नहीं है");
    const joined = p.joiningKey ? formatKey(p.joiningKey, { withDay: false }) : "";
    const tenure = tenureText(p.joiningKey, todayKey, lang);
    const phone = p.phoneMasked || "";
    const managerText = p.manager ? `${p.manager.name}${p.manager.designation ? ` (${p.manager.designation})` : ""}` : "";

    if (field) {
      const answers = {
        doj: p.joiningKey
          ? L(lang, `Aapki date of joining ${joined} hai${tenure ? ` (${tenure} ho gaye)` : ""}.`, `Your date of joining is ${joined}${tenure ? ` (${tenure} so far)` : ""}.`, `आपकी जॉइनिंग की तारीख ${joined} है${tenure ? ` (${tenure} हो गए)` : ""}।`)
          : L(lang, `Date of joining ${unknown}.`, `Your date of joining ${unknown}.`, `जॉइनिंग की तारीख ${unknown}।`),
        dob: p.birthKey
          ? L(lang, `Aapki date of birth ${formatKey(p.birthKey, { withDay: false }).replace(/\s\d{4}$/, "")} hai.`, `Your date of birth is ${formatKey(p.birthKey, { withDay: false }).replace(/\s\d{4}$/, "")}.`, `आपकी जन्मतिथि ${formatKey(p.birthKey, { withDay: false }).replace(/\s\d{4}$/, "")} है।`)
          : L(lang, `Date of birth ${unknown}.`, `Your date of birth ${unknown}.`, `जन्मतिथि ${unknown}।`),
        designation: p.designation ? L(lang, `Aapki designation: ${p.designation}.`, `Your designation is ${p.designation}.`, `आपकी डेज़िग्नेशन: ${p.designation}।`) : L(lang, `Designation ${unknown}.`, `Your designation ${unknown}.`, `डेज़िग्नेशन ${unknown}।`),
        department: p.department ? L(lang, `Aapka department: ${p.department}.`, `Your department is ${p.department}.`, `आपका डिपार्टमेंट: ${p.department}।`) : L(lang, `Department ${unknown}.`, `Your department ${unknown}.`, `डिपार्टमेंट ${unknown}।`),
        manager: managerText ? L(lang, `Aapke reporting manager: ${managerText}.`, `Your reporting manager is ${managerText}.`, `आपके रिपोर्टिंग मैनेजर: ${managerText}।`) : L(lang, "Aapke liye abhi koi reporting manager set nahi hai.", "No reporting manager is set for you right now.", "आपके लिए अभी कोई रिपोर्टिंग मैनेजर सेट नहीं है।"),
        email: p.email ? L(lang, "Aapki work email neeche card me hai.", "Your work email is in the card below.", "आपकी वर्क ईमेल नीचे कार्ड में है।") : L(lang, `Email ${unknown}.`, `Your email ${unknown}.`, `ईमेल ${unknown}।`),
        phone: phone ? L(lang, `Aapka registered number ${phone} hai (suraksha ke liye poora number nahi dikhaya).`, `Your registered number is ${phone} (masked for safety).`, `आपका रजिस्टर्ड नंबर ${phone} है (सुरक्षा के लिए पूरा नहीं दिखाया)।`) : L(lang, `Phone number ${unknown}.`, `Your phone number ${unknown}.`, `फ़ोन नंबर ${unknown}।`),
        location: p.location ? L(lang, `Aapki office location: ${p.location}.`, `Your office location is ${p.location}.`, `आपकी ऑफ़िस लोकेशन: ${p.location}।`) : L(lang, `Office location ${unknown}.`, `Your office location ${unknown}.`, `ऑफ़िस लोकेशन ${unknown}।`),
        empid: p.empId ? L(lang, `Aapki employee ID: ${p.empId}.`, `Your employee ID is ${p.empId}.`, `आपकी एम्प्लॉई ID: ${p.empId}।`) : L(lang, `Employee ID ${unknown}.`, `Your employee ID ${unknown}.`, `एम्प्लॉई ID ${unknown}।`),
      };
      if (field === "email" && p.email) {
        return { text: answers.email, card: { type: "keyvalue", data: { title: L(lang, "Work email", "Work email", "वर्क ईमेल"), items: [kv(L(lang, "Email", "Email", "ईमेल"), p.email)] } } };
      }
      return { text: answers[field] };
    }

    const items = [
      kv(L(lang, "Name", "Name", "नाम"), p.name),
      kv(L(lang, "Employee ID", "Employee ID", "एम्प्लॉई ID"), p.empId || "-"),
      kv(L(lang, "Designation", "Designation", "डेज़िग्नेशन"), p.designation || "-"),
      kv(L(lang, "Department", "Department", "डिपार्टमेंट"), p.department || "-"),
      kv(L(lang, "Office location", "Office location", "ऑफ़िस लोकेशन"), p.location || "-"),
      kv(L(lang, "Reporting manager", "Reporting manager", "रिपोर्टिंग मैनेजर"), managerText || "-"),
    ];
    if (p.teamLead) items.push(kv(L(lang, "Team lead", "Team lead", "टीम लीड"), p.teamLead));
    items.push(kv(L(lang, "Date of joining", "Date of joining", "जॉइनिंग की तारीख"), joined ? `${joined}${tenure ? ` (${tenure})` : ""}` : "-"));
    items.push(kv(L(lang, "Work email", "Work email", "वर्क ईमेल"), p.email || "-"));
    items.push(kv(L(lang, "Phone", "Phone", "फ़ोन"), phone || "-"));
    const text = L(
      lang,
      `Aap ${p.name} hain${p.designation ? `, ${p.designation}` : ""}${p.department ? ` (${p.department})` : ""}. Poori profile neeche hai. Details badalni ho to app me profile section dekhiye.`,
      `You are ${p.name}${p.designation ? `, ${p.designation}` : ""}${p.department ? ` (${p.department})` : ""}. Your profile is below. To change details, please use the profile section in the app.`,
      `आप ${p.name} हैं${p.designation ? `, ${p.designation}` : ""}${p.department ? ` (${p.department})` : ""}। पूरी प्रोफ़ाइल नीचे है। जानकारी बदलनी हो तो ऐप में प्रोफ़ाइल सेक्शन देखिए।`,
    );
    return { text, card: { type: "keyvalue", data: { title: L(lang, "My profile", "My profile", "मेरी प्रोफ़ाइल"), items } } };
  },
};
