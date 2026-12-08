import {
  useQuery,
  useMutation,
  useQueryClient,
  keepPreviousData,
} from "@tanstack/react-query";
import { toast } from "react-hot-toast";

import {
  reviewToAdmin,
  getAllReviews,
  getTodayCheckins,
  getAttendanceOverview,
  getAttendanceHistory,
  getOrgInfo,
  getStorageUsage,
  getStorageFiles,
  changeSuperAdminPassword,
  forgotPasswordSuperAdmin,
  verifySuperAdminOtp,
  resetSuperAdminPassword,
  createAdmin,
  updateAdmin,
  deleteAdmin,
  getAllAdmins,
  promoteAdminToSuperAdmin,
  demoteSuperAdminToAdmin,
  demoteAdminToManager,
  addManager,
  addEmployee,
  getAllManagers,
  getAllEmployees,
  editEmployee,
  getParticularEmployee,
  getParticularManager,
  deleteEmployee,
  getNoOfEmployees,
  getAllPersonalDocumentsSuperAdmin,
  getAllExpenseDocumentsSuperAdmin,
  getDocumentDetailsSuperAdmin,
  updatePermissions,
  getPermissions,
  getInactiveUsers,
  setAdminWorkingStatus,
  getActiveUserCount,
  getKioskPasswordStatus,
  setKioskPassword,
  getLeavePolicy,
  setLeavePolicy,
  getParticularAdmin,
  setAdminHRRole,
  superAdminAcknowledgeReview,
  promoteEmployeeToTeamLead,
  assignEmployeeToTeamLead,
  getTeamLeadMembers,
  removeEmployeeFromTeamLead,
  demoteTeamLeadToEmployee, 
} from "../../../api/superadmin/other/su.other";

export const useReviewToAdmin = () => {
  return useMutation({
    mutationFn: reviewToAdmin,
  });
};

export const useGetAllReviews = (params = {}) => {
  return useQuery({
    queryKey: ["allReviews", params],
    queryFn: () => getAllReviews(params),
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
  });
};

export const useSetAdminHRRole = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: setAdminHRRole,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admins"] });
    },
  });
};

export const useSuperAdminAcknowledgeReview = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: superAdminAcknowledgeReview,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["allReviews"] });
    },
  });
};

export const useGetTodayCheckins = () => {
  return useQuery({
    queryKey: ["today-checkins"],
    queryFn: getTodayCheckins,
    staleTime: 1000 * 60,
    refetchOnWindowFocus: false,
  });
};

// Attendance Details modal (Today / Monthly tabs).
export const useGetAttendanceOverview = (
  { type = "today", month, year } = {},
  options = {},
) => {
  return useQuery({
    queryKey: [
      "attendanceOverview",
      type,
      type === "monthly" ? month : null,
      type === "monthly" ? year : null,
    ],
    queryFn: () => getAttendanceOverview({ type, month, year }),
    staleTime: 30 * 1000,
    ...options,
  });
};

// "History" button on the Monthly tab — day-wise history for one employee.
export const useGetAttendanceHistory = (
  employeeId,
  { startDate, endDate } = {},
  options = {},
) => {
  return useQuery({
    queryKey: [
      "attendanceHistory",
      employeeId,
      startDate ?? null,
      endDate ?? null,
    ],
    queryFn: () => getAttendanceHistory(employeeId, { startDate, endDate }),
    enabled: !!employeeId,
    staleTime: 30 * 1000,
    ...options,
  });
};

export const useGetOrgInfo = () => {
  return useQuery({
    queryKey: ["org-info"],
    queryFn: getOrgInfo,
    staleTime: 1000 * 60 * 10,
    refetchOnWindowFocus: false,
    refetchInterval: 1000 * 60 * 1,
  });
};

