import { Link, useLocation, useNavigate } from "react-router-dom";
import { useState } from "react";
import { useEffect } from "react";
import React from "react";
import talent from "../assets/Talent.png";
import TechTorchLogo from "../../src/assets/TechTorchLogo.png";
import {
  FaTrophy,
  FaChartBar,
  FaHome,
  FaCalendarAlt,
  FaBullhorn,
  FaFileAlt,
  FaFolder,
  FaCog,
  FaSignOutAlt,
  FaUsers,
  FaBuilding,
  FaChevronDown,
  FaBars,
  FaTimes,
  FaShieldAlt,
  FaUsersCog,
  FaLock,
  FaFileInvoiceDollar,
  FaFileSignature,
  FaClipboardCheck,
  FaConciergeBell,
  FaMapMarkedAlt,
  FaFileContract,
  FaBusinessTime,
  FaUserCheck, // NEW: Face Attendance icon
  FaRegFolderOpen, // NEW: Team Documents icon
  FaBookOpen, // NEW: My Policies icon
  FaUserTie,
} from "react-icons/fa";
import { useAuth } from "../auth/store/getmeauth/getmeauth";
import { useAdminLogout } from "../auth/server-state/adminauth/adminauth.hook";
import { useLogoutManager } from "../auth/server-state/manager/managerauth/managerauth.hook";
import { useLogoutUser } from "../auth/server-state/employee/employeeauth/employeeauth.hook";
import { useLogoutSuperAdmin } from "../auth/server-state/superadmin/auth/suauth.hook";
import { usePermissionStore } from "../auth/store/permission/permissionStore";
import { usePlanFeatures } from "../auth/server-state/planFeature/planFeature.hook";
import {
  useUnreadCountByType,
  useMarkTypeAsRead,
} from "../auth/server-state/notification/notification.hook";
import {
  usePendingApprovals,
  usePendingFixRequests,
} from "../auth/server-state/timesheet/timesheet.hook";
import { clearAgentToken } from "../pages/utils/Desktopagent";
import HelpTour from "./help/HelpTour";
import FloatingHelp from "./help/Floatinghelp";
import TechnicalSupportModal from "./help/TechnicalSupportModal";
import DocumentationModal from "./help/Documentationmodal";
import {
  checkoutFieldDuty,
  getMyFieldDuty,
} from "../auth/api/fieldOperations/fieldOperations.api";

const superAdminMenu = [
  {
    name: "Rewards Admin",
    path: "/gamification-admin",
    gamificationGate: true,
    icon: <FaTrophy />,
    blurb:
      "Configure points, run challenges and seasons, approve reward redemptions and see engagement.",
  },

  {
    name: "Dashboard",
    path: "/superadmin-dashboard",
    icon: <FaHome />,
    blurb:
      "Overview of every organisation — usage, activity, and platform health.",
  },
  {
    name: "Organisations",
    path: "/superadmin-organisations",
    icon: <FaBuilding />,
    blurb: "Onboard organisations and manage their TorchX Talent access.",
  },
  {
    name: "Self Service Portal",
    path: "/self-service",
    icon: <FaConciergeBell />,
    blurb:
      "Org-wide leave, reimbursement, document, and ticket activity in one place.",
  },
  {
    name: "Announcements",
    path: "/superadmin-announcements",
    icon: <FaBullhorn />,
    blurb: "Broadcast announcements across all organisations.",
  },
  {
    name: "Leaves",
    path: "/superadmin-leaves",
    icon: <FaCalendarAlt />,
    blurb: "See and manage leave requests across every organisation.",
  },
  {
    name: "Reviews",
    path: "/superadmin-reviews",
    icon: <FaClipboardCheck />,
    blurb: "Monitor performance reviews raised across organisations.",
    planFeature: "review",
  },
  {
    name: "Asset Management",
    path: "/superadmin-asset-management",
    icon: <FaFolder />,
    blurb: "Track company assets — assign, revoke, and view history.",
    planFeature: "asset",
  },
  {
    name: "Team Documents",
    path: "/superadmin-documents",
    icon: <FaRegFolderOpen />,
    blurb: "Access documents uploaded by teams across organisations.",
  },
  {
    name: "Timesheet",
    path: "/superadmin-timesheet",
    icon: <FaLock />,
    blurb: "Review logged hours and timesheets, org-wide.",
    planFeature: "timesheet",
  },
  {
    name: "TorchX Management",
    path: "/superadmin-management",
    icon: <FaUsersCog />,
    blurb: "Manage TorchX product access and licensing per organisation.",
  },
  {
    name: "Payroll",
    path: "/superadmin-payroll",
    icon: <FaFileInvoiceDollar />,
    blurb: "Oversee payroll runs across every organisation.",
  },
  {
    name: "Reports & Analytics",
    path: "/reports",
    icon: <FaChartBar />,
    blurb:
      "Generate HR, attendance, leave, payroll, timesheet and expense reports and export them to Excel.",
    permissionGroup: ["reports.can_view_reports"],
  },
  {
    name: "Reimbursements",
    path: "/superadmin-reimbursement",
    icon: <FaFileSignature />,
    blurb:
      "Review reimbursement claims raised by admins, and see every claim org-wide.",
  },
  {
    name: "Overtime",
    path: "/overtime",
    icon: <FaBusinessTime />,
    blurb:
      "Review overtime requests from your team and send approved hours to payroll.",
  },
  {
    name: "Recruitment",
    path: "/superadmin-recruitment",
    icon: <FaUsersCog />,
    blurb:
      "Review hiring requisitions, manage candidates and interviews, and approve offer letters.",
    planFeature: "recruitment",
  },
  {
    name: "TorchX Voice",
    path: "/superadmin-complaints",
    icon: <FaShieldAlt />,
    blurb: "Handle support tickets raised by admins, managers, and employees.",
    planFeature: "tickets",
  },
  {
    name: "Settings",
    path: "/superadmin-settings",
    icon: <FaCog />,
    blurb: "Configure platform-wide settings and preferences.",
  },
  {
    name: "Policy Management",
    path: "/superadmin-policy-management",
    icon: <FaFileContract />,
    blurb: "Create, publish, and track acknowledgement of company policies.",
  },
  {
    name: "My Policies",
    path: "/my-policies",
    icon: <FaBookOpen />,
    blurb: "Read and acknowledge policies published by your admins.",
  },
  {
    name: "Field Operations",
    path: "/field-operations",
    icon: <FaMapMarkedAlt />,
    blurb: "Set up field teams and monitor live duty locations and visits.",
    fieldGate: "admin",
  },
  {
    name: "Training Management",
    path: "/superadmin-training",
    icon: <FaClipboardCheck />,
    blurb:
      "Read training assignments, approval history and certificate records for your organisation.",
  },
];

