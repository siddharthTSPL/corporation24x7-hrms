"use client";

import { useMemo } from "react";
import { useGetOrgInfoEmployee } from "../../auth/server-state/employee/employeeother/employeeother.hook";
import OrganisationChartPage from "../../components/OrganisationChartPage";
import { idStr, isWorking } from "../../components/orgHierarchy";

export default function OrganizationPageEmployee() {
  const { data, isLoading: loading } = useGetOrgInfoEmployee();

  const superAdmin = useMemo(
    () =>
      data?.super_admin
        ? {
            ...data.super_admin,
            organisation_name: data.organisation_name,
          }
        : null,
    [data],
  );

  const admins = useMemo(
    () => (data?.admins || []).filter(isWorking),
    [data],
  );
  const managers = useMemo(
    () => (data?.managers || []).filter(isWorking),
    [data],
  );
  const employees = useMemo(
    () => (data?.employees || []).filter(isWorking),
    [data],
  );

  const currentUserId = idStr(data?.currentUserId);
  const mark = useMemo(
    () => ({
      emp: (e) => !!currentUserId && idStr(e._id) === currentUserId,
    }),
    [currentUserId],
  );

  return (
    <OrganisationChartPage
      orgName={data?.organisation_name || "My Organisation"}
      orgLogo={data?.organisation_logo || null}
      superAdmin={superAdmin}
      admins={admins}
      managers={managers}
      employees={employees}
      mark={mark}
      loading={loading}
    />
  );
}
