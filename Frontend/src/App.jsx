import Regularization from "./pages/Regularization";
import ServiceRequests from "./pages/ServiceRequests";
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from "react-router-dom";
import { lazy, Suspense, useEffect } from "react";
import { useAuth } from "./auth/store/getmeauth/getmeauth";
import LandingPage from "./pages/announcement/landingpage";
import RouteSeo from "./components/RouteSeo";
import { landingPages } from "./seo/landingPages";

// Guide is ~57 KB and only used on /guide, so it is split out of the entry bundle.
const Guide = lazy(() => import("./components/Guide"));
const AboutPage = lazy(() => import("./pages/AboutPage"));
const PlatformFeaturesPage = lazy(() => import("./pages/PlatformFeaturesPage"));
const DocumentationPage = lazy(() => import("./pages/DocumentationPage"));
const BlogPage = lazy(() => import("./pages/BlogPage"));

// SEO pages (content lives in src/seo/*.js)
const SEOLandingPage = lazy(() => import("./components/seo/SEOLandingPage"));
const SolutionsHub = lazy(() => import("./components/seo/SolutionsHub"));
const GuidesIndex = lazy(() => import("./components/seo/GuidesIndex"));
const ArticlePage = lazy(() => import("./components/seo/ArticlePage"));

const Login = lazy(() => import("./pages/auth/Login"));
const Signup = lazy(() => import("./pages/auth/signup"));
const CompanionLogin = lazy(() => import("./pages/auth/CompanionLogin"));
const SsoCallback = lazy(() => import("./pages/auth/Ssocallback"));
const TalentPricingCalculator = lazy(() => import("./components/marketing/TalentPricingCalculator"));
const FieldOperations = lazy(() => import("./pages/field-operations/FieldOperations"));

const ComingSoon = lazy(() => import("./components/ComingSoon"));

const FaceKiosk = lazy(() => import("./pages/attendance/FaceKiosk"));
const FaceEnrollment = lazy(() => import("./pages/attendance/FaceEnrollment"));

const MainLayout = lazy(() => import("./layout/MainLayout"));
const ProtectedRoute = lazy(() => import("./components/Protectedroute"));

const Dashboard = lazy(() => import("./pages/dashboard/Dashboard"));
const EmployeeDashboard = lazy(() => import("./pages/dashboard/EmployeeDashboard"));
const Managerdashboard = lazy(() => import("./pages/dashboard/Dashboardma"));

const EmployeeTable = lazy(() => import("./pages/employee/EmployeeTable"));
const ContractorAdmin = lazy(() => import("./pages/contractor/ContractorAdmin"));
const ContractorPortal = lazy(() => import("./pages/contractor/ContractorPortal"));
const ContractorInvoicesManager = lazy(() => import("./pages/contractor/ContractorInvoicesManager"));

const LeaveTable = lazy(() => import("./pages/leave/LeaveTable"));
const LeaveTableem = lazy(() => import("./pages/leave/LeaveTableem"));
const LeaveTablema = lazy(() => import("./pages/leave/LeaveTablema"));
const LeaveTablead = lazy(() => import("./pages/leave/LeaveTablead"));

const Announce = lazy(() => import("./pages/announcement/admin/AnnouncementPage"));
const Announceem = lazy(() => import("./pages/announcement/employee/Announceem"));
const Announcema = lazy(() => import("./pages/announcement/manager/Announcema"));

const Doc = lazy(() => import("./pages/document/Doc"));
const Docma = lazy(() => import("./pages/document/Docma"));

const Set = lazy(() => import("./pages/settings/Set"));
const Setem = lazy(() => import("./pages/settings/Setem"));
const Setma = lazy(() => import("./pages/settings/Setma"));

const File = lazy(() => import("./pages/file/File"));
const Fileem = lazy(() => import("./pages/file/Fileem"));
const Filema = lazy(() => import("./pages/file/Filema"));

const Organisation = lazy(() => import("./pages/organisation/Organisation"));
const Organisationem = lazy(() => import("./pages/organisation/organisationem"));
const Organisationma = lazy(() => import("./pages/organisation/organisationma"));

const Reviewad = lazy(() => import("./pages/review/reviewad"));
const Reviewma = lazy(() => import("./pages/review/reviewma"));
const Reviewem = lazy(() => import("./pages/review/MyReviews"));

const Attendancepage = lazy(() => import("./pages/attendance/attendancepage"));

