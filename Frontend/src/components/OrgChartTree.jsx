import {
  createContext,
  memo,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

/*
  Shared org-chart tree (SuperAdmin / Admin / Manager / Employee pages).

  Node shape (built by each page from its own data):
  {
    key, kind, role?, name, initials?, lines: [string],
    empid?, image?, isYou?, onClick?, hay: [strings used for search],
    children: [node]
  }

  kind: "sa" | "org"   -> Super Admin / CEO (biggest card)
        "admin"        -> Admin
        "coadmin"      -> Co-Admin (also detected from role: co_admin / co-admin / coadmin)
        "mgr"          -> Manager / Senior Manager
        "emp"          -> Employee (smallest card)

  IMPORTANT: the order  SuperAdmin -> Admin -> Co-Admin -> Manager -> Employee
  comes from the `children` each page builds. If an admin has no co-admin,
  put the managers directly in admin.children.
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

export function collectMatches(root, q) {
  const set = new Set();
  if (!q || !root) return set;
  const walk = (n) => {
    if ([n.name, ...(n.hay || [])].some((s) => s && norm(s).includes(q)))
      set.add(n.key);
    (n.children || []).forEach(walk);
  };
  walk(root);
  return set;
}

// keys from the root down to the logged-in person (node with isYou)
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

/* ---------- role / size tier ----------
   0 = Super Admin (biggest) ... 4 = Employee (smallest) */
const isCoAdmin = (n) =>
  n.kind === "coadmin" ||
  ["co_admin", "co-admin", "coadmin"].includes(norm(n.role));

// Consultants are shown in their own colour + "Consultant" label.
// Detected from: kind "consultant", role/employee type "consultant", an
// explicit `isConsultant` flag, or a designation line containing "consultant".
const isConsultant = (n) =>
  n.kind === "consultant" ||
  n.isConsultant === true ||
  /consultant/.test(norm(n.role)) ||
  /consultant/.test(norm(n.employeeType || n.employee_type || "")) ||
  (n.lines || []).some((l) => /\bconsultant\b/i.test(String(l || "")));

function tierOf(n) {
  if (n.kind === "sa" || n.kind === "org") return 0;
  if (n.kind === "admin") return 1;
  if (isCoAdmin(n)) return 2;
  if (n.kind === "mgr") return 3;
  return 4;
}

function roleLabel(n) {
  const t = tierOf(n);
  if (t === 0) return ["Super Admin", "CEO"];
  if (t === 1) return ["Admin", "Administration"];
  if (t === 2) return ["Co-Admin", "Co-Administration"];
  if (t === 3)
    return norm(n.role) === "senior_manager"
      ? ["Senior Manager", "Senior Management"]
      : ["Manager", "Team Management"];
  if (isConsultant(n)) return ["Consultant", "External Consultant"];
  return ["Employee", "Team Member"];
}

/* ==========================================================================
   PNG EXPORT (shared by all roles) - unchanged logic
   ========================================================================== */
const H2C_CDN =
  "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js";

function loadHtml2Canvas() {
  return new Promise((resolve, reject) => {
    if (window.html2canvas) return resolve();
    const s = document.createElement("script");
    s.src = H2C_CDN;
    s.onload = resolve;
    s.onerror = () => reject(new Error("html2canvas failed to load"));
    document.head.appendChild(s);
  });
}

const twoFrames = () =>
  new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

function canLoadWithCors(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(true);
    img.onerror = () => resolve(false);
    img.src = src;
  });
}

function collectCenteredTexts(target, badSrc) {
  const tr = target.getBoundingClientRect();
  const headFont = getComputedStyle(
    target.querySelector(".ot-name") || target,
  ).fontFamily;
  const out = [];
  const push = (el, text, font, color, ls = 0, shape = null) => {
    if (!text) return;
    const r = el.getBoundingClientRect();
    out.push({
      text,
      font,
      color,
      ls,
      shape: shape && {
        ...shape,
        x: r.left - tr.left,
        y: r.top - tr.top,
        w: r.width,
        h: r.height,
      },
      cx: r.left - tr.left + r.width / 2,
      cy: r.top - tr.top + r.height / 2,
    });
  };

  target.querySelectorAll(".ot-av").forEach((el) => {
    if (el.tagName === "IMG") {
      if (!badSrc.has(el.getAttribute("src"))) return;
      const w = el.getBoundingClientRect().width;
      const size = w >= 48 ? 16 : w >= 36 ? 13 : 11;
      const card = el.closest(".ot-card");
      const wrap = el.closest(".ot-cardwrap");
      const bg =
        card && card.classList.contains("is-active") && wrap
          ? getComputedStyle(wrap).getPropertyValue("--ot-acc").trim() ||
            "#64748b"
          : "#64748b";
      push(
        el,
        initialsOf(el.getAttribute("alt") || ""),
        `700 ${size}px ${headFont}`,
        "#ffffff",
        0,
        { kind: "circle", bg },
      );
    } else {
      const cs = getComputedStyle(el);
      push(
        el,
        el.textContent.trim(),
        `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`,
        cs.color,
        0,
        { kind: "circle", bg: cs.backgroundColor },
      );
    }
  });

  target.querySelectorAll(".ot-you, .ot-id").forEach((el) => {
    const cs = getComputedStyle(el);
    let text = el.textContent.trim();
    if (cs.textTransform === "uppercase") text = text.toUpperCase();
    const ls = parseFloat(cs.letterSpacing) || 0;
    const isYou = el.classList.contains("ot-you");
    push(
      el,
      text,
      `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`,
      cs.color,
      ls,
      isYou ? { kind: "pill", bg: cs.backgroundColor, ring: true } : null,
    );
  });

  return out;
}