// Powers the "Storage" tab in Settings. Not auto-refetched on an interval —
// it does a handful of live MongoDB aggregations + an ImageKit API call, so
// only refetch on demand (mount / manual "Refresh").
export const useGetStorageUsage = (options = {}) => {
  return useQuery({
    queryKey: ["storage-usage"],
    queryFn: () => getStorageUsage(false),
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
    ...options,
  });
};

export const useRefreshStorageUsage = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => getStorageUsage(true),
    onSuccess: (data) => {
      queryClient.setQueryData(["storage-usage"], data);
      queryClient.invalidateQueries({ queryKey: ["storage-files"] });
    },
  });
};

export const useGetStorageFiles = (params) => {
  return useQuery({
    queryKey: ["storage-files", params],
    queryFn: () => getStorageFiles(params),
    placeholderData: keepPreviousData,
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });
};

export const useChangeSuperAdminPassword = () => {
  return useMutation({
    mutationFn: changeSuperAdminPassword,
  });
};

export const useKioskPasswordStatus = () => {
  return useQuery({
    queryKey: ["superadmin", "kiosk-password-status"],
    queryFn: getKioskPasswordStatus,
  });
};

export const useSetKioskPassword = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: setKioskPassword,
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["superadmin", "kiosk-password-status"],
      });
    },
  });
};

export const useForgotPasswordSuperAdmin = () => {
  return useMutation({
    mutationFn: forgotPasswordSuperAdmin,
  });
};

export const useVerifySuperAdminOtp = () => {
  return useMutation({
    mutationFn: verifySuperAdminOtp,
  });
};

export const useResetSuperAdminPassword = () => {
  return useMutation({
    mutationFn: resetSuperAdminPassword,
  });
};

export const useCreateAdmin = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createAdmin,

    onSuccess: (response) => {
      toast.success(response.message, {
        position: "top-right",
        duration: 5000,
        style: {
          background: "#FFFFFF",
          color: "#16A34A",
          borderRadius: "10px",
          padding: "14px 16px",
          fontSize: "14px",
          fontWeight: "500",
        },
      });

      queryClient.invalidateQueries({
        queryKey: ["admins"],
      });
    },

    onError: (error) => {
      toast.error(error?.response?.data?.message || "Something went wrong", {
        position: "top-right",
        duration: 5000,
        icon: "❌",
        style: {
          background: "#FFFFFF",
          color: "#16A34A",
          borderRadius: "10px",
          padding: "14px 16px",
          fontSize: "14px",
          fontWeight: "500",
        },
      });
    },
  });
};

export const useUpdateAdmin = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, data }) => updateAdmin(id, data),

    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["admins"],
      });
    },
  });
};

export const useDeleteAdmin = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteAdmin,

    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["admins"],
      });
    },
  });
};

export const useGetAllAdmins = (options = {}) => {
  return useQuery({
    queryKey: ["admins"],
    queryFn: getAllAdmins,
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
    ...options,
  });
};

export const useAddManager = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: addManager,

    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["managers"],
      });
    },
  });
};

export const useAddEmployee = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: addEmployee,

    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["employees"],
      });
    },
  });
};

export const useGetAllManagers = (options = {}) => {
  return useQuery({
    queryKey: ["managers"],
    queryFn: getAllManagers,
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
    ...options,
  });
};

export const useGetAllEmployees = (options = {}) => {
  return useQuery({
    queryKey: ["employees"],
    queryFn: getAllEmployees,
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
    ...options,
  });
};


// ==========================================
// TEAM LEAD MANAGEMENT HOOKS
// ==========================================

// Get employees assigned to a particular Team Lead
export const useGetTeamLeadMembers = (teamLeadId, options = {}) => {
  return useQuery({
    queryKey: ["team-lead-members", teamLeadId],
    queryFn: () => getTeamLeadMembers(teamLeadId),
    enabled: !!teamLeadId,
    staleTime: 1000 * 60 * 2,
    ...options,
  });
};

