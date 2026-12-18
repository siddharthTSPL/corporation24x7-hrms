// Recomputes TODAY's status for records closed by FaceCheckoutAll.js, using the same rule as face check-out.
//   dry run : node scripts/FixTodayStatus.js
//   apply   : node scripts/FixTodayStatus.js --apply
const path = require("path");
const mongoose = require("mongoose");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const Attendance = require("../Models/attendance.model");
const Shift = require("../Models/shift.model");
const { calculateFaceStatus } = require("../utils/shift.utils");
const { applyLatePenaltyToStatus } = require("../utils/Laterule.utils");
const { startOfISTDay } = require("../utils/Istdate.utils");

const APPLY = process.argv.includes("--apply");

const run = async () => {
  if (typeof calculateFaceStatus !== "function" || typeof applyLatePenaltyToStatus !== "function") {
    return console.log("Status functions not found in utils. Nothing done.");
  }

  const logs = await mongoose.connection.collection("attendance_admin_corrections_log")
    .find({ action: "face_checkout_added", date: startOfISTDay(new Date()) }).toArray();
  console.log("Records:", logs.length, APPLY ? "(APPLY)" : "(dry run)");

  for (const log of logs) {
    const a = await Attendance.findById(log.attendanceId).lean();
    if (!a || !a.checkIn || !a.checkOut) continue;
    const shift = await Shift.findById(a.shift).lean();
    if (!shift) { console.log(String(a._id), "shift not found, skipped"); continue; }

    const minutes = Math.floor((a.checkOut - a.checkIn) / 60000);
    const status = applyLatePenaltyToStatus(a, calculateFaceStatus(minutes, shift));
    console.log(String(a.employee), {
      shift: `${shift.startTime}-${shift.endTime}`, minutes,
      isLate: a.isLate, lateCountInMonth: a.lateCountInMonth, latePenalty: a.latePenalty,
      current: a.status, correct: status,
    });

    if (APPLY && status !== a.status) {
      await Attendance.updateOne({ _id: a._id }, { $set: { status } });
      console.log("  updated");
    }
  }
};

mongoose
  .connect(process.env.LINK)
  .then(run)
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e.message);
    process.exit(1);
  });