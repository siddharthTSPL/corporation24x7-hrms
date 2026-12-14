const norm = (s = "") => String(s).toLowerCase().trim();

const initialsOf = (name = "") =>
  name
    .split(" ")
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

export function collectMatches(root, q, deptFilter = "") {
  const set = new Set();
  const hasQ = Boolean(q);
  const hasDept = Boolean(deptFilter);
  if ((!hasQ && !hasDept) || !root) return set;

  const targetDept = norm(deptFilter);
  const walk = (n) => {
    const qMatch =
      !hasQ ||
      [n.name, ...(n.hay || [])].some((s) => s && norm(s).includes(q));
    const dMatch = !hasDept || norm(n.department) === targetDept;
    if (qMatch && dMatch && (hasQ || n.kind !== "sa")) {
      set.add(n.key);
    }
    (n.children || []).forEach(walk);
  };
  walk(root);
  return set;
}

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

  // target.querySelectorAll(".ot-av").forEach((el) => {
    target.querySelectorAll(".ot-you, .ot-id").forEach((el) => {
    if (el.tagName === "IMG") {
      if (!badSrc.has(el.getAttribute("src"))) return;
      const w = el.getBoundingClientRect().width;
      const size = w >= 48 ? 16 : w >= 36 ? 13 : 11;
      const card = el.closest(".ot-card");
      const wrap = el.closest(".ot-cardwrap");
      const bg =
        card && card.classList.contains("is-active") && wrap
          ? getComputedStyle(wrap).getPropertyValue("--ot-acc").trim() ||
            "#730042"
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
