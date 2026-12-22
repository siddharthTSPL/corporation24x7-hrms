import React from "react";
import { useQuery } from "@tanstack/react-query";
import { getApprovedByMe } from "../../auth/api/timesheet/timesheet.api";
import TimesheetTrackerDropdown from "./TimesheetTracker";

const fmtDay = (d) =>
  new Date(d).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });

export default function ApprovedHistory() {
  // The key starts with "tsPendingApprovals", so this list refreshes after an approval.
  const { data, isLoading, isError } = useQuery({
    queryKey: ["tsPendingApprovals", "approvedByMe"],
    queryFn: getApprovedByMe,
  });
  const timesheets = data?.timesheets || [];

  return (
    <div className="flex flex-col gap-2 mt-4 min-w-0">
      <div className="font-bold text-[16px] text-gray-900">
        Previously Approved
      </div>
      {isLoading && <div className="text-[12px] text-gray-400">Loading…</div>}
      {isError && (
        <div className="text-[12px] text-red-600">
          Could not load approved timesheets.
        </div>
      )}
      {!isLoading && !isError && timesheets.length === 0 && (
        <div className="text-[12px] text-gray-400">
          No approved timesheets yet.
        </div>
      )}
      {timesheets.map((ts) => (
        <div
          key={ts._id}
          className="bg-white border border-gray-200 rounded-lg p-4 min-w-0"
        >
          <div className="font-semibold text-[14px] text-gray-900 break-words">
            {ts.ownerName || "Employee"}
          </div>
          <div className="text-[12px] text-gray-400 mb-2">
            Week of {fmtDay(ts.week_start)}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <TimesheetTrackerDropdown timesheet={ts} />
          </div>
        </div>
      ))}
    </div>
  );
}
