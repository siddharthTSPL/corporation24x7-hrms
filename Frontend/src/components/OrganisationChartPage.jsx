"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  Crown,
  Users,
  Building2,
  ShieldCheck,
  Briefcase,
  Download,
  Search,
  X,
  Loader2,
  CheckCircle2,
  Filter,
  GitBranch,
} from "lucide-react";

import { OrgTreeView } from "./OrgChartTree";
import { collectMatches, exportOrgChartPng } from "./orgChartExport";
import {
  buildHierarchy,
  collectDepartments,
  findCurrentContext,
} from "./orgHierarchy";

const FontLoader = () => (
  <>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link
      rel="preconnect"
      href="https://fonts.gstatic.com"
      crossOrigin="anonymous"
    />
    <link
      href="https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=DM+Sans:wght@400;500;600;700&family=Syne:wght@600;700;800&display=swap"
      rel="stylesheet"
    />
  </>
);

const norm = (s = "") => s.toLowerCase().trim();

const TREE_THEME = {
  acc: "#730042",
  ring: "rgba(115,0,66,0.13)",
  line: "#dcc0d0",
  pill: "#730042",
  head: "'Syne',sans-serif",
  mono: "'DM Mono',monospace",
};

const STYLES = `
  .org-page-root { contain: inline-size; }
  .org-page-root.is-scrolling .ot-card,
  .org-page-root.is-scrolling .org-stat-card { pointer-events: none; }

  .org-scroll {
    overscroll-behavior-x: contain;
    scrollbar-width: none;
    -ms-overflow-style: none;
    -webkit-overflow-scrolling: touch;
  }
  .org-scroll::-webkit-scrollbar { display: none; width: 0; height: 0; }

  .org-hbar { scrollbar-width: thin; scrollbar-color: #c9afc0 #f5edf2; }
  .org-hbar::-webkit-scrollbar { height: 12px; }
  .org-hbar::-webkit-scrollbar-track { background: #f5edf2; border-radius: 8px; }
  .org-hbar::-webkit-scrollbar-thumb { background: #c9afc0; border-radius: 8px; border: 2px solid #f5edf2; }
  .org-hbar::-webkit-scrollbar-thumb:hover { background: #730042; }
`;