const SuperAdminDashboard = lazy(() => import("./pages/dashboard/sudashboard"));
const SuperAdminOrganisations = lazy(() => import("./pages/organisation/suorganization"));
const SuperAdminAnnouncements = lazy(() => import("./pages/announcement/suannounce"));
const SuperAdminLeaves = lazy(() => import("./pages/leave/suleave"));
const SuperAdminReviews = lazy(() => import("./pages/review/sureview"));
const SuperAdminSettings = lazy(() => import("./pages/settings/susetting"));
const PrivacyCenter = lazy(() => import("./dpdp/PrivacyCenter"));
const DpdpSettingsPage = lazy(() => import("./dpdp/DpdpSettingsPage"));
const SuperAdminDocuments = lazy(() => import("./pages/document/sudocument"));
const SuperAdminComplaints = lazy(() => import("./pages/ticketpage/suticket"));
const AdminComplaints = lazy(() => import("./pages/ticketpage/adticket"));
const EmployeeComplaints = lazy(() => import("./pages/ticketpage/emticket"));
const ManagerComplaints = lazy(() => import("./pages/ticketpage/maticket"));
const Managerrecruitment = lazy(() => import("./pages/recruitment/recruitmentma"));
const Adminrecruitment = lazy(() => import("./pages/recruitment/recruitmentad"));
const OfferResponse = lazy(() => import("./pages/recruitment/OfferResponse"));
const Managerdocument = lazy(() => import("./pages/document/managerdocument"));
const Admindocument = lazy(() => import("./pages/document/admindocument"));
const Adminteamdocument = lazy(() => import("./pages/document/adminteamdocument"));
const Adminrimesheet = lazy(() => import("./pages/timesheet/adtimesheet"));
const Managertimesheet = lazy(() => import("./pages/timesheet/matimesheet"));
const Employeetimesheet = lazy(() => import("./pages/timesheet/emtimesheet"));
const SuperAdmintimesheet = lazy(() => import("./pages/timesheet/sutimesheet"));
const Pagenotfound = lazy(() => import("./pages/pagenotfound/pagenotfound"));
const Adminasset = lazy(() => import("./pages/asset/adminasset"));
const Superadminasset = lazy(() => import("./pages/asset/superadminasset"));
const Payroll = lazy(() => import("./pages/payroll/Payroll"));
const Reports = lazy(() => import("./pages/reports/Reports"));
const ReimbursementEmployee = lazy(() => import("./pages/reimbursement/ReimbursementEmployee"));
const ReimbursementManager = lazy(() => import("./pages/reimbursement/ReimbursementManager"));
const ReimbursementAdmin = lazy(() => import("./pages/reimbursement/ReimbursementAdmin"));
const ReimbursementSuperadmin = lazy(() => import("./pages/reimbursement/ReimbursementSuperadmin"));
const Overtime = lazy(() => import("./pages/overtime/Overtime"));

// NOTE: renamed to PascalCase — lowercase-first identifiers are
// interpreted by JSX as native DOM tags (e.g. <adminmanagement />
// would render as an unrecognized custom element, not your component).
const AdminManagement = lazy(() => import("./pages/torchx-management/adminmanagement"));
const SuperAdminManagement = lazy(() => import("./pages/torchx-management/superadminmanagement"));

const HelpCenter = lazy(() => import("./components/help/Helpcenter"));
const NotificationsPage = lazy(() => import("./pages/notifications/NotificationsPage"));
const PolicyManagement = lazy(() => import("./pages/policy/PolicyManagement"));
const MyPolicies = lazy(() => import("./pages/policy/MyPolicies"));
const SelfServicePortal = lazy(() => import("./pages/self-service/SelfServicePortal"));
const TrainingPage = lazy(() => import("./pages/training/TrainingPage"));
const GamificationHub = lazy(() => import("./pages/gamification/GamificationHub"));
const GamificationAdmin = lazy(() => import("./pages/gamification/GamificationAdmin"));

// Pure-CSS fallback: no Lottie player, no loader.json request, no state/effects.
// The keyframes live in a single <style> so nothing extra is shipped in JS.
function PageSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0, 0, 0, 0.50)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 9999,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 12,
        }}
      >
        <style>{`@keyframes _spin { to { transform: rotate(360deg); } }`}</style>
        <div
          style={{
            width: 40,
            height: 40,
            border: "3px solid rgba(255,255,255,.2)",
            borderTop: "3px solid #CD166E",
            borderRadius: "50%",
            animation: "_spin 0.7s linear infinite",
          }}
        />
        <span
          style={{
            fontSize: 13,
            color: "rgba(255,255,255,.7)",
            fontFamily: "sans-serif",
            letterSpacing: "0.05em",
          }}
        >
          Loading…
        </span>
      </div>
    </div>
  );
}