const adminMenu = [
  {
    name: "Recognition & Rewards",
    path: "/gamification",
    gamificationGate: true,
    icon: <FaTrophy />,
    blurb:
      "Track goals and XP, recognise colleagues, see leaderboards and redeem rewards.",
  },
  {
    name: "Rewards Admin",
    path: "/gamification-admin",
    gamificationGate: true,
    icon: <FaTrophy />,
    blurb:
      "Configure points, run challenges and seasons, approve reward redemptions and see engagement.",
  },

  {
    name: "Dashboard",
    path: "/dashboard",
    icon: <FaHome />,
    blurb:
      "Your organisation's overview — headcount, attendance, and activity.",
  },

  {
    name: "Onboarding",
    path: "/employee",
    icon: <FaUsers />,
    blurb: "Add and manage employees and managers.",
  },
  {
    name: "Self Service Portal",
    path: "/self-service",
    icon: <FaConciergeBell />,
    blurb:
      "Apply leave, submit claims, manage documents, and raise tickets — all in one place.",
    permissionGroup: ["navigation.can_view_self_service"],
  },
  {
    name: "Announcement",
    path: "/announcement",
    icon: <FaBullhorn />,
    blurb: "Create and publish announcements for your organisation.",
    permissionGroup: [
      "announcements.can_view_announcements",
      "announcements.can_create_announcement",
      "announcements.can_edit_announcement",
      "announcements.can_delete_announcement",
    ],
    pageStep: {
      selector: '[data-tour="announcement-create"]',
      title: "Creating an announcement",
      content:
        "Click here to write a new announcement. Once published, it's instantly visible to your managers and employees.",
    },
  },
  {
    name: "Review",
    path: "/review-admin",
    icon: <FaClipboardCheck />,
    blurb: "Run and track performance reviews for your team.",
    planFeature: "review",
  },
  {
    name: "Leave",
    path: "/leave-admin",
    icon: <FaCalendarAlt />,
    blurb: "Approve or reject leave requests from managers and employees.",
    pageStep: {
      selector: '[data-tour="leave-tabs"]',
      title: "Managing leave",
      content:
        "Use these tabs to review pending requests, check your own leave balance, or apply for your own leave and WFH.",
    },
  },
  {
    name: "Organisation",
    path: "/organisation",
    icon: <FaBuilding />,
    blurb: "View your organisation's structure and org chart.",
  },
  {
    name: "Asset Management",
    path: "/admin-asset-management",
    icon: <FaFolder />,
    blurb: "Assign, revoke, and track company assets.",
    planFeature: "asset",
  },
  {
    name: "Face Attendance",
    path: "/face-enrollment",
    icon: <FaUserCheck />,
    blurb: "Enroll employee faces for kiosk-based attendance.",
  },
  {
    name: "Recruitment",
    path: "/recruitment-admin",
    icon: <FaUsersCog />,
    blurb: "Post hiring requisitions and track candidates.",
    permissionGroup: [
      "recruitment.can_view_hiring_requisitions",
      "recruitment.can_create_hiring_requisition",
      "recruitment.can_view_candidates",
      "recruitment.can_add_candidate",
    ],
    planFeature: "recruitment",
  },
  {
    name: "TorchX Voice",
    path: "/admin-complaints",
    icon: <FaShieldAlt />,
    blurb: "Raise or resolve support tickets.",
    permissionGroup: [
      "tickets.can_raise_ticket",
      "tickets.can_view_all_tickets",
      "tickets.can_resolve_ticket",
      "tickets.can_rate_ticket",
    ],
    planFeature: "tickets",
    pageStep: {
      selector: '[data-tour="ticket-tabs"]',
      title: "Raising a ticket",
      content:
        'Switch to "Submit New" to raise a ticket, or "My Tickets" to track ones you\'ve already raised.',
    },
  },
  {
    name: "Timesheet",
    path: "/admin-timesheet",
    icon: <FaLock />,
    blurb: "Review and approve team timesheets.",
    planFeature: "timesheet",
  },
  {
    name: "Payroll",
    path: "/payroll",
    icon: <FaFileInvoiceDollar />,
    blurb: "Run payroll and manage payslips.",
  },
  {
    name: "Reports & Analytics",
    path: "/reports",
    icon: <FaChartBar />,
    blurb:
      "Generate HR, attendance, leave, payroll, timesheet and expense reports and export them to Excel.",
    permissionGroup: ["reports.can_view_reports"],
  },
  {
    name: "Reimbursements",
    path: "/reimbursement-admin",
    icon: <FaFileSignature />,
    blurb: "Review claims from employees and managers, and submit your own.",
  },
  {
    name: "Overtime",
    path: "/overtime",
    icon: <FaBusinessTime />,
    blurb:
      "File your own overtime, and review team overtime if you are the designated HR.",
  },
  {
    name: "TorchX Management",
    path: "/admin-management",
    icon: <FaUsersCog />,
    blurb: "Manage your organisation's TorchX product access.",
  },
  {
    name: "Document",
    path: "/document-admin",
    icon: <FaFileAlt />,
    blurb: "Upload and manage your own documents.",
    permissionGroup: [
      "documents.can_upload_documents",
      "documents.can_view_all_documents",
    ],
  },
  {
    name: "Team Document",
    path: "/document-admin-team",
    icon: <FaRegFolderOpen />,
    blurb: "View documents uploaded by your team.",
    permissionGroup: [
      "documents.can_upload_documents",
      "documents.can_view_all_documents",
    ],
  },
  {
    name: "Privacy & My Data",
    path: "/privacy",
    icon: <FaShieldAlt />,
    blurb: "Consent, data download and privacy requests.",
  },
  {
    name: "Settings",
    path: "/settings",
    icon: <FaCog />,
    blurb: "Update your profile and account preferences.",
  },
  {
    name: "Policy Management",
    path: "/admin-policy-management",
    icon: <FaFileContract />,
    blurb: "Create, publish, and track acknowledgement of company policies.",
  },
  {
    name: "My Policies",
    path: "/my-policies",
    icon: <FaBookOpen />,
    blurb: "Read and acknowledge policies assigned to you.",
  },
  {
    name: "Field Operations",
    path: "/field-operations",
    icon: <FaMapMarkedAlt />,
    blurb: "Create field teams and monitor live duty locations and visits.",
    fieldGate: "admin",
  },
  {
    name: "Contractors",
    path: "/contractors",
    icon: <FaUserTie />,
    blurb:
      "Manage contractor contracts, e-signatures, onboarding, invoices and payouts.",
  },
  {
    name: "Training",
    path: "/training-admin",
    icon: <FaClipboardCheck />,
    blurb: "Assign training, manage stages and approve completion.",
  },
];

