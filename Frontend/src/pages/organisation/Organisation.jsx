"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  Crown,
  Users,
  Building2,
  User,
  Download,
  Search,
  X,
  Loader2,
  CheckCircle2,
} from "lucide-react";

import { useGetOrgInfo } from "../../auth/server-state/adminother/adminother.hook";
// Shared collapsible tree (same as SuperAdmin / Manager / Employee pages)
import {
  OrgTreeView,
  collectMatches,
  exportOrgChartPng,
} from "../../components/OrgChartTree";
// Shared reporting-based hierarchy (SuperAdmin -> Admin -> Co-Admin -> Manager -> Employee)
import {
  buildHierarchy,
  flattenNestedOrg,
  idStr,
  fullName,
  getDepartmentName,
} from "../../components/orgHierarchy";

const FontLoader = () => (
  <>
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link
      rel="preconnect"
      href="https://fonts.gstatic.com"
      crossOrigin="anonymous"
    />
    <link
      href="https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=DM+Sans:wght@300;400;500;600&family=Syne:wght@400;500;600;700;800&display=swap"
      rel="stylesheet"
    />
  </>
);

const norm = (s = "") => s.toLowerCase().trim();

const TREE_THEME = {
  acc: "#730042",
  ring: "rgba(115,0,66,0.12)",
  line: "#dcc0d0",
  pill: "#730042",
  head: "'Syne',sans-serif",
  mono: "'DM Mono',monospace",
};

const STYLES = `
  /* Page never scrolls sideways: extra chart width scrolls INSIDE the chart block only */
  .adm-org-root { contain: inline-size; }

  /* While scrolling, cards ignore the mouse so hover highlight can't make them jitter */
  .adm-org-root.is-scrolling [class*="hover:-translate-y"],
  .adm-org-root.is-scrolling .ot-card { pointer-events: none; }

  /* Chart scroll area: native bars hidden, the fixed bar at the bottom of the screen drives horizontal scroll */
  .adm-scroll {
    overscroll-behavior-x: contain;
    scrollbar-width: none;
    -ms-overflow-style: none;
    -webkit-overflow-scrolling: touch;
  }
  .adm-scroll::-webkit-scrollbar { display: none; width: 0; height: 0; }

  /* Horizontal bar pinned to the bottom of the screen */
  .adm-hbar { scrollbar-width: thin; scrollbar-color: #c9afc0 #f5edf2; }
  .adm-hbar::-webkit-scrollbar { height: 12px; }
  .adm-hbar::-webkit-scrollbar-track { background: #f5edf2; border-radius: 8px; }
  .adm-hbar::-webkit-scrollbar-thumb { background: #c9afc0; border-radius: 8px; border: 2px solid #f5edf2; }
  .adm-hbar::-webkit-scrollbar-thumb:hover { background: #730042; }
`;