// Common cache refresh after Team Lead changes
const invalidateTeamLeadQueries = (queryClient) => {
  queryClient.invalidateQueries({ queryKey: ["employees"] });
  queryClient.invalidateQueries({ queryKey: ["managers"] });
  queryClient.invalidateQueries({ queryKey: ["team-lead-members"] });
  queryClient.invalidateQueries({ queryKey: ["org-info"] });
};

// Promote Employee to Team Lead
export const usePromoteEmployeeToTeamLead = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: promoteEmployeeToTeamLead,

    onSuccess: (response) => {
      invalidateTeamLeadQueries(queryClient);
      toast.success(
        response?.message || "Employee promoted to Team Lead successfully"
      );
    },

    onError: (error) => {
      toast.error(
        error?.response?.data?.message ||
        "Failed to promote employee to Team Lead"
      );
    },
  });
};

// Assign Employee to Team Lead
export const useAssignEmployeeToTeamLead = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: assignEmployeeToTeamLead,

    onSuccess: (response) => {
      invalidateTeamLeadQueries(queryClient);
      toast.success(
        response?.message || "Employee assigned to Team Lead successfully"
      );
    },

    onError: (error) => {
      toast.error(
        error?.response?.data?.message ||
        "Failed to assign employee to Team Lead"
      );
    },
  });
};

// Remove Employee from Team Lead
export const useRemoveEmployeeFromTeamLead = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: removeEmployeeFromTeamLead,

    onSuccess: (response) => {
      invalidateTeamLeadQueries(queryClient);
      toast.success(
        response?.message || "Employee removed from Team Lead successfully"
      );
    },

    onError: (error) => {
      toast.error(
        error?.response?.data?.message ||
        "Failed to remove employee from Team Lead"
      );
    },
  });
};

// Demote Team Lead to Regular Employee
export const useDemoteTeamLead = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: demoteTeamLeadToEmployee,
    onSuccess: (response) => {
      invalidateTeamLeadQueries(queryClient);
      toast.success(response?.message || "Team Lead role removed successfully");
    },
    onError: (error) => {
      toast.error(
        error?.response?.data?.message || "Failed to remove Team Lead role"
      );
    },
  });
};


export const useEditEmployee = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ uid, data }) => editEmployee(uid, data),

    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      queryClient.invalidateQueries({ queryKey: ["managers"] });
      queryClient.invalidateQueries({ queryKey: ["org-info"] });
    },
  });
};

export const useGetParticularEmployee = (uid) => {
  return useQuery({
    queryKey: ["employee", uid],
    queryFn: () => getParticularEmployee(uid),
    enabled: !!uid,
    refetchOnWindowFocus: false,
  });
};

export const useGetParticularManager = (uid) => {
  return useQuery({
    queryKey: ["manager", uid],
    queryFn: () => getParticularManager(uid),
    enabled: !!uid,
    refetchOnWindowFocus: false,
  });
};

export const useDeleteEmployee = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteEmployee,

    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["employees"],
      });

      queryClient.invalidateQueries({
        queryKey: ["managers"],
      });
    },
  });
};

export const useGetNoOfEmployees = () => {
  return useQuery({
    queryKey: ["employee-count"],
    queryFn: getNoOfEmployees,
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });
};

export const useGetAllPersonalDocumentsSuperAdmin = () => {
  return useQuery({
    queryKey: ["superadmin-personal-documents"],
    queryFn: getAllPersonalDocumentsSuperAdmin,
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });
};

export const useGetAllExpenseDocumentsSuperAdmin = () => {
  return useQuery({
    queryKey: ["superadmin-expense-documents"],
    queryFn: getAllExpenseDocumentsSuperAdmin,
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });
};

export const useGetDocumentDetailsSuperAdmin = (documentId) => {
  return useQuery({
    queryKey: ["superadmin-document", documentId],
    queryFn: () => getDocumentDetailsSuperAdmin(documentId),
    enabled: !!documentId,
    refetchOnWindowFocus: false,
  });
};