const managerMenu = [
  {
    name: "Recognition & Rewards",
    path: "/gamification",
    gamificationGate: true,
    icon: <FaTrophy />,
    blurb:
      "Track goals and XP, recognise colleagues, see leaderboards and redeem rewards.",
  },

  {
    name: "Dashboard",
    path: "/manager-dashboard",
    icon: <FaHome />,
    blurb: "Your team's overview — attendance, leaves, and activity.",
  },

  {
    name: "Self Service Portal",
    path: "/self-service",
    icon: <FaConciergeBell />,
    blurb:
      "Apply leave, submit claims, manage documents, and raise tickets — all in one place.",
    permissionGroup: ["navigation.can_view_self_service"],
  },
  {
    name: "Leave",
    path: "/leave-manager",
    icon: <FaCalendarAlt />,
    blurb: "Approve or forward leave requests from your team.",
    pageStep: {
      selector: '[data-tour="leave-tabs"]',
      title: "Managing leave",
      content:
        "Use these tabs to review your team's leave requests, check your own balance, or apply for your own leave.",
    },
  },
  {
    name: "Announcement",
    path: "/announcement-manager",
    icon: <FaBullhorn />,
    blurb: "View and share announcements with your team.",
    permissionGroup: [
      "announcements.can_view_announcements",
      "announcements.can_create_announcement",
      "announcements.can_edit_announcement",
      "announcements.can_delete_announcement",
    ],
    pageStep: {
      selector: '[data-tour="announcement-view"]',
      title: "Reading announcements",
      content:
        "Announcements published by your admin show up here, newest first.",
    },
  },
  {
    name: "Organisation",
    path: "/organisation-manager",
    icon: <FaBuilding />,
    blurb: "View your organisation's structure and org chart.",
  },
  {
    name: "Review",
    path: "/review-manager",
    icon: <FaClipboardCheck />,
    blurb: "Run performance reviews for your reportees.",
    permissionGroup: ["review.can_access"],
    planFeature: "review",
  },
  {
    name: "Timesheet",
    path: "/manager-timesheet",
    icon: <FaLock />,
    blurb: "Track and approve your team's timesheets.",
    permissionGroup: ["timesheet.can_access"],
    planFeature: "timesheet",
  },
  {
    name: "Reimbursements",
    path: "/reimbursement-manager",
    icon: <FaFileSignature />,
    blurb: "Submit and track your reimbursement claims.",
    permissionGroup: ["reimbursement.can_submit_claim"],
  },
  {
    name: "Reports & Analytics",
    path: "/reports",
    icon: <FaChartBar />,
    blurb:
      "Generate HR, attendance, leave, payroll, timesheet and expense reports and export them to Excel.",
    permissionGroup: ["reports.can_view_reports"],
  },
  {
    name: "Overtime",
    path: "/overtime",
    icon: <FaBusinessTime />,
    blurb:
      "File extra hours worked. HR approves, and approved hours are added to payroll.",
  },
  {
    name: "File",
    path: "/file-manager",
    icon: <FaFolder />,
    blurb: "Upload and manage documents.",
    permissionGroup: [
      "documents.can_upload_documents",
      "documents.can_view_all_documents",
    ],
  },
  {
    name: "Recruitment",
    path: "/recruitment-manager",
    icon: <FaUsersCog />,
    blurb: "Track hiring requisitions and candidates.",
    permissionGroup: [
      "recruitment.can_view_hiring_requisitions",
      "recruitment.can_create_hiring_requisition",
      "recruitment.can_view_candidates",
      "recruitment.can_add_candidate",
    ],
    planFeature: "recruitment",
  },
  {
    name: "TorchX Voice",
    path: "/manager-complaints",
    icon: <FaShieldAlt />,
    blurb: "Raise a support ticket.",
    permissionGroup: [
      "tickets.can_raise_ticket",
      "tickets.can_view_all_tickets",
      "tickets.can_resolve_ticket",
      "tickets.can_rate_ticket",
    ],
    planFeature: "tickets",
    pageStep: {
      selector: '[data-tour="ticket-tabs"]',
      title: "Raising a ticket",
      content:
        'Switch to "Submit New" to raise a ticket, or "My Tickets" to track ones you\'ve already raised.',
    },
  },
  {
    name: "Privacy & My Data",
    path: "/privacy",
    icon: <FaShieldAlt />,
    blurb: "Consent, data download and privacy requests.",
  },
  {
    name: "Settings",
    path: "/settings-manager",
    icon: <FaCog />,
    blurb: "Update your profile and account preferences.",
    permissionGroup: ["navigation.can_view_settings"],
  },
  {
    name: "My Policies",
    path: "/my-policies",
    icon: <FaBookOpen />,
    blurb: "Read and acknowledge policies assigned to you.",
    permissionGroup: ["navigation.can_view_policies"],
  },
  {
    name: "Field Operations",
    path: "/field-operations",
    icon: <FaMapMarkedAlt />,
    blurb:
      "Monitor live locations, visits, and progress for your assigned field teams.",
    fieldGate: "manager",
    permissionGroup: ["navigation.can_view_field_operations"],
  },
  {
    name: "Contractor Invoices",
    path: "/contractor-invoices",
    icon: <FaFileInvoiceDollar />,
    blurb: "Approve invoices raised by contractors on your team.",
  },
  {
    name: "Training",
    path: "/training",
    icon: <FaClipboardCheck />,
    blurb:
      "Manage sessions for training assignments where you are the trainer.",
  },
];

