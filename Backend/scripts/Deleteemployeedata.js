/**
 * ERASE ALL DATA of specific employees (payroll, salary, timesheets, time logs,
 * attendance, leaves, WFH, overtime, reimbursements, FnF, notifications,
 * sessions, permissions, biometric/face, field-ops, training, gamification,
 * chat settings, DPDP, documents ... and finally the profile itself).
 *
 * Put this file in hrms/scripts/ and run from the backend root (where .env is):
 *
 *   node scripts/Deleteemployeedata.js                  # DRY RUN - sirf count dikhata hai, kuch delete nahi
 *   node scripts/Deleteemployeedata.js --apply          # asli delete (confirmation poochta hai)
 *
 * Optional flags:
 *   --with-chat     chat messages + 1:1 chats delete, groups se nikaal do
 *   --with-audit    AuditLog me unka actor/target entries bhi delete (default: audit log rakha jata hai)
 *   --no-backup     delete se pehle JSON backup NA banaye (default: backup banta hai)
 *   --no-scan       end me "kahin aur reference bacha?" scan skip kare
 *   --yes           confirmation prompt skip
 *
 * Kya NAHI karta (jaanbujhkar):
 *   - Dusre logon ke records delete nahi karta (jaise kisi aur ki leave jo inhone approve ki,
 *     ya jinke Under_manager / reporting_manager yeh hain) - bas report karta hai.
 *   - ImageKit/Cloudinary pe uploaded files delete nahi karta - IDs ek JSON me likh deta hai.
 *   - Backup folder me PII hota hai (aadhaar, bank, password hash). Kaam hone ke baad usse
 *     secure jagah rakho ya delete karo.
 */
const mongoose = require("mongoose");
const fs = require("fs");
const path = require("path");
const readline = require("readline");
require("dotenv").config();

/* ------------------------------------------------------------------ */
/* 1. WHO TO ERASE                                                     */
/* ------------------------------------------------------------------ */
const TARGETS = [
  {
    label: "Adnan Ansari",
    model: "User", // role: employee
    id: "6a61eb33dbf7a8ef02d1ef3e",
    empid: "ENGCTR03",
    email: "adnan.ansari@techtorch.solutions",
  },
  {
    label: "Siddhartha Pandey",
    model: "Manager", // role: manager
    id: "6a61e337fcce5f0e99803a59",
    empid: "ENGCTR01",
    email: "siddhartha.p@techtorch.solutions",
  },
];

/* ------------------------------------------------------------------ */
/* 2. WHAT TO ERASE   [ModelName, { field: valueSource }]              */
/*    valueSource: ids | keys ("Model:<id>") | emails | tsIds          */
/*    Kisi line ko hatana ho to bas comment kar do.                    */
/* ------------------------------------------------------------------ */
const OWNED = [
  // --- payroll / salary ---
  ["Payroll", { employee: "ids" }],
  ["SalaryStructure", { employee: "ids" }],
  ["FnF", { employee: "ids" }],
  ["Overtime", { requester: "ids" }],
  ["Reimbursement", { submittedBy: "ids" }],

  // --- timesheet ---
  ["Timesheet", { owner: "ids" }],
  ["TimeLog", { logged_by: "ids", timesheet: "tsIds" }],
  ["TimesheetNotificationLog", { recipient_id: "ids", timesheet: "tsIds" }],
  ["ActiveTimer", { user: "ids" }],

  // --- attendance / leave / shifts ---
  ["Attendance", { employee: "ids" }],
  ["AttendanceSummary", { employee: "ids" }],
  ["NoShowLog", { employee: "ids" }],
  ["Leave", { employee: "ids" }],
  ["LeaveBalance", { employee: "ids" }],
  ["ManagerLeave", { manager: "ids" }],
  ["WFH", { requester: "ids" }],
  ["ShiftAssignment", { employee_id: "ids" }],
  ["EmployeeWeekOffOverride", { employee: "ids" }],

  // --- biometric / face / field ops ---
  ["BiometricPunch", { employee: "ids" }],
  ["BiometricUserMap", { employee: "ids" }],
  ["FaceProfile", { employee: "ids" }],
  ["FieldAssignment", { employee: "ids" }],
  ["FieldDutySession", { employee: "ids" }],
  ["FieldLocation", { employee: "ids" }],
  ["FieldVisit", { employee: "ids" }],

  // --- account / security / misc HR ---
  ["Session", { account_id: "ids" }],
  ["Permission", { user_id: "ids" }],
  ["Notification", { recipient: "ids" }],
  ["OtpLogin", { email: "emails" }],
  ["Document", { uploader: "ids" }],
  ["Review", { reviewee: "ids" }],
  ["Ticket", { submittedBy: "ids" }],
  ["Training", { "trainee.id": "ids" }],
  ["PolicyAcknowledgement", { employee: "ids" }],
  ["DpdpConsent", { "subject.id": "ids" }],
  ["DpdpRequest", { "requester.id": "ids" }],
  ["DpdpPinAttempt", { actorId: "ids" }],

  // --- gamification ---
  ["GamProfile", { person: "ids" }],
  ["GamPointTx", { person: "ids", personKey: "keys" }],
  ["GamUserBadge", { personKey: "keys" }],
  ["GamQuestProgress", { personKey: "keys" }],
  ["GamRedemption", { personKey: "keys" }],
  ["GamChallengeClaim", { personKey: "keys" }],
  ["GamQuizAttempt", { personKey: "keys" }],
  ["GamKudos", { fromKey: "keys", toKey: "keys" }],

  // --- chat per-person data ---
  ["ChatSettings", { key: "keys" }],
  ["ChatPresence", { key: "keys" }],
  ["ChatStar", { key: "keys" }],
  ["ChatFollowup", { ownerKey: "keys" }],
  ["ChatScheduled", { senderKey: "keys" }],
  ["CallPreference", { key: "keys" }],
];

