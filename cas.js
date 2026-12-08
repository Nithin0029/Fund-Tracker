// Money Hub — CAS (Consolidated Account Statement) import from CAMS / KFintech PDFs.
// Everything runs on this computer: the PDF is read in memory and the password is never stored.

const MONTHS = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
const DATE = '(\\d{2}-[A-Za-z]{3}-\\d{4})';
const NUM = '\\(?-?[\\d,]+\\.\\d+\\)?';

const toISO = (d) => { const [dd, mon, y] = d.split('-'); return `${y}-${MONTHS[mon.toLowerCase()]}-${dd}`; };
const num = (s) => {
  if (s == null) return null;
  const neg = /^\(.*\)$/.test(s.trim()) || s.trim().startsWith('-');
  const v = parseFloat(s.replace(/[(),\s-]/g, ''));
  return isNaN(v) ? null : neg ? -v : v;
};

// ---------- PDF -> text lines ----------
async function pdfLines(buffer, password) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), password: password || undefined, isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise;
  } catch (e) {
    if (e && e.name === 'PasswordException') {
      const err = new Error(e.code === 2 ? 'wrong-password' : 'need-password');
      err.code = e.code === 2 ? 'wrong-password' : 'need-password';
      throw err;
    }
    throw new Error("This file couldn't be read as a PDF");
  }
  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const rows = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const x = it.transform[4], y = it.transform[5];
      let row = rows.find((r) => Math.abs(r.y - y) < 2.5);
      if (!row) rows.push((row = { y, items: [] }));
      row.items.push({ x, s: it.str });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) lines.push(r.items.sort((a, b) => a.x - b.x).map((i) => i.s.trim()).join(' ').replace(/\s+/g, ' ').trim());
    page.cleanup();
  }
  await doc.destroy();
  return lines;
}

// ---------- text -> funds & transactions ----------
const reIsin = /ISIN\s*:\s*(INF[A-Z0-9]{9})/i;
const reTxn = new RegExp(`^${DATE}\\s+(.*?)\\s+(${NUM})(?:\\s+(${NUM}))?(?:\\s+(${NUM}))?(?:\\s+(${NUM}))?\\s*$`);
const reClose = /Closing Unit Balance\s*:?\s*([\d,]+\.\d+)/i;
const reCost = /(?:Total )?Cost Value\s*:?\s*(?:INR\s*)?([\d,]+\.\d+)/i;
const reNav = new RegExp(`NAV on ${DATE}\\s*:?\\s*(?:INR\\s*)?([\\d,]+\\.\\d+)`, 'i');
const reMkt = /Market Value on[^:]*:\s*(?:INR\s*)?([\d,]+\.\d+)/i;
const rePeriod = new RegExp(`${DATE}\\s*(?:To|-)\\s*${DATE}`, 'i');
const reOpen = /Opening Unit Balance\s*:?\s*([\d,]+\.\d+)/i;
const reFolio = /Folio\s*No\s*:?\s*([\w/ ]+?)(?:\s{2,}|\s+PAN|\s+KYC|$)/i;

function cleanName(s) {
  return s
    .replace(/^[A-Z0-9]{2,12}\s*-\s*/, '')          // AMC product code prefix like "B205RGG-"
    .replace(/\(\s*(?:Non-Demat|Demat)\s*\)/ig, '')
    .replace(/\(formerly[^)]*\)/ig, '')
    .replace(/\(Advisor[^)]*\)/ig, '')
    .replace(/Registrar\s*:.*$/i, '')
    .replace(/\s*-\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function kindOf(desc, units) {
  const d = desc.toLowerCase();
  if (/stamp duty/.test(d)) return 'stamp';
  if (/\bstt\b|securities transaction tax|\btds\b/.test(d)) return 'tax';
  if (/idcw paid|dividend paid|dividend payout|idcw payout/.test(d) && !units) return 'payout';
  if (units == null || units === 0) return 'info';
  return units > 0 ? 'buy' : 'sell';
}

function parseCAS(lines) {
  const out = { period: null, funds: [], warnings: [] };
  let folio = null, cur = null, prev = '';
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (!out.period) { const m = line.match(rePeriod); if (m) out.period = { from: toISO(m[1]), to: toISO(m[2]) }; }
    const f = line.match(reFolio);
    if (f) { folio = f[1].trim(); prev = line; continue; }

    const isin = line.match(reIsin);
    if (isin) {
      let name = line.slice(0, line.search(/[-(]?\s*ISIN\s*:/i));
      if (cleanName(name).length < 6 && prev && !reTxn.test(prev)) name = prev + ' ' + name;
      cur = { folio, isin: isin[1].toUpperCase(), name: cleanName(name), txns: [], openingUnits: 0, closingUnits: null, costValue: null, nav: null, navDate: null, marketValue: null };
      out.funds.push(cur);
      prev = line; continue;
    }
    if (!cur) { prev = line; continue; }

    const o = line.match(reOpen); if (o) { cur.openingUnits = num(o[1]) || 0; prev = line; continue; }
    const c = line.match(reClose); if (c) cur.closingUnits = num(c[1]);
    const cv = line.match(reCost); if (cv) cur.costValue = num(cv[1]);
    const nv = line.match(reNav); if (nv) { cur.navDate = toISO(nv[1]); cur.nav = num(nv[2]); }
    const mv = line.match(reMkt); if (mv) cur.marketValue = num(mv[1]);
    if (c || cv || nv || mv) { prev = line; continue; }

    const t = line.match(reTxn);
    if (t) {
      const nums = [t[3], t[4], t[5], t[6]].filter(Boolean).map(num);
      const desc = t[2].trim();
      // Columns are: Amount, Units, Price/NAV, Unit balance. Stamp duty / STT lines carry only an amount.
      let amount = null, units = null, price = null, balance = null;
      if (nums.length >= 4) [amount, units, price, balance] = nums;
      else if (nums.length === 3) [units, price, balance] = nums; // some RTA rows omit amount
      else if (nums.length === 1) amount = nums[0];
      else if (nums.length === 2) [amount, units] = nums;
      const kind = kindOf(desc, units);
      if (kind === 'stamp' || kind === 'tax') {
        // stamp duty is part of what the purchase cost you; fold it into the latest buy on the same day
        const last = [...cur.txns].reverse().find((x) => x.date === toISO(t[1]) && x.type === 'buy');
        if (last && kind === 'stamp') last.amount += Math.abs(amount || 0);
      } else if (kind === 'buy' || kind === 'sell') {
        if (amount == null && price) amount = Math.abs(units) * price;
        cur.txns.push({ date: toISO(t[1]), desc, type: kind, amount: Math.abs(amount || 0), units: Math.abs(units), nav: price, balance });
      }
    }
    prev = line;
  }

  for (const fd of out.funds) {
    const net = fd.openingUnits + fd.txns.reduce((s, x) => s + (x.type === 'sell' ? -x.units : x.units), 0);
    fd.parsedUnits = Math.round(net * 1000) / 1000;
    fd.unitsMatch = fd.closingUnits == null || Math.abs(net - fd.closingUnits) < 0.01;
    if (!fd.txns.length && fd.closingUnits > 0) fd.summaryOnly = true;
    else if (fd.openingUnits > 0.001) fd.partial = true; // statement starts after the first purchase
  }
  out.funds = out.funds.filter((fd) => fd.txns.length || fd.closingUnits > 0);
  if (!out.funds.length) out.warnings.push('No mutual fund holdings were found. Make sure this is a CAMS or KFintech Consolidated Account Statement (CAS).');
  return out;
}

module.exports = { pdfLines, parseCAS, toISO, num };