const employeeMenu = [
  {
    name: "Recognition & Rewards",
    path: "/gamification",
    gamificationGate: true,
    icon: <FaTrophy />,
    blurb:
      "Track goals and XP, recognise colleagues, see leaderboards and redeem rewards.",
  },
  {
    name: "Field Duty",
    path: "/field-operations",
    icon: <FaMapMarkedAlt />,
    blurb:
      "Start field duty, share location during work, and record customer visits.",
    fieldGate: "employee",
    permissionGroup: ["navigation.can_view_field_operations"],
  },
  {
    name: "Contractor Portal",
    path: "/contractor-portal",
    contractorOnly: true,
    icon: <FaFileSignature />,
    blurb:
      "Sign agreements, track onboarding and raise invoices for your contract.",
  },
  {
    name: "Dashboard",
    path: "/employee-dashboard",
    icon: <FaHome />,
    blurb: "Your personal overview — attendance, leaves, and updates.",
    permissionGroup: ["navigation.can_view_dashboard"],
  },

  {
    name: "Self Service Portal",
    path: "/self-service",
    icon: <FaConciergeBell />,
    blurb:
      "Apply leave, submit claims, manage documents, and raise tickets — all in one place.",
    permissionGroup: ["navigation.can_view_self_service"],
  },
  {
    name: "Leave",
    path: "/leave-employee",
    icon: <FaCalendarAlt />,
    blurb: "Apply for leave and track your leave balance.",
    permissionGroup: ["leave.can_apply_leave"],
    pageStep: {
      selector: '[data-tour="leave-tabs"]',
      title: "Applying for leave",
      content:
        'Open the "Apply Leave" tab to submit a request, or "Leave Balance" to see how many days you have left.',
    },
  },
  {
    name: "Announcement",
    path: "/announcement-employee",
    icon: <FaBullhorn />,
    blurb: "See company announcements.",
    permissionGroup: [
      "announcements.can_view_announcements",
      "announcements.can_create_announcement",
      "announcements.can_edit_announcement",
      "announcements.can_delete_announcement",
    ],
    pageStep: {
      selector: '[data-tour="announcement-view"]',
      title: "Reading announcements",
      content:
        "Every announcement your organisation publishes shows up here, newest first.",
    },
  },
  {
    name: "Organisation",
    path: "/organisation-employee",
    icon: <FaBuilding />,
    blurb: "View your organisation's structure and org chart.",
    permissionGroup: ["navigation.can_view_organisation"],
  },
  {
    name: "Review",
    path: "/review-employee",
    icon: <FaClipboardCheck />,
    blurb: "See the performance reviews your manager has given you.",
    permissionGroup: ["review.can_access"],
    planFeature: "review",
  },
  {
    name: "Timesheet",
    path: "/employee-timesheet",
    icon: <FaLock />,
    blurb: "Log your hours and track your timesheet.",
    permissionGroup: ["timesheet.can_access"],
    planFeature: "timesheet",
  },
  {
    name: "Reimbursements",
    path: "/reimbursement-employee",
    icon: <FaFileSignature />,
    blurb: "Submit and track your reimbursement claims.",
    permissionGroup: ["reimbursement.can_submit_claim"],
  },
  {
    name: "Reports & Analytics",
    path: "/reports",
    icon: <FaChartBar />,
    blurb:
      "Generate HR, attendance, leave, payroll, timesheet and expense reports and export them to Excel.",
    permissionGroup: ["reports.can_view_reports"],
  },
  {
    name: "Overtime",
    path: "/overtime",
    icon: <FaBusinessTime />,
    blurb:
      "File extra hours worked. HR approves, and approved hours are added to payroll.",
  },
  {
    name: "File",
    path: "/file-employee",
    icon: <FaFolder />,
    blurb: "Upload and manage your personal documents.",
    permissionGroup: [
      "documents.can_upload_documents",
      "documents.can_view_all_documents",
    ],
  },
  {
    name: "TorchX Voice",
    path: "/employee-complaints",
    icon: <FaShieldAlt />,
    blurb: "Raise a support ticket for any issue.",
    permissionGroup: [
      "tickets.can_raise_ticket",
      "tickets.can_view_all_tickets",
      "tickets.can_resolve_ticket",
      "tickets.can_rate_ticket",
    ],
    planFeature: "tickets",
    pageStep: {
      selector: '[data-tour="ticket-tabs"]',
      title: "Raising a ticket",
      content:
        'Switch to "Submit New" to raise a ticket, or "My Tickets" to check the status of one you\'ve already sent.',
    },
  },
  {
    name: "Privacy & My Data",
    path: "/privacy",
    icon: <FaShieldAlt />,
    blurb: "Consent, data download and privacy requests.",
  },
  {
    name: "Settings",
    path: "/settings-employee",
    icon: <FaCog />,
    blurb: "Update your profile and account preferences.",
    permissionGroup: ["navigation.can_view_settings"],
  },
  {
    name: "My Policies",
    path: "/my-policies",
    icon: <FaBookOpen />,
    blurb: "Read and acknowledge policies assigned to you.",
    permissionGroup: ["navigation.can_view_policies"],
  },
  {
    name: "Training",
    path: "/training",
    icon: <FaClipboardCheck />,
    blurb: "View your training assignments, schedules and certificates.",
    permissionGroup: ["navigation.can_view_training"],
  },
  {
    name: "Payroll",
    path: "/payroll",
    icon: <FaFileInvoiceDollar />,
    blurb: "Manage organisation-wide payroll and salary details.",
    permissionGroup: ["payroll.can_manage_payroll"],
  },
  {
    name: "Policy Management",
    path: "/admin-policy-management",
    icon: <FaFileContract />,
    blurb: "Create, publish, and track company policy acknowledgements.",
    permissionGroup: ["adminAccess.can_manage_policy_management"],
  },
  {
    name: "TorchX Management",
    path: "/admin-management",
    icon: <FaUsersCog />,
    blurb:
      "Manage organisation settings such as shifts, holidays, and approvals.",
    permissionGroup: ["adminAccess.can_manage_torchx_management"],
  },
  {
    name: "Onboarding",
    path: "/employee",
    icon: <FaUsers />,
    blurb: "Add and manage employees and managers.",
    permissionGroup: ["adminAccess.can_manage_onboarding"],
  },
  {
    name: "Contractors",
    path: "/contractors",
    icon: <FaUserTie />,
    blurb:
      "Manage contractor contracts, e-signatures, onboarding, invoices and payouts.",
    permissionGroup: ["adminAccess.can_manage_onboarding"],
  },
  {
    name: "Admin Timesheet",
    path: "/admin-timesheet",
    icon: <FaLock />,
    blurb: "Review and approve organisation timesheets.",
    permissionGroup: ["adminAccess.can_manage_timesheet_admin"],
    planFeature: "timesheet",
  },
  {
    name: "Asset Management",
    path: "/admin-asset-management",
    icon: <FaFolder />,
    blurb: "Assign, revoke, and track company assets.",
    permissionGroup: ["adminAccess.can_manage_asset_management"],
    planFeature: "asset",
  },
];