// The 404 page needs working buttons; this wrapper gives it router access.
function NotFoundRoute() {
  const navigate = useNavigate();
  return <Pagenotfound onLogin={() => navigate("/login")} onContact={() => navigate("/about")} />;
}

// Full-page redirect to another app on the same domain (e.g. /peple).
// <Navigate> can't be used: it would prepend the router basename "/talent".
function ExternalRedirect({ to }) {
  useEffect(() => {
    window.location.replace(to);
  }, [to]);
  return <PageSkeleton />;
}

function RoleBasedRedirect() {
  const { data: auth, isLoading } = useAuth();

  if (isLoading) return <PageSkeleton />;
  if (!auth) return <Navigate to="/login" replace />;
  if (auth.role === "superadmin") return <Navigate to="/superadmin-dashboard" replace />;
  if (auth.role === "admin") return <Navigate to="/dashboard" replace />;
  if (auth.role === "manager") return <Navigate to="/manager-dashboard" replace />;
  return <Navigate to="/employee-dashboard" replace />;
}

function App() {
  return (
    <BrowserRouter basename="/talent">
      <RouteSeo />
      <Suspense fallback={<PageSkeleton />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/platform-features" element={<PlatformFeaturesPage />} />
          <Route path="/documentation" element={<DocumentationPage />} />
          {/* Public — same as Documentation. Moved out of the protected
              admin/manager/employee block below so visitors who click
              "Guide" in the footer (logged in or not) land here instead
              of being redirected to /login. */}
          <Route path="/guide" element={<Guide />} />
          <Route path="/blog" element={<BlogPage />} /> 
          <Route path="/pricing-calculator" element={<TalentPricingCalculator />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />

          {/* SEO pages */}
          <Route path="/solutions" element={<SolutionsHub />} />
          <Route path="/guides" element={<GuidesIndex />} />
          <Route path="/guides/:slug" element={<ArticlePage />} />
          {landingPages.map((p) => (
            <Route key={p.slug} path={`/${p.slug}`} element={<SEOLandingPage slug={p.slug} />} />
          ))}
          <Route path="/coming-soon" element={<ComingSoon />} /> 
          <Route path="/redirect" element={<RoleBasedRedirect />} />
          {/* Public — opened from a companion sign-in link generated on a
              different, already-logged-in browser. No session required to
              land here; it creates one on THIS browser via the link's
              short-lived token. */}
          <Route path="/companion-login" element={<CompanionLogin />} />
          <Route path="/sso-callback" element={<SsoCallback />} />
          <Route path="/offer-response/:token" element={<OfferResponse />} />

          {/* Public — this is a shared kiosk device, not a logged-in person.
              It authenticates itself with its own long-lived kiosk token,
              so it deliberately lives outside ProtectedRoute. */}
          <Route path="/live-attendance" element={<FaceKiosk />} />

          <Route
            path="/unauthorized"
            element={
              <div className="min-h-screen flex items-center justify-center">
                <div className="text-center">
                  <h2 className="text-2xl font-bold text-gray-800 mb-2">
                    Access Denied
                  </h2>
                  <p className="text-gray-500">
                    You don't have permission to view this page.
                  </p>
                </div>
              </div>
            }
          />

          <Route
            element={
              <ProtectedRoute allowedRoles={["admin", "manager", "employee"]}>
                <MainLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/dashboard"                element={<Dashboard />} />
            <Route path="/training-admin" element={<ProtectedRoute allowedRoles={["admin"]}><TrainingPage /></ProtectedRoute>} />
            <Route path="/training" element={<ProtectedRoute permission="navigation.can_view_training"><TrainingPage /></ProtectedRoute>} />
            <Route path="/employee-dashboard"       element={<ProtectedRoute permission="navigation.can_view_dashboard"><EmployeeDashboard /></ProtectedRoute>} />
            <Route path="/manager-dashboard"        element={<Managerdashboard />} />
            <Route path="/employee"                 element={<ProtectedRoute allowedRoles={["admin", "employee", "manager"]} permission="adminAccess.can_manage_onboarding"><EmployeeTable /></ProtectedRoute>} />
            <Route path="/contractors" element={<ProtectedRoute allowedRoles={["admin", "employee", "manager"]} permission="adminAccess.can_manage_onboarding"><ContractorAdmin /></ProtectedRoute>} />
            <Route path="/contractor-portal" element={<ProtectedRoute allowedRoles={["employee"]}><ContractorPortal /></ProtectedRoute>} />
            <Route path="/contractor-invoices" element={<ProtectedRoute allowedRoles={["manager"]}><ContractorInvoicesManager /></ProtectedRoute>} />
            <Route path="/leave-manager"            element={<ProtectedRoute><LeaveTablema /></ProtectedRoute>} />
            <Route path="/leave-employee"           element={<ProtectedRoute permission="leave.can_apply_leave"><LeaveTableem /></ProtectedRoute>} />
            <Route path="/leave-admin"              element={<ProtectedRoute><LeaveTablead /></ProtectedRoute>} />
            <Route path="/leave"                    element={<LeaveTable />} />
            <Route path="/file"                     element={<File />} />
            <Route path="/file-employee"            element={<ProtectedRoute><Fileem /></ProtectedRoute>} />
            <Route path="/file-manager"             element={<ProtectedRoute><Filema /></ProtectedRoute>} />
            <Route path="/settings"                 element={<Set />} />
            <Route path="/privacy"                  element={<PrivacyCenter />} />
            <Route path="/superadmin-dpdp"          element={<DpdpSettingsPage />} />
            <Route path="/settings-employee"        element={<ProtectedRoute permission="navigation.can_view_settings"><Setem /></ProtectedRoute>} />
            <Route path="/settings-manager"         element={<ProtectedRoute permission="navigation.can_view_settings"><Setma /></ProtectedRoute>} />
            <Route path="/organisation"             element={<Organisation />} />
            <Route path="/organisation-employee"    element={<ProtectedRoute permission="navigation.can_view_organisation"><Organisationem /></ProtectedRoute>} />
            <Route path="/organisation-manager"     element={<ProtectedRoute permission="navigation.can_view_organisation"><Organisationma /></ProtectedRoute>} />
            <Route path="/review-admin"             element={<ProtectedRoute planFeature="review"><Reviewad /></ProtectedRoute>} />
            <Route path="/review-manager"           element={<ProtectedRoute permission="review.can_access" planFeature="review"><Reviewma /></ProtectedRoute>} />
            <Route path="/review-employee"          element={<ProtectedRoute permission="review.can_access" planFeature="review"><Reviewem /></ProtectedRoute>} />
            <Route path="/mark-attendance"          element={<Attendancepage />} />
            <Route path="/admin-timesheet"          element={<ProtectedRoute allowedRoles={["admin", "employee", "manager"]} permission="adminAccess.can_manage_timesheet_admin" planFeature="timesheet"><Adminrimesheet /></ProtectedRoute>} />
            <Route path="/manager-timesheet"        element={<ProtectedRoute permission="timesheet.can_access" planFeature="timesheet"><Managertimesheet /></ProtectedRoute>} />
            <Route path="/employee-timesheet"       element={<ProtectedRoute permission="timesheet.can_access" planFeature="timesheet"><Employeetimesheet /></ProtectedRoute>} />
            <Route path="/admin-asset-management"   element={<ProtectedRoute allowedRoles={["admin", "employee", "manager"]} permission="adminAccess.can_manage_asset_management" planFeature="asset"><Adminasset /></ProtectedRoute>} />
            <Route
              path="/reimbursement-admin"
              element={<ProtectedRoute><ReimbursementAdmin /></ProtectedRoute>}
            />
            <Route
              path="/reimbursement-manager"
              element={<ProtectedRoute permission="reimbursement.can_submit_claim"><ReimbursementManager /></ProtectedRoute>}
            />
            <Route
              path="/reimbursement-employee"
              element={<ProtectedRoute permission="reimbursement.can_submit_claim"><ReimbursementEmployee /></ProtectedRoute>}
            />

            {/* Employees receive this page only when explicitly granted full
                payroll management permission by their organisation admin. */}
            <Route
              path="/payroll"
              element={
                <ProtectedRoute allowedRoles={["admin", "employee", "manager"]} permission="payroll.can_manage_payroll">
                  <Payroll />
                </ProtectedRoute>
              }
            />

            {/* Restricted to admins only — enrolling faces is a sensitive
                per-employee action, same pattern as /admin-management */}
            <Route
              path="/face-enrollment"
              element={
                <ProtectedRoute allowedRoles={["admin"]}>
                  <FaceEnrollment />
                </ProtectedRoute>
              }
            />

            {/* Restricted via ProtectedRoute so managers/employees can't hit it
                directly even though they share this layout block */}
            <Route
              path="/admin-management"
              element={
                <ProtectedRoute allowedRoles={["admin", "employee", "manager"]} permission="adminAccess.can_manage_torchx_management">
                  <AdminManagement />
                </ProtectedRoute>
              }
            />

            {/* TorchX Policy — creation/publish/report page, Admin only.
                SuperAdmin has its own copy at /superadmin-policy-management. */}
            <Route
              path="/admin-policy-management"
              element={
                <ProtectedRoute allowedRoles={["admin", "employee", "manager"]} permission="adminAccess.can_manage_policy_management">
                  <PolicyManagement />
                </ProtectedRoute>
              }
            />

            <Route
              path="/announcement"
              element={
                <ProtectedRoute permission="announcements.can_view_announcements">
                  <Announce />
                </ProtectedRoute>
              }
            />
            <Route
              path="/announcement-employee"
              element={
                <ProtectedRoute permission="announcements.can_view_announcements">
                  <Announceem />
                </ProtectedRoute>
              }
            />
            <Route
              path="/announcement-manager"
              element={
                <ProtectedRoute permission="announcements.can_view_announcements">
                  <Announcema />
                </ProtectedRoute>
              }
            />

            <Route
              path="/document"
              element={
                <ProtectedRoute permission="documents.can_view_all_documents">
                  <Doc />
                </ProtectedRoute>
              }
            />
            <Route
              path="/document-manager"
              element={
                <ProtectedRoute
                  permissionGroup={[
                    "documents.can_view_all_documents",
                    "documents.can_upload_documents",
                  ]}
                >
                  <Managerdocument />
                </ProtectedRoute>
              }
            />
            <Route
              path="/document-admin"
              element={
                <ProtectedRoute permission="documents.can_upload_documents">
                  <Admindocument />
                </ProtectedRoute>
              }
            />
            <Route
              path="/document-admin-team"
              element={
                <ProtectedRoute permission="documents.can_view_all_documents">
                  <Adminteamdocument />
                </ProtectedRoute>
              }
            />

            <Route
              path="/admin-complaints"
              element={
                <ProtectedRoute permission="tickets.can_raise_ticket" planFeature="tickets">
                  <AdminComplaints />
                </ProtectedRoute>
              }
            />
            <Route
              path="/manager-complaints"
              element={
                <ProtectedRoute permission="tickets.can_raise_ticket" planFeature="tickets">
                  <ManagerComplaints />
                </ProtectedRoute>
              }
            />
            <Route
              path="/employee-complaints"
              element={
                <ProtectedRoute permission="tickets.can_raise_ticket" planFeature="tickets">
                  <EmployeeComplaints />
                </ProtectedRoute>
              }
            />

            <Route
              path="/recruitment-admin"
              element={
                <ProtectedRoute
                  planFeature="recruitment"
                  permissionGroup={[
                    "recruitment.can_view_hiring_requisitions",
                    "recruitment.can_create_hiring_requisition",
                    "recruitment.can_view_candidates",
                    "recruitment.can_add_candidate",
                  ]}
                >
                  <Adminrecruitment />
                </ProtectedRoute>
              }
            />
            <Route
              path="/recruitment-manager"
              element={
                <ProtectedRoute
                  planFeature="recruitment"
                  permissionGroup={[
                    "recruitment.can_view_hiring_requisitions",
                    "recruitment.can_create_hiring_requisition",
                    "recruitment.can_view_candidates",
                    "recruitment.can_add_candidate",
                  ]}
                >
                  <Managerrecruitment />
                </ProtectedRoute>
              }
            />
            <Route
              path="/manager/recruitment"
              element={
                <ProtectedRoute
                  planFeature="recruitment"
                  permissionGroup={[
                    "recruitment.can_view_hiring_requisitions",
                    "recruitment.can_create_hiring_requisition",
                    "recruitment.can_view_candidates",
                    "recruitment.can_add_candidate",
                  ]}
                >
                  <Managerrecruitment />
                </ProtectedRoute>
              }
            />
          </Route>

          <Route
            element={
              <ProtectedRoute allowedRoles={["superadmin"]}>
                <MainLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/superadmin-dashboard"          element={<SuperAdminDashboard />} />
            <Route path="/superadmin-training" element={<TrainingPage superAdminView />} />
            <Route path="/superadmin-organisations"      element={<SuperAdminOrganisations />} />
            <Route path="/superadmin-announcements"      element={<SuperAdminAnnouncements />} />
            <Route path="/superadmin-leaves"              element={<ProtectedRoute><SuperAdminLeaves /></ProtectedRoute>} />
            <Route path="/superadmin-reviews"             element={<ProtectedRoute planFeature="review"><SuperAdminReviews /></ProtectedRoute>} />
            <Route path="/superadmin-settings"            element={<SuperAdminSettings />} />
            <Route path="/superadmin-documents"           element={<ProtectedRoute><SuperAdminDocuments /></ProtectedRoute>} />
            <Route path="/superadmin-complaints"          element={<ProtectedRoute planFeature="tickets"><SuperAdminComplaints /></ProtectedRoute>} />
            <Route path="/superadmin-timesheet"           element={<ProtectedRoute planFeature="timesheet"><SuperAdmintimesheet /></ProtectedRoute>} />
            <Route path="/superadmin-asset-management"    element={<ProtectedRoute planFeature="asset"><Superadminasset /></ProtectedRoute>} />
            <Route path="/superadmin-management"          element={<SuperAdminManagement />} />
            <Route path="/superadmin-recruitment" element={<ProtectedRoute planFeature="recruitment"><Adminrecruitment /></ProtectedRoute>} />
            <Route path="/superadmin-recruitment-approvals" element={<Navigate to="/superadmin-recruitment?tab=approvals" replace />} />
            <Route path="/superadmin-policy-management"   element={<PolicyManagement />} />
            <Route path="/superadmin-payroll"              element={<Payroll />} />
            <Route path="/superadmin-reimbursement"        element={<ProtectedRoute><ReimbursementSuperadmin /></ProtectedRoute>} />
          </Route>

          {/* Shared across every logged-in role. These previously lived duplicated
              inside both the admin/manager/employee block and the superadmin block;
              since react-router resolves ties between equal-specificity routes by
              declaration order, the first (admin/manager/employee-only) block always
              won the match — so a super admin hitting /notifications or /help-center
              was matched against an allowedRoles list that didn't include "superadmin"
              and got bounced to Access Restricted. Single shared block, single
              source of truth, fixes that for every role at once. */}
          <Route
            element={
              <ProtectedRoute allowedRoles={["admin", "manager", "employee", "superadmin"]}>
                <MainLayout />
              </ProtectedRoute>
            }
          >
            <Route path="/field-operations" element={<ProtectedRoute permission="navigation.can_view_field_operations"><FieldOperations /></ProtectedRoute>} />
            {/* Reports & Analytics lives in this shared block so SuperAdmin is matched too. UI gate only - the server authorises every report and export. */}
            <Route path="/reports" element={<ProtectedRoute permission="reports.can_view_reports"><Reports /></ProtectedRoute>} />
            <Route path="/reports/:key" element={<ProtectedRoute permission="reports.can_view_reports"><Reports /></ProtectedRoute>} />
            <Route path="/help-center"    element={<HelpCenter />} />
            <Route path="/notifications"  element={<NotificationsPage />} />
            <Route path="/self-service"   element={<ProtectedRoute permission="navigation.can_view_self_service"><SelfServicePortal /></ProtectedRoute>} />
            <Route path="/my-policies"    element={<ProtectedRoute permission="navigation.can_view_policies"><MyPolicies /></ProtectedRoute>} />
            <Route path="/overtime"       element={<Overtime />} />
            <Route path="/regularization/:role" element={<ProtectedRoute planFeature="regularization"><Regularization /></ProtectedRoute>} />
            <Route path="/requests" element={<ServiceRequests />} />
            {/* Meetings moved to TorchX Peple. Old links/bookmarks/notifications land there. */}
            <Route path="/meetings"       element={<ExternalRedirect to="/peple/meetings" />} />
            <Route path="/meetings/:id"   element={<ExternalRedirect to="/peple/meetings" />} />
            {/* Rewards & Gamification (all roles; SuperAdmin only sees the admin console) */}
            <Route path="/gamification"       element={<ProtectedRoute planFeature="gamification"><GamificationHub /></ProtectedRoute>} />
            <Route path="/gamification-admin" element={<ProtectedRoute allowedRoles={["admin", "superadmin"]} planFeature="gamification"><GamificationAdmin /></ProtectedRoute>} />
          </Route>

          <Route path="*" element={<NotFoundRoute />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

export default App;