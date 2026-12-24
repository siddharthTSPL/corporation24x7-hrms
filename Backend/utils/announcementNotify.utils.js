const Usermodel = require("../Models/user.model");
const Managermodel = require("../Models/manager.model");
const AdminModel = require("../Models/Admin.model");
const SuperAdminModel = require("../Models/superadmin.model");
const { createBulkNotifications } = require("./Notification.utils");

// Announcement audience -> which people get the bell notification.
//   employees -> employees only
//   managers  -> managers only
//   all       -> employees + managers + admins (+ the super admin when an admin posted it)
// Where each role lands when they click the notification.
const LINKS = {
  User: "/announcement-employee",
  Manager: "/announcement-manager",
  Admin: "/announcement",
  SuperAdmin: "/superadmin-announcements",
};

const ACTIVE = { status: "active", working_status: "working" };

const trimMessage = (text = "") => {
  const t = String(text).replace(/\s+/g, " ").trim();
  return t.length > 200 ? `${t.slice(0, 197)}...` : t;
};

/**
 * Creates the in-app (bell) notification for a new announcement. Safe to call
 * without awaiting: it never throws, so a notification problem can never make
 * the announcement itself fail. Delivery is live, because every notification
 * is pushed over Socket.IO by the post-save hooks in Notification.model.js.
 */
const notifyAnnouncement = async ({ announcement, creatorId, creatorModel }) => {
  try {
    if (!announcement) return;
    const org = announcement.organisation_id;
    const audience = announcement.audience || "all";
    const wantsEmployees = audience === "employees" || audience === "all";
    const wantsManagers = audience === "managers" || audience === "all";
    const wantsAdmins = audience === "all";

    const orgFilter = { organisation_id: org, ...ACTIVE };
    const [employees, managers, admins] = await Promise.all([
      wantsEmployees ? Usermodel.find(orgFilter).select("_id").lean() : [],
      wantsManagers ? Managermodel.find(orgFilter).select("_id").lean() : [],
      wantsAdmins ? AdminModel.find(orgFilter).select("_id").lean() : [],
    ]);

    // group by role so each one gets a link to its own announcement page
    const groups = [
      { model: "User", ids: employees.map((d) => d._id) },
      { model: "Manager", ids: managers.map((d) => d._id) },
      { model: "Admin", ids: admins.map((d) => d._id) },
    ];
    // super admin: only when somebody else (an admin) posted it
    if (wantsAdmins && creatorModel !== "SuperAdmin") {
      const sa = await SuperAdminModel.findById(org).select("_id").lean();
      if (sa) groups.push({ model: "SuperAdmin", ids: [sa._id] });
    }

    const title = `New Announcement: ${announcement.title}`;
    const message = trimMessage(announcement.message);
    const priority = ["low", "medium", "high"].includes(announcement.priority)
      ? announcement.priority
      : "medium";

    for (const g of groups) {
      // never notify the person who posted it
      const recipients = g.ids
        .filter((id) => !(creatorModel === g.model && String(id) === String(creatorId)))
        .map((id) => ({ recipientModel: g.model, recipientId: id }));
      if (!recipients.length) continue;

      await createBulkNotifications({
        recipients,
        organisation_id: org,
        type: "announcement",
        title,
        message,
        link: LINKS[g.model],
        priority,
        createdBy: creatorId,
        createdByModel: creatorModel,
        meta: { announcementId: String(announcement._id), audience },
      });
    }
  } catch (err) {
    console.error("[announcement notify] failed:", err && err.stack ? err.stack : err);
  }
};

module.exports = { notifyAnnouncement };