function StatCard({ label, text, icon: Icon, barBg, iconBg, iconColor }) {
  return (
    <div className="bg-white border border-[#eedde8] rounded-[11px] p-3.5 sm:p-4 flex items-center gap-[11px] sm:gap-[13px] shadow-[0_1px_4px_rgba(115,0,66,0.04)] relative overflow-hidden transition-transform duration-[140ms] hover:-translate-y-0.5 min-w-0">
      <div className={`absolute top-0 left-0 right-0 h-[2px] ${barBg}`} />
      <div
        className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg shrink-0 flex items-center justify-center ${iconBg}`}
      >
        <Icon size={14} className={iconColor} />
      </div>
      <div className="min-w-0">
        <p className="text-[12px] sm:text-[13px] font-semibold text-[#1a0d14] leading-[1.2] m-0 truncate font-['Syne',sans-serif]">
          {text || "—"}
        </p>
        <p className="text-[10px] sm:text-[11px] text-[#b89aad] font-medium mt-[3px] mb-0 truncate">
          {label}
        </p>
      </div>
    </div>
  );
}

export default function OrganizationPageAdmin() {
  const { data, isLoading: loading } = useGetOrgInfo();

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [exportStatus, setExportStatus] = useState(null);
  const inputRef = useRef(null);
  const rootRef = useRef(null);

  // chartRef = horizontally scrolling viewport, exportRef = full-width chart content inside it
  const chartRef = useRef(null);
  const exportRef = useRef(null);
  const barRef = useRef(null);
  const [bar, setBar] = useState({ sw: 0, show: false });
  const [pos, setPos] = useState({ left: 0, width: 0, visible: false });

  const orgName = data?.organisation_name || "My Organisation";

  // id of the logged-in admin (used to highlight "You" + the line up to the CEO)
  const myAdminId = useMemo(
    () =>
      idStr(
        data?.currentAdminId ||
          data?.currentUserId ||
          data?.admin?.id ||
          data?.admin?._id,
      ),
    [data],
  );

  // The API can return either the nested payload ({ admin, coAdmins, managers... })
  // or flat lists ({ admins, managers, employees }). Both end up as the same flat
  // lists and go through the exact same buildHierarchy() as every other role.
  const flat = useMemo(() => {
    if (!data) return null;
    if (Array.isArray(data.admins) && Array.isArray(data.employees)) {
      return {
        superAdmin: {
          ...(data.super_admin || {}),
          organisation_name: data.organisation_name,
        },
        admins: data.admins,
        managers: data.managers || [],
        employees: data.employees,
      };
    }
    return flattenNestedOrg(data);
  }, [data]);

  const root = useMemo(
    () =>
      flat
        ? buildHierarchy({
            ...flat,
            orgName: data.organisation_name,
            orgLogo: data.organisation_logo,
            attachOrphans: true,
            mark: {
              admin: (a) => !!a.isCurrentUser || idStr(a._id) === myAdminId,
              mgr: (m) => !!m.isCurrentUser,
              emp: (e) => !!e.isCurrentUser,
            },
          }).root
        : null,
    [flat, data, myAdminId],
  );

  const totalNodes = flat
    ? 1 + flat.admins.length + flat.managers.length + flat.employees.length
    : 0;

  const myInfo = useMemo(() => {
    const fromList = (flat?.admins || []).find(
      (a) => idStr(a._id) === myAdminId,
    );
    const a = fromList || data?.admin;
    return a ? { ...a, name: a.name || fullName(a) } : null;
  }, [flat, data, myAdminId]);

  const q = norm(searchQuery);
  const matches = useMemo(() => collectMatches(root, q), [root, q]);
  const matchCount = matches.size;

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

  // Horizontal bar is pinned to the bottom of the SCREEN with CSS (bottom: 0).
  // JS only measures left/width of the chart and whether the chart is on screen.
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
    if (from && to && to.scrollLeft !== from.scrollLeft)
      to.scrollLeft = from.scrollLeft;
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
      className="adm-org-root w-full max-w-full min-w-0 bg-[#faf5f8] font-['DM_Sans',sans-serif]"
    >
      <FontLoader />
      <style>{STYLES}</style>

      <div className="bg-white border-b border-[#eedde8] px-3 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 py-3 sm:py-0 sm:h-[54px]">
        <div className="flex items-center gap-2 shrink-0 min-w-0">
          <span className="text-xs text-[#b89aad] font-medium truncate">
            {orgName}
          </span>
          <span className="text-[#dcc0d0] shrink-0">›</span>
          <span className="text-[13px] text-[#1a0d14] font-semibold font-['Syne',sans-serif] whitespace-nowrap">
            Org Chart
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {searchOpen ? (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <div className="flex items-center gap-2 border border-[#730042] rounded-lg px-2.5 bg-white h-9 w-full sm:w-[260px] shadow-[0_0_0_3px_rgba(115,0,66,0.09)] focus-within:shadow-[0_0_0_4px_rgba(115,0,66,0.15)] transition-shadow duration-150">
                  <Search size={13} className="text-[#b89aad] shrink-0" />
                  <input
                    ref={inputRef}
                    className="border-none outline-none bg-transparent text-[13px] text-[#1e293b] font-['DM_Sans',sans-serif] flex-1 min-w-0 placeholder:text-[#b89aad]"
                    placeholder="Search name, role, department…"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                  {searchQuery && (
                    <button
                      className="bg-transparent border-none cursor-pointer text-[#b89aad] flex p-0 hover:text-[#730042] transition-colors"
                      onClick={() => setSearchQuery("")}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
                <button
                  className="flex items-center gap-1.5 py-1.5 px-3.5 rounded-lg border border-[#e8dde5] bg-white text-[#4a3542] text-[13px] font-medium cursor-pointer font-['DM_Sans',sans-serif] transition-colors duration-[130ms] whitespace-nowrap hover:bg-[#fdf6fa] hover:border-[#c9afc0] hover:text-[#730042] shrink-0"
                  onClick={closeSearch}
                >
                  <X size={13} /> Close
                </button>
              </div>
              {searchQuery && (
                <div className="flex items-center gap-1.5 py-1 px-2.5 rounded-full bg-[#fdf0f7] text-[#730042] text-[11px] font-semibold w-fit">
                  {matchCount} match{matchCount !== 1 ? "es" : ""}
                </div>
              )}
            </div>
          ) : (
            <>
              <button
                className="flex items-center gap-1.5 py-1.5 px-3.5 rounded-lg border border-[#e8dde5] bg-white text-[#4a3542] text-[13px] font-medium cursor-pointer font-['DM_Sans',sans-serif] transition-colors duration-[130ms] whitespace-nowrap hover:bg-[#fdf6fa] hover:border-[#c9afc0] hover:text-[#730042]"
                onClick={() => setSearchOpen(true)}
              >
                <Search size={13} /> Search
              </button>
              <button
                className="flex items-center gap-1.5 py-1.5 px-3.5 rounded-lg border border-[#730042] bg-[#730042] text-white text-[13px] font-medium cursor-pointer font-['DM_Sans',sans-serif] transition-colors duration-[130ms] whitespace-nowrap hover:bg-[#5a0033] hover:border-[#5a0033] disabled:opacity-45 disabled:cursor-not-allowed"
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
            </>
          )}
        </div>
      </div>

      <div className="max-w-[1600px] w-full min-w-0 mx-auto py-5 px-3 sm:px-6 pb-12">
        <div className="mb-4">
          <h1 className="text-[19px] font-bold text-[#1a0d14] m-0 tracking-[-0.3px] font-['Syne',sans-serif]">
            Organisation Chart
          </h1>
          <p className="text-xs text-[#b89aad] mt-1 mb-0">
            {loading
              ? "Loading…"
              : `${orgName} · ${totalNodes} nodes · your reporting line is highlighted`}
          </p>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 sm:gap-2.5 mb-5">
          <StatCard
            label="Organisation"
            text={orgName}
            icon={Building2}
            barBg="bg-[#1a0d14]"
            iconBg="bg-[#1a0d14]/10"
            iconColor="text-[#1a0d14]"
          />
          <StatCard
            label="Admin name"
            text={myInfo?.name}
            icon={User}
            barBg="bg-[#730042]"
            iconBg="bg-[#730042]/10"
            iconColor="text-[#730042]"
          />
          <StatCard
            label="Department"
            text={
              myInfo?.department
                ? getDepartmentName(myInfo.department)
                : undefined
            }
            icon={Users}
            barBg="bg-[#CD166E]"
            iconBg="bg-[#CD166E]/10"
            iconColor="text-[#CD166E]"
          />
          <StatCard
            label="Designation"
            text={myInfo?.designation}
            icon={Crown}
            barBg="bg-[#a8005c]"
            iconBg="bg-[#a8005c]/10"
            iconColor="text-[#a8005c]"
          />
        </div>

        {searchOpen && searchQuery && matchCount === 0 && (
          <div className="mb-3.5 px-3.5 py-2.5 rounded-lg bg-[#fef9c3] border border-[#fde68a] text-xs text-[#92400e] flex items-center gap-2 break-words min-w-0">
            <Search size={13} className="shrink-0" />
            No results for{" "}
            <strong className="ml-0.5 break-all">"{searchQuery}"</strong>
          </div>
        )}

        <div className="w-full max-w-full min-w-0 bg-white border border-[#eedde8] rounded-[14px] shadow-[0_2px_10px_rgba(115,0,66,0.05)] overflow-hidden">
          <div className="px-3 py-2.5 sm:px-4 sm:py-[11px] border-b border-[#f5edf2] flex flex-col sm:flex-row sm:items-center sm:justify-between bg-[#fdf8fb] gap-2">
            <div className="flex items-center gap-2.5 flex-wrap min-w-0">
              <Crown size={13} className="text-[#b89aad] shrink-0" />
              <span className="text-xs font-semibold text-[#4a3542] font-['Syne',sans-serif] whitespace-nowrap">
                Full hierarchy
              </span>
              <span className="text-[10px] py-0.5 px-[7px] rounded-full bg-[#f5edf2] text-[#b89aad] font-semibold font-['DM_Mono',monospace] whitespace-nowrap">
                {loading ? "—" : `${totalNodes} nodes`}
              </span>
              {searchQuery && matchCount > 0 && (
                <span className="text-[10px] py-0.5 px-[7px] rounded-full bg-[#fce7f3] text-[#730042] font-semibold whitespace-nowrap">
                  {matchCount} highlighted
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1.5">
              {[
                {
                  dot: "bg-[#730042]",
                  label: "You & your reporting line",
                  ring: true,
                },
                { dot: "bg-gray-300", label: "Others (hover to highlight)" },
              ].map(({ dot, label, ring }) => (
                <div
                  key={label}
                  className="flex items-center gap-1.5 text-[11px] text-[#b89aad]"
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${dot} ${ring ? "shadow-[0_0_0_2px_rgba(115,0,66,0.2)]" : ""}`}
                  />
                  {label}
                </div>
              ))}
            </div>
          </div>

          {/* Scroll viewport: width is capped to the page, extra width scrolls INSIDE this block */}
          <div
            data-org-scroll
            ref={chartRef}
            onScroll={() => syncScroll(chartRef.current, barRef.current)}
            className="adm-scroll w-full max-w-full min-w-0 bg-white"
            style={{ overflowX: "auto", overflowY: "auto" }}
          >
            <div
              ref={exportRef}
              className="bg-white py-6 px-3 sm:p-9"
              style={{ width: "max-content", minWidth: "100%" }}
            >
              <OrgTreeView
                root={root}
                loading={loading}
                q={q}
                matches={matches}
                theme={TREE_THEME}
                layout="responsive"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Horizontal scrollbar: fixed at the bottom of the screen */}
      <div
        ref={barRef}
        className="adm-hbar"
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
        <div className="fixed bottom-4 right-4 left-4 sm:left-auto sm:max-w-[360px] z-[9999] flex items-center gap-2.5 px-4 py-3 rounded-[10px] bg-[#1e0e17] text-white text-[13px] font-medium shadow-[0_8px_28px_rgba(0,0,0,0.22)] font-['DM_Sans',sans-serif] pointer-events-none">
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