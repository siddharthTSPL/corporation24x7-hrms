const mongoose = require("mongoose");
require("dotenv").config();
const User = require("../Models/user.model");
const generateUID = require("../automatic/uidgeneration");
const { assignDefaultPermissions } = require("../utils/Onboardingdefaults.utils");
const { canOnboardUser, incrementActiveUserCount } = require("../utils/Licensecheck");
const { prepareNewContractor } = require("../utils/contractor.utils");
const { contractorPermissionOverrides, bootstrapContractor } = require("../utils/contractorFlow.utils");

const APPLY = process.argv.includes("--apply");

const ORG_ID = "6ac38d61c192ceaad19593a6";
const ADMIN = { id: "6ac38f9d2909ebc457572051", model: "Admin", name: "Aditya Mishra" };
const PASSWORD = "Contractor@123";

const ymd = (offsetDays) =>
  new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

const CONTRACTORS = [
  {
    empid: "CON001",
    f_name: "Rohit",
    l_name: "Sharma",
    work_email: "rohit.contractor@example.com",
    gender: "male",
    personal_contact: "9000000001",
    e_contact: "9000000002",
    pan_number: "ABCPS1234K",
    department: "ENG",
    designation: "Frontend Consultant",
    office_location: "Bareilly",
    Under_manager: "6ac3974d2909ebc457573f8f",
    contract: {
      contractorKind: "individual",
      startDate: ymd(0),
      endDate: ymd(180),
      rateType: "hourly",
      rate: 800,
      tdsPercent: 10,
      scope: "Build and maintain React screens for the HRMS frontend.",
    },
  },
  {
    empid: "CON002",
    f_name: "Neha",
    l_name: "Verma",
    work_email: "neha.contractor@example.com",
    gender: "female",
    personal_contact: "9000000003",
    e_contact: "9000000004",
    pan_number: "ABCPV5678L",
    department: "BPO",
    designation: "QA Consultant",
    office_location: "Bareilly",
    Under_manager: "6ac398de2909ebc457574789",
    contract: {
      contractorKind: "agency",
      vendorName: "BrightEdge Services",
      gstNumber: "09ABCDE1234F1Z5",
      startDate: ymd(0),
      endDate: ymd(180),
      rateType: "monthly",
      rate: 60000,
      tdsPercent: 10,
      scope: "Manual and regression testing for customer support tooling.",
    },
  },
];

const onboard = async (c) => {
  const prepared = prepareNewContractor({ contract: c.contract, pan_number: c.pan_number });
  if (prepared.error) {
    console.log(`  SKIP ${c.empid}: ${prepared.error}`);
    return;
  }

  const exists = await User.findOne({
    $or: [{ empid: c.empid }, { organisation_id: ORG_ID, work_email: c.work_email }],
  })
    .select("_id empid")
    .lean();
  if (exists) {
    console.log(`  SKIP ${c.empid}: already exists (${exists.empid})`);
    return;
  }

  console.log(`  ${APPLY ? "CREATE" : "WOULD CREATE"} ${c.empid} ${c.f_name} ${c.l_name} (${c.contract.rateType}, ${c.contract.startDate} to ${c.contract.endDate})`);
  if (!APPLY) return;

  const license = await canOnboardUser(ORG_ID);
  if (!license.allowed) {
    console.log(`  STOP ${c.empid}: ${license.message}`);
    return;
  }

  const uid = await generateUID(c.department, ORG_ID);
  const user = await User.create({
    organisation_id: ORG_ID,
    empid: c.empid,
    uid,
    workerType: "contractor",
    contract: prepared.contract,
    department: c.department,
    Under_manager: c.Under_manager,
    f_name: c.f_name,
    l_name: c.l_name,
    work_email: c.work_email,
    password: PASSWORD,
    gender: c.gender,
    personal_contact: c.personal_contact,
    e_contact: c.e_contact,
    pan_number: c.pan_number,
    designation: c.designation,
    office_location: c.office_location,
    country: "India",
    role: "employee",
    is_fresher: false,
    isverified: true,
    date_of_joining: new Date(),
  });

  await assignDefaultPermissions(
    user._id,
    "employee",
    ORG_ID,
    ADMIN.id,
    ADMIN.model,
    null,
    contractorPermissionOverrides()
  );
  await incrementActiveUserCount(ORG_ID);
  await bootstrapContractor({ contractor: user, actor: ADMIN });

  console.log(`  DONE ${c.empid}: uid ${uid}, verified, checklist + contract + NDA issued`);
};

const run = async () => {
  await mongoose.connect(process.env.LINK, { family: 4, serverSelectionTimeoutMS: 8000 });
  console.log(APPLY ? "APPLY mode" : "DRY RUN (add --apply to create)");
  for (const c of CONTRACTORS) {
    await onboard(c);
  }
  if (APPLY) {
    console.log(`\nLogin password for both: ${PASSWORD}`);
    console.log("Emails: " + CONTRACTORS.map((c) => c.work_email).join(", "));
  }
  await mongoose.disconnect();
};

run().catch(async (err) => {
  console.error(err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});