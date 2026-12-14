import {
  createContext,
  memo,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";

/*
  Unified Org-Chart Tree (identical across SuperAdmin / Admin / Manager / Employee).

  Node shape:
  {
    key, kind, role?, name, initials?, department?, designation?,
    lines: [string], empid?, image?, isYou?, isTeamLead?, onClick?, hay: [string],
    children: [node]
  }
*/

const norm = (s = "") => String(s).toLowerCase().trim();
const initialsOf = (name = "") =>
  name
    .split(" ")
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

// Keys from root down to the logged-in person (node with isYou)
function selfPath(root) {
  if (!root) return null;
  const walk = (n, path) => {
    const p = [...path, n.key];
    if (n.isYou) return p;
    for (const k of n.children || []) {
      const r = walk(k, p);
      if (r) return r;
    }
    return null;
  };
  return walk(root, []);
}

function collectExpandableKeys(root) {
  const keys = [];
  const walk = (node) => {
    if (!node) return;
    if ((node.children || []).length > 0) keys.push(node.key);
    (node.children || []).forEach(walk);
  };
  walk(root);
  return keys;
}

function countOrganizationMembers(root) {
  if (!root) return 0;
  let count = 0;
  const walk = (node) => {
    if (!node) return;
    if (node !== root) count += 1;
    (node.children || []).forEach(walk);
  };
  walk(root);
  return count;
}

function countSubtree(node) {
  if (!node || !(node.children || []).length) return 0;
  let total = 0;
  for (const child of node.children) {
    total += 1 + countSubtree(child);
  }
  return total;
}

const isCoAdmin = (n) =>
  n.kind === "coadmin" ||
  ["co_admin", "co-admin", "coadmin"].includes(norm(n.role));

function tierOf(n) {
  if (n.kind === "sa" || n.kind === "org") return 0;
  if (n.kind === "admin") return 1;
  if (isCoAdmin(n)) return 2;
  if (n.kind === "mgr") return 3;
  return 4;
}

const TIER_ACCENTS = {
  0: { badgeBg: "#f3e8ef", badgeText: "#730042" },
  1: { badgeBg: "#fdf0f7", badgeText: "#730042" },
  2: { badgeBg: "#fdf2f8", badgeText: "#9d174d" },
  3: { badgeBg: "#fff1f2", badgeText: "#be185d" },
  4: { badgeBg: "#f1f5f9", badgeText: "#475569" },
};

function roleLabel(n) {
  const t = tierOf(n);
  if (t === 0) return ["CEO", "Organisation Head"];
  if (t === 1) return ["Admin", "Administration"];
  if (t === 2) return ["Co-Admin", "Co-Administration"];
  if (t === 3)
    return norm(n.role) === "senior_manager"
      ? ["Senior Manager", "Senior Management"]
      : ["Manager", "Team Management"];
  if (n.isTeamLead) return ["Team Lead", "Team Leadership"];
  return ["Employee", "Team Member"];
}

const TREE_STYLES = `
  @keyframes otIn    { from { opacity:0; transform:translateY(-6px); } to { opacity:1; transform:none; } }
  @keyframes otPulse { 0%,100% { opacity:1; } 50% { opacity:.45; } }

  .ot-root, .ot-root * { box-sizing: border-box; }
  .ot-root {
    --gap: 24px;
    --indent: 22px;
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 4px 8px 28px;
  }

  .ot-tree-toolbar {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
    margin: 0 0 18px;
    padding-bottom: 12px;
    border-bottom: 1px dashed #efe2ea;
  }
  .ot-tree-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    color: #6b4e5e;
    font-size: 12px;
    font-weight: 500;
  }
  .ot-tree-meta strong {
    color: var(--ot-acc);
    font-weight: 700;
  }
  .ot-tree-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }
  .ot-tree-toolbar button {
    border: 1px solid #eadce4;
    background: #fff;
    color: #4a3542;
    border-radius: 8px;
    padding: 6px 12px;
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    transition: background .15s, border-color .15s, color .15s, box-shadow .15s;
  }
  .ot-tree-toolbar button:hover:not(:disabled) {
    border-color: var(--ot-acc);
    color: var(--ot-acc);
    background: #fdf6fa;
    box-shadow: 0 2px 6px rgba(115,0,66,0.08);
  }
  .ot-tree-toolbar button:disabled { opacity: .42; cursor: not-allowed; }
  .ot-tree-toolbar button.ot-btn-accent {
    background: #fdf0f7;
    border-color: #e9c2d8;
    color: var(--ot-acc);
  }

  .ot-chart-scroll { width: 100%; max-width: 100%; overflow-x: auto; overflow-y: visible; padding: 14px 6px 20px; }
  .ot-chart-inner { width: max-content; min-width: 100%; display: flex; justify-content: center; }

  .ot-node { --cw: 164px; display: flex; flex-direction: column; align-items: flex-start; position: relative; width: max-content; }
  .ot-t0 { --cw: 262px; }
  .ot-t1 { --cw: 222px; }
  .ot-t2 { --cw: 202px; }
  .ot-t3 { --cw: 184px; }
  .ot-t4 { --cw: 164px; }

  .ot-node--h { align-items: center; }

  .ot-stem { width: 0; height: var(--gap); border-left: 1.5px solid var(--ot-line); flex-shrink: 0; transition: border-color .15s; }
  .ot-stem--chain { border-left: 2px solid var(--ot-acc); }
  .ot-hexp { display: flex; flex-direction: column; align-items: center; animation: otIn .22s ease; }
  .ot-row { display: flex; justify-content: center; align-items: flex-start; }
  .ot-col { position: relative; display: flex; flex-direction: column; align-items: center; padding: var(--gap) 10px 0; }
  .ot-col::before, .ot-col::after { content: ""; position: absolute; top: 0; height: var(--gap); }
  .ot-col::before { right: 50%; width: 50%; border-top: 1.5px solid var(--ot-line); }
  .ot-col::after { left: 50%; width: 50%; border-top: 1.5px solid var(--ot-line); border-left: 1.5px solid var(--ot-line); }
  .ot-col--first::before { border-top: 0; }
  .ot-col--last::after { border-top: 0; }
  .ot-col--chain::after { border-left: 2px solid var(--ot-acc); }
  .ot-col--v { align-items: flex-start; }
  .ot-col--v::before { right: auto; left: 0; width: calc(10px + var(--cw) / 2); }
  .ot-col--v::after { left: calc(10px + var(--cw) / 2); right: 0; width: auto; }

  .ot-kids { margin-left: calc(var(--cw) / 2); display: flex; flex-direction: column; animation: otIn .22s ease; }
  .ot-item { position: relative; padding-left: var(--indent); padding-top: var(--gap); }
  .ot-item::before {
    content: ""; position: absolute; left: 0; top: 0; bottom: 0; border-left: 1.5px solid var(--ot-line);
  }
  .ot-item::after {
    content: ""; position: absolute; left: 0; top: calc(var(--gap) + 28px); width: var(--indent);
    border-top: 1.5px solid var(--ot-line);
  }
  .ot-item--chain::after { border-top: 2px solid var(--ot-acc); }
  .ot-item--last::before { bottom: auto; height: calc(var(--gap) + 28px); }

  .ot-cardwrap { position: relative; z-index: 1; flex-shrink: 0; width: var(--cw); max-width: 100%; min-width: 0; }
  .ot-cardwrap--root { --ot-acc: #730042; --ot-ring: rgba(115,0,66,.14); }
  .ot-card {
    --fs: 12.5px;
    width: 100%;
    background: linear-gradient(180deg, #ffffff 0%, #fefbfd 100%);
    border: 1.5px solid #eadce4;
    border-radius: 14px;
    padding: 15px 12px 15px;
    display: flex;
    flex-direction: column;
    align-items: center;
    position: relative;
    overflow: visible;
    box-shadow: 0 2px 10px rgba(26,13,20,.04);
    transition: opacity .18s, border-color .16s, box-shadow .16s, transform .16s;
  }
  .ot-card.is-click { cursor: pointer; }

  .ot-details {
    margin-top: 10px;
    width: 100%;
    min-height: 28px;
    border: 1px solid #e2cdd9;
    border-radius: 8px;
    background: #fff;
    color: #730042;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    transition: background .15s, border-color .15s, color .15s;
  }
  .ot-details:hover { background: #730042; border-color: #730042; color: #fff; }

  .ot-t0 .ot-card {
    --fs: 15px;
    padding: 22px 18px 18px;
    border-radius: 16px;
    background: linear-gradient(180deg, #ffffff 0%, #faf3f7 100%);
    border-color: #dec4d3;
    box-shadow: 0 6px 20px rgba(115,0,66,.08);
  }
  .ot-t1 .ot-card { --fs: 13.5px; padding: 18px 13px 16px; }
  .ot-t2 .ot-card { --fs: 13px; padding: 16px 12px 15px; }
  .ot-t3 .ot-card { --fs: 12.5px; padding: 15px 11px 14px; }
  .ot-t4 .ot-card { --fs: 11.5px; padding: 13px 9px 13px; border-radius: 12px; }

  .ot-bar {
    position: absolute; top: -1.5px; left: 50%; width: 48px; height: 4px; margin-left: -24px;
    border-radius: 0 0 6px 6px; background: #d6c2ce; transition: background .15s;
  }
  .ot-t0 .ot-bar { width: 72px; margin-left: -36px; height: 4.5px; }

  .ot-av {
    width: 40px; height: 40px; border-radius: 50%; object-fit: cover; flex-shrink: 0;
    display: flex; align-items: center; justify-content: center;
    font-size: 13px; font-weight: 700; background: #efe4eb; color: #7e5a6f;
    font-family: var(--ot-head);
    box-shadow: 0 0 0 3px #fff, 0 0 0 4px #efe4eb;
    transition: background .15s, color .15s, box-shadow .15s;
  }
  img.ot-av { display: block; }
  .ot-t0 .ot-av { width: 58px; height: 58px; font-size: 18px; }
  .ot-t1 .ot-av { width: 48px; height: 48px; font-size: 15px; }
  .ot-t2 .ot-av { width: 44px; height: 44px; font-size: 14px; }
  .ot-t3 .ot-av { width: 40px; height: 40px; font-size: 13px; }
  .ot-t4 .ot-av { width: 34px; height: 34px; font-size: 11.5px; }

  .ot-role-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    max-width: 100%;
    margin-bottom: 8px;
    padding: 3px 9px;
    border-radius: 999px;
    font-size: 9px;
    font-weight: 700;
    letter-spacing: .06em;
    line-height: 1.2;
    text-transform: uppercase;
  }
  .ot-name {
    display: block; max-width: 100%; margin-top: 9px;
    font-size: var(--fs); font-weight: 700; line-height: 1.3;
    color: #4a3542; font-family: var(--ot-head); text-align: center;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; transition: color .15s;
  }
  .ot-sub {
    display: block; max-width: 100%; margin-top: 2px;
    font-size: 10.5px; color: #8c6d7f; text-align: center;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; transition: color .15s;
  }
  .ot-t0 .ot-name { white-space: normal; overflow: visible; text-overflow: clip; overflow-wrap: anywhere; color: #1a0d14; }
  .ot-t0 .ot-sub { font-size: 11.5px; font-weight: 600; white-space: normal; overflow: visible; text-overflow: clip; overflow-wrap: anywhere; }

  .ot-id {
    display: flex; align-items: center; justify-content: center;
    width: fit-content; max-width: 100%; min-height: 18px; margin-top: 6px; padding: 0 8px;
    border-radius: 5px; background: #f7eef3;
    font-family: var(--ot-mono); font-size: 9px; line-height: 1; letter-spacing: .02em; color: #8c6d7f;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .ot-rep {
    display: inline-flex; align-items: center; gap: 4px;
    margin-top: 7px; font-size: 10px; font-weight: 600;
    color: #9e7e90; transition: color .15s;
  }

  .ot-tl-badge {
    display: inline-flex; align-items: center; justify-content: center; margin-top: 6px;
    padding: 3px 9px; border-radius: 999px; background: #f3e8ff; color: #6d28d9;
    font-size: 9px; font-weight: 700; line-height: 1.2; white-space: nowrap;
  }

  .ot-card.is-muted { opacity: .46; }
  .ot-card.is-muted img.ot-av { filter: grayscale(0.85); }

  .ot-card.is-active, .ot-card.is-muted:hover {
    opacity: 1;
    border-color: var(--ot-acc);
    box-shadow: 0 0 0 3px var(--ot-ring), 0 10px 24px rgba(115,0,66,.11);
  }
  .ot-card.is-active .ot-bar, .ot-card.is-muted:hover .ot-bar { background: var(--ot-acc); }
  .ot-card.is-active .ot-av, .ot-card.is-muted:hover .ot-av {
    background: var(--ot-acc);
    color: #fff;
    box-shadow: 0 0 0 3px #fff, 0 0 0 4.5px var(--ot-acc);
  }
  .ot-card.is-muted:hover img.ot-av { filter: none; }
  .ot-card.is-active .ot-name, .ot-card.is-muted:hover .ot-name { color: #1a0d14; }
  .ot-card.is-active .ot-sub, .ot-card.is-muted:hover .ot-sub { color: #5b3f4f; }
  .ot-card.is-active .ot-rep, .ot-card.is-muted:hover .ot-rep { color: var(--ot-acc); }

  .ot-card.is-hl { outline: 2.5px solid var(--ot-acc); outline-offset: 2px; opacity: 1 !important; }
  .ot-card.is-dim { opacity: .16 !important; }
  .ot-card.is-dim:hover { opacity: 1 !important; }
  .ot-name mark, .ot-sub mark { background: #fde68a; color: #78350f; border-radius: 2px; padding: 0 1px; }

  .ot-you {
    position: absolute; top: -10px; right: 14px; z-index: 6; background: var(--ot-pill); color: #fff;
    font-size: 9px; font-weight: 800; letter-spacing: .09em; text-transform: uppercase; line-height: 1;
    padding: 5px 10px; border-radius: 999px; white-space: nowrap; pointer-events: none;
    box-shadow: 0 2px 8px rgba(115,0,66,.35), 0 0 0 2px #fff;
  }

  .ot-toggle {
    position: absolute; left: calc(50% - 11px); bottom: -11px; z-index: 5;
    width: 22px; height: 22px; padding: 0; border-radius: 50%;
    border: 1.5px solid var(--ot-line); background: #fff; color: #6b4e5e;
    display: flex; align-items: center; justify-content: center; cursor: pointer;
    box-shadow: 0 2px 5px rgba(26,13,20,.10); transition: background .14s, color .14s, border-color .14s;
  }
  .ot-toggle:hover { background: var(--ot-acc); border-color: var(--ot-acc); color: #fff; }

  .ot-exporting, .ot-exporting * { animation: none !important; transition: none !important; }
  .ot-exporting .ot-toggle { display: none !important; }
  .ot-exporting .ot-card { opacity: 1 !important; overflow: visible; height: auto; box-shadow: none; }
  .ot-exporting .ot-card.is-active { box-shadow: 0 0 0 3px var(--ot-ring); }
  .ot-exporting .ot-card.is-muted { border-color: #d6c2ce; }
  .ot-exporting .ot-card.is-muted img.ot-av { filter: none; }
  .ot-exporting .ot-card.is-muted .ot-bar { background: #a7899a; }
  .ot-exporting .ot-card.is-muted .ot-av { background: #7e5a6f; color: #fff; }
  .ot-exporting .ot-card.is-muted .ot-name { color: #1a0d14; }
  .ot-exporting .ot-card.is-muted .ot-sub { color: #5b3f4f; }
  .ot-exporting .ot-card.is-muted .ot-rep { color: #5b3f4f; }
  .ot-exporting .ot-name,
  .ot-exporting .ot-sub {
    white-space: normal !important; overflow: visible !important; text-overflow: clip !important;
    text-align: center; word-break: break-word; overflow-wrap: anywhere;
  }
  .ot-exporting .ot-sub { font-size: 10.5px; line-height: 1.35; }
  .ot-exporting .ot-details { display: none !important; }
  // .ot-h2c .ot-av, .ot-h2c .ot-you, .ot-h2c .ot-id { color: transparent !important; }
  // .ot-h2c div.ot-av, .ot-h2c .ot-you { background: transparent !important; box-shadow: none !important; }
  /* Export: Avatar ko original position aur style mein render karo */
.ot-h2c .ot-av {
  color: #ffffff !important;
  background: #7e5a6f !important;
  box-shadow: 0 0 0 3px #ffffff, 0 0 0 4px #efe4eb !important;
}

/* You aur ID ka text helper canvas par redraw karega */
.ot-h2c .ot-you,
.ot-h2c .ot-id {
  color: transparent !important;
}

.ot-h2c .ot-you {
  background: transparent !important;
  box-shadow: none !important;
}
  .ot-exporting .ot-card.is-hl { outline: 0; }
  .ot-exporting .ot-card.is-dim { opacity: 1 !important; }
  .ot-exporting .ot-chart-scroll { overflow: visible !important; }

  @media (max-width: 767px) {
    .ot-root { --gap: 16px; --indent: 14px; padding-left: 2px; padding-right: 2px; }
    .ot-t0 { --cw: 212px; }
    .ot-t1 { --cw: 186px; }
    .ot-t2 { --cw: 170px; }
    .ot-t3 { --cw: 156px; }
    .ot-t4 { --cw: 142px; }
    .ot-tree-toolbar { justify-content: center; }
  }
`;

const Ctx = createContext(null);

function Hi({ text = "", q = "", className = "" }) {
  const idx = q ? norm(text).indexOf(q) : -1;
  if (idx === -1) return <span className={className}>{text}</span>;
  return (
    <span className={className}>
      {text.slice(0, idx)}
      <mark>{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </span>
  );
}

function Av({ node }) {
  const [err, setErr] = useState(false);
  if (node.image && !err) {
    return (
      <img
        className="ot-av"
        src={node.image}
        alt={node.name}
        crossOrigin="anonymous"
        onError={() => setErr(true)}
      />
    );
  }
  return <div className="ot-av">{node.initials || initialsOf(node.name)}</div>;
}

function OrgCard({ node }) {
  const c = useContext(Ctx);
  const kids = node.children || [];
  const isOpen = c.forceAll || c.open.has(node.key);
  const hl = c.hasFilter && c.matches.has(node.key);
  const dim = c.hasFilter && c.anyMatch && !hl;
  const active = c.chain.has(node.key) || hl;
  const tier = tierOf(node);
  const isRoot = tier === 0;
  const role = roleLabel(node);
  const accent = TIER_ACCENTS[tier] || TIER_ACCENTS[4];
  const totalSubtree = useMemo(() => countSubtree(node), [node]);

  const cls = [
    "ot-card",
    active ? "is-active" : "is-muted",
    hl ? "is-hl" : "",
    dim ? "is-dim" : "",
    node.onClick ? "is-click" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={`ot-cardwrap${isRoot ? " ot-cardwrap--root" : ""}`}>
      {node.isYou && <span className="ot-you">You</span>}
      <div className={cls} onClick={node.onClick}>
        <span className="ot-bar" />
        <span
          className="ot-role-pill"
          style={{
            background: active ? accent.badgeBg : "#f5f0f3",
            color: active ? accent.badgeText : "#7e5a6f",
          }}
        >
          {role[0]}
        </span>
        <Av node={node} />
        <Hi text={node.name} q={c.q} className="ot-name" />
        {(node.lines || []).map((l, i) => (
          <Hi key={i} text={l} q={c.q} className="ot-sub" />
        ))}
        {node.empid && node.empid !== "—" && !isRoot && (
          <span className="ot-id">{node.empid}</span>
        )}
        {node.isTeamLead && <span className="ot-tl-badge">Team Lead</span>}
        <span className="ot-rep">
          {kids.length > 0
            ? `${kids.length} Direct${totalSubtree > kids.length ? ` · ${totalSubtree} Total` : ""}`
            : "0 Reportees"}
        </span>
        {isRoot && node.onClick && (
          <button
            type="button"
            className="ot-details"
            data-export-ignore
            onClick={(event) => {
              event.stopPropagation();
              node.onClick();
            }}
          >
            View Details
          </button>
        )}
      </div>

      {kids.length > 0 && !c.hasFilter && (
        <button
          type="button"
          className="ot-toggle"
          aria-label={isOpen ? "Collapse" : "Expand"}
          onClick={(e) => {
            e.stopPropagation();
            c.toggle(node.key);
          }}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
            <path
              d="M1.5 5h7"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            {!isOpen && (
              <path
                d="M5 1.5v7"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            )}
          </svg>
        </button>
      )}
    </div>
  );
}

const posClass = (i, n) => (i === 0 ? "first" : i === n - 1 ? "last" : "mid");

const isHorizontal = (n, maxH) => {
  const k = (n.children || []).length;
  return k >= 2 && k <= maxH;
};

function TreeNode({ node }) {
  const c = useContext(Ctx);
  const kids = node.children || [];
  const isOpen = c.forceAll || c.open.has(node.key);
  const showKids = isOpen && kids.length > 0;
  const horizontal = isHorizontal(node, c.maxH);
  const hasChainChild =
    c.chain.has(node.key) && kids.some((child) => c.chain.has(child.key));

  return (
    <div
      className={`ot-node ot-t${tierOf(node)} ot-node--${horizontal ? "h" : "v"}`}
    >
      <OrgCard node={node} />

      {showKids && horizontal && (
        <div className="ot-hexp">
          <div className={`ot-stem${hasChainChild ? " ot-stem--chain" : ""}`} />
          <div className="ot-row">
            {kids.map((child, i) => {
              const childStacked =
                !isHorizontal(child, c.maxH) &&
                (child.children || []).length > 0 &&
                (c.forceAll || c.open.has(child.key));
              const inChain = c.chain.has(node.key) && c.chain.has(child.key);
              return (
                <div
                  key={child.key}
                  className={`ot-col ot-t${tierOf(child)} ot-col--${posClass(i, kids.length)}${childStacked ? " ot-col--v" : ""}${inChain ? " ot-col--chain" : ""}`}
                >
                  <TreeNode node={child} />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {showKids && !horizontal && (
        <div className="ot-kids">
          {kids.map((child, i) => {
            const inChain = c.chain.has(node.key) && c.chain.has(child.key);
            return (
              <div
                key={child.key}
                className={`ot-item${i === kids.length - 1 ? " ot-item--last" : ""}${inChain ? " ot-item--chain" : ""}`}
              >
                <TreeNode node={child} />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SkeletonTree() {
  const box = (w, h) => ({
    width: w,
    height: h,
    borderRadius: 14,
    background: "#f3e8ef",
    animation: "otPulse 1.4s ease-in-out infinite",
    flexShrink: 0,
  });
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 24,
        padding: "24px 0",
      }}
    >
      <div style={box(240, 128)} />
      <div
        style={{
          display: "flex",
          gap: 18,
          flexWrap: "wrap",
          justifyContent: "center",
        }}
      >
        {[1, 2, 3].map((i) => (
          <div key={i} style={box(200, 108)} />
        ))}
      </div>
    </div>
  );
}

const DEFAULT_THEME = {
  acc: "#730042",
  ring: "rgba(115,0,66,0.12)",
  line: "#dcc0d0",
  pill: "#730042",
  head: "'Syne',sans-serif",
  mono: "'DM Mono',monospace",
};

export const OrgTreeView = memo(function OrgTreeView({
  root,
  loading = false,
  q = "",
  departmentFilter = "",
  matches,
  theme,
  expandRootChildrenOnLoad = true,
  maxHorizontal = 3,
}) {
  const [isMobile, setIsMobile] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 767px)").matches,
  );
  useLayoutEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const fn = () => setIsMobile(mq.matches);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, []);

  const maxH = isMobile ? 0 : maxHorizontal;
  const t = { ...DEFAULT_THEME, ...(theme || {}) };
  const [manualOpen, setManualOpen] = useState(null);

  const path = useMemo(() => selfPath(root), [root]);
  const chain = useMemo(
    () => new Set(path || (root ? [root.key] : [])),
    [path, root],
  );
  const matchSet = useMemo(() => matches || new Set(), [matches]);
  const expandableKeys = useMemo(() => collectExpandableKeys(root), [root]);
  const totalMembers = useMemo(() => countOrganizationMembers(root), [root]);

  const defaultExpanded = useMemo(() => {
    if (!root) return new Set();
    const expanded = path ? path.slice(0, -1) : [root.key];
    expanded.push(root.key);
    if (expandRootChildrenOnLoad) {
      expanded.push(...(root.children || []).map((child) => child.key));
    }
    return new Set(expanded);
  }, [root, path, expandRootChildrenOnLoad]);

  const open = manualOpen ?? defaultExpanded;

  const toggle = useCallback(
    (key) => {
      setManualOpen((previous) => {
        const next = new Set(previous ?? defaultExpanded);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      });
    },
    [defaultExpanded],
  );

  const expandAll = useCallback(
    () => setManualOpen(new Set(expandableKeys)),
    [expandableKeys],
  );
  const collapseAll = useCallback(() => setManualOpen(new Set()), []);
  const focusMyLine = useCallback(() => setManualOpen(null), []);

  const hasQ = q.length > 0;
  const hasFilter = hasQ || Boolean(departmentFilter);
  const ctx = useMemo(
    () => ({
      open,
      toggle,
      chain,
      q,
      hasQ,
      hasFilter,
      matches: matchSet,
      anyMatch: matchSet.size > 0,
      forceAll: hasFilter,
      maxH,
    }),
    [open, toggle, chain, q, hasQ, hasFilter, matchSet, maxH],
  );

  return (
    <div
      className="ot-root"
      style={{
        "--ot-acc": t.acc,
        "--ot-ring": t.ring,
        "--ot-line": t.line,
        "--ot-pill": t.pill,
        "--ot-head": t.head,
        "--ot-mono": t.mono,
      }}
    >
      <style>{TREE_STYLES}</style>
      {loading ? (
        <SkeletonTree />
      ) : root ? (
        <>
          <div className="ot-tree-toolbar" data-export-ignore>
            <div className="ot-tree-meta">
              <span>
                <strong>{totalMembers}</strong> active member
                {totalMembers !== 1 ? "s" : ""} across{" "}
                <strong>{(root.children || []).length}</strong> top-level unit
                {(root.children || []).length !== 1 ? "s" : ""}
              </span>
            </div>
            <div className="ot-tree-actions">
              <button
                type="button"
                className="ot-btn-accent"
                onClick={focusMyLine}
                disabled={expandableKeys.length === 0}
              >
                My Line
              </button>
              <button
                type="button"
                onClick={expandAll}
                disabled={
                  expandableKeys.length === 0 ||
                  open.size === expandableKeys.length
                }
              >
                Expand All
              </button>
              <button
                type="button"
                onClick={collapseAll}
                disabled={open.size === 0}
              >
                Collapse All
              </button>
            </div>
          </div>
          <div className="ot-chart-scroll">
            <div className="ot-chart-inner">
              <Ctx.Provider value={ctx}>
                <TreeNode node={root} />
              </Ctx.Provider>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
});