export const useGetPermissions = (id, user_model) => {
  return useQuery({
    queryKey: ["permissions", id, user_model],
    queryFn: () => getPermissions(id, user_model),
    enabled: !!id && !!user_model,
    refetchOnWindowFocus: false,
    staleTime: 1000 * 60 * 2,
  });
};

export const useUpdatePermissions = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updatePermissions,
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ["permissions", variables.id],
      });
    },
  });
};

export const useSuperAdminInactiveUsers = () => {
  return useQuery({
    queryKey: ["superadmin", "inactive-users"],
    queryFn: getInactiveUsers,
  });
};

export const useSetAdminWorkingStatus = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      working_status,
      noticePeriodAllowed,
      noticePeriodMonths,
      lastWorkingDay,
    }) => {
      try {
        return await setAdminWorkingStatus(id, working_status, {
          noticePeriodAllowed,
          noticePeriodMonths,
          lastWorkingDay,
        });
      } catch (err) {
        const payload = err?.response?.data || err?.data || err;
        throw payload;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ["superadmin", "inactive-users"],
      });
      queryClient.invalidateQueries({
        queryKey: ["superadmin", "all-employees"],
      });
      queryClient.invalidateQueries({ queryKey: ["superadmin", "all-admins"] });
      queryClient.invalidateQueries({ queryKey: ["admins"] });
    },
  });
};

export const useSuperAdminActiveUserCount = () => {
  return useQuery({
    queryKey: ["superadmin", "active-user-count"],
    queryFn: getActiveUserCount,
  });
};

export const useGetLeavePolicy = () => {
  return useQuery({
    queryKey: ["superadmin", "leave-policy"],
    queryFn: getLeavePolicy,
    staleTime: 1000 * 60 * 5,
    refetchOnWindowFocus: false,
  });
};

export const useSetLeavePolicy = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: setLeavePolicy,

    onSuccess: (response) => {
      toast.success(response.message, {
        position: "top-right",
        duration: 5000,
        style: {
          background: "#FFFFFF",
          color: "#16A34A",
          borderRadius: "10px",
          padding: "14px 16px",
          fontSize: "14px",
          fontWeight: "500",
        },
      });

      queryClient.invalidateQueries({
        queryKey: ["superadmin", "leave-policy"],
      });
    },

    onError: (error) => {
      toast.error(error?.response?.data?.message || "Something went wrong", {
        position: "top-right",
        duration: 5000,
        icon: "❌",
        style: {
          background: "#FFFFFF",
          color: "#16A34A",
          borderRadius: "10px",
          padding: "14px 16px",
          fontSize: "14px",
          fontWeight: "500",
        },
      });
    },
  });
};

export const useGetParticularAdmin = (uid) => {
  return useQuery({
    queryKey: ["admin-detail", uid],
    queryFn: () => getParticularAdmin(uid),
    enabled: !!uid,
    refetchOnWindowFocus: false,
  });
};

export const usePromoteAdminToSuperAdmin = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: promoteAdminToSuperAdmin,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admins"] });
      toast.success("Admin promoted to Super Admin successfully");
    },
    onError: (error) => {
      toast.error(error?.response?.data?.message || "Failed to promote admin");
    },
  });
};

export const useDemoteSuperAdminToAdmin = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: demoteSuperAdminToAdmin,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admins"] });
      toast.success("Super Admin demoted to Manager successfully");
    },
    onError: (error) => {
      toast.error(error?.response?.data?.message || "Failed to demote admin");
    },
  });
};

export const useDemoteAdminToManager = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: demoteAdminToManager,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admins"] });
      queryClient.invalidateQueries({ queryKey: ["managers"] });
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      toast.success("Admin demoted to Manager successfully");
    },
    onError: (error) => {
      toast.error(error?.response?.data?.message || "Failed to demote admin");
    },
  });
};