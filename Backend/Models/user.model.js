const mongoose = require("mongoose");
const bcrypt = require("bcrypt");

const userSchema = new mongoose.Schema(
  {
    empid: {
      type: String,
      required: true,
      unique: true,
    },

    organisation_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SuperAdmin",
      required: true,
    },

    profile_image: {
      type: String,
    },

    uid: {
      type: String,
      required: [true, "UID is required"],
    },

    department: {
      type: String,
      required: [true, "Department is required"],
      trim: true,
    },

    Under_manager: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Manager",
      default: null,
    },

    // NEW: Team Lead assigned to this employee
    teamLeadId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    f_name: {
      type: String,
      required: [true, "First name is required"],
    },

    l_name: {
      type: String,
      default: "",
      trim: true,
    },

    work_email: {
      type: String,
      required: [true, "Email is required"],
      lowercase: true,
      trim: true,
    },

    gender: {
      type: String,
      enum: ["male", "female"],
      required: [true, "Gender is required"],
    },

    marital_status: {
      type: String,
      enum: ["single", "married", "divorced"],
      default: "single",
    },

    password: {
      type: String,
      required: [true, "Password is required"],
    },

    personal_contact: {
      type: String,
      required: [true, "Phone number is required"],
    },

    e_contact: {
      type: String,
      required: [true, "Emergency contact is required"],
    },

    aadhaar_number: { type: String },
    pan_number: { type: String },
    address: { type: String },
    city: { type: String },
    state: { type: String },
    pincode: { type: String },
    country: { type: String },

    role: {
      type: String,
      default: "employee",
    },

    // NEW: Employee sub-role
    employeeType: {
      type: String,
      enum: ["Regular Employee", "Team Lead", "Manager"],
      default: "Regular Employee",
    },
    isTeamLead: {
      type: Boolean,
      default: false
    },

    workerType: {
      type: String,
      enum: ["employee", "contractor"],
      default: "employee",
    },

    contract: {
      contractorKind: { type: String, enum: ["individual", "agency"] },
      vendorName: { type: String, trim: true },
      gstNumber: { type: String, trim: true, uppercase: true },
      startDate: { type: Date },
      endDate: { type: Date },
      rateType: { type: String, enum: ["hourly", "daily", "monthly", "fixed"] },
      rate: { type: Number, min: 0 },
      currency: { type: String },
      tdsPercent: { type: Number, min: 0, max: 30 },
      scope: { type: String, trim: true },
      status: {
        type: String,
        enum: ["active", "expired", "terminated", "converted"],
      },
      alertsSent: { type: [Number], default: undefined },
      convertedAt: { type: Date },
      history: {
        type: [
          {
            startDate: Date,
            endDate: Date,
            rateType: String,
            rate: Number,
            scope: String,
            note: String,
            renewedAt: { type: Date, default: Date.now },
            renewedBy: { type: mongoose.Schema.Types.ObjectId },
            renewedByModel: String,
          },
        ],
        default: undefined,
      },
    },

    designation: {
      type: String,
      required: [true, "Designation is required"],
    },

    office_location: {
      type: String,
      required: [true, "Office location is required"],
      trim: true,
      validate: {
        validator: function (value) {
          return (
            typeof value === "string" &&
            value.trim().length > 0 &&
            value.length <= 100
          );
        },
        message:
          "Office location must be a valid, non-empty location name (max 100 characters)",
      },
    },

    shift: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Shift",
      default: null,
    },

    is_fresher: { type: Boolean, default: true },
    total_experience: { type: Number, default: 0 },
    previous_company: { type: String },
    previous_designation: { type: String },
    bank_name: { type: String },
    account_holder_name: { type: String },
    account_number: { type: String },
    ifsc_code: { type: String },
    resume: { type: String },
    aadhaar_card: { type: String },
    pan_card: { type: String },
    experience_letter: { type: String },

    status: {
      type: String,
      enum: ["active", "inactive"],
      default: "active",
    },

    working_status: {
      type: String,
      enum: ["working", "resigned", "fired", "terminated"],
      default: "working",
    },

    noticePeriod: {
      active: { type: Boolean, default: false },
      exitType: {
        type: String,
        enum: ["resigned", "fired", "terminated", null],
        default: null,
      },
      months: { type: Number, default: null },
      initiatedOn: { type: Date, default: null },
      lastWorkingDay: { type: Date, default: null },
      initiatedBy: { type: mongoose.Schema.Types.ObjectId, default: null },
      initiatedByModel: {
        type: String,
        enum: ["Admin", "SuperAdmin", null],
        default: null,
      },
    },

    isFirstLogin: { type: Boolean, default: true },
    passwordupdatedAt: { type: Date, default: Date.now },
    isverified: { type: Boolean, default: false },
    date_of_joining: { type: Date, default: null },
    date_of_birth: { type: Date, default: null },

    lastBirthdayWishYear: { type: Number, default: null },
  },
  { timestamps: true },
);

userSchema.index({ uid: 1, organisation_id: 1 }, { unique: true });
userSchema.index({ work_email: 1, organisation_id: 1 }, { unique: true });
userSchema.index({ Under_manager: 1, status: 1 });
userSchema.index({ teamLeadId: 1, status: 1 });
userSchema.index({ department: 1, status: 1 });
userSchema.index({ status: 1 });
userSchema.index({ organisation_id: 1 });
userSchema.index({ organisation_id: 1, workerType: 1 });
userSchema.index({ office_location: 1 });

userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;
  this.password = await bcrypt.hash(this.password, 10);
});

userSchema.methods.isValidPassword = async function (password) {
  return await bcrypt.compare(password, this.password);
};

// Onboarding hand-off
userSchema.pre("save", function () {
  this.$locals.__wasNew = this.isNew;
});

userSchema.post("save", function (doc) {
  if (doc.$locals && doc.$locals.__wasNew) {
    doc.$locals.__wasNew = false;
    require("../utils/Onboardingteams.utils").scheduleOnboardingTeamNotice(
      "User",
      doc._id,
    );
  }
});

module.exports = mongoose.model("User", userSchema);
