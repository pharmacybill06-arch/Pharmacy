/**
 * PDF lists and slips with the shop's own name, logo and colour on top and
 * "Powered by Setu" at the bottom of every page.
 */
const path = require('path');
const PDFDocument = require('pdfkit');
const { THEMES } = require('../config/branding');
const brandingService = require('./brandingService');
const { formatIstDDMMYYYY } = require('../utils/istDate');

// One font with English, Hindi and the rupee sign (the PDF built-in fonts have neither)
const FONT = path.join(__dirname, '../../assets/fonts/Mukta-Regular.ttf');
const FONT_BOLD = path.join(__dirname, '../../assets/fonts/Mukta-Bold.ttf');

const MARGIN = 36;
const FOOTER = 28;
const INK = '#0F172A';
const MUTED = '#475569';
const LINE = '#E2E8F0';
const LOGO = 52;

/** File names go in an HTTP header: plain letters only. */
function fileSlug(name) {
  return String(name || '').normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'Pharmacy';
}

function cellText(value, type) {
  if (value === null || value === undefined || value === '') return '';
  if (type === 'date') return formatIstDDMMYYYY(value) || '';
  if (type === 'currency' && Number.isFinite(Number(value))) {
    return Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  if (type === 'number' && Number.isFinite(Number(value))) return String(Math.round(Number(value) * 1000) / 1000);
  return String(value);
}

/** Largest size at which the text fits the width on one line. */
function fitSize(doc, text, width, max, min) {
  let size = max;
  while (size > min && doc.fontSize(size).widthOfString(text) > width) size -= 0.5;
  return size;
}

/** Draws the logo at x,y and returns its width (0 when the shop chose name only). */
function drawLogo(doc, branding, theme, logo, x, y) {
  if (logo) {
    doc.image(logo, x, y, { fit: [LOGO, LOGO] });
    return LOGO;
  }
  if (branding.logoStyle === 'name') return 0;
  const centred = (text, cx, width, max) => {
    doc.font('bold');
    const size = fitSize(doc, text, width, max, 7);
    doc.fontSize(size).fillColor('#FFFFFF');
    doc.text(text, cx - doc.widthOfString(text) / 2, y + LOGO / 2 - doc.currentLineHeight() / 2, { lineBreak: false });
  };
  if (branding.logoStyle === 'capsule') {
    const w = 84;
    const h = 36;
    const top = y + (LOGO - h) / 2;
    doc.save();
    doc.roundedRect(x, top, w, h, h / 2).clip();
    doc.rect(x, top, w * 0.64, h).fill(theme.primary);
    doc.rect(x + w * 0.64, top, w * 0.36, h).fill(theme.tint);
    doc.restore();
    doc.roundedRect(x, top, w, h, h / 2).lineWidth(1.5).stroke(theme.primary);
    centred(branding.initials, x + w * 0.34, w * 0.46, 20);
    return w;
  }
  doc.circle(x + LOGO / 2, y + LOGO / 2, LOGO / 2).fill(theme.primary);
  centred(branding.initials, x + LOGO / 2, LOGO * 0.72, 24);
  return LOGO;
}

function drawLetterhead(doc, branding, theme, logo) {
  const right = doc.page.width - MARGIN;
  const logoWidth = drawLogo(doc, branding, theme, logo, MARGIN, MARGIN);
  const x = MARGIN + (logoWidth ? logoWidth + 14 : 0);
  const width = right - x;
  let y = MARGIN - 2;

  doc.font('bold').fillColor(theme.primary);
  doc.fontSize(fitSize(doc, branding.shopName, width, 20, 13));
  doc.text(branding.shopName, x, y, { width, lineGap: -6 }); // very long names wrap
  y = doc.y + 2;
  const contact = [branding.phone && `Phone: ${branding.phone}`, branding.drugLicence && `Drug Licence: ${branding.drugLicence}`]
    .filter(Boolean).join('   |   ');
  doc.font('regular').fontSize(9).fillColor(MUTED);
  for (const line of [branding.address, contact].filter(Boolean)) {
    doc.text(line, x, y, { width, lineGap: -3 });
    y = doc.y + 1;
  }
  y = Math.max(y, MARGIN + (logoWidth ? LOGO : 0)) + 8;
  doc.moveTo(MARGIN, y).lineTo(right, y).lineWidth(1.5).stroke(theme.primary);
  return y + 10;
}

/**
 * @param {Object} o
 * @param {Object} o.branding  from brandingService
 * @param {Array}  o.columns   { key, header, type, w }
 * @param {Array}  o.sections  { heading?, rows }
 * @param {Array}  [o.details] [label, value] lines above the table; empty ones are skipped
 * @returns {Promise<Buffer>}
 */
async function buildPdf({ branding, title, subtitle, details = [], columns, sections, landscape = false }) {
  const theme = THEMES[branding.themeColor] || THEMES.teal;
  const logo = await brandingService.loadLogo(branding);

  const doc = new PDFDocument({
    size: 'A4', layout: landscape ? 'landscape' : 'portrait', margin: 0, bufferPages: true,
    info: { Title: title, Author: branding.shopName, Creator: 'Setu' },
  });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc.registerFont('regular', FONT);
  doc.registerFont('bold', FONT_BOLD);

  const full = doc.page.width - MARGIN * 2;
  const bottom = doc.page.height - MARGIN - FOOTER;
  const totalW = columns.reduce((s, c) => s + c.w, 0);
  let cx = MARGIN;
  const cols = columns.map((c) => {
    const width = (c.w / totalW) * full;
    const col = { ...c, x: cx + 4, width: width - 8, align: c.type === 'number' || c.type === 'currency' ? 'right' : 'left' };
    cx += width;
    return col;
  });

  let y = drawLetterhead(doc, branding, theme, logo);
  doc.font('bold').fontSize(14).fillColor(INK).text(title, MARGIN, y, { width: full });
  y = doc.y;
  if (subtitle) {
    doc.font('regular').fontSize(9).fillColor(MUTED).text(subtitle, MARGIN, y, { width: full });
    y = doc.y;
  }
  y += 4;
  for (const [label, value] of details.filter(([, v]) => v)) {
    doc.font('regular').fontSize(10).fillColor(INK).text(`${label}: ${value}`, MARGIN, y, { width: full });
    y = doc.y;
  }
  y += 6;

  const tableHead = () => {
    doc.rect(MARGIN, y, full, 20).fill(theme.primary);
    doc.font('bold').fontSize(9).fillColor('#FFFFFF');
    for (const c of cols) doc.text(c.header, c.x, y + 3, { width: c.width, align: c.align, lineBreak: false });
    y += 20;
  };
  const newPage = () => {
    doc.addPage();
    y = MARGIN;
  };

  for (const { heading, rows } of sections) {
    if (y + 60 > bottom) newPage();
    if (heading) {
      doc.font('bold').fontSize(11).fillColor(INK).text(heading, MARGIN, y + 4, { width: full });
      y = doc.y + 4;
    }
    tableHead();
    rows.forEach((row, i) => {
      doc.font('regular').fontSize(9);
      const texts = cols.map((c) => cellText(row[c.key], c.type));
      const lineH = doc.currentLineHeight();
      const height = Math.max(...cols.map((c, n) => (
        texts[n] && doc.widthOfString(texts[n]) > c.width ? doc.heightOfString(texts[n], { width: c.width }) : lineH
      ))) + 5;
      if (y + height > bottom) {
        newPage();
        tableHead();
        doc.font('regular').fontSize(9);
      }
      if (i % 2) doc.rect(MARGIN, y, full, height).fill('#F8FAFC');
      doc.fillColor(INK);
      cols.forEach((c, n) => {
        if (texts[n]) doc.text(texts[n], c.x, y + 2, { width: c.width, align: c.align });
      });
      y += height;
      doc.moveTo(MARGIN, y).lineTo(MARGIN + full, y).lineWidth(0.5).stroke(LINE);
    });
    y += 14;
  }

  const { count } = doc.bufferedPageRange();
  for (let p = 0; p < count; p += 1) {
    doc.switchToPage(p);
    const fy = doc.page.height - MARGIN - 12;
    doc.font('regular').fontSize(8).fillColor(MUTED);
    doc.text('Powered by Setu', MARGIN, fy, { width: full, align: 'left', lineBreak: false });
    doc.text(`Page ${p + 1} of ${count}`, MARGIN, fy, { width: full, align: 'right', lineBreak: false });
  }
  doc.end();
  return done;
}

module.exports = { buildPdf, fileSlug };