function StatCard({ label, value, sub, icon: Icon, barBg, iconBg, iconColor }) {
  return (
    <div className="org-stat-card bg-white border border-[#eedde8] rounded-xl p-3.5 sm:p-4 flex items-center gap-3 shadow-[0_1px_6px_rgba(115,0,66,0.04)] relative overflow-hidden transition-transform duration-150 hover:-translate-y-0.5 min-w-0">
      <div className={`absolute top-0 left-0 right-0 h-[3px] ${barBg}`} />
      <div
        className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl shrink-0 flex items-center justify-center ${iconBg}`}
      >
        <Icon size={16} className={iconColor} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[16px] sm:text-[18px] font-bold text-[#1a0d14] leading-none m-0 truncate font-['Syne',sans-serif]">
          {value}
        </p>
        <p className="text-[11px] sm:text-[12px] text-[#6b4e5e] font-semibold mt-1 mb-0 truncate">
          {label}
        </p>
        {sub && (
          <p className="text-[10px] text-[#a7899a] mt-0.5 mb-0 truncate">
            {sub}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Unified Organisation Chart Page used identically by:
 * Super Admin, Admin, Manager, and Employee.
 * `onOpen` is passed ONLY by Super Admin for the card-click detail drawer.
 */
export default function OrganisationChartPage({
  orgName = "My Organisation",
  orgLogo = null,
  superAdmin = null,
  admins = [],
  managers = [],
  employees = [],
  mark = {},
  onOpen = null,
  loading = false,
  fallbackUserName = "",
}) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [exportStatus, setExportStatus] = useState(null);

  const inputRef = useRef(null);
  const rootRef = useRef(null);
  const chartRef = useRef(null);
  const exportRef = useRef(null);
  const barRef = useRef(null);
  const [bar, setBar] = useState({ sw: 0, show: false });
  const [pos, setPos] = useState({ left: 0, width: 0, visible: false });

  const built = useMemo(() => {
    if (loading || !superAdmin) return null;
    return buildHierarchy({
      superAdmin,
      orgName,
      orgLogo,
      admins,
      managers,
      employees,
      attachOrphans: true,
      mark,
      onOpen: onOpen || undefined,
    });
  }, [loading, superAdmin, orgName, orgLogo, admins, managers, employees, mark, onOpen]);

  const root = built?.root || null;
  const totalNodes = superAdmin
    ? 1 + admins.length + managers.length + employees.length
    : 0;
  const teamLeadsCount = useMemo(
    () =>
      employees.filter(
        (e) =>
          e.isTeamLead === true ||
          String(e.employeeType || "")
            .trim()
            .toLowerCase()
            .replace(/[\s_-]/g, "") === "teamlead",
      ).length,
    [employees],
  );

  const departments = useMemo(() => collectDepartments(root), [root]);
  const myContext = useMemo(
    () => findCurrentContext(root, fallbackUserName),
    [root, fallbackUserName],
  );

  const q = norm(searchQuery);
  const matches = useMemo(
    () => collectMatches(root, q, departmentFilter),
    [root, q, departmentFilter],
  );
  const matchCount = matches.size;
  const hasFilter = Boolean(q || departmentFilter);

  useEffect(() => {
    const fn = (e) => {
      if (e.key === "Escape") {
        setSearchOpen(false);
        setSearchQuery("");
      }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, []);

  useEffect(() => {
    if (searchOpen) setTimeout(() => inputRef.current?.focus(), 40);
  }, [searchOpen]);

  useEffect(() => {
    const inner = exportRef.current;
    const sc = chartRef.current;
    const rootEl = rootRef.current;
    if (!inner || !sc) return undefined;
    const BAR_H = 14;
    let raf = 0;
    let scrollTimer = 0;
    const measure = () => {
      raf = 0;
      const r = sc.getBoundingClientRect();
      const vh = window.innerHeight;
      setBar((prev) => {
        const next = {
          sw: inner.scrollWidth,
          show: inner.scrollWidth > sc.clientWidth + 1,
        };
        return prev.sw === next.sw && prev.show === next.show ? prev : next;
      });
      const visible = r.bottom > BAR_H && r.top < vh - BAR_H;
      setPos((prev) =>
        prev.left === r.left &&
        prev.width === r.width &&
        prev.visible === visible
          ? prev
          : { left: r.left, width: r.width, visible },
      );
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    const onScroll = (e) => {
      rootEl?.classList.add("is-scrolling");
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(
        () => rootEl?.classList.remove("is-scrolling"),
        140,
      );
      if (e.target !== sc && e.target !== barRef.current) schedule();
    };
    measure();
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(schedule)
        : null;
    ro?.observe(inner);
    ro?.observe(sc);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", onScroll, true);
      clearTimeout(scrollTimer);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  const syncScroll = (from, to) => {
    if (from && to && to.scrollLeft !== from.scrollLeft) {
      to.scrollLeft = from.scrollLeft;
    }
  };

  const handleExport = useCallback(async () => {
    if (exportStatus === "loading") return;
    setExportStatus("loading");
    try {
      await exportOrgChartPng({
        target: exportRef.current,
        scroller: chartRef.current,
        filename: `org-chart-${orgName.replace(/\s+/g, "-").toLowerCase()}.png`,
      });
      setExportStatus("done");
      setTimeout(() => setExportStatus(null), 2600);
    } catch {
      setExportStatus(null);
    }
  }, [exportStatus, orgName]);

  const closeSearch = () => {
    setSearchOpen(false);
    setSearchQuery("");
  };

  return (
    <div
      ref={rootRef}
      className="org-page-root w-full max-w-full min-w-0 min-h-screen bg-[#faf5f8] font-['DM_Sans',sans-serif]"
    >
      <FontLoader />
      <style>{STYLES}</style>

      {/* Top Action Bar */}
      <div className="bg-white/95 backdrop-blur border-b border-[#eedde8] px-3 sm:px-6 flex flex-col md:flex-row md:items-center justify-between gap-2.5 py-3 md:py-0 md:min-h-[58px] sticky top-0 z-20">
        <div className="flex items-center gap-2 shrink-0 min-w-0">
          <div className="w-2.5 h-2.5 rounded-full bg-[#730042] shadow-[0_0_0_3px_rgba(115,0,66,0.14)] shrink-0" />
          <span className="text-xs text-[#9e7e90] font-medium truncate">
            {orgName}
          </span>
          <span className="text-[#dcc0d0] shrink-0">›</span>
          <span className="text-[13.5px] text-[#1a0d14] font-bold font-['Syne',sans-serif] whitespace-nowrap">
            Organisation Structure
          </span>
          {!loading && (
            <span className="hidden sm:inline-flex items-center gap-1.5 ml-2 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Live
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 border border-[#e8dde5] rounded-lg px-2.5 bg-white h-9 text-[12.5px] text-[#4a3542]">
            <Filter size={12} className="text-[#9e7e90] shrink-0" />
            <select
              aria-label="Filter by department"
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              className="bg-transparent border-none outline-none text-[12.5px] font-medium text-[#4a3542] cursor-pointer pr-1"
            >
              <option value="">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            {departmentFilter && (
              <button
                type="button"
                onClick={() => setDepartmentFilter("")}
                className="text-[#9e7e90] hover:text-[#730042]"
                aria-label="Clear department filter"
              >
                <X size={12} />
              </button>
            )}
          </div>

          {searchOpen ? (
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="flex items-center gap-2 border border-[#730042] rounded-lg px-2.5 bg-white h-9 w-full sm:w-[250px] shadow-[0_0_0_3px_rgba(115,0,66,0.09)]">
                <Search size={13} className="text-[#9e7e90] shrink-0" />
                <input
                  ref={inputRef}
                  className="border-none outline-none bg-transparent text-[13px] text-[#1a0d14] flex-1 min-w-0 placeholder:text-[#b89aad]"
                  placeholder="Search name, role, ID, dept…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                {searchQuery && (
                  <button
                    type="button"
                    className="text-[#9e7e90] hover:text-[#730042] flex p-0"
                    onClick={() => setSearchQuery("")}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
              <button
                type="button"
                className="flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#e8dde5] bg-white text-[#4a3542] text-[12.5px] font-medium hover:bg-[#fdf6fa] hover:border-[#c9afc0] hover:text-[#730042] shrink-0"
                onClick={closeSearch}
              >
                <X size={13} /> Close
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#e8dde5] bg-white text-[#4a3542] text-[12.5px] font-medium hover:bg-[#fdf6fa] hover:border-[#c9afc0] hover:text-[#730042]"
              onClick={() => setSearchOpen(true)}
            >
              <Search size={13} /> Search
            </button>
          )}

          <button
            type="button"
            className="flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[#730042] bg-[#730042] text-white text-[12.5px] font-medium hover:bg-[#5a0033] hover:border-[#5a0033] disabled:opacity-45 disabled:cursor-not-allowed"
            onClick={handleExport}
            disabled={loading || exportStatus === "loading"}
          >
            {exportStatus === "loading" ? (
              <>
                <Loader2 size={13} className="animate-spin" /> Exporting…
              </>
            ) : (
              <>
                <Download size={13} /> Export PNG
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-[1640px] w-full min-w-0 mx-auto py-5 px-3 sm:px-6 pb-12">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3 mb-5">
          <div className="min-w-0">
            <h1 className="text-[20px] sm:text-[23px] font-extrabold text-[#1a0d14] m-0 tracking-[-0.4px] font-['Syne',sans-serif] truncate">
              {orgName} — Organisation Chart
            </h1>
            <p className="text-xs sm:text-[13px] text-[#8c6d7f] mt-1 mb-0">
              {loading
                ? "Syncing reporting hierarchy from backend…"
                : `${totalNodes} active collaborators · unified reporting structure · your reporting line is highlighted`}
            </p>
          </div>

          {!loading && myContext && (
            <div className="inline-flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#eedde8] shadow-[0_1px_4px_rgba(115,0,66,0.04)] text-xs">
              <div className="flex items-center gap-1.5">
                <GitBranch size={13} className="text-[#730042]" />
                <span className="text-[#9e7e90]">You:</span>
                <span className="font-semibold text-[#1a0d14]">
                  {myContext.name}
                </span>
              </div>
              {myContext.department && myContext.department !== "—" && (
                <div className="flex items-center gap-1">
                  <span className="text-[#9e7e90]">Dept:</span>
                  <span className="font-medium text-[#4a3542]">
                    {myContext.department}
                  </span>
                </div>
              )}
              <div className="flex items-center gap-1">
                <span className="text-[#9e7e90]">Reports to:</span>
                <span className="font-semibold text-[#730042]">
                  {myContext.reportingTo}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Unified 4 KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5 mb-5">
          <StatCard
            label="Total Members"
            value={loading ? "—" : totalNodes}
            sub={loading ? "" : `${departments.length} departments`}
            icon={Building2}
            barBg="bg-[#1a0d14]"
            iconBg="bg-[#1a0d14]/10"
            iconColor="text-[#1a0d14]"
          />
          <StatCard
            label="Admins & Co-Admins"
            value={loading ? "—" : admins.length}
            sub="Executive leadership"
            icon={ShieldCheck}
            barBg="bg-[#730042]"
            iconBg="bg-[#730042]/10"
            iconColor="text-[#730042]"
          />
          <StatCard
            label="Managers"
            value={loading ? "—" : managers.length}
            sub="Department & team leads"
            icon={Briefcase}
            barBg="bg-[#CD166E]"
            iconBg="bg-[#CD166E]/10"
            iconColor="text-[#CD166E]"
          />
          <StatCard
            label="Employees"
            value={loading ? "—" : employees.length}
            sub={
              loading
                ? ""
                : teamLeadsCount > 0
                  ? `Includes ${teamLeadsCount} Team Lead${teamLeadsCount !== 1 ? "s" : ""}`
                  : "Individual contributors"
            }
            icon={Users}
            barBg="bg-[#a8005c]"
            iconBg="bg-[#a8005c]/10"
            iconColor="text-[#a8005c]"
          />
        </div>

        {hasFilter && matchCount === 0 && !loading && (
          <div className="mb-4 px-4 py-2.5 rounded-xl bg-[#fef9c3] border border-[#fde68a] text-xs text-[#92400e] flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Search size={13} className="shrink-0" />
              <span>
                No members matched{" "}
                {searchQuery ? <strong>"{searchQuery}"</strong> : null}
                {searchQuery && departmentFilter ? " in " : null}
                {departmentFilter ? <strong>{departmentFilter}</strong> : null}.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setDepartmentFilter("");
              }}
              className="text-[#730042] font-semibold underline"
            >
              Reset filters
            </button>
          </div>
        )}

        {/* Hierarchy Tree Card */}
        <div className="w-full max-w-full min-w-0 bg-white border border-[#eedde8] rounded-2xl shadow-[0_3px_14px_rgba(115,0,66,0.05)] overflow-hidden">
          <div className="px-3.5 py-3 sm:px-5 border-b border-[#f3e8ef] flex flex-col lg:flex-row lg:items-center lg:justify-between bg-gradient-to-r from-[#fdf8fb] to-white gap-2.5">
            <div className="flex items-center gap-2.5 flex-wrap min-w-0">
              <Crown size={14} className="text-[#730042] shrink-0" />
              <span className="text-[13px] font-bold text-[#1a0d14] font-['Syne',sans-serif] whitespace-nowrap">
                Reporting Hierarchy
              </span>
              <span className="text-[10.5px] py-0.5 px-2 rounded-full bg-[#f5edf2] text-[#7e5a6f] font-semibold font-['DM_Mono',monospace] whitespace-nowrap">
                {loading ? "—" : `${totalNodes} nodes`}
              </span>
              {hasFilter && matchCount > 0 && (
                <span className="text-[10.5px] py-0.5 px-2.5 rounded-full bg-[#fce7f3] text-[#730042] font-semibold whitespace-nowrap">
                  {matchCount} match{matchCount !== 1 ? "es" : ""}
                </span>
              )}
              {onOpen && (
                <span className="hidden sm:inline-block text-[11px] text-[#9e7e90] whitespace-nowrap">
                  · Click any card for details
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
              {[
                { dot: "bg-[#1a0d14]", label: "CEO" },
                { dot: "bg-[#730042]", label: "Admin" },
                { dot: "bg-[#a8005c]", label: "Co-Admin" },
                { dot: "bg-[#CD166E]", label: "Manager" },
                { dot: "bg-[#7c3aed]", label: "Team Lead" },
                { dot: "bg-[#94a3b8]", label: "Employee" },
                {
                  dot: "bg-[#730042]",
                  label: "Your Reporting Line",
                  ring: true,
                },
                { dot: "bg-[#d6c2ce]", label: "Others (hover to highlight)" },
              ].map(({ dot, label, ring }) => (
                <div
                  key={label}
                  className="flex items-center gap-1.5 text-[11px] text-[#7e5a6f] font-medium"
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${dot} ${
                      ring ? "shadow-[0_0_0_2.5px_rgba(115,0,66,0.22)]" : ""
                    }`}
                  />
                  {label}
                </div>
              ))}
            </div>
          </div>

          <div
            data-org-scroll
            ref={chartRef}
            onScroll={() => syncScroll(chartRef.current, barRef.current)}
            className="org-scroll w-full max-w-full min-w-0 bg-white"
            style={{ overflowX: "auto", overflowY: "auto" }}
          >
            <div
              ref={exportRef}
              className="bg-white py-6 px-3 sm:p-8"
              style={{ width: "max-content", minWidth: "100%" }}
            >
              <OrgTreeView
                root={root}
                loading={loading}
                q={q}
                departmentFilter={departmentFilter}
                matches={matches}
                theme={TREE_THEME}
                expandRootChildrenOnLoad
              />
            </div>
          </div>
        </div>
      </div>

      {/* Pinned bottom horizontal scrollbar */}
      <div
        ref={barRef}
        className="org-hbar"
        onScroll={() => syncScroll(barRef.current, chartRef.current)}
        style={{
          position: "fixed",
          left: pos.left,
          bottom: 0,
          width: pos.width,
          height: 14,
          zIndex: 40,
          overflowX: "auto",
          overflowY: "hidden",
          display: bar.show && pos.visible ? "block" : "none",
          background: "transparent",
        }}
      >
        <div style={{ width: bar.sw, height: 1 }} />
      </div>

      {exportStatus && (
        <div className="fixed bottom-4 right-4 left-4 sm:left-auto sm:max-w-[360px] z-[9999] flex items-center gap-2.5 px-4 py-3 rounded-xl bg-[#1a0d14] text-white text-[13px] font-medium shadow-[0_8px_28px_rgba(0,0,0,0.22)] font-['DM_Sans',sans-serif] pointer-events-none">
          {exportStatus === "loading" ? (
            <>
              <Loader2 size={14} className="animate-spin" /> Generating PNG…
            </>
          ) : (
            <>
              <CheckCircle2 size={14} className="text-[#4ade80]" /> Exported!
            </>
          )}
        </div>
      )}
    </div>
  );
}

