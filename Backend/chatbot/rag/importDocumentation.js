const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { DOCS_DIR, ROLES, validateDoc } = require("./docs");

// Usage: node chatbot/rag/importDocumentation.js <path to DocumentationPage.jsx>
const source = process.argv[2];
if (!source) {
  console.error("usage: node chatbot/rag/importDocumentation.js <DocumentationPage.jsx>");
  process.exit(1);
}

const code = fs.readFileSync(source, "utf8");
const start = code.indexOf("const CATEGORIES");
const end = code.lastIndexOf("];", code.indexOf("const CATEGORY_SUMMARIES")) + 2;
const literal = code.slice(start, end).replace(/icon:\s*Fa\w+,/g, "").replace("const CATEGORIES =", "");
const categories = vm.runInNewContext(literal.trim().replace(/;$/, ""), {}, { timeout: 2000 });

// Extra Hinglish phrases, matched against the article title.
const ALIASES = [
  [/Signing up/i, ["company register kaise kare", "sign up kaise kare", "organisation setup"]],
  [/Logging in/i, ["login kaise kare", "role switch", "sign in"]],
  [/Companion Login/i, ["dusre device par login", "companion link"]],
  [/What TorchX Convs/i, ["convs kya hai", "chat kaise khole", "team chat"]],
  [/Starting chats/i, ["group kaise banaye", "channel banana", "direct message kaise kare"]],
  [/Messages: mentions/i, ["message schedule", "poll kaise banaye", "file bhejna"]],
  [/Voice and video/i, ["call kaise kare", "video call", "voice call"]],
  [/Profile, status/i, ["chat status badalna", "chat notification band"]],
  [/AI helpers/i, ["convs ai", "chat summary"]],
  [/What TorchX Peple/i, ["peple kya hai", "meetings app"]],
  [/Scheduling a meeting/i, ["meeting kaise schedule kare", "calendar"]],
  [/Joining a meeting/i, ["meeting join kaise kare", "guest invite"]],
  [/meeting room/i, ["screen share", "meeting me recording"]],
  [/After the meeting/i, ["meeting minutes", "action items", "mom report"]],
  [/face check-in/i, ["face attendance kaise kaam karta hai", "face se check in"]],
  [/cooldown/i, ["checkout nahi ho raha", "10 minute wait"]],
  [/Automatic checkout/i, ["checkout bhool gaya", "auto checkout"]],
  [/vs\. System/i, ["face aur manual attendance me antar"]],
  [/failed scan/i, ["face scan fail", "face detect nahi ho raha"]],
  [/Checking in and out/i, ["check in kaise kare", "check out kaise kare"]],
  [/attendance status/i, ["half day kyu laga", "attendance status kya matlab"]],
  [/location is verified/i, ["location check kaise hota hai", "geofence"]],
  [/rejected for location/i, ["location ki wajah se check in reject"]],
  [/approval chain/i, ["leave kaun approve karta hai"]],
  [/live timer/i, ["timer kaise chalaye"]],
  [/CTC/i, ["ctc kaise set kare", "salary revise"]],
  [/salary structure/i, ["salary structure kaise banaye"]],
  [/single employee/i, ["ek employee ka payroll generate"]],
  [/Bulk-generating/i, ["sabka payroll ek saath"]],
  [/14 Plus/i, ["performance score kaise milta hai"]],
  [/a review$/i, ["performance review submit approve"]],
  [/review history/i, ["mera review kaha dikhega"]],
  [/ticket moves/i, ["ticket status lifecycle"]],
  [/one at a time/i, ["naya employee kaise add kare"]],
  [/spreadsheet/i, ["bulk employee upload", "excel se employee add"]],
  [/Promoting/i, ["promote demote kaise kare"]],
  [/quantity-based/i, ["asset quantity kaise manage"]],
  [/requisition/i, ["hiring request kaise kare"]],
  [/pipeline/i, ["candidate kaise add kare"]],
  [/Shift configuration/i, ["shift settings"]],
  [/role-based access/i, ["permission kaise kaam karti hai", "kaun kya dekh sakta hai"]],
  [/banking and ID/i, ["bank details kaise add kare"]],
  [/desktop agent does/i, ["desktop agent kya hai"]],
  [/Installing and/i, ["desktop agent install", "agent kaam nahi kar raha"]],
];

const ADMIN = ["admin", "superadmin"];
const APPROVERS = ["manager", "admin", "superadmin"];
const RESTRICTED = [
  [/CTC|salary structure|Generating payroll|Bulk-generating|one at a time|Bulk onboarding|Promoting|quantity-based|announcement \(Admin\)|Editing or removing an announcement|Shift configuration|Assigning shifts/i, ADMIN],
  [/Approving claims|hiring requisition|moving candidates/i, APPROVERS],
];

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

const toSection = (b) => ({
  type: b.type,
  ...(b.title ? { heading: b.title } : {}),
  ...(b.items ? { items: b.items } : { text: b.text }),
});

const docs = categories.flatMap((cat) =>
  cat.articles.map((article) => {
    const roles = (RESTRICTED.find(([re]) => re.test(article.title)) || [null, ROLES])[1];
    const extra = ALIASES.filter(([re]) => re.test(article.title)).flatMap(([, list]) => list);
    return {
      id: `doc_${slug(cat.id)}_${slug(article.title)}`.slice(0, 60),
      title: article.title,
      kind: "howto",
      aliases: [...new Set([article.title, `${cat.label} ${article.title}`, `${cat.label} documentation`, `${article.title} kaise kare`, `${article.title} kya hai`, `how to ${article.title}`, ...extra])],
      variants: [
        {
          roles,
          path: `Help > Documentation > ${cat.label}`,
          steps: article.blocks.flatMap((b) => b.items || [b.text]),
        },
      ],
      sections: article.blocks.map(toSection),
    };
  }),
);

const ids = new Set();
docs.forEach((d) => {
  const errors = validateDoc(d);
  if (ids.has(d.id)) errors.push("duplicate id");
  ids.add(d.id);
  if (errors.length) throw new Error(`${d.id}: ${errors.join("; ")}`);
});

fs.writeFileSync(path.join(DOCS_DIR, "documentation.json"), `${JSON.stringify(docs, null, 2)}\n`);
console.log(`${docs.length} documentation articles written`);
