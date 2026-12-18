const mongoose = require("mongoose");
const { resolveHistoryActor } = require("./leaveHistory.plugin");

/**
 * Timesheet status history ("delivery tracker") plugin.
 *
 * Same idea as leaveHistory.plugin.js, adapted to the Timesheet schema
 * (currentHandler / approved_by / rejected_by instead of directed_to etc.).
 *
 * Adds `statusHistory` to the Timesheet schema and, on every save() that
 * changes the status / current handler, appends ONE entry:
 *
 *   applied        -> submitted (and who it first went to)
 *   forwarded      -> a person forwarded it to the next approver
 *   auto_forwarded -> the escalation job forwarded it (set doc.$locals.autoForward)
 *   approved / rejected -> final decision by a person
 *   recalled       -> owner pulled it back to draft
 *
 * Each entry stores the person's *name* and role (not only ids) so the UI can
 * show "Approved by Rahul Sharma (Manager) · 14 Dec, 3:42 PM".
 * History can never block a save: every failure is swallowed.
 */

const ACTIONS = [
  "applied",
  "forwarded",
  "auto_forwarded",
  "approved",
  "rejected",
  "recalled",
];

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

const actorFields = (prefix, actor) => ({
  [`${prefix}Id`]: actor?.id || null,
  [`${prefix}Model`]: actor?.model || null,
  [`${prefix}Name`]: actor?.name || null,
  [`${prefix}Role`]: actor?.role || null,
});

const sameEntry = (a, b) =>
  a &&
  b &&
  a.action === b.action &&
  a.status === b.status &&
  String(a.toId || "") === String(b.toId || "") &&
  String(a.byId || "") === String(b.byId || "");

function timesheetHistoryPlugin(schema) {
  schema.add({ statusHistory: { type: [historyEntrySchema], default: [] } });

  schema.pre("save", async function () {
    try {
      if (this.$locals?.skipHistory) return;

      const isNew = this.isNew;
      const status = this.status || "";
      const isPending = status.startsWith("pending_");
      const isApproved = status === "approved";
      const isRejected = status === "rejected";
      const isDraft = status === "draft";

      if (isNew && isDraft) return; // brand-new draft: nothing to track yet
      if (
        !isNew &&
        !this.isModified("status") &&
        !this.isModified("currentHandler")
      ) {
        return;
      }
      if (!isNew && !(isPending || isApproved || isRejected || isDraft)) return;

      const history = this.statusHistory;

      // Who is it sitting with now?
      const handlerTarget = async () => {
        if (this.currentHandler) {
          return resolveHistoryActor(
            this.currentHandler,
            this.currentHandlerModel,
          );
        }
        if (status === "pending_superadmin" && this.organisation_id) {
          return resolveHistoryActor(this.organisation_id, "SuperAdmin");
        }
        return null;
      };

      const ownerActor = async () => {
        const ownerId =
          this.owner && this.owner._id ? this.owner._id : this.owner;
        const a = await resolveHistoryActor(ownerId, this.owner_model);
        // Fallback: name captured from the logged-in user when the DB lookup finds none.
        if (!a.name && this.$locals?.submitterName)
          a.name = this.$locals.submitterName;
        return a;
      };

      // ── decide the action ───────────────────────────────────────────────
      let entry;

      if (isApproved && this.approved_by) {
        entry = await (async () => {
          const by = await resolveHistoryActor(
            this.approved_by,
            this.approved_by_model,
          );
          const remark =
            typeof this.remarks === "string" ? this.remarks.trim() : "";
          return {
            action: "approved",
            status,
            ...actorFields("by", by),
            note: remark || null,
            auto: false,
            at: new Date(),
          };
        })();
      } else if (isRejected) {
        const by = await resolveHistoryActor(
          this.rejected_by,
          this.rejected_by_model,
        );
        const remark =
          typeof this.remarks === "string" ? this.remarks.trim() : "";
        entry = {
          action: "rejected",
          status,
          ...actorFields("by", by),
          note: remark || null,
          auto: false,
          at: new Date(),
        };
      } else if (isDraft) {
        entry = {
          action: "recalled",
          status,
          ...actorFields("by", await ownerActor()),
          auto: false,
          at: new Date(),
        };
      } else if (isApproved) {
        // Approved on submit because nobody is above the submitter.
        entry = {
          action: "applied",
          status,
          ...actorFields("by", await ownerActor()),
          note: "No approver required - auto-approved",
          auto: false,
          at: this.submitted_at || new Date(),
        };
      } else if (this.$locals?.autoForward) {
        const chain = this.handlerChain || [];
        const fromId = chain.length ? chain[chain.length - 1] : null;
        const from = fromId ? await resolveHistoryActor(fromId) : null;
        const windowText =
          this.$locals.autoForward.windowText || "the allowed time";
        entry = {
          action: "auto_forwarded",
          status,
          ...actorFields("by", {
            id: null,
            model: "System",
            name: "System (Auto-forward)",
            role: "System",
          }),
          ...actorFields("to", await handlerTarget()),
          note: from?.name
            ? `No action from ${from.name} for ${windowText}`
            : `No action for ${windowText}`,
          auto: true,
          at: new Date(),
        };
      } else if (
        this.isModified("handlerChain") &&
        (this.handlerChain || []).length > 0
      ) {
        // Forward pushes the forwarder's id onto handlerChain; submit resets it to [].
        const chain = this.handlerChain;
        const from = await resolveHistoryActor(chain[chain.length - 1]);
        entry = {
          action: "forwarded",
          status,
          ...actorFields("by", from),
          ...actorFields("to", await handlerTarget()),
          auto: false,
          at: new Date(),
        };
      } else {
        entry = {
          action: "applied",
          status,
          ...actorFields("by", await ownerActor()),
          ...actorFields("to", await handlerTarget()),
          auto: false,
          at: this.submitted_at || new Date(),
        };
      }

      // Legacy timesheet (created before history existed): synthesize "applied".
      if (
        !isNew &&
        history.length === 0 &&
        !["applied", "recalled"].includes(entry.action)
      ) {
        const first = this.handlerChain && this.handlerChain[0];
        const firstTarget = first ? await resolveHistoryActor(first) : null;
        history.push({
          action: "applied",
          status: "pending",
          ...actorFields("by", await ownerActor()),
          ...actorFields("to", firstTarget),
          auto: false,
          at: this.submitted_at || this.createdAt || new Date(),
        });
      }

      if (sameEntry(history[history.length - 1], entry)) return;
      history.push(entry);
    } catch (err) {
      console.error(
        "[timesheetHistory] could not record history:",
        err.message,
      );
    }
  });
}

module.exports = {
  timesheetHistoryPlugin,
  timesheetHistoryEntrySchema: historyEntrySchema,
};
