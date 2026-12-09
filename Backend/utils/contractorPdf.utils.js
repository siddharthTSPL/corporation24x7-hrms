const { PDFDocument, StandardFonts, rgb } = require("pdf-lib");

const toLatin1 = (value) =>
  String(value ?? "")
    .replace(/\u20B9/g, "INR ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2022/g, "-")
    .replace(/\u2192/g, "->")
    .replace(/\r/g, "")
    .replace(/[^\x09\x0A\x20-\x7E\xA0-\xFF]/g, "?");

const wrapLine = (text, font, size, maxWidth) => {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
};

const renderPdf = async ({ title, subtitle, body, footerLines = [] }) => {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595;
  const pageHeight = 842;
  const margin = 56;
  const maxWidth = pageWidth - margin * 2;
  const brand = rgb(0.45, 0, 0.26);
  const ink = rgb(0.12, 0.12, 0.12);

  let page = pdf.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const ensure = (needed) => {
    if (y - needed < margin) {
      page = pdf.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
  };

  const drawParagraph = (text, { font = regular, size = 10.5, gap = 6, color = ink } = {}) => {
    const lineHeight = size * 1.45;
    for (const raw of toLatin1(text).split("\n")) {
      if (!raw.trim()) {
        y -= lineHeight * 0.6;
        continue;
      }
      for (const line of wrapLine(raw, font, size, maxWidth)) {
        ensure(lineHeight);
        page.drawText(line, { x: margin, y: y - size, size, font, color });
        y -= lineHeight;
      }
    }
    y -= gap;
  };

  drawParagraph(title, { font: bold, size: 16, gap: 2, color: brand });
  if (subtitle) drawParagraph(subtitle, { size: 9.5, gap: 10, color: rgb(0.4, 0.4, 0.4) });
  ensure(10);
  page.drawLine({
    start: { x: margin, y },
    end: { x: pageWidth - margin, y },
    thickness: 0.8,
    color: brand,
  });
  y -= 14;

  for (const block of String(body || "").split(/\n{2,}/)) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    const isHeading = /^\d+\.\s/.test(trimmed) && !trimmed.includes("\n") && trimmed.length < 80;
    drawParagraph(trimmed, isHeading ? { font: bold, size: 11, gap: 4 } : {});
  }

  if (footerLines.length) {
    y -= 6;
    ensure(footerLines.length * 16 + 24);
    page.drawLine({
      start: { x: margin, y },
      end: { x: pageWidth - margin, y },
      thickness: 0.5,
      color: rgb(0.7, 0.7, 0.7),
    });
    y -= 10;
    for (const line of footerLines) {
      drawParagraph(line, { size: 9.5, gap: 0 });
    }
  }

  return Buffer.from(await pdf.save());
};

module.exports = { renderPdf, toLatin1 };