// Shared documents: sirf inki list se unka naam hata do ($pull), document delete nahi hota
const PULLS = [
  ["FieldTeam", (v) => ({ $or: [{ members: { $in: v.ids } }, { managers: { $in: v.ids } }] }),
    (v) => ({ $pull: { members: { $in: v.ids }, managers: { $in: v.ids } } })],
  ["OrgTeam", (v) => ({ "members.member": { $in: v.ids } }),
    (v) => ({ $pull: { members: { member: { $in: v.ids } } } })],
  ["WeekOffGroup", (v) => ({ "members.employee": { $in: v.ids } }),
    (v) => ({ $pull: { members: { employee: { $in: v.ids } } } })],
  ["TSProject", (v) => ({ "members.member": { $in: v.ids } }),
    (v) => ({ $pull: { members: { member: { $in: v.ids } } } })],
  ["Meeting", (v) => ({ $or: [{ "attendees.person": { $in: v.ids } }, { "interested.person": { $in: v.ids } }] }),
    (v) => ({ $pull: { attendees: { person: { $in: v.ids } }, interested: { person: { $in: v.ids } } } })],
];

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const APPLY = has("--apply");
const YES = has("--yes");
const WITH_CHAT = has("--with-chat");
const WITH_AUDIT = has("--with-audit");
const NO_BACKUP = has("--no-backup");
const NO_SCAN = has("--no-scan");

const OID = (s) => new mongoose.Types.ObjectId(s);
const pad = (s, n) => String(s).padEnd(n);

function loadModels(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) loadModels(p);
    else if (e.name.endsWith(".js")) {
      try { require(p); } catch (_) { /* duplicate registration (adleave/adminleave etc.) - ignore */ }
    }
  }
}

function ask(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((res) => rl.question(q, (a) => { rl.close(); res(a.trim()); }));
}

const EJSON = mongoose.mongo && mongoose.mongo.BSON && mongoose.mongo.BSON.EJSON;
const ser = (d) => (EJSON ? EJSON.stringify(d) : JSON.stringify(d));

async function backupDocs(dir, name, coll, filter) {
  const file = path.join(dir, `${name}.ndjson`);
  const out = fs.createWriteStream(file);
  let n = 0;
  for await (const d of coll.find(filter)) { out.write(ser(d) + "\n"); n++; }
  await new Promise((r) => out.end(r));
  return n;
}

