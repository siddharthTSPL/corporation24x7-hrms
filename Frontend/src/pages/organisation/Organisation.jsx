"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  useGetOrgInfo,
  useGetAllAdmins,
} from "../../auth/server-state/adminother/adminother.hook";
import { useGetMeAdmin } from "../../auth/server-state/adminauth/adminauth.hook";
import { findAllManagers } from "../../auth/api/adminapi/auth/ad.auth.api";
import { getAllEmployee } from "../../auth/api/adminapi/other/ad.other.api";
import OrganisationChartPage from "../../components/OrganisationChartPage";
import {
  fullName,
  idStr,
  mergeAdminOrgData,
} from "../../components/orgHierarchy";

export default function OrganizationPageAdmin() {
  const { data: orgInfo, isLoading: loadingOrg } = useGetOrgInfo();
  const { data: meAdmin, isLoading: loadingMe } = useGetMeAdmin();
  const { data: allAdminsData, isLoading: loadingAdmins } = useGetAllAdmins();

  const { data: allManagersData, isLoading: loadingManagers } = useQuery({
    queryKey: ["managers", "org-full"],
    queryFn: async () => {
      try {
        return await findAllManagers();
      } catch {
        return null;
      }
    },
    staleTime: 0,
    retry: false,
  });

  const { data: allEmployeesData, isLoading: loadingEmployees } = useQuery({
    queryKey: ["employees", "org-full"],
    queryFn: async () => {
      try {
        return await getAllEmployee();
      } catch {
        return null;
      }
    },
    staleTime: 0,
    retry: false,
  });

  const merged = useMemo(
    () =>
      mergeAdminOrgData({
        orgInfo,
        meAdmin,
        allAdminsData,
        allManagersData,
        allEmployeesData,
      }),
    [orgInfo, meAdmin, allAdminsData, allManagersData, allEmployeesData],
  );

  const myAdminId = merged?.currentAdminId || "";
  const mark = useMemo(
    () => ({
      admin: (a) =>
        !!a.isCurrentUser || (!!myAdminId && idStr(a._id) === myAdminId),
      mgr: (m) => !!m.isCurrentUser,
      emp: (e) => !!e.isCurrentUser,
    }),
    [myAdminId],
  );

  const loading =
    loadingOrg || loadingMe || loadingAdmins || loadingManagers || loadingEmployees;
  const fallbackName = fullName(meAdmin?.user || meAdmin);

  return (
    <OrganisationChartPage
      orgName={merged?.orgName || "My Organisation"}
      orgLogo={merged?.orgLogo || null}
      superAdmin={merged?.superAdmin || null}
      admins={merged?.admins || []}
      managers={merged?.managers || []}
      employees={merged?.employees || []}
      mark={mark}
      loading={loading}
      fallbackUserName={fallbackName}
    />
  );
}
