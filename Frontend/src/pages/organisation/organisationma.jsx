"use client";

import { useMemo } from "react";
import { useGetOrgInfoManager } from "../../auth/server-state/manager/managgerother/managerother.hook";
import OrganisationChartPage from "../../components/OrganisationChartPage";
import { fullName, idStr, isWorking } from "../../components/orgHierarchy";

export default function OrganizationPageManager() {
  const { data, isLoading: loading } = useGetOrgInfoManager();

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

  const currentManagerId = idStr(data?.currentManagerId);
  const mark = useMemo(
    () => ({
      mgr: (m) => !!currentManagerId && idStr(m._id) === currentManagerId,
    }),
    [currentManagerId],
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
      fallbackUserName={fullName(data?.current_manager)}
    />
  );
}