/* ------------------------------------------------------------------ */
/* main                                                                */
/* ------------------------------------------------------------------ */
(async () => {
  if (!process.env.LINK) throw new Error("LINK missing in .env");
  await mongoose.connect(process.env.LINK, { serverSelectionTimeoutMS: 8000 });
  const db = mongoose.connection.db;
  console.log(`\nConnected DB : ${mongoose.connection.host} / ${db.databaseName}`);
  console.log(`Mode         : ${APPLY ? "APPLY (REAL DELETE)" : "DRY RUN (kuch delete nahi hoga)"}`);
  console.log(`Options      : chat=${WITH_CHAT} audit=${WITH_AUDIT} backup=${!NO_BACKUP}\n`);

  loadModels(path.join(__dirname, "..", "Models"));
  const M = (name) => mongoose.models[name];

  /* ---- resolve + verify targets ---- */
  const profiles = []; // {model, doc}
  for (const t of TARGETS) {
    t._oid = OID(t.id);
    let found = null;
    for (const mn of ["User", "Manager", "Admin"]) {
      if (!M(mn)) continue;
      const doc = await M(mn).collection.findOne({ _id: t._oid });
      if (doc) { found = { model: mn, doc }; break; }
    }
    if (found) {
      if (found.doc.empid && found.doc.empid !== t.empid) {
        throw new Error(`ABORT: ${t.id} is ${found.doc.empid} in DB, expected ${t.empid}`);
      }
      t.model = found.model;
      profiles.push(found);
      console.log(`✔ ${pad(t.label, 20)} ${found.model}  ${found.doc.empid}  ${found.doc.work_email}`);
    } else {
      console.log(`⚠ ${pad(t.label, 20)} profile DB me nahi mila (shayad pehle delete ho chuka) - baaki data id se saaf hoga`);
    }
  }

  const v = {
    ids: TARGETS.map((t) => t._oid),
    keys: TARGETS.map((t) => `${t.model}:${t.id}`),
    emails: TARGETS.flatMap((t) => [t.email, t.email.toLowerCase()]),
    tsIds: [],
  };
  if (M("Timesheet")) v.tsIds = await M("Timesheet").collection.distinct("_id", { owner: { $in: v.ids } });

  /* ---- build plan ---- */
  const plan = []; // {name, coll, filter}
  for (const [name, spec] of OWNED) {
    if (!M(name)) { console.log(`  (skip: model ${name} not found)`); continue; }
    const or = Object.entries(spec).map(([f, src]) => ({ [f]: { $in: v[src] } }));
    plan.push({ name, coll: M(name).collection, filter: { $or: or } });
  }

  if (WITH_CHAT && M("Conversation") && M("ChatMessage")) {
    const direct = await M("Conversation").collection.distinct("_id", { type: "direct", "participants.key": { $in: v.keys } });
    plan.push({ name: "ChatMessage (their msgs + their 1:1 chats)", coll: M("ChatMessage").collection,
      filter: { $or: [{ senderKey: { $in: v.keys } }, { sender: { $in: v.ids } }, { conversation: { $in: direct } }] } });
    plan.push({ name: "Conversation (1:1 chats)", coll: M("Conversation").collection, filter: { _id: { $in: direct } } });
  }
  if (WITH_AUDIT && M("AuditLog")) {
    plan.push({ name: "AuditLog", coll: M("AuditLog").collection,
      filter: { $or: [{ "actor.id": { $in: v.ids } }, { "target.id": { $in: v.ids } }] } });
  }

  const pulls = [];
  for (const [name, fFn, uFn] of PULLS) {
    if (M(name)) pulls.push({ name, coll: M(name).collection, filter: fFn(v), update: uFn(v) });
  }
  if (WITH_CHAT && M("Conversation")) {
    pulls.push({ name: "Conversation (groups: remove member)", coll: M("Conversation").collection,
      filter: { type: { $ne: "direct" }, "participants.key": { $in: v.keys } },
      update: { $pull: { participants: { key: { $in: v.keys } } } } });
  }

  /* ---- report ---- */
  console.log("\n=== WILL DELETE (documents) ===");
  let totalDel = 0;
  for (const p of plan) {
    p.count = await p.coll.countDocuments(p.filter);
    totalDel += p.count;
    if (p.count) console.log(`  ${pad(p.name, 48)} ${p.count}`);
  }
  console.log(`  ${pad("-- (collections with 0 matches hidden) --", 48)}`);
  console.log(`  ${pad("TOTAL", 48)} ${totalDel}  (+ ${profiles.length} profile doc)`);

  console.log("\n=== WILL REMOVE FROM SHARED DOCS ($pull) ===");
  for (const p of pulls) {
    p.count = await p.coll.countDocuments(p.filter);
    if (p.count) console.log(`  ${pad(p.name, 48)} ${p.count}`);
  }

  /* ---- warnings: people depending on them (NOT touched) ---- */
  console.log("\n=== WARNINGS (inko script chhedti nahi) ===");
  const managerIds = TARGETS.filter((t) => t.model === "Manager").map((t) => t._oid);
  if (managerIds.length && M("User")) {
    const reports = await M("User").collection.find({ Under_manager: { $in: managerIds } }, { projection: { empid: 1, f_name: 1, l_name: 1 } }).toArray();
    console.log(`  Users jinka Under_manager yeh manager hai: ${reports.length}` +
      (reports.length ? "  -> " + reports.map((r) => `${r.empid}(${r.f_name})`).join(", ") : ""));
    console.log("  -> delete ke baad inka manager 'dangling' ho jayega, pehle inhe kisi aur manager ko assign kar do.");
  }
  if (M("Asset")) {
    const assets = await M("Asset").collection.countDocuments({ "assignments.assigned_to": { $in: v.ids } });
    console.log(`  Assets jo inke naam assigned hain: ${assets}  (company property, delete nahi kiya)`);
  }

  /* ---- files list (ImageKit etc.) ---- */
  const files = { profile_images: [], documents: [] };
  for (const p of profiles) if (p.doc.profile_image) files.profile_images.push({ empid: p.doc.empid, profile_image: p.doc.profile_image });
  if (M("Document")) {
    const docs = await M("Document").collection.find({ uploader: { $in: v.ids } }).toArray();
    for (const d of docs) files.documents.push({ _id: String(d._id), fileId: d.fileId, fileType: d.fileType, name: d.name || d.fileName || d.url });
  }
  console.log(`\nUploaded files to clean manually in ImageKit: ${files.profile_images.length} profile image(s), ${files.documents.length} document(s)`);

  /* ---- scan helper ---- */
  async function scanLeftovers(title) {
    if (NO_SCAN) return;
    const needles = [...v.ids.map(String), ...TARGETS.map((t) => t.empid), ...TARGETS.map((t) => t.email)];
    console.log(`\n=== ${title} (poore DB me scan) ===`);
    const cols = await db.listCollections().toArray();
    let any = false;
    for (const c of cols) {
      if (c.name.startsWith("system.")) continue;
      let n = 0; const sample = [];
      for await (const d of db.collection(c.name).find({})) {
        const s = JSON.stringify(d);
        if (needles.some((x) => s.includes(x))) { n++; if (sample.length < 3) sample.push(String(d._id)); }
      }
      if (n) { any = true; console.log(`  ${pad(c.name, 34)} ${pad(n, 6)} e.g. ${sample.join(", ")}`); }
    }
    if (!any) console.log("  Kuch nahi bacha ✔");
  }

  if (!APPLY) {
    await scanLeftovers("REFERENCES JO ABHI DB ME HAIN (inme unke apne docs bhi aayenge)");
    console.log("\nDRY RUN complete. Sab theek lage to chalao:  node scripts/Deleteemployeedata.js --apply\n");
    await mongoose.disconnect();
    return;
  }

  /* ---- confirm ---- */
  if (!YES) {
    const want = `DELETE ${TARGETS.map((t) => t.empid).join(" ")}`;
    console.log(`\n⚠ Yeh IRREVERSIBLE hai (DB: ${db.databaseName}).`);
    const a = await ask(`Type exactly "${want}" to continue: `);
    if (a !== want) { console.log("Cancelled."); await mongoose.disconnect(); return; }
  }

  /* ---- backup ---- */
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const bdir = path.join(__dirname, "..", "backups", `employee-erase-${stamp}`);
  if (!NO_BACKUP) {
    fs.mkdirSync(bdir, { recursive: true });
    for (const p of plan) if (p.count) await backupDocs(bdir, p.name.replace(/[^\w-]+/g, "_"), p.coll, p.filter);
    for (const pr of profiles) await backupDocs(bdir, `PROFILE_${pr.model}`, M(pr.model).collection, { _id: { $in: v.ids } });
    fs.writeFileSync(path.join(bdir, "files-to-delete-from-imagekit.json"), JSON.stringify(files, null, 2));
    console.log(`\nBackup saved: ${bdir}`);
  } else {
    fs.mkdirSync(bdir, { recursive: true });
    fs.writeFileSync(path.join(bdir, "files-to-delete-from-imagekit.json"), JSON.stringify(files, null, 2));
  }

  /* ---- execute ---- */
  console.log("\n=== DELETING ===");
  for (const p of pulls) {
    if (!p.count) continue;
    const r = await p.coll.updateMany(p.filter, p.update);
    console.log(`  $pull ${pad(p.name, 42)} modified ${r.modifiedCount}`);
  }
  for (const p of plan) {
    if (!p.count) continue;
    const r = await p.coll.deleteMany(p.filter);
    console.log(`  del   ${pad(p.name, 42)} ${r.deletedCount}`);
  }
  // profile LAST
  for (const mn of ["User", "Manager", "Admin"]) {
    if (!M(mn) || !profiles.some((p) => p.model === mn)) continue;
    const r = await M(mn).collection.deleteMany({ _id: { $in: v.ids } });
    console.log(`  del   ${pad("PROFILE (" + mn + ")", 42)} ${r.deletedCount}`);
  }

  await scanLeftovers("BACHE HUE REFERENCES (dusron ke records jo inhe mention karte hain - manual dekho)");
  console.log("\nDone.\n");
  await mongoose.disconnect();
})().catch(async (e) => {
  console.error("\nERROR:", e.message);
  try { await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});