function drawCenteredTexts(canvas, scale, items) {
  const ctx = canvas.getContext("2d");
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const rr = (x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };
  items.forEach((it) => {
    const s = it.shape;
    if (!s) return;
    if (s.ring) {
      ctx.fillStyle = "#ffffff";
      rr(s.x - 2, s.y - 2, s.w + 4, s.h + 4, (s.h + 4) / 2);
      ctx.fill();
    }
    ctx.fillStyle = s.bg;
    if (s.kind === "circle") {
      ctx.beginPath();
      ctx.arc(
        s.x + s.w / 2,
        s.y + s.h / 2,
        Math.min(s.w, s.h) / 2,
        0,
        Math.PI * 2,
      );
      ctx.closePath();
    } else {
      rr(s.x, s.y, s.w, s.h, s.h / 2);
    }
    ctx.fill();
  });
  items.forEach((it) => {
    ctx.font = it.font;
    ctx.fillStyle = it.color;
    if ("letterSpacing" in ctx) ctx.letterSpacing = `${it.ls}px`;
    const m = ctx.measureText(it.text);
    const y =
      it.cy + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    ctx.fillText(it.text, it.cx + it.ls / 2, y);
  });
  ctx.restore();
}

export async function exportOrgChartPng({ target, scroller, filename }) {
  if (!target) throw new Error("Nothing to export");
  await loadHtml2Canvas();

  const prevScroll = scroller ? scroller.scrollLeft : 0;
  if (scroller) scroller.scrollLeft = 0;

  target.setAttribute("data-org-export", "1");
  target.classList.add("ot-exporting");

  try {
    await twoFrames();
    if (document.fonts?.ready) await document.fonts.ready;

    const imgs = Array.from(target.querySelectorAll("img.ot-av"));
    const badSrc = new Set();
    await Promise.all(
      imgs.map(async (im) => {
        const src = im.getAttribute("src");
        if (src && !(await canLoadWithCors(src))) badSrc.add(src);
      }),
    );

    const centered = collectCenteredTexts(target, badSrc);

    const w = Math.ceil(target.scrollWidth);
    const h = Math.ceil(target.scrollHeight);

    const scale = Math.max(
      0.3,
      Math.min(2, 16000 / w, 16000 / h, Math.sqrt(100e6 / (w * h))),
    );

    const canvas = await window.html2canvas(target, {
      backgroundColor: "#ffffff",
      scale,
      useCORS: true,
      allowTaint: false,
      logging: false,
      width: w,
      height: h,
      windowWidth: Math.max(w, window.innerWidth),
      windowHeight: Math.max(h, window.innerHeight),
      scrollX: 0,
      scrollY: 0,
      ignoreElements: (el) =>
        el.hasAttribute && el.hasAttribute("data-export-ignore"),
      onclone: (doc) => {
        const t = doc.querySelector("[data-org-export]");
        let el = t;
        while (el && el !== doc.documentElement) {
          el.style.overflow = "visible";
          el.style.contain = "none";
          el.style.maxWidth = "none";
          el.style.opacity = "1";
          el.style.animation = "none";
          el = el.parentElement;
        }
        if (t) {
          t.classList.add("ot-h2c");
          t.querySelectorAll("img.ot-av").forEach((im) => {
            if (badSrc.has(im.getAttribute("src"))) {
              const d = doc.createElement("div");
              d.className = "ot-av";
              d.textContent = initialsOf(im.getAttribute("alt") || "");
              im.replaceWith(d);
            }
          });
        }
      },
    });

    drawCenteredTexts(canvas, scale, centered);

    const blob = await new Promise((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("PNG too large"))),
        "image/png",
      ),
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename || "org-chart.png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  } finally {
    target.classList.remove("ot-exporting");
    target.removeAttribute("data-org-export");
    if (scroller) scroller.scrollLeft = prevScroll;
  }
}

