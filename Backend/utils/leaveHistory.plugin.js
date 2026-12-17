const mongoose = require("mongoose");

/**
 * Leave status history ("delivery tracker") plugin.
 *
 * Adds `statusHistory` to a leave schema and, on every save() that changes the
 * status / current handler, appends one entry:
 *
 *   applied    -> request submitted (and who it first went to)
 *   forwarded  -> a person forwarded it to the next approver
 *   auto_forwarded -> the system auto-forwarded it (added by the escalation job)
 *   approved / rejected -> a final decision by someone
 *
 * Each entry stores the person's *name* and role (not only ids) so the UI can
 * show "Approved by Rahul Sharma (Admin) · 14 Dec, 3:42 PM" like a courier
 * tracking page. History can never block a save: every failure is swallowed.
 */

const ACTIONS = ["applied", "forwarded", "auto_forwarded", "approved", "rejected"];

const historyEntrySchema = new mongoose.Schema(
  {
    action: { type: String, enum: ACTIONS, required: true },
    status: { type: String, default: "" },

    byId: { type: mongoose.Schema.Types.ObjectId, default: null },
    byModel: { type: String, default: null },
    byName: { type: String, default: null },
    byRole: { type: String, default: null },

    toId: { type: mongoose.Schema.Types.ObjectId, default: null },
    toModel: { type: String, default: null },
    toName: { type: String, default: null },
    toRole: { type: String, default: null },

    note: { type: String, default: null },
    auto: { type: Boolean, default: false },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const getModels = () => ({
  User: require("../Models/user.model"),
  Manager: require("../Models/manager.model"),
  Admin: require("../Models/Admin.model"),
  SuperAdmin: require("../Models/superadmin.model"),
});

const roleLabel = (model, doc) => {
  if (model === "User") return "Employee";
  if (model === "SuperAdmin") return "Super Admin";
  if (model === "Admin") {
    return doc?.reporting_manager_model === "Admin" ? "Co-Admin" : "Admin";
  }
  return model || null;
};

const fullName = (doc, model) => {
  if (!doc) return null;
  const n = `${doc.f_name || ""} ${doc.l_name || ""}`.trim();
  if (n) return n;
  if (model === "SuperAdmin") return doc.organisation_name || "Super Admin";
  return null;
};

const suffixModel = (status = "") => {
  if (status.endsWith("_superadmin")) return "SuperAdmin";
  if (status.endsWith("_admin") || status.endsWith("_coadmin")) return "Admin";
  if (status.endsWith("_manager") || status.endsWith("_reporting_manager")) {
    return "Manager";
  }
  return null;
};

/**
 * Resolves `{ id, model, name, role }` for any person id. `hintModel` is tried
 * first; the remaining models are fallbacks because some legacy rows don't
 * store the model next to the id.
 */
const resolveHistoryActor = async (id, hintModel) => {
  if (!id) return { id: null, model: hintModel || null, name: null, role: null };
  try {
    const models = getModels();
    const order = [hintModel, "Manager", "Admin", "User", "SuperAdmin"].filter(
      (m, i, arr) => m && models[m] && arr.indexOf(m) === i,
    );
    for (const m of order) {
      const select =
        m === "SuperAdmin"
          ? "f_name l_name organisation_name"
          : m === "Admin"
            ? "f_name l_name reporting_manager_model"
            : "f_name l_name";
      const doc = await models[m].findById(id).select(select).lean();
      if (doc) {
        return { id, model: m, name: fullName(doc, m), role: roleLabel(m, doc) };
      }
    }
  } catch (_) {
    /* history must never break the caller */
  }
  return { id, model: hintModel || null, name: null, role: roleLabel(hintModel) };
};

const actorFields = (prefix, actor) => ({
  [`${prefix}Id`]: actor?.id || null,
  [`${prefix}Model`]: actor?.model || null,
  [`${prefix}Name`]: actor?.name || null,
  [`${prefix}Role`]: actor?.role || null,
});

/** Entry used by the auto-escalation job (which writes via findOneAndUpdate). */
const buildAutoForwardEntry = ({ from, to, windowText, status }) => ({
  action: "auto_forwarded",
  status,
  ...actorFields("by", {
    id: null,
    model: "System",
    name: "System (Auto-forward)",
    role: "System",
  }),
  ...actorFields("to", to),
  note: from?.name
    ? `No action from ${from.name} for ${windowText}`
    : `No action for ${windowText}`,
  auto: true,
  at: new Date(),
});

const sameEntry = (a, b) =>
  a &&
  b &&
  a.action === b.action &&
  a.status === b.status &&
  String(a.toId || "") === String(b.toId || "") &&
  String(a.byId || "") === String(b.byId || "");

function leaveHistoryPlugin(schema, { applicantField, applicantModel }) {
  schema.add({ statusHistory: { type: [historyEntrySchema], default: [] } });

  schema.pre("save", async function () {
    try {
      const isNew = this.isNew;
      const status = this.status || "";
      const isApproved = status.startsWith("approved_");
      const isRejected = status.startsWith("rejected_");

      if (!isNew) {
        const statusChanged = this.isModified("status");
        const handlerChanged = this.isModified("directed_to");
        if (!statusChanged && !handlerChanged) return;
        if (!isApproved && !isRejected && !handlerChanged) return;
      }

      const history = this.statusHistory;
      const applicantId = this[applicantField];

      const handlerTarget = async () => {
        if (this.directed_to) {
          return resolveHistoryActor(this.directed_to, this.directed_to_model);
        }
        if (status.endsWith("_superadmin") && this.organisation_id) {
          return resolveHistoryActor(this.organisation_id, "SuperAdmin");
        }
        return null;
      };

      const applicantActor = async () => {
        const actor = await resolveHistoryActor(applicantId, applicantModel);
        return { ...actor, name: this.applicantName || actor.name };
      };

      // Legacy leave (created before history existed): synthesize "applied".
      if (!isNew && history.length === 0) {
        const first = this.handlerChain && this.handlerChain[0];
        const firstTarget = first ? await resolveHistoryActor(first) : null;
        history.push({
          action: "applied",
          status: "pending",
          ...actorFields("by", await applicantActor()),
          ...actorFields("to", firstTarget),
          auto: false,
          at: this.createdAt || new Date(),
        });
      }

      let entry;
      if (isNew) {
        entry = {
          action: "applied",
          status,
          ...actorFields("by", await applicantActor()),
          ...actorFields("to", await handlerTarget()),
          auto: false,
          at: this.createdAt || new Date(),
        };
      } else if (isApproved || isRejected) {
        const byId =
          (isApproved ? this.approvedBy : this.rejectedBy) || this.directed_to;
        const hint =
          (isApproved ? this.approvedByModel : this.rejectedByModel) ||
          this.directed_to_model ||
          suffixModel(status);
        const by =
          hint === "SuperAdmin" && !byId
            ? await resolveHistoryActor(this.organisation_id, "SuperAdmin")
            : await resolveHistoryActor(byId, hint);
        const remark = typeof this.remarks === "string" ? this.remarks.trim() : "";
        entry = {
          action: isApproved ? "approved" : "rejected",
          status,
          ...actorFields("by", by),
          note: remark && !/^(approved|rejected) by/i.test(remark) ? remark : null,
          auto: false,
          at: new Date(),
        };
      } else {
        const chain = this.handlerChain || [];
        const chainLast = chain.length ? chain[chain.length - 1] : null;
        const fromId = chainLast || this.forwardedBy;
        const from = await resolveHistoryActor(
          fromId,
          !chainLast && this.forwardedBy ? "Admin" : undefined,
        );
        entry = {
          action: "forwarded",
          status,
          ...actorFields("by", from),
          ...actorFields("to", await handlerTarget()),
          auto: false,
          at: new Date(),
        };
      }

      if (sameEntry(history[history.length - 1], entry)) return;
      history.push(entry);
    } catch (err) {
      console.error("[leaveHistory] could not record history:", err.message);
    }
  });
}

module.exports = {
  leaveHistoryPlugin,
  resolveHistoryActor,
  buildAutoForwardEntry,
  historyEntrySchema,
};