// Sidebar display order. Every role's menu is sorted by this list so the
// sidebar looks the same everywhere. Items that are not listed here (Onboarding,
// Face Attendance, TorchX Voice, Policies, Training, ...) are NOT dropped -
// they keep their original relative order and are placed right after the
// listed items, just above Settings. Settings is always the last item
// (Logout is rendered right below it).
const SIDEBAR_ORDER = [
  "dashboard",
  "self service portal",
  "recruitment",
  "leave",
  "field operations",
  "timesheet",
  "overtime",
  "reimbursement",
  "payroll",
  "asset management",
  "team document",
  "document",
  "announcement",
  "review",
  "torchx management",
  "organisation",
  "settings",
];

// Aliases so role-specific names land on the right slot.
const SIDEBAR_ALIASES = {
  "field duty": "field operations",
  file: "document",
  organization: "organisation",
};

const sidebarKey = (name = "") => {
  let k = name.trim().toLowerCase();
  if (SIDEBAR_ALIASES[k]) return SIDEBAR_ALIASES[k];
  if (SIDEBAR_ORDER.includes(k)) return k;
  // plural -> singular (Leaves, Reviews, Documents, Reimbursements ...)
  if (k === "leaves") return "leave";
  const singular = k.replace(/s$/, "");
  return SIDEBAR_ALIASES[singular] ?? singular;
};