/*
  Layout (vertical):
  - Every person's reportees are stacked DOWNWARDS under that person
    (never side by side), so expanding never widens the chart.
  - A spine drops from the centre of the parent card; each reportee hangs
    off it with a short horizontal branch.
  - Card width is set per tier (--cw): SA > Admin > Co-Admin > Manager > Employee.
  - The chart area scrolls inside its own box if it ever gets wider than the page.
*/
export const TREE_STYLES = `
  @keyframes otIn    { from { opacity:0; transform:translateY(-6px); } to { opacity:1; transform:none; } }
  @keyframes otPulse { 0%,100% { opacity:1; } 50% { opacity:.45; } }

  .ot-root, .ot-root * { box-sizing: border-box; }
  .ot-root {
    --gap: 22px;
    --indent: 20px;
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 8px 12px 28px;
  }

  /* ---------- toolbar ---------- */
  .ot-tree-toolbar { width:100%; display:flex; align-items:center; justify-content:flex-end; gap:8px; margin:0 0 14px; }
  .ot-tree-toolbar button {
    border:1px solid #e2e8f0; background:#fff; color:#334155; border-radius:8px;
    padding:8px 12px; font-size:12px; font-weight:600; cursor:pointer;
    transition:background .15s, border-color .15s, color .15s;
  }
  .ot-tree-toolbar button:hover { border-color:var(--ot-acc); color:var(--ot-acc); background:#f8fafc; }
  .ot-tree-toolbar button:disabled { opacity:.45; cursor:not-allowed; }
  .ot-tree-total { width:100%; text-align:center; color:#475569; font-size:12px; font-weight:600; margin:0 0 16px; }
  .ot-legend { width:100%; display:flex; flex-wrap:wrap; justify-content:center; gap:8px 18px; margin:14px 0 4px; font-size:12px; font-weight:600; color:#475569; }
  .ot-legend span { display:inline-flex; align-items:center; gap:6px; }
  .ot-legend i { width:9px; height:9px; border-radius:50%; display:inline-block; }
  .ot-tree-total strong { color:var(--ot-acc); }

  /* chart area: scrolls inside itself, never pushes the page wider */
  .ot-chart-scroll { width:100%; max-width:100%; overflow-x:auto; overflow-y:visible; padding:14px 6px 18px; }
  .ot-chart-inner { width:max-content; min-width:100%; display:flex; justify-content:center; }

  /* ---------- nodes + vertical connectors ---------- */
  .ot-node { --cw:152px; display:flex; flex-direction:column; align-items:flex-start; position:relative; width:max-content; }
  .ot-t0 { --cw:250px; }
  .ot-t1 { --cw:214px; }
  .ot-t2 { --cw:190px; }
  .ot-t3 { --cw:168px; }
  .ot-t4 { --cw:148px; }

  .ot-node--h { align-items:center; }

  /* ---- horizontal mode: 2..maxHorizontal reportees sit side by side ---- */
  .ot-stem { width:0; height:var(--gap); border-left:1.5px solid var(--ot-line); flex-shrink:0; }
  .ot-hexp { display:flex; flex-direction:column; align-items:center; animation:otIn .22s ease; }
  .ot-row { display:flex; justify-content:center; align-items:flex-start; }
  .ot-col { position:relative; display:flex; flex-direction:column; align-items:center; padding:var(--gap) 9px 0; }
  .ot-col::before, .ot-col::after { content:""; position:absolute; top:0; height:var(--gap); }
  .ot-col::before { right:50%; width:50%; border-top:1.5px solid var(--ot-line); }
  .ot-col::after { left:50%; width:50%; border-top:1.5px solid var(--ot-line); border-left:1.5px solid var(--ot-line); }
  .ot-col--first::before { border-top:0; }
  .ot-col--last::after { border-top:0; }
  /* child that itself lists many reportees vertically: its card sits at the left, so aim the connector at the card centre */
  .ot-col--v { align-items:flex-start; }
  .ot-col--v::before { right:auto; left:0; width:calc(9px + var(--cw) / 2); }
  .ot-col--v::after { left:calc(9px + var(--cw) / 2); right:0; width:auto; }

  /* ---- vertical mode: 1 reportee, or more than maxHorizontal, stack downwards ---- */
  /* reportees block: starts under the centre of the parent card */
  .ot-kids { margin-left:calc(var(--cw) / 2); display:flex; flex-direction:column; animation:otIn .22s ease; }
  .ot-item { position:relative; padding-left:var(--indent); padding-top:var(--gap); }
  /* vertical spine */
  .ot-item::before {
    content:""; position:absolute; left:0; top:0; bottom:0; border-left:1.5px solid var(--ot-line);
  }
  /* horizontal branch to the card */
  .ot-item::after {
    content:""; position:absolute; left:0; top:calc(var(--gap) + 26px); width:var(--indent);
    border-top:1.5px solid var(--ot-line);
  }
  .ot-item--last::before { bottom:auto; height:calc(var(--gap) + 26px); }

  /* ---- "My Line" connectors (reporting line, same colour as legend) ---- */
  .ot-stem.ot-online { border-left-color:var(--ot-pill); }
  .ot-col.ot-online::before, .ot-col.ot-online::after { border-color:var(--ot-pill); }
  .ot-col--first.ot-online::before, .ot-col--last.ot-online::after { border-top-color:transparent; }
  .ot-item.ot-spine-on::before { border-left-color:var(--ot-pill); }
  .ot-item.ot-online::before { border-left-color:transparent; background-origin:border-box; background-clip:border-box; background-repeat:no-repeat; background-image:linear-gradient(var(--ot-pill),var(--ot-pill)),linear-gradient(var(--ot-line),var(--ot-line)); background-size:100% calc(var(--gap) + 27px),100% 100%; background-position:left top,left top; }
  .ot-item.ot-online::after { border-top-color:var(--ot-pill); }

  /* ---------- card ---------- */
  .ot-cardwrap { position:relative; z-index:1; flex-shrink:0; width:var(--cw); max-width:100%; min-width:0; }
  .ot-cardwrap--root { --ot-acc:#7a0a4a; --ot-ring:rgba(122,10,74,.15); }
  /* Role colours (same as legend): CEO maroon, Admin orange, Co-Admin crimson, Manager and Senior Manager blue, Team Lead purple, Employee/Consultant teal */
  .ot-cardwrap--sa { --ot-acc:#7a0a4a; --ot-ring:rgba(122,10,74,.15); }
  .ot-cardwrap--sa .ot-card { border-color:#e9b3d0; background:linear-gradient(180deg,#fdf2f8,#fff); }
  .ot-cardwrap--sa .ot-role { color:#7a0a4a; background:#fbe3f0; border-radius:999px; padding:2px 8px; width:max-content; margin-left:auto; margin-right:auto; }
  .ot-cardwrap--sa .ot-bar { background:#7a0a4a; }
  .ot-cardwrap--sa .ot-av { background:#7a0a4a; color:#fff; }
  .ot-cardwrap--sa .ot-card.is-muted { opacity:.8; }
  .ot-exporting .ot-cardwrap--sa .ot-card.is-muted .ot-bar { background:#7a0a4a; }
  .ot-exporting .ot-cardwrap--sa .ot-card.is-muted .ot-av { background:#7a0a4a; color:#fff; }
  .ot-cardwrap--admin { --ot-acc:#e08a1e; --ot-ring:rgba(224,138,30,.2); }
  .ot-cardwrap--admin .ot-card { border-color:#f5cf9c; background:linear-gradient(180deg,#fff7ed,#fff); }
  .ot-cardwrap--admin .ot-role { color:#9a5a0c; background:#ffedd5; border-radius:999px; padding:2px 8px; width:max-content; margin-left:auto; margin-right:auto; }
  .ot-cardwrap--admin .ot-bar { background:#e08a1e; }
  .ot-cardwrap--admin .ot-av { background:#e08a1e; color:#fff; }
  .ot-cardwrap--admin .ot-card.is-muted { opacity:.8; }
  .ot-exporting .ot-cardwrap--admin .ot-card.is-muted .ot-bar { background:#e08a1e; }
  .ot-exporting .ot-cardwrap--admin .ot-card.is-muted .ot-av { background:#e08a1e; color:#fff; }
  .ot-cardwrap--coadmin { --ot-acc:#be185d; --ot-ring:rgba(190,24,93,.18); }
  .ot-cardwrap--coadmin .ot-card { border-color:#f3a8c6; background:linear-gradient(180deg,#fdf2f8,#fff); }
  .ot-cardwrap--coadmin .ot-role { color:#9d174d; background:#fce7f3; border-radius:999px; padding:2px 8px; width:max-content; margin-left:auto; margin-right:auto; }
  .ot-cardwrap--coadmin .ot-bar { background:#be185d; }
  .ot-cardwrap--coadmin .ot-av { background:#be185d; color:#fff; }
  .ot-cardwrap--coadmin .ot-card.is-muted { opacity:.8; }
  .ot-exporting .ot-cardwrap--coadmin .ot-card.is-muted .ot-bar { background:#be185d; }
  .ot-exporting .ot-cardwrap--coadmin .ot-card.is-muted .ot-av { background:#be185d; color:#fff; }
  .ot-cardwrap--mgr { --ot-acc:#2563eb; --ot-ring:rgba(37,99,235,.18); }
  .ot-cardwrap--mgr .ot-card { border-color:#b6cdfa; background:linear-gradient(180deg,#eff6ff,#fff); }
  .ot-cardwrap--mgr .ot-role { color:#1d4ed8; background:#dbeafe; border-radius:999px; padding:2px 8px; width:max-content; margin-left:auto; margin-right:auto; }
  .ot-cardwrap--mgr .ot-bar { background:#2563eb; }
  .ot-cardwrap--mgr .ot-av { background:#2563eb; color:#fff; }
  .ot-cardwrap--mgr .ot-card.is-muted { opacity:.8; }
  .ot-exporting .ot-cardwrap--mgr .ot-card.is-muted .ot-bar { background:#2563eb; }
  .ot-exporting .ot-cardwrap--mgr .ot-card.is-muted .ot-av { background:#2563eb; color:#fff; }
  .ot-cardwrap--tl { --ot-acc:#7c3aed; --ot-ring:rgba(124,58,237,.18); }
  .ot-cardwrap--tl .ot-card { border-color:#cdb8fa; background:linear-gradient(180deg,#f5f3ff,#fff); }
  .ot-cardwrap--tl .ot-role { color:#6d28d9; background:#ede9fe; border-radius:999px; padding:2px 8px; width:max-content; margin-left:auto; margin-right:auto; }
  .ot-cardwrap--tl .ot-bar { background:#7c3aed; }
  .ot-cardwrap--tl .ot-av { background:#7c3aed; color:#fff; }
  .ot-cardwrap--tl .ot-card.is-muted { opacity:.8; }
  .ot-exporting .ot-cardwrap--tl .ot-card.is-muted .ot-bar { background:#7c3aed; }
  .ot-exporting .ot-cardwrap--tl .ot-card.is-muted .ot-av { background:#7c3aed; color:#fff; }
  .ot-cardwrap--emp { --ot-acc:#0f766e; --ot-ring:rgba(15,118,110,.14); }
  .ot-cardwrap--emp .ot-card { border-color:#99d5cf; background:linear-gradient(180deg,#f0fdfa,#fff); }
  .ot-cardwrap--emp .ot-role { color:#0f766e; background:#ccfbf1; border-radius:999px; padding:2px 8px; width:max-content; margin-left:auto; margin-right:auto; }
  .ot-cardwrap--emp .ot-bar { background:#0f766e; }
  .ot-cardwrap--emp .ot-av { background:#0f766e; color:#fff; }
  .ot-cardwrap--emp .ot-card.is-muted { opacity:.8; }
  .ot-exporting .ot-cardwrap--emp .ot-card.is-muted .ot-bar { background:#0f766e; }
  .ot-exporting .ot-cardwrap--emp .ot-card.is-muted .ot-av { background:#0f766e; color:#fff; }
  .ot-card {
    --fs:12px;
    width:100%; background:#fff; border:1.5px solid #e5e7eb; border-radius:12px;
    padding:14px 10px 14px; display:flex; flex-direction:column; align-items:center;
    position:relative; overflow:visible; box-shadow:0 1px 4px rgba(15,23,42,.05);
    transition:opacity .18s, border-color .15s, box-shadow .15s;
  }
  .ot-card.is-click { cursor:pointer; }

  /* bigger -> smaller by role */
  .ot-t0 .ot-card { --fs:14px; padding:22px 16px 18px; border-radius:14px; }
  .ot-t1 .ot-card { --fs:13px; padding:18px 12px 16px; }
  .ot-t2 .ot-card { --fs:12.5px; padding:16px 11px 15px; }
  .ot-t3 .ot-card { --fs:12px; padding:14px 10px 14px; }
  .ot-t4 .ot-card { --fs:11px; padding:12px 8px 12px; }

  .ot-bar {
    position:absolute; top:-1.5px; left:50%; width:44px; height:4px; margin-left:-22px;
    border-radius:0 0 4px 4px; background:#d1d5db; transition:background .15s;
  }
  .ot-t0 .ot-bar { width:64px; margin-left:-32px; }

  .ot-av {
    width:38px; height:38px; border-radius:50%; object-fit:cover; flex-shrink:0;
    display:flex; align-items:center; justify-content:center;
    font-size:13px; font-weight:700; background:#e5e7eb; color:#9ca3af;
    font-family:var(--ot-head); transition:background .15s, color .15s;
  }
  img.ot-av { display:block; }
  .ot-t0 .ot-av { width:54px; height:54px; font-size:17px; }
  .ot-t1 .ot-av { width:46px; height:46px; font-size:15px; }
  .ot-t2 .ot-av { width:42px; height:42px; font-size:14px; }
  .ot-t3 .ot-av { width:38px; height:38px; font-size:13px; }
  .ot-t4 .ot-av { width:32px; height:32px; font-size:11px; }

  .ot-role { display:block; max-width:100%; margin-bottom:6px; color:#64748b; font-size:9px; font-weight:700; letter-spacing:.06em; line-height:1.25; text-align:center; text-transform:uppercase; overflow-wrap:anywhere; }
  .ot-role-desc { display:block; max-width:100%; margin-top:3px; color:#94a3b8; font-size:9px; font-weight:500; line-height:1.25; text-align:center; overflow-wrap:anywhere; }
  .ot-name { display:block; max-width:100%; margin-top:8px; font-size:var(--fs); font-weight:600; line-height:1.3; color:#94a3b8; font-family:var(--ot-head); text-align:center; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; transition:color .15s; }
  .ot-sub  { display:block; max-width:100%; margin-top:2px; font-size:10px; color:#a8b0bd; text-align:center; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; transition:color .15s; }
  .ot-t0 .ot-name { white-space:normal; overflow:visible; text-overflow:clip; overflow-wrap:anywhere; }
  .ot-t0 .ot-sub  { font-size:11.5px; font-weight:600; white-space:normal; overflow:visible; text-overflow:clip; overflow-wrap:anywhere; }

  .ot-id {
    display:flex; align-items:center; justify-content:center;
    width:fit-content; max-width:100%; min-height:18px; margin-top:6px; padding:0 8px;
    border-radius:5px; background:#f3f4f6;
    font-family:var(--ot-mono); font-size:9px; line-height:1; letter-spacing:.02em; color:#b7bdc8;
    overflow:hidden; text-overflow:ellipsis; white-space:nowrap;
  }
  .ot-rep  { display:block; margin-top:6px; font-size:10px; font-weight:500; color:#a8b0bd; transition:color .15s; }

  .ot-tl-badge {
    display:inline-flex; align-items:center; justify-content:center; margin-top:6px;
    padding:3px 9px; border-radius:999px; background:#ede9fe; color:#6d28d9;
    font-size:9px; font-weight:700; line-height:1.2; white-space:nowrap;
  }

  /* Details button: Super Admin card only */
  .ot-details {
    margin-top:12px; width:100%; min-height:28px; border:1px solid #e2e8f0; border-radius:8px;
    background:#fff; color:#0f172a; font-size:11px; font-weight:600; cursor:pointer;
    transition:background .15s, border-color .15s;
  }
  .ot-details:hover { background:#f1f5f9; border-color:#cbd5e1; }

  /* everyone outside the logged-in person's line is switched off */
  .ot-card.is-muted { opacity:.5; }
  .ot-card.is-muted img.ot-av { filter:grayscale(1); }

  /* logged-in person + the hierarchy leading to them (or hovered card) */
  .ot-card.is-active, .ot-card.is-muted:hover {
    opacity:1; border-color:var(--ot-acc);
    box-shadow:0 0 0 3px var(--ot-ring), 0 8px 20px rgba(15,23,42,.10);
  }
  .ot-card.is-active .ot-bar, .ot-card.is-muted:hover .ot-bar { background:var(--ot-acc); }
  .ot-card.is-active .ot-av,  .ot-card.is-muted:hover .ot-av  { background:var(--ot-acc); color:#fff; }
  .ot-card.is-muted:hover img.ot-av { filter:none; }
  .ot-card.is-active .ot-name, .ot-card.is-muted:hover .ot-name { color:#0f172a; }
  .ot-card.is-active .ot-sub,  .ot-card.is-muted:hover .ot-sub  { color:#64748b; }
  .ot-card.is-active .ot-role-desc, .ot-card.is-muted:hover .ot-role-desc { color:#64748b; }
  .ot-card.is-active .ot-id,   .ot-card.is-muted:hover .ot-id   { color:#475569; }
  .ot-card.is-active .ot-rep,  .ot-card.is-muted:hover .ot-rep  { color:var(--ot-acc); }

  /* search */
  .ot-card.is-line { border-color:var(--ot-pill); box-shadow:0 0 0 3px rgba(115,0,66,.12), 0 8px 20px rgba(15,23,42,.10); }
  .ot-card.is-hl  { outline:2px solid var(--ot-acc); outline-offset:2px; }
  .ot-card.is-dim { opacity:.15; }
  .ot-card.is-dim:hover { opacity:1; }
  .ot-name mark, .ot-sub mark { background:#fde68a; color:#78350f; border-radius:2px; padding:0 1px; }

  .ot-you {
    position:absolute; top:-10px; right:14px; z-index:6; background:var(--ot-pill); color:#fff;
    font-size:9px; font-weight:800; letter-spacing:.09em; text-transform:uppercase; line-height:1;
    padding:5px 10px; border-radius:999px; white-space:nowrap; pointer-events:none;
    box-shadow:0 2px 8px rgba(115,0,66,.35), 0 0 0 2px #fff;
  }

  /* + / - button, bottom centre of the card */
  .ot-toggle {
    position:absolute; left:calc(50% - 10px); bottom:-10px; z-index:5;
    width:20px; height:20px; padding:0; border-radius:50%;
    border:1.5px solid var(--ot-line); background:#fff; color:#475569;
    display:flex; align-items:center; justify-content:center; cursor:pointer;
    box-shadow:0 1px 3px rgba(15,23,42,.12); transition:background .14s, color .14s, border-color .14s;
  }
  .ot-toggle:hover { background:var(--ot-acc); border-color:var(--ot-acc); color:#fff; }

  /* ---------- PNG export mode ---------- */
  .ot-exporting, .ot-exporting * { animation:none !important; transition:none !important; }
  .ot-exporting .ot-toggle { display:none !important; }
  .ot-exporting .ot-card { opacity:1 !important; overflow:visible; height:auto; box-shadow:none; }
  .ot-exporting .ot-card.is-active { box-shadow:0 0 0 3px var(--ot-ring); }
  .ot-exporting .ot-card.is-muted { border-color:#cbd5e1; }
  .ot-exporting .ot-card.is-muted img.ot-av { filter:none; }
  .ot-exporting .ot-card.is-muted .ot-bar { background:#94a3b8; }
  .ot-exporting .ot-card.is-muted .ot-av { background:#64748b; color:#fff; }
  .ot-exporting .ot-card.is-muted .ot-name { color:#0f172a; }
  .ot-exporting .ot-card.is-muted .ot-sub { color:#475569; }
  .ot-exporting .ot-card.is-muted .ot-id { color:#334155; background:#eef0f3; }
  .ot-exporting .ot-card.is-muted .ot-rep { color:#475569; }
  .ot-exporting .ot-name,
  .ot-exporting .ot-sub {
    white-space:normal !important; overflow:visible !important; text-overflow:clip !important;
    text-align:center; word-break:break-word; overflow-wrap:anywhere;
  }
  .ot-exporting .ot-id { white-space:nowrap !important; overflow:visible !important; text-overflow:clip !important; font-size:9.5px; }
  .ot-exporting .ot-sub { font-size:10.5px; line-height:1.35; }
  .ot-exporting .ot-details { display:none !important; }
  .ot-h2c .ot-av, .ot-h2c .ot-you, .ot-h2c .ot-id { color:transparent !important; }
  .ot-h2c div.ot-av, .ot-h2c .ot-you { background:transparent !important; box-shadow:none !important; }
  .ot-exporting .ot-card.is-hl { outline:0; }
  .ot-exporting .ot-card.is-dim { opacity:1 !important; }
  .ot-exporting .ot-chart-scroll { overflow:visible !important; }

  /* ---------- small screens ---------- */
  @media (max-width: 767px) {
    .ot-root { --gap:16px; --indent:14px; padding-left:4px; padding-right:4px; }
    .ot-t0 { --cw:200px; }
    .ot-t1 { --cw:172px; }
    .ot-t2 { --cw:156px; }
    .ot-t3 { --cw:140px; }
    .ot-t4 { --cw:126px; }
    .ot-tree-toolbar { justify-content:center; flex-wrap:wrap; }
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
  const hl = c.hasQ && c.matches.has(node.key);
  const dim = c.hasQ && c.anyMatch && !hl;
  const active = c.chain.has(node.key) || hl;
  const isRoot = tierOf(node) === 0;
  const role = roleLabel(node);
  const cls = [
    "ot-card",
    active ? "is-active" : "is-muted",
    c.chain.has(node.key) ? "is-line" : "",
    hl ? "is-hl" : "",
    dim ? "is-dim" : "",
    node.onClick ? "is-click" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const tier = tierOf(node);
  const roleCls =
    tier === 0
      ? "ot-cardwrap--sa"
      : tier === 1
      ? "ot-cardwrap--admin"
      : tier === 2
      ? "ot-cardwrap--coadmin"
      : tier === 3
      ? "ot-cardwrap--mgr"
      : node.isTeamLead
      ? "ot-cardwrap--tl"
      : "ot-cardwrap--emp";

  return (
    <div className={`ot-cardwrap${isRoot ? " ot-cardwrap--root" : ""}${roleCls ? " " + roleCls : ""}`}>
      {node.isYou && <span className="ot-you">You</span>}
      <div className={cls} onClick={node.onClick}>
        <span className="ot-bar" />
        <span className="ot-role">{role[0]}</span>
        <Av node={node} />
        <Hi text={node.name} q={c.q} className="ot-name" />
        <span className="ot-role-desc">{role[1]}</span>
        {(node.lines || []).map((l, i) => (
          <Hi key={i} text={l} q={c.q} className="ot-sub" />
        ))}
        {node.isTeamLead && <span className="ot-tl-badge">Team Lead</span>}
        <span className="ot-rep">
          {kids.length} Reportee{kids.length !== 1 ? "s" : ""}
        </span>

        {/* Details: only on the Super Admin card (and only when the page passes onClick) */}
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
            Details
          </button>
        )}
      </div>

      {kids.length > 0 && !c.hasQ && (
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

// 2..maxH reportees -> side by side; 1 or more than maxH -> stacked vertically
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
  const onIdx = kids.findIndex((k) => c.chain.has(k.key));
  const lineOn = c.chain.has(node.key) && onIdx >= 0;

  return (
    <div className={`ot-node ot-t${tierOf(node)} ot-node--${horizontal ? "h" : "v"}`}>
      <OrgCard node={node} />

      {showKids && horizontal && (
        <div className="ot-hexp">
          <div className={`ot-stem${lineOn ? " ot-online" : ""}`} />
          <div className="ot-row">
            {kids.map((child, i) => {
              const childStacked =
                !isHorizontal(child, c.maxH) &&
                (child.children || []).length > 0 &&
                (c.forceAll || c.open.has(child.key));
              return (
                <div
                  key={child.key}
                  className={`ot-col ot-t${tierOf(child)} ot-col--${posClass(i, kids.length)}${childStacked ? " ot-col--v" : ""}${lineOn && i === onIdx ? " ot-online" : ""}`}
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
          {kids.map((child, i) => (
            <div
              key={child.key}
              className={`ot-item${i === kids.length - 1 ? " ot-item--last" : ""}${lineOn && i === onIdx ? " ot-online" : ""}${lineOn && i < onIdx ? " ot-spine-on" : ""}`}
            >
              <TreeNode node={child} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SkeletonTree() {
  const box = (w, h) => ({
    width: w,
    height: h,
    borderRadius: 12,
    background: "#e5e7eb",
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
      }}
    >
      <div style={box(220, 120)} />
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {[1, 2, 3].map((i) => (
          <div key={i} style={box(190, 96)} />
        ))}
      </div>
    </div>
  );
}

// colour legend (matches the role colours in TREE_STYLES)
const LEGEND = [
  ["CEO", "#7a0a4a"],
  ["Admin", "#e08a1e"],
  ["Co-Admin", "#be185d"],
  ["Manager / Senior Manager", "#2563eb"],
  ["Team Lead", "#7c3aed"],
  ["Employee", "#0f766e"],
  
];

const DEFAULT_THEME = {
  acc: "#0f172a",
  ring: "rgba(15,23,42,0.10)",
  line: "#c9d2e0",
  pill: "#730042",
  head: "inherit",
  mono: "monospace",
};

export const OrgTreeView = memo(function OrgTreeView({
  root,
  loading = false,
  q = "",
  matches,
  theme,
  expandRootChildrenOnLoad = false,
  expandAllOnLoad = false, // open every level the first time the chart loads
  maxHorizontal = 3, // up to this many reportees sit side by side; more than this stack vertically
}) {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches,
  );
  useLayoutEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const fn = () => setIsMobile(mq.matches);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, []);
  const maxH = isMobile ? 0 : maxHorizontal; // phones: always vertical
  const t = { ...DEFAULT_THEME, ...(theme || {}) };
  const [open, setOpen] = useState(() => new Set());
  const seeded = useRef(false);

  const path = useMemo(() => selfPath(root), [root]);
  // highlighted line: root -> ... -> logged-in person (falls back to root only)
  const chain = useMemo(
    () => new Set(path || (root ? [root.key] : [])),
    [path, root],
  );
  const matchSet = useMemo(() => matches || new Set(), [matches]);
  const expandableKeys = useMemo(() => collectExpandableKeys(root), [root]);
  const totalMembers = useMemo(() => countOrganizationMembers(root), [root]);

  useLayoutEffect(() => {
    if (loading || !root || seeded.current) return;
    seeded.current = true;

    // open every level (SuperAdmin / Admin pages)
    if (expandAllOnLoad) {
      setOpen(new Set(collectExpandableKeys(root)));
      return;
    }

    // open the hierarchy leading to the logged-in person
    const expanded = path ? path.slice(0, -1) : [root.key];

    // logged-in person is the root (or nobody found): show first level
    if (!path || path.length === 1) {
      expanded.push(root.key);
      if (expandRootChildrenOnLoad) {
        expanded.push(...(root.children || []).map((child) => child.key));
      }
    }

    setOpen(new Set(expanded));
  }, [loading, root, path, expandRootChildrenOnLoad, expandAllOnLoad]);

  const toggle = useCallback((key) => {
    setOpen((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const expandAll = useCallback(() => setOpen(new Set(expandableKeys)), [expandableKeys]);
  const collapseAll = useCallback(() => setOpen(new Set()), []);

  const hasQ = q.length > 0;
  const ctx = useMemo(
    () => ({
      open,
      toggle,
      chain,
      q,
      hasQ,
      matches: matchSet,
      anyMatch: matchSet.size > 0,
      forceAll: hasQ,
      maxH,
    }),
    [open, toggle, chain, q, hasQ, matchSet, maxH],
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
            <button
              type="button"
              onClick={expandAll}
              disabled={
                expandableKeys.length === 0 || open.size === expandableKeys.length
              }
            >
              Expand All
            </button>
            <button type="button" onClick={collapseAll} disabled={open.size === 0}>
              Collapse All
            </button>
          </div>
          <div className="ot-tree-total">
            Total: <strong>{totalMembers}</strong> Collaborators
          </div>
          <div className="ot-chart-scroll">
            <div className="ot-chart-inner">
              <Ctx.Provider value={ctx}>
                <TreeNode node={root} />
              </Ctx.Provider>
            </div>
          </div>
          <div className="ot-legend" data-export-ignore>
            {LEGEND.map(([label, color]) => (
              <span key={label}>
                <i style={{ background: color }} />
                {label}
              </span>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
});