const sortSidebarMenu = (items) => {
  const settingsRank = SIDEBAR_ORDER.indexOf("settings");
  const rankOf = (item) => {
    const idx = SIDEBAR_ORDER.indexOf(sidebarKey(item.name));
    // unlisted items sit just before Settings
    return idx === -1 ? settingsRank - 0.5 : idx;
  };
  return items
    .map((item, i) => ({ item, i, r: rankOf(item) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.item);
};

const menuByRole = {
  superadmin: superAdminMenu,
  admin: adminMenu,
  manager: managerMenu,
  employee: employeeMenu,
};

// NOTE: added `className` (default "") to props so the parent
// (MainLayout) can pass positioning/sticky classes down to the
// actual root <div> of the sidebar. Previously this prop was
// silently ignored, which is why "sticky top-0" from MainLayout
// never had any effect and the sidebar scrolled with the page.
function Sidebar({ collapsed, setCollapsed, className = "" }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { data: auth } = useAuth();
  const role = auth?.role;
  const profilePerson =
    role === "superadmin"
      ? auth?.data?.superAdmin
      : role === "manager"
        ? auth?.data?.manager
        : role === "employee"
          ? auth?.data?.employee
          : auth?.data?.user || auth?.data?.admin || auth?.data;
  const [logoutAvatarFailed, setLogoutAvatarFailed] = useState(false);
  useEffect(() => setLogoutAvatarFailed(false), [profilePerson?.profile_image]);
  const isCoAdmin =
    role === "admin" && auth?.data?.user?.reporting_manager_model === "Admin";

  const can = usePermissionStore((state) => state.can);
  const permRole = usePermissionStore((state) => state.role);
  const clearPermissions = usePermissionStore(
    (state) => state.clearPermissions,
  );
  const { data: planFeatures } = usePlanFeatures();

  // Timesheet badge.
  // 1. Work waiting for me (stays until approved, rejected or forwarded).
  // 2. If there is none, unread timesheet updates (e.g. "your timesheet was approved").
  const pendingOptions = {
    enabled:
      !!role && !!planFeatures && planFeatures.features?.timesheet !== false,
    refetchInterval: 60000, // backup in case a live update is missed
  };
  const { data: approvalData } = usePendingApprovals(pendingOptions);
  const { data: fixData } = usePendingFixRequests(pendingOptions);
  const pendingCount =
    (approvalData?.timesheets?.length || 0) + (fixData?.requests?.length || 0);
  const timesheetUnread = useUnreadCountByType("timesheet");
  const { mutate: markTypeRead } = useMarkTypeAsRead();
  const onTimesheetPage = location.pathname.endsWith("-timesheet");

  const timesheetBadge = pendingCount || timesheetUnread;

  // Opening a timesheet page marks the updates as seen. Pending work stays.
  useEffect(() => {
    if (onTimesheetPage && timesheetUnread > 0) markTypeRead("timesheet");
  }, [onTimesheetPage, timesheetUnread, markTypeRead]);

  const { mutate: logoutSuperAdmin, isPending: pendingSuperAdmin } =
    useLogoutSuperAdmin();
  const { mutate: logoutAdmin, isPending: pendingAdmin } = useAdminLogout();
  const { mutate: logoutManager, isPending: pendingManager } =
    useLogoutManager();
  const { mutate: logoutEmployee, isPending: pendingEmployee } =
    useLogoutUser();

  const [open, setOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [showTour, setShowTour] = useState(false);
  const [showSupport, setShowSupport] = useState(false);
  const [showDocs, setShowDocs] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [activeDutySession, setActiveDutySession] = useState(null);
  const [checkingOutDuty, setCheckingOutDuty] = useState(false);
  const [logoutDutyError, setLogoutDutyError] = useState("");
  const [upgradeFeatureName, setUpgradeFeatureName] = useState(null);

  // Field Operations isn't a plan upsell — it's an org-type toggle. Orgs
  // that don't do field work should never see it, and within a field org
  // only the admins who manage it and the employees/managers actually
  // assigned to a field team should see it. So it's filtered out of the
  // menu entirely here, rather than shown locked with an "Upgrade" badge
  // the way review/timesheet/recruitment are.

  //
  // The master on/off switch lives in the Settings page (Settings nav has
  // no fieldGate, so it stays visible even when Field Operations is off),
  // so hiding this menu item when disabled does not cause a lockout.

  // Rewards & Gamification is an org-level opt-in switched on by the SuperAdmin
  // (Settings → Rewards). Until then the Rewards menu items are hidden for every role.
  // Fail closed: hidden until plan-features has loaded.
  const passesFieldGate = (item) => {
    if (item.gamificationGate && planFeatures?.features?.gamification !== true)
      return false;
    if (!item.fieldGate) return true;
    if (!planFeatures?.features?.fieldOperations) return false;
    if (item.fieldGate === "admin") return true;
    if (item.fieldGate === "manager")
      return Boolean(planFeatures?.fieldAssignment?.isManager);
    if (item.fieldGate === "employee")
      return Boolean(planFeatures?.fieldAssignment?.isMember);
    return true;
  };

  const delegatedAdminMenus = employeeMenu.filter((item) =>
    item.permissionGroup?.some(
      (permission) =>
        permission.startsWith("adminAccess.") ||
        permission === "payroll.can_manage_payroll",
    ),
  );
  const isContractor =
    role === "employee" && profilePerson?.workerType === "contractor";
  const CONTRACTOR_HIDDEN_PATHS = [
    "/leave-employee",
    "/reimbursement-employee",
    "/review-employee",
    "/self-service",
    "/training",
    "/overtime",
    "/payroll",
  ];
  const passesContractorGate = (item) =>
    isContractor
      ? !CONTRACTOR_HIDDEN_PATHS.includes(item.path)
      : !item.contractorOnly;
  const roleMenu = [
    ...(menuByRole[role] ?? employeeMenu),
    ...(role === "manager" ? delegatedAdminMenus : []),
  ]
    .filter(passesFieldGate)
    .filter(passesContractorGate);

  const isPending =
    pendingSuperAdmin || pendingAdmin || pendingManager || pendingEmployee;

  const permissionsReady = role === "superadmin" || !!permRole;

  const isAllowed = (item) => {
    if (!item.permissionGroup || item.permissionGroup.length === 0) return true;
    if (!permissionsReady) return false;
    return item.permissionGroup.some((p) => can(p));
  };

  // Admins only see items they can open. Employees keep their own menus
  // visible with locks, while delegated admin menus stay hidden unless granted.
  const isDelegatedAdminMenu = (item) => delegatedAdminMenus.includes(item);
  const filteredMenu =
    role === "admin"
      ? roleMenu.filter((item) => isAllowed(item))
      : role === "employee" || role === "manager"
        ? roleMenu.filter(
            (item) => !isDelegatedAdminMenu(item) || isAllowed(item),
          )
        : roleMenu;
  const menu = sortSidebarMenu(filteredMenu);

  // Review / Timesheet / Recruitment / Asset Management / TorchX Voice (tickets)
  // are locked on the Basic plan and open on Advance/enterprise (or during
  // the free trial). The Self Service Portal and the individual Leave,
  // Document, Reimbursement, and Payslip pages are always open, regardless
  // of plan. Until plan data has loaded we don't block on it — permission
  // checks (isAllowed) already gate the item, and once planFeatures
  // resolves this recomputes.
  const isPlanLocked = (item) => {
    if (!item.planFeature) return false;
    if (!planFeatures) return false;
    return planFeatures.features?.[item.planFeature] === false;
  };

  const tourSteps = [
    {
      selector: '[data-tour="sidebar-brand"]',
      title: "Welcome to TorchX Talent",
      content:
        "Here's a quick walkthrough of what you can do from here — it takes less than a minute.",
    },
    ...menu
      .filter((item) => isAllowed(item) && !isPlanLocked(item) && item.blurb)
      .flatMap((item) => {
        const navStep = {
          selector: `[data-tour="menu-${item.path}"]`,
          title: item.name,
          content: item.blurb,
        };
        if (!item.pageStep) return [navStep];
        return [navStep, { path: item.path, ...item.pageStep }];
      }),
    {
      selector: '[data-tour="help-button"]',
      title: "Need help anytime?",
      content:
        "Come back here to replay this tour, or send a message straight to our support team.",
    },
  ];

  const startTour = () => {
    setOpen(true);
    setMobileOpen(true);
    setShowTour(true);
  };

  const openSupportForm = () => {
    setShowSupport(true);
  };

  const openDocumentation = () => {
    setShowDocs(true);
  };

  const openLogoutConfirm = async () => {
    if (isPending) return;
    setLogoutDutyError("");
    setActiveDutySession(null);
    // This is only a courtesy prompt. If the check cannot run, logout remains
    // available; the server-side duty device lock remains the security bound.
    if (role === "employee") {
      try {
        const result = await getMyFieldDuty();
        if (result.session) setActiveDutySession(result.session);
      } catch {
        // A field-operations-disabled org or a temporary network failure must
        // not prevent an employee from logging out.
      }
    }
    setShowLogoutConfirm(true);
  };

  const closeLogoutConfirm = () => {
    if (isPending) return;
    setShowLogoutConfirm(false);
    setActiveDutySession(null);
  };

  const handleLogout = () => {
    const onSuccess = async () => {
      setShowLogoutConfirm(false);
      localStorage.removeItem("role");
      clearPermissions();
      clearAgentToken();
      navigate("/login");
    };

    if (role === "superadmin") logoutSuperAdmin(undefined, { onSuccess });
    else if (role === "admin") logoutAdmin(undefined, { onSuccess });
    else if (role === "manager") logoutManager(undefined, { onSuccess });
    else logoutEmployee(undefined, { onSuccess });
  };

  const checkoutThenLogout = async () => {
    if (!activeDutySession?._id) return handleLogout();
    setCheckingOutDuty(true);
    setLogoutDutyError("");
    try {
      await checkoutFieldDuty(activeDutySession._id);
      handleLogout();
    } catch (error) {
      setLogoutDutyError(
        error?.response?.data?.message ||
          "Could not check out your field duty.",
      );
    } finally {
      setCheckingOutDuty(false);
    }
  };

  return (
    <>
      <div className="md:hidden flex items-center justify-between p-3 bg-white shadow">
        <button onClick={() => setMobileOpen(true)}>
          <FaBars size={20} />
        </button>
      </div>

      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-40 md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <div
        className={`fixed md:static z-50 top-0 left-0 h-full bg-white shadow-md transition-all duration-300 flex flex-col flex-shrink-0
  ${collapsed ? "w-16 md:min-w-16" : "w-56 md:min-w-56"}
  ${mobileOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"}
  ${className}`}
      >
        <div
          className="p-4 flex items-center justify-between border-b flex-shrink-0"
          data-tour="sidebar-brand"
        >
          <img src={talent} alt="Talent" className="w-40" />
          <button className="md:hidden" onClick={() => setMobileOpen(false)}>
            <FaTimes />
          </button>
        </div>

        {!collapsed && role && (
          <div className="mx-3 mt-2 mb-1 flex items-center gap-2 rounded-md bg-[#730042]/10 px-3 py-1.5 flex-shrink-0">
            <FaShieldAlt className="text-[#730042] text-xs" />

            <span className="text-xs font-semibold text-[#730042]">
              {role === "superadmin"
                ? "Super Admin"
                : role === "admin"
                  ? isCoAdmin
                    ? "Co-Admin"
                    : "Admin"
                  : role === "manager"
                    ? "Manager"
                    : role === "employee"
                      ? "Employee"
                      : role.charAt(0).toUpperCase() + role.slice(1)}
            </span>
          </div>
        )}

        <div
          className="flex items-center justify-between px-4 py-3 cursor-pointer flex-shrink-0"
          onClick={() => setOpen(!open)}
        >
          {!collapsed && (
            <span className="font-medium flex items-center gap-2">
              <FaBuilding /> Talent
            </span>
          )}
          <FaChevronDown className={open ? "rotate-180" : ""} />
        </div>

        {/*
          This nav list gets its own scroll region (overflow-y-auto).
          That way, if the menu is ever longer than the viewport, IT
          scrolls internally instead of the whole sidebar (or worse,
          the whole page) scrolling.
        */}
        <div className="flex-1 overflow-y-auto">
          {open && (
            <nav className="px-2 flex flex-col gap-1">
              {menu.map((item, index) => {
                const active = location.pathname === item.path;
                const planLocked = isPlanLocked(item);
                const allowed = isAllowed(item) && !planLocked;
                const badge =
                  allowed && item.path.endsWith("-timesheet")
                    ? timesheetBadge
                    : 0;

                return (
                  <Link
                    key={index}
                    to={allowed ? item.path : location.pathname}
                    onClick={(e) => {
                      if (allowed) return;
                      e.preventDefault();
                      if (planLocked) setUpgradeFeatureName(item.name);
                    }}
                    title={
                      !allowed && collapsed
                        ? planLocked
                          ? `${item.name} — Upgrade to Advance or Enterprise`
                          : `${item.name} — No permission`
                        : undefined
                    }
                    data-tour={`menu-${item.path}`}
                    className={`relative flex items-center gap-3 p-3 rounded-lg transition-colors
                      ${active && allowed ? "bg-[#730042] text-white" : ""}
                      ${active && !allowed ? "bg-gray-100 text-gray-400" : ""}
                      ${!active && allowed ? "hover:bg-gray-100 text-gray-700" : ""}
                      ${!active && !allowed ? "text-gray-400 cursor-not-allowed" : ""}
                    `}
                  >
                    <span
                      className={`text-sm flex-shrink-0 ${!allowed ? "opacity-50" : ""}`}
                    >
                      {item.icon}
                    </span>

                    {/* Collapsed sidebar has no room for a number, so show a dot */}
                    {collapsed && badge > 0 && (
                      <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-[#CD166E]" />
                    )}

                    {!collapsed && (
                      <span className="flex-1 flex items-center justify-between text-sm">
                        <span className={!allowed ? "opacity-50" : ""}>
                          {item.name}
                        </span>
                        {badge > 0 && (
                          <span className="min-w-[18px] rounded-full bg-[#CD166E] px-1.5 text-center text-[10px] font-bold leading-[18px] text-white">
                            {badge > 99 ? "99+" : badge}
                          </span>
                        )}
                        {!allowed && planLocked && (
                          <span
                            className="text-[9px] font-semibold uppercase tracking-wide text-[#CD166E] flex-shrink-0"
                            title="Upgrade to Advance or Enterprise"
                          >
                            Upgrade
                          </span>
                        )}
                        {!allowed && !planLocked && (
                          <FaLock
                            size={9}
                            className="text-gray-400 flex-shrink-0"
                          />
                        )}
                      </span>
                    )}
                  </Link>
                );
              })}

              <button
                onClick={openLogoutConfirm}
                disabled={isPending}
                className="flex items-center gap-3 p-3 rounded-lg hover:bg-red-100 text-gray-800 transition-colors"
              >
                <span className="text-sm flex-shrink-0">
                  <FaSignOutAlt />
                </span>
                {!collapsed && (
                  <span className="flex-1 text-left text-sm">
                    {isPending ? "Logging out..." : "Logout"}
                  </span>
                )}
              </button>
            </nav>
          )}
        </div>

        {!collapsed && (
          <div className="mt-auto border-t border-gray-200 p-4 flex-shrink-0">
            <div className="flex items-center justify-center gap-2 flex-wrap">
              <span className="text-xs text-gray-500 whitespace-nowrap">
                Powered by
              </span>

              <img
                src={TechTorchLogo}
                alt="TechTorch Solutions"
                className="h-5 w-auto object-contain flex-shrink-0"
              />

              <span className="text-xs text-gray-500 whitespace-nowrap">
                | &copy; 2026
              </span>
            </div>
          </div>
        )}
      </div>

      <FloatingHelp
        onTakeTour={startTour}
        onTechnicalSupport={openSupportForm}
        onDocumentation={openDocumentation}
      />
      {showTour && (
        <HelpTour steps={tourSteps} onClose={() => setShowTour(false)} />
      )}
      {showSupport && (
        <TechnicalSupportModal
          role={role}
          onClose={() => setShowSupport(false)}
        />
      )}
      {showDocs && <DocumentationModal onClose={() => setShowDocs(false)} />}
      {showLogoutConfirm && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center px-4"
          style={{
            background: "rgba(115,0,66,0.32)",
            backdropFilter: "blur(2px)",
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) closeLogoutConfirm();
          }}
        >
          <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-[#F4C0D1] bg-white shadow-2xl">
            <div className="px-6 pt-6 pb-4" style={{ background: "#FBEAF0" }}>
              <div
                className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-[#F7C1C1]"
                style={{ background: "#fff" }}
              >
                {profilePerson?.profile_image && !logoutAvatarFailed ? (
                  <img
                    src={profilePerson.profile_image}
                    alt="Your profile"
                    className="h-full w-full rounded-full object-cover"
                    onError={() => setLogoutAvatarFailed(true)}
                  />
                ) : (
                  <FaSignOutAlt className="text-[#730042]" size={16} />
                )}
              </div>
              <h3 className="text-center text-[15px] font-semibold text-[#730042]">
                {activeDutySession
                  ? "You have an active field duty"
                  : "Are you sure you want to logout?"}
              </h3>
              <p className="mt-1 text-center text-[12px] leading-relaxed text-[#993556]">
                {activeDutySession
                  ? "Logging out won't end it. Check out now, log out anyway, or cancel."
                  : "If you continue, your current session will be closed."}
              </p>
            </div>

            {logoutDutyError && (
              <p className="px-6 pt-4 text-center text-[12px] text-rose-600">
                {logoutDutyError}
              </p>
            )}
            <div className="flex gap-3 px-6 py-5">
              <button
                type="button"
                onClick={closeLogoutConfirm}
                disabled={isPending || checkingOutDuty}
                className="flex-1 rounded-xl border border-[#F4C0D1] py-2.5 text-[12px] font-medium text-[#730042] transition-colors hover:bg-[#FBEAF0] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Cancel
              </button>
              {activeDutySession && (
                <button
                  type="button"
                  onClick={checkoutThenLogout}
                  disabled={isPending || checkingOutDuty}
                  className="flex-1 rounded-xl border border-[#730042] py-2.5 text-[12px] font-medium text-[#730042] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {checkingOutDuty ? "Checking out..." : "Check out now"}
                </button>
              )}
              <button
                type="button"
                onClick={handleLogout}
                disabled={isPending || checkingOutDuty}
                className="flex-1 rounded-xl py-2.5 text-[12px] font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                style={{ background: "#730042" }}
              >
                {isPending
                  ? "Logging out..."
                  : activeDutySession
                    ? "Log out anyway"
                    : "Yes, Logout"}
              </button>
            </div>
          </div>
        </div>
      )}
      {upgradeFeatureName && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center px-4"
          style={{
            background: "rgba(115,0,66,0.32)",
            backdropFilter: "blur(2px)",
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setUpgradeFeatureName(null);
          }}
        >
          <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-[#F4C0D1] bg-white shadow-2xl">
            <div className="px-6 pt-6 pb-4" style={{ background: "#FBEAF0" }}>
              <div
                className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-[#F7C1C1]"
                style={{ background: "#fff" }}
              >
                <FaLock className="text-[#730042]" size={16} />
              </div>
              <h3 className="text-center text-[15px] font-semibold text-[#730042]">
                {upgradeFeatureName} isn&apos;t on your plan
              </h3>
              <p className="mt-1 text-center text-[12px] leading-relaxed text-[#993556]">
                {role === "superadmin"
                  ? `You're on the Basic plan, which has limited features. Upgrade to Advance or Enterprise to unlock ${upgradeFeatureName}.`
                  : `Your organization is on the Basic plan, which has limited features.`}
              </p>
            </div>

            <div className="flex gap-3 px-6 py-5">
              <button
                type="button"
                onClick={() => setUpgradeFeatureName(null)}
                className="flex-1 rounded-xl border border-[#F4C0D1] py-2.5 text-[12px] font-medium text-[#730042] transition-colors hover:bg-[#FBEAF0]"
              >
                {role === "superadmin" ? "Maybe later" : "Got it"}
              </button>
              {role === "superadmin" && (
                <button
                  type="button"
                  onClick={() => {
                    setUpgradeFeatureName(null);
                    window.open(
                      "https://torchxsuite.com/Store",
                      "_blank",
                      "noopener,noreferrer",
                    );
                  }}
                  className="flex-1 rounded-xl py-2.5 text-[12px] font-medium text-white transition-opacity hover:opacity-90"
                  style={{ background: "#730042" }}
                >
                  Upgrade Plan
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export default React.memo(Sidebar);
