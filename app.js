// Money Hub — renderer
/* global Core, Analyzer */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

let state = Core.emptyState();
let view = 'dashboard';
const hist = {};          // schemeCode -> [[date, nav]] (from disk cache / network)
let schemes = null;       // [[code, name]] full AMFI list for instant search
let bench = null;         // { code, name, hist }  Nifty 50 index fund
const benches = {};       // bucket -> { code, name, hist, label }  category index funds
const BENCH_RULES = {
  'Large cap': { label: 'Nifty 100', re: [/^(ICICI Prudential|UTI|Motilal Oswal|Navi) Nifty 100 Index Fund.*Direct.*Growth/i, /Nifty 100 Index Fund.*Direct.*Growth/i] },
  'Mid cap': { label: 'Nifty Midcap 150', re: [/^Motilal Oswal Nifty Midcap 150 Index Fund.*Direct.*Growth/i, /Nifty Midcap 150 Index Fund.*Direct.*Growth/i] },
  'Small cap': { label: 'Nifty Smallcap 250', re: [/^Nippon India Nifty Smallcap 250 Index Fund.*Direct.*Growth/i, /Nifty Smallcap 250 Index Fund.*Direct.*Growth/i] },
  'Flexi / multi cap': { label: 'Nifty 500', re: [/^Motilal Oswal Nifty 500 Index Fund.*Direct.*Growth/i, /Nifty 500 Index Fund.*Direct.*Growth/i] },
};
const ui = { range: '1Y', navRange: '1Y', month: null, calDays: 90, fy: null };
// Asset types for the net-worth view. method decides how the value is worked out (see core.assetValue).
const ASSET_TYPES = {
  'Fixed deposit': { group: 'Deposits & bonds', method: 'deposit', compounding: 4, rate: 7 },
  'Recurring deposit': { group: 'Deposits & bonds', method: 'recurring', compounding: 12, rate: 6.7 },
  'Post Office time deposit': { group: 'Small savings', method: 'deposit', compounding: 4, rate: 7.5 },
  'Post Office MIS': { group: 'Small savings', method: 'deposit', compounding: 12, rate: 7.4, payout: true },
  'RBI Floating Rate Bond': { group: 'Deposits & bonds', method: 'deposit', compounding: 2, rate: 8.05, payout: true },
  'Bond / NCD': { group: 'Deposits & bonds', method: 'deposit', compounding: 1, rate: 7.5, payout: true },
  'Government bond (RBI Retail Direct)': { group: 'Deposits & bonds', method: 'deposit', compounding: 2, rate: 7, payout: true },
  'NSC': { group: 'Small savings', method: 'deposit', compounding: 1, rate: 7.7 },
  'KVP': { group: 'Small savings', method: 'deposit', compounding: 1, rate: 7.5 },
  'SCSS': { group: 'Small savings', method: 'deposit', compounding: 4, rate: 8.2, payout: true },
  'PPF': { group: 'Retirement & small savings', method: 'recurring', compounding: 1, rate: 7.1 },
  'EPF': { group: 'Retirement & small savings', method: 'recurring', compounding: 1, rate: 8.25 },
  'Sukanya Samriddhi (SSY)': { group: 'Retirement & small savings', method: 'recurring', compounding: 1, rate: 8.2 },
  'NPS': { group: 'Retirement & small savings', method: 'manual' },
  'Sovereign Gold Bond': { group: 'Gold & silver', method: 'grams', metal: 'gold' },
  'Gold (coins, bars, jewellery)': { group: 'Gold & silver', method: 'grams', metal: 'gold' },
  'Silver': { group: 'Gold & silver', method: 'grams', metal: 'silver' },
  'House / flat': { group: 'Property', method: 'appreciate', rate: 5 },
  'Land / plot': { group: 'Property', method: 'appreciate', rate: 6 },
  'Car': { group: 'Vehicles & things', method: 'depreciate', rate: 15 },
  'Two-wheeler': { group: 'Vehicles & things', method: 'depreciate', rate: 15 },
  'Gadget / equipment': { group: 'Vehicles & things', method: 'depreciate', rate: 30 },
  'Bank account / cash': { group: 'Cash', method: 'manual' },
  'Insurance (surrender value)': { group: 'Other assets', method: 'manual' },
  'Crypto': { group: 'Other assets', method: 'manual' },
  'US / foreign stocks': { group: 'Other assets', method: 'manual' },
  'ESOP / unlisted shares': { group: 'Other assets', method: 'manual' },
  'Money lent to someone': { group: 'Other assets', method: 'manual' },
  'Other': { group: 'Other assets', method: 'manual' },
};
// Small-savings rates for Oct–Dec 2026 (Ministry of Finance, announced 30 Sep 2026); EPF 8.25% for FY 2025-26. Used only as defaults for new entries.
const RATES_AS_OF = 'Oct–Dec 2026';
const LOAN_TYPES = ['Education loan', 'Home loan', 'Car / bike loan', 'Personal loan', 'Credit card / BNPL', 'Borrowed from family', 'Other loan'];
const TIPS = [
  ['Why SIPs work in falls', 'A fixed amount buys more units when prices are low. Over years, that lowers your average cost: the main reason to keep SIPs running when markets drop.'],
  ['Direct vs Regular', 'The same fund comes in two plans. Direct skips the distributor commission, so it costs about 0.5–1.5% less a year. Over 20 years that can be 15–25% more money.'],
  ['What a bond actually is', 'A bond is a loan you give to a government or company. You get fixed interest (the coupon) and your money back at maturity. Prices move opposite to interest rates.'],
  ['Bonds: ways in for small amounts', 'RBI Retail Direct lets you buy government bonds from ₹10,000 with no fees. Debt mutual funds or a Gilt fund let you start smaller, with daily liquidity.'],
  ['Duration in one line', 'A bond fund with a duration of 5 years loses about 5% if interest rates rise by 1%, and gains about 5% if they fall by 1%. Short duration means less of this swing.'],
  ['XIRR vs absolute return', 'Absolute return ignores time. XIRR answers "what yearly rate would turn my exact deposits into today\'s value?", which is the fair way to judge SIPs.'],
  ['Tax-free gains each year', 'Up to ₹1.25 lakh of long-term equity gains a year are tax-free. Booking some each March and reinvesting resets your cost and saves tax later.'],
  ['Emergency fund first', 'Before chasing returns, keep 3–6 months of expenses somewhere safe. It means a surprise never forces you to sell funds at a bad time.'],
  ['Step up your SIP', 'Raising your SIP by 10% each year (as income grows) often matters more than finding the "best" fund.'],
  ['Small caps and patience', 'Small-cap funds can fall 40–60% in bad years and take years to recover. Money you need within 5–7 years is better elsewhere.'],
  ['Index funds', 'An index fund simply copies an index like the Nifty 50, at a very low cost. Many active funds fail to beat their index over 10 years.'],
  ['Check, don\'t watch', 'Looking at your portfolio daily makes falls feel bigger and nudges bad decisions. Once a month, like this review, is enough.'],
];

// ---------- icons ----------
const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="9"/><rect x="14" y="3" width="7" height="5"/><rect x="14" y="12" width="7" height="9"/><rect x="3" y="16" width="7" height="5"/>',
  funds: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  sips: '<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
  stocks: '<polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/>',
  networth: '<path d="M3 21h18"/><path d="M5 21V9l7-5 7 5v12"/><path d="M9 21v-6h6v6"/>',
  others: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M20 12c0 1.66-3.58 3-8 3s-8-1.34-8-3"/><path d="M4 5v14c0 1.66 3.58 3 8 3s8-1.34 8-3V5"/>',
  analyzer: '<path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>',
  settings: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
  refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
  edit: '<path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/>',
  pause: '<line x1="9" y1="5" x2="9" y2="19"/><line x1="15" y1="5" x2="15" y2="19"/>',
  play: '<polygon points="6 4 20 12 6 20 6 4"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  chev: '<polyline points="9 18 15 12 9 6"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>',
  review: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  plan: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
  tax: '<path d="M4 2h16v20l-3-2-3 2-2-2-2 2-3-2-3 2V2z"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/>',
  calendar: '<rect x="3" y="4" width="18" height="17" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><circle cx="8" cy="14" r="1"/><circle cx="12" cy="14" r="1"/><circle cx="16" cy="14" r="1"/>',
  insurance: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  goals: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
};
const icon = (n) => `<svg class="i" viewBox="0 0 24 24">${ICONS[n]}</svg>`;

const NAV = [
  ['dashboard', 'Portfolio'], ['networth', 'Net worth'], ['goals', 'Goals'], ['review', 'Monthly review'], ['plan', 'Plan & journal'], ['tax', 'Tax'], ['calendar', 'Calendar'], ['insurance', 'Insurance'], ['funds', 'Mutual funds'], ['sips', 'SIPs'], ['stocks', 'Stocks'],
  ['others', 'Gold & other'], ['analyzer', 'Analyzer'], ['settings', 'Settings'],
];

// ---------- formatting ----------
const inrF = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const HIDE = '₹ ••••';
const priv = () => !!state.settings.privacy;
const inr = (n) => (n == null || isNaN(n) ? '—' : priv() ? HIDE : (n < 0 ? '−₹' : '₹') + inrF.format(Math.abs(Math.round(n))));
const nav4 = (n) => (n == null ? '—' : '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 }));
const units3 = (n) => (priv() ? '••••' : Number(n).toFixed(3));
const pct = (n, dp = 2) => (n == null || isNaN(n) ? '—' : (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n * 100).toFixed(dp) + '%');
const signed = (n) => (n == null ? '—' : (n > 0 ? '+' : n < 0 ? '−' : '') + (priv() ? '₹ ••••' : '₹' + inrF.format(Math.abs(Math.round(n)))));
const cls = (n) => (n > 0.004 ? 'pos' : n < -0.004 ? 'neg' : '');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (iso, y = true) => (iso ? Core.parseISO(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(y ? { year: 'numeric' } : {}) }) : '—');
const short = (n) => String(n || '').replace(/\s*-\s*(Direct|Regular) Plan.*$/i, '').replace(/\s+Fund$/i, '');
const planOf = (n) => [/direct/i.test(n) ? 'Direct' : /regular/i.test(n) ? 'Regular' : '', /idcw|dividend/i.test(n) ? 'IDCW' : /growth/i.test(n) ? 'Growth' : ''].filter(Boolean).join(' · ');
function compact(n) {
  if (priv()) return '₹ ••';
  const a = Math.abs(n), s = n < 0 ? '−' : '';
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(a >= 1e8 ? 0 : 2)}Cr`;
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(a >= 1e6 ? 1 : 2)}L`;
  if (a >= 1e3) return `${s}₹${(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k`;
  return `${s}₹${Math.round(a)}`;
}
const assumedOf = (sipId) => state.mfTx.filter((t) => t.sipId === sipId && t.source === 'sip' && !t.confirmed);
const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][((n % 100) - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');

// ---------- storage & ui helpers ----------
let saveTimer;
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(() => window.api.save(state), 150); }
function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : '');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), err ? 5000 : 2800);
}
function confirmBox(text, ok = 'OK', danger = false) {
  return new Promise((res) => {
    $('#confirmText').textContent = text;
    const yes = $('#confirmYes'), no = $('#confirmNo');
    yes.textContent = ok; yes.className = 'btn ' + (danger ? 'danger' : 'primary');
    $('#confirm').classList.remove('hidden');
    const done = (v) => { $('#confirm').classList.add('hidden'); yes.onclick = no.onclick = null; res(v); };
    yes.onclick = () => done(true); no.onclick = () => done(false);
    yes.focus();
  });
}
function progress(frac) {
  const p = $('#progress');
  if (frac == null) { $('i', p).style.width = '100%'; setTimeout(() => { p.classList.remove('on'); $('i', p).style.width = '0'; }, 350); return; }
  p.classList.add('on'); $('i', p).style.width = Math.max(4, frac * 100) + '%';
}

// ---------- theme ----------
async function applyTheme(t) {
  state.settings.theme = t;
  const dark = await window.api.setTheme(t);
  document.documentElement.dataset.theme = t === 'system' ? (dark ? 'dark' : 'light') : t;
  $$('#themeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.theme === t));
}
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => state.settings.theme === 'system' && applyTheme('system'));

// ---------- data ----------
function setNavInfo(code, data) {
  if (!data || !data.hist?.length) return;
  hist[code] = data.hist;
  const h = data.hist, last = h[h.length - 1], prev = h[h.length - 2];
  state.cache.nav[code] = { nav: last[1], date: last[0], prevNav: prev ? prev[1] : null, name: data.meta?.name, category: data.meta?.category || '', house: data.meta?.house || '', fetchedAt: data.fetchedAt };
}
const allCodes = () => [...new Set([...state.mfTx.map((t) => t.schemeCode), ...state.sips.map((s) => s.schemeCode)])];

async function loadCachedHistories() {
  const codes = allCodes();
  if (state.settings.benchCode) codes.push(state.settings.benchCode);
  const bc = Object.entries(state.settings.benchCodes || {});
  bc.forEach(([, c]) => codes.push(c));
  const res = await Promise.all(codes.map((c) => window.api.navHistory(c, { cacheOnly: true }).catch(() => null)));
  res.forEach((d, i) => {
    if (!d) return;
    const cat = bc.find(([, c]) => c === codes[i]);
    if (codes[i] === state.settings.benchCode) bench = { code: d.code, name: d.meta?.name, hist: d.hist, label: 'Nifty 50' };
    if (cat) benches[cat[0]] = { code: d.code, name: d.meta?.name, hist: d.hist, label: BENCH_RULES[cat[0]]?.label || cat[0] };
    if (allCodes().includes(codes[i])) setNavInfo(codes[i], d);
  });
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}

let refreshing = false;
async function refreshAll({ quiet = false, force = false } = {}) {
  if (refreshing) return;
  refreshing = true;
  try {
  const btn = $('#refreshBtn'); btn.classList.add('spin');
  const codes = allCodes(), syms = [...new Set(state.stocks.map((s) => s.symbol))];
  const total = codes.length + syms.length + 1;
  let done = 0, errors = [];
  const tick = () => progress(++done / total);
  progress(0.02);
  await pool(codes, 5, async (c) => {
    try { setNavInfo(c, await window.api.navHistory(c, { force })); } catch (e) { errors.push(e.message); }
    tick();
  });
  const added = Core.pendingSipTransactions(state, hist);
  if (added.length) state.mfTx.push(...added);
  await pool(syms, 5, async (s) => { try { await fetchStock(s); } catch (e) { errors.push(s + ': ' + e.message); } tick(); });
  await loadBenchmark().catch(() => {}); tick();
  if ((state.assets || []).some((a) => a.method === 'grams')) await fetchMetals().catch(() => {});
  state.settings.lastRefresh = Date.now();
  try { runRules(); } catch { /* needs data */ }
  save(); progress(null);
  refreshing = false; btn.classList.remove('spin');
  render();
  if (errors.length) toast(`Couldn't update ${errors.length} item${errors.length > 1 ? 's' : ''}. Showing saved prices. Check your internet.`, true);
  else if (added.length) toast(`Added ${added.length} SIP instalment${added.length > 1 ? 's' : ''}`);
  else if (!quiet) toast('Prices are up to date');
  } finally { refreshing = false; $('#refreshBtn').classList.remove('spin'); progress(null); }
}

async function fetchStock(symbol) {
  const res = await window.api.getJSON(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`);
  const meta = res?.chart?.result?.[0]?.meta;
  if (!meta || meta.regularMarketPrice == null) throw new Error('not found');
  let fx = 1;
  if (meta.currency && meta.currency !== 'INR') {
    // foreign listing: convert to rupees at today's rate
    const f = await window.api.getJSON(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(meta.currency + 'INR=X')}?range=1d&interval=1d`);
    fx = f?.chart?.result?.[0]?.meta?.regularMarketPrice;
    if (!fx) throw new Error('no exchange rate');
    state.cache.fx ||= {}; state.cache.fx[meta.currency] = fx;
  }
  const prev = meta.previousClose ?? meta.chartPreviousClose ?? null;
  state.cache.prices[symbol] = { price: meta.regularMarketPrice * fx, prevClose: prev != null ? prev * fx : null, local: meta.regularMarketPrice, currency: meta.currency || 'INR', fx, name: meta.longName || meta.shortName || symbol, fetchedAt: Date.now() };
}

// Gold/silver in INR per gram: international futures price × USD/INR ÷ 31.1035 g per troy ounce, plus India's import duty.
async function fetchMetals() {
  const px = async (sym) => (await window.api.getJSON(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1d&interval=1d`))?.chart?.result?.[0]?.meta?.regularMarketPrice;
  const [g, sv, fx] = await Promise.all([px('GC=F'), px('SI=F'), px('USDINR=X')]);
  if (!fx) throw new Error('no fx');
  const duty = 1 + (state.settings.metalDuty ?? 15) / 100;
  state.cache.metal = { gold: g ? (g * fx / 31.1035) * duty : state.cache.metal?.gold, silver: sv ? (sv * fx / 31.1035) * duty : state.cache.metal?.silver, at: Date.now() };
}

async function loadSchemes() {
  if (schemes) return schemes;
  schemes = await window.api.schemes();
  return schemes;
}
async function loadBenchmark() {
  if (!state.settings.benchCode) {
    const list = await loadSchemes();
    const m = list.find(([, n]) => /^UTI Nifty 50 Index Fund.*Direct.*Growth/i.test(n)) || list.find(([, n]) => /Nifty 50 Index Fund.*Direct.*Growth/i.test(n));
    if (!m) return;
    state.settings.benchCode = m[0];
  }
  const d = await window.api.navHistory(state.settings.benchCode);
  bench = { code: d.code, name: d.meta?.name, hist: d.hist, label: 'Nifty 50' };
  // category indexes, only for categories you actually hold
  const need = [...new Set(Core.mfHoldings(state, hist).map((h) => h.bucket))].filter((b) => BENCH_RULES[b]);
  state.settings.benchCodes ||= {};
  let list = null;
  for (const b of need) {
    if (!state.settings.benchCodes[b]) {
      list ||= await loadSchemes();
      let m = null;
      for (const re of BENCH_RULES[b].re) { m = list.find(([, n]) => re.test(n) && !/regular|idcw/i.test(n)); if (m) break; }
      if (!m) continue;
      state.settings.benchCodes[b] = m[0];
    }
    try {
      const x = await window.api.navHistory(state.settings.benchCodes[b]);
      benches[b] = { code: x.code, name: x.meta?.name, hist: x.hist, label: BENCH_RULES[b].label };
    } catch { /* keep Nifty 50 fallback */ }
  }
}
async function ensureHist(code) {
  if (hist[code]) return hist[code];
  setNavInfo(code, await window.api.navHistory(code));
  return hist[code];
}

// ---------- charts ----------
function niceTicks(min, max, count = 4) {
  if (max === min) { max = min + 1; }
  const raw = (max - min) / count, mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const out = []; for (let v = lo; v <= hi + step / 2; v += step) out.push(v);
  return out;
}
// series: [{key,label,color,dash,fill}], rows: [{date, [key]: number}]
function lineChart(el, rows, series, { height = 260, fmt = compact, tipFmt = inr } = {}) {
  if (!rows.length) { el.innerHTML = '<div class="empty">No data yet</div>'; return; }
  const W = Math.max(320, el.clientWidth), H = height, L = 58, R = 8, T = 10, B = 26;
  const vals = rows.flatMap((r) => series.map((s) => r[s.key]).filter((v) => v != null));
  let min = Math.min(...vals), max = Math.max(...vals);
  const pad = (max - min) * 0.08 || max * 0.05 || 1; min -= pad; max += pad;
  if (min < 0 && Math.min(...vals) >= 0) min = 0;
  const ticks = niceTicks(min, max); min = ticks[0]; max = ticks[ticks.length - 1];
  const t0 = Core.parseISO(rows[0].date).getTime(), t1 = Core.parseISO(rows[rows.length - 1].date).getTime() || t0 + 1;
  const x = (d) => L + ((Core.parseISO(d).getTime() - t0) / Math.max(1, t1 - t0)) * (W - L - R);
  const y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  let svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`;
  ticks.forEach((v) => { svg += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 10}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`; });
  const spanDays = (t1 - t0) / 864e5, nx = Math.min(6, rows.length);
  for (let i = 0; i < nx; i++) {
    const r = rows[Math.round((i / Math.max(1, nx - 1)) * (rows.length - 1))];
    const d = Core.parseISO(r.date);
    const lab = spanDays > 400 ? d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }) : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    svg += `<text x="${x(r.date)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === nx - 1 ? 'end' : 'middle'}">${lab}</text>`;
  }
  for (const s of series) {
    const pts = rows.filter((r) => r[s.key] != null).map((r) => `${x(r.date).toFixed(1)},${y(r[s.key]).toFixed(1)}`);
    if (!pts.length) continue;
    if (s.fill) svg += `<path d="M${pts[0].split(',')[0]},${y(min)} L${pts.join(' L')} L${pts[pts.length - 1].split(',')[0]},${y(min)} Z" fill="var(--chart-fill)"/>`;
    svg += `<path d="M${pts.join(' L')}" fill="none" stroke="${s.color}" stroke-width="${s.dash ? 1.4 : 1.8}" ${s.dash ? 'stroke-dasharray="4 4"' : ''} stroke-linejoin="round"/>`;
  }
  svg += `<line id="hx" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="var(--line-strong)" visibility="hidden"/>`;
  series.forEach((s, i) => { svg += `<circle id="hd${i}" r="3.5" fill="var(--surface)" stroke="${s.color}" stroke-width="1.8" visibility="hidden"/>`; });
  svg += `<rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" id="hov"/></svg><div class="tip"></div>`;
  el.innerHTML = svg;
  const tip = $('.tip', el), hx = $('#hx', el), dots = series.map((_, i) => $('#hd' + i, el));
  const xs = rows.map((r) => x(r.date));
  $('#hov', el).addEventListener('mousemove', (e) => {
    const bx = e.offsetX;
    let lo = 0, hi = xs.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] < bx) lo = m; else hi = m; }
    const i = Math.abs(xs[lo] - bx) < Math.abs(xs[hi] - bx) ? lo : hi, r = rows[i];
    hx.setAttribute('x1', xs[i]); hx.setAttribute('x2', xs[i]); hx.setAttribute('visibility', 'visible');
    let topY = H;
    series.forEach((s, k) => {
      if (r[s.key] == null) return dots[k].setAttribute('visibility', 'hidden');
      dots[k].setAttribute('cx', xs[i]); dots[k].setAttribute('cy', y(r[s.key])); dots[k].setAttribute('visibility', 'visible');
      topY = Math.min(topY, y(r[s.key]));
    });
    tip.innerHTML = `<div class="d">${fmtDate(r.date)}</div>` + series.filter((s) => r[s.key] != null).map((s) => `<div><span class="sw" style="background:${s.color}"></span>${s.label} <b>${tipFmt(r[s.key])}</b></div>`).join('');
    tip.style.left = Math.min(Math.max(xs[i], 90), W - 90) + 'px'; tip.style.top = Math.max(topY - 10, 46) + 'px'; tip.classList.add('on');
  });
  $('#hov', el).addEventListener('mouseleave', () => { tip.classList.remove('on'); hx.setAttribute('visibility', 'hidden'); dots.forEach((d) => d.setAttribute('visibility', 'hidden')); });
}
function donut(items) {
  const total = items.reduce((a, x) => a + x.value, 0);
  if (!total) return '<div class="muted small">Nothing yet</div>';
  const r = 52, C = 2 * Math.PI * r, gap = items.length > 1 ? 2 : 0;
  let off = 0;
  const arcs = items.map((it, i) => {
    const len = (it.value / total) * C, seg = Math.max(len - gap, 0.5);
    const el = `<circle r="${r}" cx="70" cy="70" fill="none" stroke="${SEG[i % SEG.length]}" stroke-width="20" stroke-dasharray="${seg} ${C - seg}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"><title>${esc(it.name)}: ${((it.value / total) * 100).toFixed(1)}%</title></circle>`;
    off += len; return el;
  }).join('');
  return `<div class="donut-wrap"><svg width="140" height="140" viewBox="0 0 140 140">${arcs}
    <text x="70" y="66" text-anchor="middle" font-size="10.5" fill="var(--muted)" letter-spacing=".06em">TOTAL</text>
    <text x="70" y="84" text-anchor="middle" font-size="15" font-weight="500" fill="var(--ink)">${compact(total)}</text></svg>
    <div class="dlegend">${items.map((it, i) => `<div class="r"><i style="background:${SEG[i % SEG.length]}"></i><span>${esc(it.name)}</span><span class="p">${Math.round((it.value / total) * 100)}%</span></div>`).join('')}</div></div>`;
}
const SEG = ['var(--seg-1)', 'var(--seg-2)', 'var(--seg-3)', 'var(--seg-4)', 'var(--seg-5)', 'var(--seg-6)', 'var(--seg-7)'];
function allocation(items) {
  const total = items.reduce((s, x) => s + x.value, 0);
  if (!total) return '<div class="empty">Your mix shows up here once you add investments.</div>';
  return `<div class="stack">${items.map((it, i) => `<i style="width:${(it.value / total) * 100}%;background:${SEG[i % SEG.length]}" title="${esc(it.name)}"></i>`).join('')}</div>
    <div class="alloc-list">${items.map((it, i) => `<div class="r"><span class="sw" style="background:${SEG[i % SEG.length]}"></span>${esc(it.name)}<span class="p">${((it.value / total) * 100).toFixed(1)}%</span><span class="val">${inr(it.value)}</span></div>`).join('')}</div>`;
}
const rangeFrom = (r) => ({ '3M': Core.addDays(Core.todayISO(), -91), '6M': Core.addDays(Core.todayISO(), -182), '1Y': Core.addYears(Core.todayISO(), -1), '3Y': Core.addYears(Core.todayISO(), -3), '5Y': Core.addYears(Core.todayISO(), -5), All: '0000' }[r]);
const segHTML = (opts, cur, attr) => `<div class="seg">${opts.map((o) => `<button class="${o === cur ? 'on' : ''}" ${attr}="${o}">${o}</button>`).join('')}</div>`;

// ---------- render ----------
let lastSum = null;
function render() {
  const counts = { insurance: (state.policies || []).length, networth: (state.assets || []).length + (state.loans || []).length, goals: (state.goals || []).length, funds: Core.mfHoldings(state, hist).length, sips: state.sips.filter((s) => !s.endDate).length, stocks: state.stocks.length, others: state.others.length };
  $('#nav').innerHTML = `<button class="qs-btn" id="qsBtn"><span>Search</span><span class="kbd">Ctrl K</span></button>` + NAV.map(([k, label]) => `<button data-view="${k}" class="${k === view ? 'active' : ''}">${icon(k)}${label}${counts[k] ? `<span class="count">${counts[k]}</span>` : ''}</button>`).join('');
  $$('#nav button[data-view]').forEach((b) => (b.onclick = () => { view = b.dataset.view; render(); $('#main').scrollTop = 0; }));
  $('#qsBtn').onclick = quickSearch;
  const hcs = Core.dataHealth(state).filter((x) => x.level === 'warn').length;
  const hs = document.getElementById('healthLine');
  if (hs) { hs.className = 'side-btn health-line ' + (hcs ? 'warn' : 'ok'); hs.innerHTML = `<span class="dot"></span>${hcs ? hcs + ' data check' + (hcs > 1 ? 's' : '') + ' to review' : 'Data checks pass'}`; hs.onclick = () => { view = 'review'; render(); }; }
  const lr = state.settings.lastRefresh;
  $('#lastRefresh').textContent = lr ? 'Updated ' + new Date(lr).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'Not updated yet';
  lastSum = Core.summary(state, hist);
  const main = $('#main');
  main.innerHTML = `<div class="wrap">${VIEWS[view]()}</div>`;
  bind(main);
  AFTER[view]?.(main);
}

const VIEWS = {
  dashboard() {
    const s = lastSum;
    const holdings = [
      ...s.mf.map((h) => ({ id: h.schemeCode, kind: 'mf', name: short(h.schemeName), type: h.bucket, val: h.value, gp: h.gainPct })),
      ...s.st.map((h) => ({ name: h.name || h.symbol, type: 'Stock', val: h.value, gp: h.gainPct })),
      ...s.ot.map((h) => ({ name: h.name, type: h.category, val: h.value, gp: h.gainPct })),
    ].sort((a, b) => b.val - a.val);
    if (!holdings.length) return `
      <div class="head"><div><h1>Portfolio</h1><div class="sub">${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</div></div></div>
      <div class="panel"><div class="empty" style="padding:48px 0">
        <div style="font-size:16px;color:var(--ink);font-weight:500">Start with your SIPs</div>
        <div style="margin-top:6px">Add each SIP with the date of its first instalment. Every past month is filled in for you.</div>
        <div class="actions" style="justify-content:center;margin-top:14px"><button class="btn" data-act="import-cas">${icon('upload')}Import CAS statement</button><button class="btn primary" data-act="add-sip">${icon('plus')}Add a SIP</button></div></div></div>`;
    const an = Analyzer.analyze({ state, sum: s, histories: hist, bench, benches, privacy: priv() });
    // allocation by category across everything
    const cat = {};
    s.mf.forEach((h) => { cat[h.bucket] = (cat[h.bucket] || 0) + h.value; });
    s.st.forEach((h) => { cat.Stocks = (cat.Stocks || 0) + h.value; });
    s.ot.forEach((h) => { const k = h.category || 'Other'; cat[k] = (cat[k] || 0) + h.value; });
    const cats = Object.entries(cat).map(([name, value]) => ({ name, value })).filter((c) => c.value > 0).sort((a, b) => b.value - a.value);
    const midSmall = ((cat['Mid cap'] || 0) + (cat['Small cap'] || 0)) / (s.value || 1);
    const lc = state.settings.lastCas;
    const ranked = an.ranked;
    const perfRow = (r) => `<div class="perf" data-fund="${r.schemeCode}"><span>${esc(r.name)}</span><span class="${cls(r.gainPct)}">${pct(r.gainPct, 1)}</span></div>`;
    const lanes = [['keep', 'KEEP'], ['review', 'REVIEW'], ['exit', 'EXIT?']];
    const activeRules = (state.rules || []).filter((r) => !r.paused && (r.active || r.trigger?.type === 'none'));
    const steps = [
      ['Import your CAS so every number matches your statement', !!state.settings.lastCas, 'import-cas', null],
      ['Set up an emergency fund goal', (state.goals || []).some((g) => g.kind === 'emergency'), 'add-emergency', null],
      ['Add your bank balance, FDs, PPF/EPF or gold on Net worth', (state.assets || []).length > 0, null, 'networth'],
      ['Turn on backups to a OneDrive or Google Drive folder', !!state.settings.backupDir, null, 'settings'],
      ['Write one rule for when markets fall', (state.rules || []).length > 0, 'add-rule', null],
    ];
    const left = steps.filter((x) => !x[1]).length;
    const checklist = !state.settings.hideChecklist && left ? `<div class="setup"><div class="setup-head"><b>Getting started</b><span class="small muted">${steps.length - left} of ${steps.length} done</span><button class="link small" data-act="hide-checklist">Hide</button></div>
      <div class="setup-steps">${steps.map(([t, done, act, go]) => `<button class="step ${done ? 'done' : ''}" ${done ? 'disabled' : act ? `data-act="${act}"` : `data-go="${go}"`}><span class="tick">${done ? '✓' : ''}</span>${esc(t)}</button>`).join('')}</div></div>` : '';
    return `
    ${checklist}
    ${activeRules.map((r) => `<div class="rule-banner"><div><div class="small">Your rule, written ${fmtDate(r.created, false)}${r.status?.now ? ' · ' + esc(r.status.now) : ''}</div><div class="rb-text">"${esc(r.text)}"</div></div><button class="btn" data-go="plan">Open</button></div>`).join('')}
    <div class="dash">
      <div class="dash-head">
        <div><h1>Portfolio</h1>
          <div class="sub"><span class="badge">Live NAVs</span>&nbsp;&nbsp;·&nbsp;&nbsp;${lc ? `CAS imported ${fmtDate(lc.at, false)}` : 'No CAS imported yet'}&nbsp;&nbsp;·&nbsp;&nbsp;Saved on this laptop only</div></div>
        <div class="actions">
          <button class="pill ${priv() ? 'on' : ''}" data-act="privacy">Privacy mode <b>${priv() ? 'ON' : 'OFF'}</b><span class="sw"></span></button>
          <button class="btn" data-act="import-cas">${icon('upload')}Import CAS</button>
          <button class="btn primary" data-act="add-sip">${icon('plus')}New SIP</button></div>
      </div>
      <div class="stats5">
        <div class="tile stat"><div class="k">Market value</div><div class="v">${inr(s.value)}</div><div class="s ${cls(s.dayChange)}">${s.dayChange ? signed(s.dayChange) + ' today' : '<span class="muted">No change today</span>'}</div></div>
        <div class="tile stat"><div class="k">Absolute gain</div><div class="v ${cls(s.gain)}">${signed(s.gain)}</div><div class="s ${cls(s.gain)}">${pct(s.gainPct)} on ${inr(s.invested)}</div></div>
        <div class="tile stat"><div class="k">XIRR</div><div class="v ${cls(s.xirr)}">${s.xirr == null ? '—' : pct(s.xirr, 1)}</div><div class="s muted">${an.benchCompare?.xirr != null ? `Nifty 50, same dates: ${pct(an.benchCompare.xirr, 1)}` : 'Yearly return on all money'}</div></div>
        <div class="tile stat"><div class="k">Schemes / AMCs</div><div class="v">${s.mf.length} / ${an.amc.length}</div><div class="s muted">${[s.st.length && s.st.length + ' stock' + (s.st.length > 1 ? 's' : ''), s.ot.length && s.ot.length + ' other'].filter(Boolean).join(' · ') || 'Mutual funds only'}</div></div>
        <div class="tile stat"><div class="k">Mid + small cap</div><div class="v">${Math.round(midSmall * 100)}%</div><div class="s muted">of everything you hold</div></div>
      </div>
      <div class="row3">
        <div class="tile"><h2>Allocation by category</h2>${donut(cats)}</div>
        <div class="tile"><h2>Fund house concentration <span class="note">${an.amc.length} AMC${an.amc.length === 1 ? '' : 's'}</span></h2>
          <div class="scroll">${an.amc.map((x, i) => `<div class="hb"><span>${esc(x.name)}</span><div class="t"><i style="width:${(x.share / (an.amc[0]?.share || 1)) * 100}%;background:${SEG[i % SEG.length]}"></i></div><span class="p">${Math.round(x.share * 100)}%</span></div>`).join('') || '<div class="muted small">No funds yet</div>'}</div></div>
        <div class="tile"><h2>Best &amp; worst <span class="note">return on your money</span></h2>
          <div class="scroll">${ranked.length > 6 ? ranked.slice(0, 3).map(perfRow).join('') + '<div class="perf sep"></div>' + ranked.slice(-3).map(perfRow).join('') : ranked.map(perfRow).join('') || '<div class="muted small">No funds yet</div>'}</div></div>
      </div>
      <div class="row3b">
        <div class="tile"><h2>Holdings <span class="note">${holdings.length}</span></h2>
          <div class="scroll"><table class="mini"><thead><tr><th>Fund</th><th>Category</th><th>Value</th><th>Return</th></tr></thead><tbody>
          ${holdings.map((r) => `<tr class="${r.kind ? 'click' : ''}" ${r.kind ? `data-fund="${r.id}"` : ''}><td title="${esc(r.name)}">${esc(r.name)}</td><td class="muted">${esc(r.type)}</td><td>${inr(r.val)}</td><td class="${cls(r.gp)}">${pct(r.gp, 1)}</td></tr>`).join('')}
          </tbody></table></div></div>
        <div class="tile"><h2>Action plan <button class="link small" data-go="analyzer" style="font-family:Plex,sans-serif">Why?</button></h2>
          <div class="plan">${lanes.map(([k, label]) => { const items = an.actions.filter((x) => x.level === k); return `<div class="col"><b>${label}</b>${items.map((x) => `<button class="chip ${k}" data-fund="${x.schemeCode}" title="${esc(x.reasons.join(' '))}">${esc(x.name)}</button>`).join('') || '<div class="none">—</div>'}</div>`; }).join('')}</div></div>
        <div class="tile"><h2>Portfolio history ${segHTML(['6M', '1Y', '3Y', 'All'], ui.range === '3M' ? '6M' : ui.range, 'data-range')}</h2><div class="chart" id="growthChart"></div></div>
      </div>
    </div>`;
  },

  networth() {
    const s = lastSum, nw = Core.netWorth(state, s), today = Core.todayISO();
    const snaps = Object.entries(state.snapshots || {}).filter(([, v]) => v.net != null).sort(([a], [b]) => (a < b ? -1 : 1));
    const prev = snaps.filter(([m]) => m < today.slice(0, 7)).at(-1);
    const groups = {};
    nw.items.forEach((it) => { const g = ASSET_TYPES[it.a.type]?.group || 'Other assets'; (groups[g] ||= []).push(it); });
    const parts = [{ name: 'Market investments', value: nw.investments }, ...Object.entries(groups).map(([g, l]) => ({ name: g, value: l.reduce((a, i) => a + i.value, 0) }))].filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
    const how = (it) => {
      const a = it.a;
      switch (a.method) {
        case 'deposit': return `${a.rate}% · ${a.payout ? 'interest paid out' : 'compounding'}${a.maturity ? ` · matures ${fmtDate(a.maturity)}` : ''}${it.matured ? ' · <span class="neg">matured</span>' : ''}`;
        case 'recurring': return `${a.rate}% a year${a.plan?.amount ? ` · ${inr(a.plan.amount)} a ${a.plan.every === 'year' ? 'year' : 'month'}` : ''}`;
        case 'appreciate': return `${(a.revals || []).length ? 'Valued ' + fmtDate(a.revals.at(-1).date, false) + ', then ' : 'Estimated at '}${a.rate}% a year`;
        case 'depreciate': return `Loses ${a.rate ?? 15}% a year (estimate)`;
        case 'grams': return `${priv() ? '••' : a.grams} g ${a.metal || 'gold'}${it.perGram ? ` · ${inr(it.perGram)}/g` : ' · price not loaded'}`;
        default: return (a.revals || []).length ? `Updated ${fmtDate(a.revals.at(-1).date, false)}` : 'Value you enter';
      }
    };
    const ORDER = ['Cash', 'Deposits & bonds', 'Small savings', 'Retirement & small savings', 'Gold & silver', 'Property', 'Vehicles & things', 'Other assets'];
    const maturing = nw.items.filter((i) => i.a.maturity && i.a.maturity >= today && Core.daysBetween(today, i.a.maturity) <= 365).sort((x, y) => (x.a.maturity < y.a.maturity ? -1 : 1));
    return `
    <div class="head"><div><h1>Net worth</h1><div class="sub">Everything you own, minus everything you owe</div></div>
      <div class="actions"><button class="btn" data-act="family-sheet">For my family (PDF)</button><button class="btn" data-act="add-loan">${icon('plus')}Loan</button><button class="btn primary" data-act="add-asset">${icon('plus')}Asset</button></div></div>
    <div class="stats5" style="grid-template-columns:1.4fr 1fr 1fr 1fr">
      <div class="tile stat"><div class="k">Net worth</div><div class="v" style="font-size:32px">${inr(nw.net)}</div><div class="s ${prev ? cls(nw.net - prev[1].net) : 'muted'}">${prev ? `${signed(nw.net - prev[1].net)} since ${new Date(+prev[0].slice(0, 4), +prev[0].slice(5) - 1, 1).toLocaleDateString('en-IN', { month: 'short' })}` : 'History builds month by month'}</div></div>
      <div class="tile stat"><div class="k">Market investments</div><div class="v">${inr(nw.investments)}</div><div class="s muted">funds, stocks, gold & other</div></div>
      <div class="tile stat"><div class="k">Other assets</div><div class="v">${inr(nw.physical)}</div><div class="s muted">${nw.items.length} item${nw.items.length === 1 ? '' : 's'}</div></div>
      <div class="tile stat"><div class="k">You owe</div><div class="v ${nw.debt ? 'neg' : ''}">${inr(nw.debt)}</div><div class="s muted">${nw.loans.length ? nw.loans.length + ' loan' + (nw.loans.length > 1 ? 's' : '') + ' · ' + inr(nw.loans.reduce((a, l) => a + (l.done ? 0 : l.emi), 0)) + '/month' : 'No loans'}</div></div>
    </div>
    <div class="row two" style="margin-top:16px">
      <div class="panel"><div class="panel-head"><h2>What it's made of</h2></div>${allocation(parts)}</div>
      <div class="panel"><div class="panel-head"><h2>Net worth by month</h2><span class="note">saved each month you open the app</span></div>
        ${snaps.length > 1 ? `<div class="chart" id="nwChart"></div>` : '<div class="muted">The chart starts after your second month. Open the app at least once a month and it fills in by itself.</div>'}
        ${maturing.length ? `<div class="panel-head" style="margin-top:16px"><h2>Maturing in the next 12 months</h2></div>${maturing.map((i) => `<div class="hbar" style="grid-template-columns:1fr auto auto"><span>${esc(i.a.name)}</span><span class="small muted">${fmtDate(i.a.maturity)}</span><span>${inr(i.atMaturity)}</span></div>`).join('')}` : ''}</div>
    </div>
    ${(() => { const wm = Core.wealthMix(state, s).filter((x) => x.value > 0); if (!wm.length) return ''; return `<div class="panel" style="margin-top:16px"><div class="panel-head"><h2>Across everything you own</h2><span class="note">by asset class; vehicles, gadgets, insurance and money lent left out</span></div>${allocation(wm)}</div>`; })()}
    ${(() => { const lq = Core.liquidity(state, s); const tot = lq.reduce((a, x) => a + x.value, 0); if (!tot) return ''; const exp = state.settings.monthlyExpense; const quick = lq[0].value + lq[1].value;
      return `<div class="panel" style="margin-top:16px"><div class="panel-head"><h2>How quickly could you get to it?</h2>${exp && !priv() ? `<span class="note">Within a week: about ${(quick / exp).toFixed(1)} months of expenses</span>` : ''}</div>
      ${lq.map((x, i) => `<div class="hbar"><span>${x.name}</span><div class="track"><i style="width:${(x.value / tot) * 100}%;background:${SEG[i]}"></i></div><span class="p">${inr(x.value)}</span></div>`).join('')}
      <p class="small muted" style="margin:10px 0 0">Equity funds and stocks can be sold within a few days but may be down when you need them; that's why the emergency fund belongs in the first row.</p></div>`; })()}
    ${ORDER.filter((g) => groups[g]).map((g) => `<div class="panel" style="margin-top:16px"><div class="panel-head"><h2>${esc(g)}</h2><span class="note">${inr(groups[g].reduce((a, i) => a + i.value, 0))}</span></div>
      <table><thead><tr><th>Name</th><th>How it's valued</th><th>Put in</th><th>Value now</th><th>Change</th><th></th></tr></thead><tbody>
      ${groups[g].sort((x, y) => y.value - x.value).map((it) => `<tr><td><div class="name">${esc(it.a.name)}</div><div class="meta">${esc(it.a.type)}${it.a.notes ? ' · ' + esc(it.a.notes) : ''}</div></td>
        <td class="small muted" style="white-space:normal;max-width:300px">${how(it)}</td><td>${inr(it.invested)}</td><td>${inr(it.value)}${it.estimated ? '<div class="meta">estimate</div>' : ''}</td>
        <td class="${cls(it.value - it.invested)}">${it.invested ? signed(it.value - it.invested) : '—'}</td>
        <td><div class="row-actions">${['manual', 'appreciate', 'recurring'].includes(it.a.method) ? `<button class="icon-btn" data-act="reval-asset" data-id="${it.a.id}" title="Update the value">${icon('refresh')}</button>` : ''}<button class="icon-btn" data-act="edit-asset" data-id="${it.a.id}" title="Edit">${icon('edit')}</button><button class="icon-btn" data-act="del-asset" data-id="${it.a.id}" title="Delete">${icon('trash')}</button></div></td></tr>`).join('')}
      </tbody></table></div>`).join('')}
    ${nw.loans.length ? `<div class="panel" style="margin-top:16px"><div class="panel-head"><h2>Loans</h2><span class="note">${inr(nw.debt)} outstanding</span></div>
      <table><thead><tr><th>Loan</th><th>Rate</th><th>EMI</th><th>Paid / left</th><th>Next EMI</th><th>Outstanding</th><th>Interest paid</th><th></th></tr></thead><tbody>
      ${nw.loans.map((l) => `<tr><td><div class="name">${esc(l.l.name)}</div><div class="meta">${esc(l.l.type)}</div></td><td>${l.l.rate}%</td><td>${inr(l.emi)}</td><td>${l.paid} / ${l.left}</td><td>${l.next ? fmtDate(l.next, false) : '—'}</td><td class="${l.done ? 'pos' : ''}">${l.done ? 'Closed' : inr(l.outstanding)}</td><td class="muted">${inr(l.interestPaid)}</td>
        <td><div class="row-actions"><button class="icon-btn" data-act="edit-loan" data-id="${l.l.id}">${icon('edit')}</button><button class="icon-btn" data-act="del-loan" data-id="${l.l.id}">${icon('trash')}</button></div></td></tr>`).join('')}
      </tbody></table></div>` : ''}
    ${!nw.items.length && !nw.loans.length ? `<div class="panel" style="margin-top:16px"><div class="empty">Add your bank balance, FDs, PPF/EPF, gold, property, vehicles and any loans to see your full net worth in one place.<br><button class="btn primary" data-act="add-asset">${icon('plus')}Add an asset</button></div></div>` : ''}
    <p class="disclaimer">Property, vehicles and some deposits are estimates from the rates you set. Update property with a recent valuation now and then, and EPF/PPF with the balance from your passbook. Gold uses the international price × USD/INR plus India's import duty (${state.settings.metalDuty ?? 15}%, editable in Settings).</p>`;
  },

  tax() {
    const today = Core.todayISO(), cur = Core.fyRange(today);
    const starts = [0, 1, 2].map((k) => Core.addYears(cur.start, -k));
    const fyS = ui.fy || cur.start, ty = Core.taxYear(state, fyS, today);
    const an = Analyzer.analyze({ state, sum: lastSum, histories: hist, bench, benches, privacy: priv() });
    const isCur = fyS === cur.start;
    const label = (st) => { const y = +st.slice(0, 4); return y >= 2026 ? `Tax year ${y}-${String(y + 1).slice(2)}` : `FY ${y}-${String(y + 1).slice(2)}`; };
    const lt = Math.max(0, ty.ltcg), taxLt = Math.max(0, lt - 125000) * 0.125, taxSt = Math.max(0, ty.stcg) * 0.2;
    return `
    <div class="head"><div><h1>Tax</h1><div class="sub">${label(fyS)} · ${fmtDate(ty.fy.start)} to ${fmtDate(ty.fy.end)}${isCur ? ' (so far)' : ''}</div></div>
      <div class="actions"><select class="sel" id="fySel">${starts.map((st) => `<option value="${st}" ${st === fyS ? 'selected' : ''}>${label(st)}</option>`).join('')}</select><button class="btn" data-act="export-gains">Capital gains report (CSV)</button></div></div>
    <div class="stats5" style="grid-template-columns:repeat(4,1fr)">
      <div class="tile stat"><div class="k">Long-term gains booked</div><div class="v ${cls(ty.ltcg)}">${signed(ty.ltcg)}</div><div class="s muted">${inr(Math.max(0, 125000 - lt))} of the ₹1.25 lakh tax-free limit left</div></div>
      <div class="tile stat"><div class="k">Short-term gains booked</div><div class="v ${cls(ty.stcg)}">${signed(ty.stcg)}</div><div class="s muted">taxed at 20%</div></div>
      <div class="tile stat"><div class="k">Rough tax on these gains</div><div class="v">${inr(taxLt + taxSt)}</div><div class="s muted">before cess and surcharge</div></div>
      <div class="tile stat"><div class="k">Other / debt fund gains</div><div class="v ${cls(ty.other)}">${signed(ty.other)}</div><div class="s muted">usually taxed at your slab rate</div></div>
    </div>
    ${isCur && an.tax.harvest > 1000 ? `<div class="calm" style="border-left-color:var(--accent)"><h2>You can still book about ${inr(an.tax.harvest)} of gains tax-free</h2><p>Long-term gains on equity funds up to ₹1.25 lakh a year aren't taxed. Selling units held over a year and buying them back before 31 March resets your cost, so this part of your gain is never taxed. Mind the exit load (usually none after a year) and keep the units' new dates in mind.</p></div>` : ''}
    <div class="row half" style="margin-top:16px">
      <div class="panel"><div class="panel-head"><h2>Sales this year</h2><span class="note">${ty.gains.length} lot${ty.gains.length === 1 ? '' : 's'}, matched first-in-first-out</span></div>
        ${ty.gains.length ? `<table><thead><tr><th>Fund</th><th>Bought</th><th>Sold</th><th>Gain</th><th>Type</th></tr></thead><tbody>${ty.gains.map((g) => `<tr><td>${esc(short(g.name))}</td><td>${fmtDate(g.buyDate, true)}</td><td>${fmtDate(g.date, false)}</td><td class="${cls(g.gain)}">${signed(g.gain)}</td><td class="small muted">${esc(g.term)}</td></tr>`).join('')}</tbody></table>` : '<div class="muted">No sales this year.</div>'}</div>
      <div class="panel"><div class="panel-head"><h2>Tax-saving investments</h2><span class="note">only if you choose the old regime</span></div>
        <div class="kv">${ty.s123Items.map((x) => `<div class="k">${esc(x.name)}</div><div class="v">${inr(x.amount)}</div>`).join('') || '<div class="k muted">Nothing found yet</div><div class="v"></div>'}
          <div class="sep"></div><div class="k"><b>Section 123 (was 80C)</b></div><div class="v"><b>${inr(Math.min(ty.s123, ty.s123Limit))}</b> <span class="small muted">of ${inr(ty.s123Limit)}</span></div>
          <div class="k">Health insurance, Section 126 (was 80D)</div><div class="v">${inr(Math.min(ty.health, ty.healthLimit))} <span class="small muted">of ${inr(ty.healthLimit)}</span></div></div>
        <div class="g-bar" style="margin-top:12px"><i style="width:${Math.min(100, (ty.s123 / ty.s123Limit) * 100)}%"></i></div>
        <div class="form" style="margin-top:12px;max-width:340px"><label>Other Section 123 items this year (₹): EPF own share, home-loan principal, tuition fees<input type="number" id="taxExtra" min="0" step="500" value="${state.settings.taxExtra?.[fyS] || ''}"/></label></div>
        <p class="small muted" style="margin:12px 0 0">From 1 April 2026 the Income-tax Act, 2025 renamed these sections; the limits stayed the same. The new tax regime is the default and doesn't allow them, so they only help if you opt for the old regime. Counted from your ELSS purchases, PPF/SSY/NSC entries and life-insurance premiums paid so far this year (PPF counts regular deposits since your last passbook update). Add your EPF own share and anything else below. Health cover limit shown is for yourself and family under 60.</p></div>
    </div>
    <p class="disclaimer">Tax figures are estimates from your entries, for planning. Check them against your CAS capital-gains statement and Form 26AS/AIS before filing, or ask a tax professional.</p>`;
  },

  calendar() {
    const today = Core.todayISO(), ev = Core.upcomingEvents(state, today, ui.calDays);
    const COL = { sip: 'var(--seg-2)', emi: 'var(--neg)', maturity: 'var(--pos)', premium: 'var(--warn)', goal: 'var(--accent)', journal: 'var(--seg-3)', tax: 'var(--seg-1)', info: 'var(--muted)' };
    const LAB = { sip: 'SIP', emi: 'EMI', maturity: 'Maturity', premium: 'Insurance', goal: 'Goal', journal: 'Journal', tax: 'Tax / deadline', info: 'Note' };
    const byMonth = {}; ev.forEach((e) => (byMonth[e.date.slice(0, 7)] ||= []).push(e));
    const outThisMonth = ev.filter((e) => e.date.slice(0, 7) === today.slice(0, 7) && ['sip', 'emi', 'premium'].includes(e.kind)).reduce((a, e) => a + (e.amount || 0), 0);
    const mLabel = (m) => new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    return `
    <div class="head"><div><h1>Calendar</h1><div class="sub">SIPs, EMIs, maturities, premiums and deadlines in one list${outThisMonth ? ` · ${inr(outThisMonth)} still going out this month` : ''}</div></div>
      <div class="actions">${segHTML(['30', '90', '365'], String(ui.calDays), 'data-cal')}<button class="btn" data-act="export-ics">Add to my calendar (.ics)</button></div></div>
    <div class="legend-chips">${Object.entries(LAB).filter(([k]) => ev.some((e) => e.kind === k)).map(([k, l]) => `<span><i style="background:${COL[k]}"></i>${l}</span>`).join('')}</div>
    ${Object.keys(byMonth).length ? Object.entries(byMonth).map(([m, list]) => `<div class="panel" style="margin-top:14px"><div class="panel-head"><h2>${mLabel(m)}</h2><span class="note">${inr(list.filter((e) => ['sip', 'emi', 'premium'].includes(e.kind)).reduce((a, e) => a + (e.amount || 0), 0))} out${list.some((e) => e.kind === 'maturity') ? ' · ' + inr(list.filter((e) => e.kind === 'maturity').reduce((a, e) => a + (e.amount || 0), 0)) + ' maturing' : ''}</span></div>
      ${list.map((e) => { const d = Core.parseISO(e.date), soon = Core.daysBetween(today, e.date); return `<div class="cal-row"><div class="cal-date"><b>${d.getDate()}</b><span>${d.toLocaleDateString('en-IN', { weekday: 'short' })}</span></div><i class="cal-dot" style="background:${COL[e.kind]}"></i>
        <div class="cal-t"><div>${esc(e.title)}</div><div class="small muted">${LAB[e.kind]}${soon === 0 ? ' · today' : soon === 1 ? ' · tomorrow' : soon <= 7 ? ` · in ${soon} days` : ''}</div></div><div class="cal-amt">${e.amount ? inr(e.amount) : ''}</div></div>`; }).join('')}</div>`).join('')
      : '<div class="panel" style="margin-top:14px"><div class="empty">Nothing coming up. Add SIPs, loans, deposits with maturity dates or insurance policies and their dates show up here.</div></div>'}`;
  },

  insurance() {
    const ps = state.policies || [], today = Core.todayISO();
    const life = ps.filter((p) => /Term|Life/i.test(p.type)).reduce((a, p) => a + (p.cover || 0), 0);
    const health = ps.filter((p) => /Health/i.test(p.type)).reduce((a, p) => a + (p.cover || 0), 0);
    const yearly = ps.reduce((a, p) => a + (p.premium || 0) * (12 / (({ monthly: 1, quarterly: 3, 'half-yearly': 6, yearly: 12 })[p.frequency] || 12)), 0);
    return `
    <div class="head"><div><h1>Insurance</h1><div class="sub">Your cover, premiums and renewal dates. Cover protects your plans; it isn't counted in net worth.</div></div>
      <div class="actions"><button class="btn primary" data-act="add-policy">${icon('plus')}Add policy</button></div></div>
    <div class="stats5" style="grid-template-columns:repeat(3,1fr)">
      <div class="tile stat"><div class="k">Life cover</div><div class="v">${inr(life)}</div><div class="s muted">term and life policies</div></div>
      <div class="tile stat"><div class="k">Health cover</div><div class="v">${inr(health)}</div><div class="s muted">${health ? 'per year, incl. employer cover you added' : 'none added'}</div></div>
      <div class="tile stat"><div class="k">Premiums a year</div><div class="v">${inr(yearly)}</div><div class="s muted">${ps.length} polic${ps.length === 1 ? 'y' : 'ies'}</div></div>
    </div>
    <div class="panel" style="margin-top:16px">${ps.length ? `<table><thead><tr><th>Policy</th><th>Cover</th><th>Premium</th><th>Next due</th><th>Ends / renews</th><th>Nominee</th><th></th></tr></thead><tbody>
      ${ps.map((p) => { const nd = Core.nextDue(p.nextDue, ({ monthly: 1, quarterly: 3, 'half-yearly': 6, yearly: 12 })[p.frequency] || 12, today); return `<tr><td><div class="name">${esc(p.name)}</div><div class="meta">${esc(p.type)}${p.insurer ? ' · ' + esc(p.insurer) : ''}${p.number ? ' · ' + esc(priv() ? '••••' : p.number) : ''}</div></td>
        <td>${inr(p.cover)}</td><td>${inr(p.premium)} <span class="small muted">${esc(p.frequency)}</span></td><td>${nd ? fmtDate(nd) : '—'}${nd && Core.daysBetween(today, nd) <= 30 ? '<div class="small neg">due soon</div>' : ''}</td><td>${p.renewal ? fmtDate(p.renewal) : '—'}</td><td class="small">${esc(p.nominee || '—')}</td>
        <td><div class="row-actions"><button class="icon-btn" data-act="edit-policy" data-id="${p.id}">${icon('edit')}</button><button class="icon-btn" data-act="del-policy" data-id="${p.id}">${icon('trash')}</button></div></td></tr>`; }).join('')}
      </tbody></table>` : `<div class="empty">Add your term, health, vehicle or other policies to get premium reminders and keep cover details in one place for your family.<br><button class="btn primary" data-act="add-policy">${icon('plus')}Add policy</button></div>`}</div>
    <div class="panel" style="margin-top:16px"><div class="panel-head"><h2>Worth knowing</h2></div>
      <ul class="facts"><li>Term insurance pays only if the insured person dies during the term; it's the cheapest way to protect people who depend on your income. Many people only need it once someone depends on them.</li>
      <li>Employer health cover usually ends when you leave the job; a personal policy keeps you covered between jobs and builds waiting-period credit.</li>
      <li>Endowment, money-back and ULIP plans mix insurance with saving. Add their surrender value on the Net worth page if you want it counted.</li></ul></div>`;
  },

  plan() {
    const s = lastSum, tgt = state.settings.targetMix || null;
    const now = Core.mixNow(state, s, state.settings.mixSkipEmergency !== false);
    const tot = Object.values(now).reduce((a, b) => a + b, 0);
    const monthly = state.settings.planMonthly ?? (s.monthlySip || 5000);
    const put = tgt ? Core.steer(now, tgt, monthly) : null;
    const months = tgt ? Core.monthsToTarget(now, tgt, monthly) : null;
    const tsum = tgt ? Object.values(tgt).reduce((a, b) => a + b, 0) : 0;
    const rows = Core.CLASSES.filter((c) => now[c] > 0 || (tgt && tgt[c] > 0));
    const j = [...(state.journal || [])].sort((a, b) => (a.date < b.date ? 1 : -1));
    const today = Core.todayISO();
    const fundName = (c) => (c ? short(state.cache.nav[c]?.name || c) : '');
    return `
    <div class="head"><div><h1>Plan &amp; journal</h1><div class="sub">Decide your mix once, steer new money toward it, and write down why you make each move</div></div></div>
    <div class="row two">
      <div class="panel"><div class="panel-head"><h2>Target mix</h2><button class="btn" data-act="edit-mix">${tgt ? 'Change target' : 'Set a target'}</button></div>
        ${!tot ? '<div class="muted">Add investments to see your mix.</div>' : `<table><thead><tr><th>Type</th><th>Now</th><th>Target</th><th>Off by</th>${put ? `<th>Next ${inr(monthly)} goes to</th>` : ''}</tr></thead><tbody>
          ${rows.map((c) => { const n = tot ? now[c] / tot : 0, t = tgt ? (tgt[c] || 0) / tsum : null, off = t == null ? null : n - t;
            return `<tr><td>${esc(c)}</td><td>${(n * 100).toFixed(1)}%</td><td>${t == null ? '—' : (t * 100).toFixed(0) + '%'}</td><td class="${off == null ? '' : Math.abs(off) < 0.02 ? 'pos' : 'neg'}">${off == null ? '—' : (off > 0 ? '+' : '') + (off * 100).toFixed(1) + ' pts'}</td>${put ? `<td>${Math.round(put[c] / 100) * 100 >= 100 ? `<b>${inr(Math.round(put[c] / 100) * 100)}</b>` : '<span class="muted">—</span>'}</td>` : ''}</tr>`; }).join('')}
          </tbody></table>
          ${tgt ? `<p class="small muted" style="margin:12px 0 0">${months === 0 ? 'You are on target (every type within 2 points).' : months != null ? `Putting ${inr(monthly)} a month this way gets you within 2 points of the target in about <b>${months} month${months > 1 ? 's' : ''}</b>, without selling anything (so no tax or exit load).` : 'New money alone can\'t get you there soon. Consider a one-time switch, keeping tax in mind.'} ${state.settings.mixSkipEmergency !== false ? 'Money linked to your emergency fund is left out.' : ''}</p>
          <div class="form" style="margin-top:12px;grid-template-columns:220px auto;align-items:end;display:grid;gap:10px"><label>Money to invest this month (₹)<input type="number" id="planMonthly" value="${monthly}" min="0" step="500"/></label></div>` :
          '<p class="small muted" style="margin:12px 0 0">Set the mix you want, for example how much in large caps, small caps, bonds and gold. Money Hub then tells you where each month\'s money should go to drift toward it, instead of selling.</p>'}`}
      </div>
      <div class="panel"><div class="panel-head"><h2>Decision journal</h2><button class="btn primary" data-act="add-note">${icon('plus')}Write a note</button></div>
        <div class="journal">${j.map((e) => `<div class="je">
          <div class="je-top"><span class="tag">${esc(e.kind)}</span>${e.code ? `<span class="small muted">${esc(fundName(e.code))}</span>` : ''}<span class="small muted" style="margin-left:auto">${fmtDate(e.date)}</span>
            <button class="icon-btn" data-act="del-note" data-id="${e.id}" title="Delete">${icon('trash')}</button></div>
          <div class="je-text">${esc(e.text)}</div>
          ${e.revisit ? `<div class="small ${e.revisit <= today ? 'neg' : 'muted'}">${e.revisit <= today ? 'Time to look back: was this the right call?' : 'Look back on ' + fmtDate(e.revisit)}</div>` : ''}
        </div>`).join('') || '<div class="muted">Before you start, stop, switch or sell, write one line on why. Six months later, Money Hub reminds you to check whether it was a good call. It\'s the fastest way to get better at investing.</div>'}</div></div>
    </div>
    <div class="panel" style="margin-top:16px"><div class="panel-head"><h2>My rules</h2><button class="btn primary" data-act="add-rule">${icon('plus')}Write a rule</button></div>
      ${(state.rules || []).length ? `<div class="rules">${state.rules.map((r) => `<div class="rule ${r.active ? 'on' : ''}">
        <div class="r-when">${esc(triggerText(r.trigger))}${r.active ? ' <span class="chip exit" style="cursor:default">Applies now</span>' : ''}</div>
        <div class="r-do">${esc(r.text)}</div>
        <div class="small muted">${r.status?.now ? esc(r.status.now) + ' · ' : ''}written ${fmtDate(r.created, false)}${r.paused ? ' · paused' : ''}</div>
        <div class="row-actions"><button class="icon-btn" data-act="pause-rule" data-id="${r.id}" title="${r.paused ? 'Resume' : 'Pause'}">${icon(r.paused ? 'play' : 'pause')}</button><button class="icon-btn" data-act="edit-rule" data-id="${r.id}">${icon('edit')}</button><button class="icon-btn" data-act="del-rule" data-id="${r.id}">${icon('trash')}</button></div></div>`).join('')}</div>`
      : '<div class="muted">The hardest time to decide is in the middle of a crash. Write it down now, for example: "If the Nifty falls 20%, I keep every SIP running and add ₹2,000 to the large cap fund." When it happens, this is what you\'ll see.</div>'}</div>`;
  },

  review() {
    const today = Core.todayISO(), cur = today.slice(0, 7);
    const months = []; { const d = new Date(); for (let i = 0; i < 13; i++) { const x = new Date(d.getFullYear(), d.getMonth() - i, 1); months.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`); } }
    const ym = ui.month || (today.slice(8) <= '07' ? months[1] : cur);
    const label = (m) => new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    const r = Core.monthReview(state, hist, ym, today);
    const an = Analyzer.analyze({ state, sum: lastSum, histories: hist, bench, benches, privacy: priv() });
    const todo = [];
    const assumed = state.mfTx.filter((t) => t.source === 'sip' && !t.confirmed && Core.daysBetween(t.date, today) > 5).length;
    if (assumed) todo.push(`Confirm ${assumed} SIP instalment${assumed > 1 ? 's' : ''}: <button class="link" data-act="import-cas">import this month's CAS</button> or tick ✓ on the <button class="link" data-go="sips">SIPs page</button> after checking your bank.`);
    const lc = state.settings.lastCas;
    if (!lc || Core.daysBetween(lc.at, today) > 45) todo.push(`Import a fresh CAS so every number matches your real statement. <button class="link" data-act="import-cas">Import CAS</button>`);
    state.others.filter((o) => o.updatedAt && Core.daysBetween(o.updatedAt, today) > 30).forEach((o) => todo.push(`Update the value of ${esc(o.name)} (last checked ${fmtDate(o.updatedAt, false)}).`));
    (state.goals || []).forEach((g) => { const st = Core.goalStatus(g, state, lastSum); if (st.status === 'behind') todo.push(`"${esc(g.name)}" is behind: about ${inr(Math.ceil(st.gapMonthly / 100) * 100)} more a month would fix it. <button class="link" data-go="goals">Goals</button>`); });
    const md = today.slice(5); if (md >= '01-15' && md <= '03-25' && an.tax.harvest > 1000) todo.push(`Book about ${inr(an.tax.harvest)} of long-term gains tax-free before 31 March. <button class="link" data-go="analyzer">See Analyzer → Tax</button>`);
    const watch = an.checks.filter((c) => c.level === 'watch').length; if (watch) todo.push(`${watch} item${watch > 1 ? 's' : ''} flagged in the <button class="link" data-go="analyzer">Analyzer</button>.`);
    (state.journal || []).filter((e) => e.revisit && e.revisit <= today).forEach((e) => todo.push(`Look back on your note from ${fmtDate(e.date, false)}: "${esc(e.text.slice(0, 90))}${e.text.length > 90 ? '…' : ''}" <button class="link" data-go="plan">Journal</button>`));
    if (state.settings.targetMix) { const nowM = Core.mixNow(state, lastSum, state.settings.mixSkipEmergency !== false); const putM = Core.steer(nowM, state.settings.targetMix, lastSum.monthlySip || 0); const top = Object.entries(putM).filter(([, v]) => v >= 100).sort((a, b) => b[1] - a[1]); if (top.length && lastSum.monthlySip) todo.push(`To move toward your target mix, this month's ${inr(lastSum.monthlySip)} would best go to: ${top.map(([k, v]) => `${esc(k)} ${inr(Math.round(v / 100) * 100)}`).join(', ')}. <button class="link" data-go="plan">Plan</button>`); }
    if (state.settings.autoBackup === false || !state.settings.lastBackup || Core.daysBetween(state.settings.lastBackup, today) > 14) todo.push(`Your last backup was ${state.settings.lastBackup ? fmtDate(state.settings.lastBackup, false) : 'never'}. <button class="link" data-go="settings">Turn on automatic backups</button>, ideally to a OneDrive or Google Drive folder.`);
    if (!(state.goals || []).some((g) => g.kind === 'emergency')) todo.push(`Set up an emergency fund goal. <button class="link" data-go="goals">Goals</button>`);
    // fall-mode: units bought cheaper
    const dd = bench?.hist ? Core.drawdown(bench.hist) : null;
    const buys = r.txs.filter((t) => t.type !== 'sell');
    let cheaper = null;
    if (buys.length) {
      const c = buys.map((t) => { const h = hist[t.schemeCode]; if (!h) return null; const from = Core.addDays(t.date, -365); let peak = 0; for (const [d, n] of h) if (d >= from && d <= t.date) peak = Math.max(peak, n); return peak ? 1 - (t.amount / t.units) / peak : null; }).filter((x) => x != null);
      if (c.length) cheaper = c.reduce((a, b) => a + b, 0) / c.length;
    }
    const falling = (r.marketPct != null && r.marketPct < -0.03) || (dd && dd.fromPeak < -0.1);
    const tip = TIPS[(+ym.slice(0, 4) * 12 + +ym.slice(5)) % TIPS.length];
    const snaps = Object.entries(state.snapshots || {}).sort(([a], [b]) => (a < b ? -1 : 1)).slice(-12);
    const smax = Math.max(...snaps.map(([, v]) => v.value), 1), smin = Math.min(...snaps.map(([, v]) => v.value), smax);
    return `
    <div class="head"><div><h1>${label(ym)}</h1><div class="sub">${ym === cur ? 'This month so far' : 'Monthly review'} · ${fmtDate(r.start, false)} to ${fmtDate(r.end, false)}</div></div>
      <div class="actions"><select class="sel" id="monthSel">${months.map((m) => `<option value="${m}" ${m === ym ? 'selected' : ''}>${label(m)}</option>`).join('')}</select></div></div>
    <div class="stats5" style="grid-template-columns:repeat(4,1fr)">
      <div class="tile stat"><div class="k">Fund value</div><div class="v">${inr(r.endValue)}</div><div class="s muted">from ${inr(r.startValue)}</div></div>
      <div class="tile stat"><div class="k">You put in</div><div class="v">${inr(r.putIn)}</div><div class="s muted">${r.txs.filter((t) => t.type !== 'sell').length} purchase${r.txs.filter((t) => t.type !== 'sell').length === 1 ? '' : 's'}${r.tookOut ? ' · took out ' + inr(r.tookOut) : ''}</div></div>
      <div class="tile stat"><div class="k">Market move</div><div class="v ${cls(r.market)}">${signed(r.market)}</div><div class="s ${cls(r.marketPct)}">${r.marketPct == null ? '<span class="muted">—</span>' : pct(r.marketPct, 1) + ' on what you held'}</div></div>
      <div class="tile stat"><div class="k">Overall change</div><div class="v ${cls(r.change)}">${signed(r.change)}</div><div class="s muted">your money + the market</div></div>
    </div>
    ${falling ? `<div class="calm"><h2>Markets are down. Here's what that means for you.</h2>
      <p>${dd && dd.fromPeak < -0.1 ? `The Nifty 50 is ${Math.round(-dd.fromPeak * 100)}% below its 1-year high. ` : ''}${cheaper != null && cheaper > 0.01 ? `Your purchases this month got units about <b>${Math.round(cheaper * 100)}% cheaper</b> than at their 1-year highs. ` : ''}Falls are when SIPs do their best work: the same rupees buy more units, which pays off when prices recover. Stopping SIPs now is the most common costly mistake. If the fall makes you anxious, look less often, not invest less.</p></div>` : ''}
    <div class="row half" style="margin-top:16px">
      <div class="panel"><div class="panel-head"><h2>To do this month</h2><span class="note">${todo.length || 'Nothing'}</span></div>
        ${todo.length ? `<ol class="todo">${todo.map((t) => `<li>${t}</li>`).join('')}</ol>` : '<div class="muted">All clear. Nothing needs your attention.</div>'}</div>
      <div class="panel"><div class="panel-head"><h2>Your funds this month</h2></div>
        ${r.funds.length ? `<table><thead><tr><th>Fund</th><th>Fund moved</th><th>Its index</th><th>You bought</th></tr></thead><tbody>
        ${r.funds.map((f) => { const h = lastSum.mf.find((x) => x.schemeCode === f.code); const b = h && (benches[h.bucket]?.hist?.length ? benches[h.bucket] : bench?.hist?.length ? bench : null); const n0 = b ? Core.navOnOrBefore(b.hist, Core.addDays(r.start, -1)) : null, n1 = b ? Core.navOnOrBefore(b.hist, r.end) : null; const ir = n0 && n1 ? n1.nav / n0.nav - 1 : null;
          return `<tr class="click" data-fund="${f.code}"><td>${esc(short(state.cache.nav[f.code]?.name || f.code))}</td><td class="${cls(f.ret)}">${pct(f.ret, 1)}</td><td class="muted">${pct(ir, 1)}${b ? ` <span class="small">${esc(b.label)}</span>` : ''}</td><td>${f.bought ? inr(f.bought) : '—'}</td></tr>`; }).join('')}
        </tbody></table>` : '<div class="muted">No funds yet.</div>'}</div>
    </div>
    ${(() => { const hc = Core.dataHealth(state); const bad = hc.filter((x) => x.level !== 'ok').length; return `<div class="panel" style="margin-top:16px"><div class="panel-head"><h2>Can you trust these numbers?</h2><span class="note">${bad ? bad + ' thing' + (bad > 1 ? 's' : '') + ' to check' : 'All checks pass'}</span></div>
      <div class="health">${hc.map((x) => `<div class="hc ${x.level}"><span class="dot"></span><div><div class="t">${esc(x.title)}</div><div class="small muted">${esc(x.detail)}</div>
        ${x.mismatches ? `<table class="mini" style="margin-top:6px"><thead><tr><th>Fund</th><th>In app</th><th>In CAS</th><th>Difference</th></tr></thead><tbody>${x.mismatches.map((m) => `<tr class="click" data-fund="${m.code}"><td>${esc(short(state.cache.nav[m.code]?.name || m.code))}</td><td>${units3(m.mine)}</td><td>${units3(m.cas)}</td><td class="neg">${priv() ? '••••' : (m.diff > 0 ? '+' : '') + m.diff.toFixed(3)}</td></tr>`).join('')}</tbody></table>` : ''}</div></div>`).join('')}</div></div>`; })()}
    <div class="row half" style="margin-top:16px">
      <div class="panel"><div class="panel-head"><h2>Goals</h2><button class="link" data-go="goals">Open</button></div>
        ${(state.goals || []).length ? (state.goals || []).map((g) => { const st = Core.goalStatus(g, state, lastSum); return `<div class="hbar"><span>${esc(g.name)}</span><div class="track"><i class="${st.status === 'behind' ? 'neg' : 'pos'}" style="width:${(st.progress * 100).toFixed(1)}%"></i></div><span class="p">${Math.round(st.progress * 100)}%</span></div>`; }).join('') : '<div class="muted">No goals yet. <button class="link" data-go="goals">Add one</button></div>'}
        ${snaps.length > 1 ? `<div class="panel-head" style="margin-top:18px"><h2>Total value by month</h2><span class="note">saved each month you open the app</span></div>
          <div class="snapbars">${snaps.map(([m, v]) => `<div title="${label(m)}: ${inr(v.value)}"><i style="height:${smax > smin ? 18 + ((v.value - smin) / (smax - smin)) * 82 : 60}%"></i><span>${new Date(+m.slice(0, 4), +m.slice(5) - 1, 1).toLocaleDateString('en-IN', { month: 'short' })}</span></div>`).join('')}</div>` : ''}</div>
      <div class="panel learn"><div class="panel-head"><h2>Learn: ${esc(tip[0])}</h2><span class="note">one idea a month</span></div><p>${esc(tip[1])}</p>
        <div class="actions" style="margin-top:14px"><button class="btn" data-act="export-tx">Export transactions (CSV)</button><button class="btn" data-act="export-gains">Capital gains report (CSV)</button></div></div>
    </div>`;
  },

  goals() {
    const s = lastSum, goals = state.goals || [];
    const hasEm = goals.some((g) => g.kind === 'emergency');
    const sts = goals.map((g) => Core.goalStatus(g, state, s));
    const chip = { 'on-track': ['On track', 'keep'], behind: ['Behind', 'review'], reached: ['Reached', 'keep'], overdue: ['Date passed', 'exit'] };
    const card = (st) => {
      const g = st.goal, [lab, c] = chip[st.status];
      return `<div class="tile goal">
        <div class="g-top"><h2>${esc(g.name)}</h2><span class="chip ${c}" style="cursor:default">${lab}</span></div>
        <div class="g-nums"><span class="big">${inr(st.current)}</span><span class="muted">of ${inr(st.target)}${g.inflation ? ' <span class="small">(today\'s ' + compact(g.target) + ' with inflation)</span>' : ''}</span></div>
        <div class="g-bar"><i style="width:${(st.progress * 100).toFixed(1)}%"></i></div>
        <div class="g-meta">
          <div><span class="muted">Target date</span><b>${fmtDate(g.by, true)}${st.months > 0 ? ` · ${st.months} months` : ''}</b></div>
          <div><span class="muted">Going in each month</span><b>${inr(st.monthly)}</b></div>
          <div><span class="muted">Expected by then</span><b class="${st.projected >= st.target ? 'pos' : ''}">${inr(st.projected)}</b></div>
        </div>
        ${st.status === 'behind' ? `<div class="g-note">Add about <b>${inr(Math.ceil(st.gapMonthly / 100) * 100)}</b> a month to reach it on time${g.kind === 'emergency' ? '' : ', or move the date later'}.</div>` : ''}
        ${st.status === 'on-track' ? `<div class="g-note ok">At ${g.ret ?? 10}% a year you should get there on time.</div>` : ''}
        ${st.status === 'reached' ? `<div class="g-note ok">Done. Money linked beyond this is free for other goals.</div>` : ''}
        <div class="g-links">${st.parts.map((p) => `<span>${esc(short(p.name))}${p.share < 1 ? ` · ${Math.round(p.share * 100)}%` : ''}</span>`).join('') || `<span class="muted">${st.monthly ? 'SIPs linked, no holdings yet' : 'No holdings linked yet'}</span>`}</div>
        <div class="row-actions" style="justify-content:flex-end;margin-top:auto"><button class="icon-btn" data-act="edit-goal" data-id="${g.id}" title="Edit">${icon('edit')}</button><button class="icon-btn" data-act="del-goal" data-id="${g.id}" title="Delete">${icon('trash')}</button></div>
      </div>`;
    };
    return `
    <div class="head"><div><h1>Goals</h1><div class="sub">Link your holdings and SIPs to what the money is for, and see if you're on track</div></div>
      <div class="actions">${hasEm ? '' : `<button class="btn" data-act="add-emergency">Emergency fund</button>`}<button class="btn primary" data-act="add-goal">${icon('plus')}New goal</button></div></div>
    ${hasEm ? '' : `<div class="panel" style="margin-bottom:16px"><div class="panel-head"><h2>Start with an emergency fund</h2></div>
      <p class="muted" style="margin:0 0 12px">Money for a surprise bill or a gap in income, kept somewhere safe and quick to withdraw (savings account, FD, liquid fund), not in equity. Most guides suggest 3 to 6 months of expenses.</p>
      <button class="btn primary" data-act="add-emergency">Set it up</button></div>`}
    ${goals.length ? `<div class="goal-grid">${sts.map(card).join('')}</div>` : `<div class="panel"><div class="empty">No goals yet. Try "New laptop by 2028" or "₹10 lakh by 30".</div></div>`}
    <p class="disclaimer">Projections assume the yearly return you set for each goal and that your SIPs continue. Markets don't move in straight lines, so treat these as a guide.</p>`;
  },

  funds() {
    const hs = [...lastSum.mf].sort((a, b) => b.value - a.value);
    const t = hs.reduce((a, h) => ({ c: a.c + h.cost, v: a.v + h.value, d: a.d + h.dayChange }), { c: 0, v: 0, d: 0 });
    return `
    <div class="head"><div><h1>Mutual funds</h1><div class="sub">${hs.length} fund${hs.length === 1 ? '' : 's'} · ${inr(t.v)} · <span class="${cls(t.v - t.c)}">${signed(t.v - t.c)}</span> · click a fund to view or edit it</div></div>
      <div class="actions"><button class="btn" data-act="import-cas">${icon('upload')}Import CAS</button><button class="btn" data-act="import-sheet">Import spreadsheet</button><button class="btn" data-act="add-mf" data-type="sell">Redeem</button><button class="btn primary" data-act="add-mf" data-type="buy">${icon('plus')}Purchase</button></div></div>
    <div class="panel">${hs.length ? `<table><thead><tr><th>Fund</th><th>Units</th><th>Avg cost</th><th>NAV</th><th>Invested</th><th>Value</th><th>Gain</th><th>Today</th><th>XIRR</th></tr></thead><tbody>
    ${hs.map((h) => `<tr class="click" data-fund="${h.schemeCode}">
      <td><div class="name">${esc(short(h.schemeName))}</div><div class="meta">${esc(h.bucket)} · ${esc(planOf(h.schemeName))}</div></td>
      <td>${units3(h.units)}</td><td>${nav4(h.avgNav.toFixed(2))}</td><td>${nav4(h.nav)}<div class="meta">${fmtDate(h.navDate, false)}</div></td>
      <td>${inr(h.cost)}</td><td>${inr(h.value)}</td><td class="${cls(h.gain)}">${signed(h.gain)}<div class="small">${pct(h.gainPct)}</div></td>
      <td class="${cls(h.dayChange)}">${h.dayChange ? signed(h.dayChange) : '—'}</td><td class="${cls(h.xirr)}">${h.xirr == null ? '—' : pct(h.xirr, 1)}</td></tr>`).join('')}
    </tbody></table>` : `<div class="empty">No funds yet.<br><button class="btn primary" data-act="add-sip">${icon('plus')}Add a SIP</button></div>`}</div>`;
  },

  sips() {
    const counts = {};
    state.mfTx.forEach((t) => { if (t.sipId) counts[t.sipId] = (counts[t.sipId] || 0) + 1; });
    const active = state.sips.filter((x) => !x.endDate).reduce((a, x) => a + x.amount, 0);
    return `
    ${(() => { const old = state.mfTx.filter((t) => t.sipKey && t.source === 'sip' && !t.confirmed && Core.daysBetween(t.date, Core.todayISO()) > 35).length; return old ? `<div class="banner">${old} SIP instalment${old > 1 ? 's were' : ' was'} added automatically more than a month ago and ${old > 1 ? 'haven\'t' : 'hasn\'t'} been confirmed. If one bounced (low balance, mandate issue), your returns are overstated. <button class="link" data-act="import-cas">Import your latest CAS</button> to check, or tick ✓ on a SIP once you've seen the debits in your bank.</div>` : ''; })()}
    <div class="head"><div><h1>SIPs</h1><div class="sub">${inr(active)} a month · instalments are added automatically at that day's NAV</div></div>
      <div class="actions"><button class="btn primary" data-act="add-sip">${icon('plus')}New SIP</button></div></div>
    <div class="panel">${state.sips.length ? `<table><thead><tr><th>Fund</th><th>Amount</th><th>Date</th><th>Since</th><th>Added</th><th>Confirmed</th><th>Next</th><th>Status</th><th></th></tr></thead><tbody>
    ${state.sips.map((s) => `<tr>
      <td><div class="name">${esc(short(s.schemeName))}</div><div class="meta">${esc(planOf(s.schemeName))}</div></td>
      <td>${inr(s.amount)}</td><td>${ordinal(s.day)}</td><td>${fmtDate(s.startDate)}</td><td>${counts[s.id] || 0}</td><td>${(() => { const a = assumedOf(s.id).length; return a ? `<span class="tag warn" title="Added automatically, not yet seen in a CAS">${(counts[s.id] || 0) - a} ✓ · ${a} assumed</span>` : `<span class="tag pos">All ✓</span>`; })()}</td><td>${s.endDate ? '—' : fmtDate(Core.nextSipDate(s), false)}</td>
      <td>${s.endDate ? `<span class="tag warn">Paused</span>` : '<span class="tag pos">Active</span>'}</td>
      <td><div class="row-actions">
        ${assumedOf(s.id).length ? `<button class="icon-btn" data-act="confirm-sip" data-id="${s.id}" title="Mark the assumed instalments as paid">${icon('check')}</button>` : ''}
        <button class="icon-btn" data-act="edit-sip" data-id="${s.id}" title="Edit">${icon('edit')}</button>
        <button class="icon-btn" data-act="toggle-sip" data-id="${s.id}" title="${s.endDate ? 'Resume' : 'Pause'}">${icon(s.endDate ? 'play' : 'pause')}</button>
        <button class="icon-btn" data-act="del-sip" data-id="${s.id}" title="Delete">${icon('trash')}</button></div></td></tr>`).join('')}
    </tbody></table>` : `<div class="empty">No SIPs yet.<br><button class="btn primary" data-act="add-sip">${icon('plus')}Add a SIP</button></div>`}</div>`;
  },

  stocks() {
    const hs = lastSum.st;
    return `
    <div class="head"><div><h1>Stocks</h1><div class="sub">Indian (NSE/BSE) and US stocks, prices delayed about 15 minutes; US prices converted to rupees</div></div>
      <div class="actions"><button class="btn primary" data-act="add-stock">${icon('plus')}Add stock</button></div></div>
    <div class="panel">${hs.length ? `<table><thead><tr><th>Stock</th><th>Qty</th><th>Avg price</th><th>Price</th><th>Invested</th><th>Value</th><th>Gain</th><th>Today</th><th></th></tr></thead><tbody>
    ${hs.map((h) => `<tr><td><div class="name">${esc(h.name || h.symbol)}</div><div class="meta">${esc(/\.(NS|BO)$/.test(h.symbol) ? h.symbol.replace(/\.NS$/, ' · NSE').replace(/\.BO$/, ' · BSE') : h.symbol + ' · US')}</div></td>
      <td>${priv() ? '••' : h.qty}</td><td>${nav4(h.avgPrice)}${h.avgLocal ? `<div class="meta">$${h.avgLocal}</div>` : ''}</td><td>${nav4(h.price)}${state.cache.prices[h.symbol]?.currency && state.cache.prices[h.symbol].currency !== 'INR' ? `<div class="meta">${state.cache.prices[h.symbol].currency} ${state.cache.prices[h.symbol].local}</div>` : ''}</td><td>${inr(h.invested)}</td><td>${inr(h.value)}</td>
      <td class="${cls(h.gain)}">${signed(h.gain)}<div class="small">${pct(h.gainPct)}</div></td><td class="${cls(h.dayChange)}">${h.dayChange ? signed(h.dayChange) : '—'}</td>
      <td><div class="row-actions"><button class="icon-btn" data-act="edit-stock" data-id="${h.id}">${icon('edit')}</button><button class="icon-btn" data-act="del-stock" data-id="${h.id}">${icon('trash')}</button></div></td></tr>`).join('')}
    </tbody></table>` : '<div class="empty">No stocks added.</div>'}</div>`;
  },

  others() {
    const hs = lastSum.ot;
    return `
    <div class="head"><div><h1>Gold & other</h1><div class="sub">Simple value-you-type entries. For FDs, PPF/EPF, gold by grams, property and loans, the <button class="link" data-go="networth">Net worth</button> page works out the value for you; don't add the same thing in both places.</div></div>
      <div class="actions"><button class="btn primary" data-act="add-other">${icon('plus')}Add</button></div></div>
    <div class="panel">${hs.length ? `<table><thead><tr><th>Name</th><th>Since</th><th>Invested</th><th>Value</th><th>Gain</th><th>XIRR</th><th></th></tr></thead><tbody>
    ${hs.map((h) => `<tr><td><div class="name">${esc(h.name)}</div><div class="meta">${esc(h.category)}${h.notes ? ' · ' + esc(h.notes) : ''}</div></td>
      <td>${fmtDate(h.date)}</td><td>${inr(h.invested)}</td><td>${inr(h.value)}<div class="meta">checked ${fmtDate(h.updatedAt, false)}</div></td>
      <td class="${cls(h.gain)}">${signed(h.gain)}<div class="small">${pct(h.gainPct)}</div></td><td class="${cls(h.xirr)}">${h.xirr == null ? '—' : pct(h.xirr, 1)}</td>
      <td><div class="row-actions"><button class="icon-btn" data-act="edit-other" data-id="${h.id}" title="Update value">${icon('edit')}</button><button class="icon-btn" data-act="del-other" data-id="${h.id}">${icon('trash')}</button></div></td></tr>`).join('')}
    </tbody></table>` : '<div class="empty">Nothing added yet.</div>'}</div>`;
  },

  analyzer() {
    const s = lastSum;
    const an = Analyzer.analyze({ state, sum: s, histories: hist, bench, benches, privacy: priv() });
    const mfVal = s.mf.reduce((a, h) => a + h.value, 0);
    const bc = an.benchCompare, mx = bc ? Math.max(mfVal, bc.value, 1) : 1;
    const t = an.tax;
    const g = state.settings.goal || { monthly: s.monthlySip || 5000, years: 10, ret: 12, step: 10 };
    return `
    <div class="head"><div><h1>Analyzer</h1><div class="sub">Checks your portfolio against simple rules, the Nifty 50 and this year's tax limits</div></div></div>
    ${an.actions.length ? `<div class="panel"><div class="panel-head"><h2>Action board</h2><span class="note">Click a fund for its details</span></div>
      <div class="board">${[['keep', 'Keep'], ['review', 'Review'], ['exit', 'Consider exiting']].map(([k, label]) => {
        const items = an.actions.filter((a) => a.level === k);
        return `<div class="lane ${k}"><h3><span class="dot"></span>${label} <span class="n">${items.length}</span></h3>
          ${items.map((a) => `<div class="card-f" data-fund="${a.schemeCode}"><div class="top"><span>${esc(a.name)}</span><span>${inr(a.value)}</span></div><div class="cat">${esc(a.bucket)}</div>
            <ul>${a.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>${a.note ? `<div class="warnline">${esc(a.note)}</div>` : ''}</div>`).join('') || '<div class="none">None</div>'}</div>`;
      }).join('')}</div></div>` : ''}
    ${an.amc.length ? `<div class="row half">
      <div class="panel"><div class="panel-head"><h2>Fund houses</h2><span class="note">${an.amc.length} AMC${an.amc.length === 1 ? '' : 's'}</span></div>
        ${an.amc.map((a) => `<div class="hbar"><span>${esc(a.name)}</span><div class="track"><i style="width:${(a.share * 100).toFixed(1)}%"></i></div><span class="p">${(a.share * 100).toFixed(0)}%</span></div>`).join('')}</div>
      <div class="panel"><div class="panel-head"><h2>Best and worst</h2><span class="note">Return on your money in each fund</span></div>
        ${(() => { const mx = Math.max(...an.ranked.map((r) => Math.abs(r.gainPct)), 0.01); return an.ranked.map((r) => `<div class="hbar click" data-fund="${r.schemeCode}" style="cursor:pointer"><span>${esc(r.name)}</span><div class="track"><i class="${r.gainPct >= 0 ? 'pos' : 'neg'}" style="width:${(Math.abs(r.gainPct) / mx) * 100}%"></i></div><span class="p ${cls(r.gainPct)}">${pct(r.gainPct, 1)}</span></div>`).join(''); })()}</div>
    </div>` : ''}
    <div class="row two">
      <div class="panel"><div class="panel-head"><h2>Findings</h2><span class="note">${an.checks.length} item${an.checks.length === 1 ? '' : 's'}</span></div>
        <div class="checks">${an.checks.map(checkHTML).join('') || '<div class="muted">Add a few investments to get findings.</div>'}</div></div>
      <div class="panel"><div class="panel-head"><h2>Your funds vs the Nifty 50</h2></div>
        ${bc ? `<div class="versus">
          <div><div class="lab"><span>Your mutual funds</span><b>${inr(mfVal)}</b></div><div class="bar" style="width:${(mfVal / mx) * 100}%"></div></div>
          <div><div class="lab"><span>Same money in a Nifty 50 index fund</span><b>${inr(bc.value)}</b></div><div class="bar b" style="width:${(bc.value / mx) * 100}%"></div></div>
        </div><p class="small muted" style="margin:14px 0 0">Every purchase and SIP instalment replayed into ${esc(short(bench?.name || 'a Nifty 50 index fund'))} on the same dates. Index XIRR ${bc.xirr == null ? '—' : pct(bc.xirr, 1)}.</p>`
        : '<div class="muted">Needs an internet connection once to download the index history.</div>'}
      </div>
    </div>
    <div class="panel"><div class="panel-head"><h2>Each fund vs its own index</h2><span class="note">Fund growth a year, compared with an index fund for the same category</span></div>
      ${an.funds.length ? `<table><thead><tr><th>Fund</th><th>1 year</th><th>3 years</th><th>5 years</th><th>Its index</th><th>Index 1Y / 3Y</th><th>Your XIRR</th><th>Same money in index</th><th>From 1Y high</th></tr></thead><tbody>
      ${an.funds.map((f) => { const ahead3 = f.r3 != null && f.ix?.r3 != null ? f.r3 - f.ix.r3 : null; return `<tr class="click" data-fund="${f.schemeCode}"><td><div class="name">${esc(short(f.schemeName))}</div><div class="meta">${esc(f.bucket)}</div></td>
        <td class="${cls(f.r1)}">${pct(f.r1, 1)}</td><td class="${cls(f.r3)}">${pct(f.r3, 1)}${ahead3 != null ? `<div class="small ${cls(ahead3)}">${ahead3 >= 0 ? 'ahead' : 'behind'} ${Math.abs(ahead3 * 100).toFixed(1)} pts</div>` : ''}</td><td class="${cls(f.r5)}">${pct(f.r5, 1)}</td>
        <td class="muted">${esc(f.ix?.label || '—')}</td><td class="muted">${pct(f.ix?.r1, 1)} / ${pct(f.ix?.r3, 1)}</td>
        <td class="${cls(f.xirr)}">${pct(f.xirr, 1)}</td>
        <td>${f.ixSame ? `${inr(f.ixSame.value)}<div class="small ${cls(f.value - f.ixSame.value)}">${f.value >= f.ixSame.value ? 'you\'re ahead' : 'index ahead'}</div>` : '—'}</td>
        <td class="${cls(f.dd?.fromPeak)}">${pct(f.dd?.fromPeak, 1)}</td></tr>`; }).join('')}
      </tbody></table>
      <p class="small muted" style="margin:12px 0 0">Indexes are tracked with low-cost Direct index funds: Nifty 100 for large caps, Midcap 150, Smallcap 250 and Nifty 500 for flexi caps, falling back to the Nifty 50 when no index fund is found. "Same money in index" replays every rupee you put into that fund into its index fund on the same dates.</p>` : '<div class="muted">No funds yet.</div>'}
    </div>
    <div class="row half">
      <div class="panel"><div class="panel-head"><h2>Tax · ${t.fy.label}</h2><span class="note">Equity funds, FIFO</span></div>
        <div class="kv">
          <div class="k">Long-term gains booked this year</div><div class="v">${inr(t.realisedLT)}</div>
          <div class="k">Short-term gains booked this year</div><div class="v">${inr(t.realisedST)}</div>
          <div class="sep"></div>
          <div class="k">Unbooked long-term gains (held over 1 year)</div><div class="v ${cls(t.unrealLT)}">${inr(t.unrealLT)}</div>
          <div class="k">Unbooked short-term gains</div><div class="v ${cls(t.unrealST)}">${inr(t.unrealST)}</div>
          <div class="sep"></div>
          <div class="k">Tax-free long-term limit left</div><div class="v">${inr(t.room)}</div>
          <div class="k"><b>Gains you could book tax-free now</b></div><div class="v"><b>${inr(t.harvest)}</b></div>
          <div class="k">Rough tax if you sold everything today</div><div class="v">${inr(t.estTaxIfSoldAll)}</div>
        </div>
        <p class="small muted" style="margin:14px 0 0">Long-term: held over 12 months, 12.5% above ₹1.25 lakh a year. Short-term: 20%. Most equity funds also charge about 1% exit load on units sold within a year. Cess and surcharge not included.</p>
      </div>
      <div class="panel"><div class="panel-head"><h2>SIP planner</h2></div>
        <div class="form calc">
          <label>Monthly (₹)<input type="number" id="gMonthly" value="${g.monthly}" min="0" step="500"></label>
          <label>Years<input type="number" id="gYears" value="${g.years}" min="1" max="40"></label>
          <label>Return %<input type="number" id="gRet" value="${g.ret}" min="0" max="30" step="0.5"></label>
          <label>Yearly step-up %<input type="number" id="gStep" value="${g.step}" min="0" max="50"></label>
        </div>
        <div id="gOut"></div>
        <p class="small muted" style="margin:12px 0 0">Your actual portfolio XIRR is ${s.xirr == null ? 'not available yet' : pct(s.xirr, 1)}. Long-run equity returns in India have often been around 10–13% a year, but nothing is guaranteed.</p>
      </div>
    </div>
    <p class="disclaimer">These findings come from fixed rules applied to your own data. They are information, not investment advice. For big decisions, talk to a SEBI-registered investment adviser.</p>`;
  },

  settings() {
    return `
    <div class="head"><div><h1>Settings</h1></div></div>
    <div class="panel" style="max-width:720px"><div class="panel-head"><h2>Automatic backups</h2><span class="note">${state.settings.autoBackup === false ? 'Off' : 'Daily, keeps the last 30'}</span></div>
      <p class="muted" style="margin-top:0">Money Hub saves a copy of everything once a day. Pick a folder inside OneDrive or Google Drive and the copies also live off this laptop, so a dead laptop doesn't take your history with it.</p>
      <div class="kv" style="margin-bottom:12px"><div class="k">Folder</div><div class="v small" id="bkDir" style="word-break:break-all;text-align:right">…</div><div class="k">Last backup</div><div class="v" id="bkLast">${state.settings.lastBackup ? fmtDate(state.settings.lastBackup) : 'Not yet'}</div></div>
      <div class="actions" style="flex-wrap:wrap"><button class="btn primary" data-act="bk-now">Back up now</button><button class="btn" data-act="bk-dir">Change folder</button><button class="btn" data-act="bk-open">Open folder</button>
        <label class="check-row" style="padding:0 0 0 6px"><input type="checkbox" id="bkOn" ${state.settings.autoBackup === false ? '' : 'checked'}/> Back up automatically</label></div>
      <div id="bkList" style="margin-top:14px"></div></div>
    <div class="panel" style="max-width:720px"><div class="panel-head"><h2>Bring in data from a spreadsheet</h2></div>
      <p class="muted" style="margin-top:0">Moving from Excel or Google Sheets? Save your transactions as CSV with columns Date, Fund, Type, Amount and (optionally) Units. Fund can be the scheme name, AMFI code or ISIN.</p>
      <div class="actions"><button class="btn primary" data-act="import-sheet">Import CSV</button><button class="btn" data-act="sheet-template">Download template</button></div></div>
    <div class="panel" style="max-width:720px"><div class="panel-head"><h2>Manual backup</h2></div>
      <p class="muted" style="margin-top:0">Your data lives only on this laptop. Export a backup now and then to Google Drive or a pen drive.</p>
      <div class="actions"><button class="btn primary" data-act="export">Export backup</button><button class="btn" data-act="import">Import backup</button><button class="btn" data-act="open-folder">Open data folder</button></div></div>
    <div class="panel" style="max-width:720px"><div class="panel-head"><h2>Updates</h2><span class="note" id="verNote"></span></div>
      <p class="muted" style="margin-top:0" id="updText">Checking…</p>
      <div class="actions"><button class="btn" data-act="check-update">Check for updates</button><button class="btn primary hidden" data-act="install-update" id="updInstall">Restart and update</button></div></div>
    <div class="panel" style="max-width:720px"><div class="panel-head"><h2>Reminders</h2></div>
      <p class="muted" style="margin-top:0">Windows notifications for things worth acting on: a SIP going out tomorrow, a goal reached, the tax-free gains window before 31 March, and when markets fall sharply. Never for daily price moves.</p>
      <label class="check-row" style="padding:0"><input type="checkbox" id="setNotify" ${state.settings.notify !== false ? 'checked' : ''}/> Show reminders</label>
      <label class="check-row" style="padding:6px 0 0"><input type="checkbox" id="setLogin"/> Start Money Hub quietly when Windows starts, so reminders arrive even if you haven't opened it</label>
      <div class="actions" style="margin-top:12px"><button class="btn" data-act="test-notify">Send a test reminder</button></div></div>
    <div class="panel" style="max-width:720px"><div class="panel-head"><h2>Gold &amp; silver price</h2></div>
      <p class="muted" style="margin-top:0">Worked out from the international price × USD/INR, plus India's import duty. The duty was raised to about 15% in May 2026; change it here if the government changes it again.</p>
      <div class="form" style="max-width:260px"><label>Import duty (%)<input type="number" id="metalDuty" value="${state.settings.metalDuty ?? 15}" step="0.5" min="0" max="40"/></label></div>
      ${state.cache.metal ? `<p class="small muted" style="margin:10px 0 0">Now: gold ${inr(state.cache.metal.gold)}/g · silver ${inr(state.cache.metal.silver)}/g</p>` : ''}</div>
    <div class="panel" style="max-width:720px"><div class="panel-head"><h2>Prices</h2></div>
      <p class="muted" style="margin-top:0">Fund NAVs come from AMFI (via mfapi.in) and are published each evening on working days. Full histories are saved on disk, so after the first download only the latest NAV is fetched. Stock prices come from Yahoo Finance.</p>
      <div class="actions"><button class="btn" data-act="force-refresh">Re-download all fund histories</button></div></div>
    <div class="panel" style="max-width:720px"><div class="panel-head"><h2>Reset</h2></div>
      <p class="muted" style="margin-top:0">Removes every holding, SIP and transaction from this app.</p>
      <button class="btn danger" data-act="reset">Delete all data</button></div>`;
  },
};

const checkHTML = (c) => `<div class="check ${c.level}"><div><div class="t">${esc(c.title)}</div><div class="b">${esc(c.body)}</div></div></div>`;

const AFTER = {
  tax(main) { const sel = $('#fySel', main); if (sel) sel.onchange = () => { ui.fy = sel.value; render(); }; const tx = $('#taxExtra', main); if (tx) tx.onchange = () => { state.settings.taxExtra ||= {}; state.settings.taxExtra[ui.fy || Core.fyRange(Core.todayISO()).start] = Math.max(0, parseFloat(tx.value) || 0); save(); render(); }; },
  calendar(main) { $$('[data-cal]', main).forEach((b) => (b.onclick = () => { ui.calDays = +b.dataset.cal; render(); })); },
  networth(main) {
    const el = $('#nwChart', main); if (!el) return;
    const rows = Object.entries(state.snapshots || {}).filter(([, v]) => v.net != null).sort(([a], [b]) => (a < b ? -1 : 1)).map(([m, v]) => ({ date: m + '-15', net: v.net, assets: v.assets ?? v.value }));
    lineChart(el, rows, [{ key: 'net', label: 'Net worth', color: 'var(--chart-1)', fill: true }, { key: 'assets', label: 'Assets', color: 'var(--chart-2)', dash: true }], { height: 220 });
  },
  plan(main) { const pm = $('#planMonthly', main); if (pm) pm.onchange = () => { state.settings.planMonthly = Math.max(0, parseFloat(pm.value) || 0); save(); render(); }; },
  review(main) { const sel = $('#monthSel', main); if (sel) sel.onchange = () => { ui.month = sel.value; render(); }; },
  settings(main) {
    window.api.updateState().then(paintUpdate);
    paintBackups(main);
    const md = $('#metalDuty', main); md.onchange = () => { state.settings.metalDuty = Math.max(0, parseFloat(md.value) || 0); save(); fetchMetals().then(() => { save(); render(); }).catch(() => {}); };
    const bo = $('#bkOn', main); bo.onchange = () => { state.settings.autoBackup = bo.checked; save(); if (bo.checked) autoBackup(true).then(() => paintBackups(main)); render(); };
    const n = $('#setNotify', main), l = $('#setLogin', main);
    n.onchange = () => { state.settings.notify = n.checked; save(); if (n.checked) checkReminders(true); };
    window.api.updateState().then((u) => { if (u && u.packaged === false) l.closest('label').classList.add('hidden'); });
    window.api.loginItem().then((on) => (l.checked = !!on));
    l.onchange = async () => { l.checked = await window.api.loginItem(l.checked); toast(l.checked ? 'Money Hub will start with Windows' : 'Turned off'); };
  },
  dashboard(main) {
    const el = $('#growthChart', main); if (!el) return;
    const from = rangeFrom(ui.range);
    const rows = Core.mfSeries(state, hist).filter((r) => r.date >= from);
    lineChart(el, rows, [{ key: 'value', label: 'Value', color: 'var(--chart-1)', fill: true }, { key: 'invested', label: 'Invested', color: 'var(--chart-2)', dash: true }], { height: Math.max(150, el.clientHeight - 4) });
  },
  analyzer(main) {
    const ids = ['gMonthly', 'gYears', 'gRet', 'gStep'];
    const calc = () => {
      const [m, y, r, st] = ids.map((id) => parseFloat($('#' + id, main).value) || 0);
      state.settings.goal = { monthly: m, years: y, ret: r, step: st }; save();
      const a = Core.sipFutureValue(m, Math.min(y, 40), r / 100, st / 100), b = Core.sipFutureValue(m, Math.min(y, 40), r / 100, 0);
      $('#gOut', main).innerHTML = `<div class="calc-out"><div><div class="small muted">Estimated value</div><div class="big">${compact(a.fv)}</div></div>
        <div><div class="small muted">You put in</div><div style="font-size:18px">${compact(a.invested)}</div></div>
        <div><div class="small muted">Growth</div><div style="font-size:18px" class="pos">${compact(a.fv - a.invested)}</div></div></div>
        ${st > 0 ? `<p class="small muted" style="margin:10px 0 0">Without the step-up: ${compact(b.fv)}. The ${st}% yearly increase adds ${compact(a.fv - b.fv)}.</p>` : ''}`;
    };
    ids.forEach((id) => $('#' + id, main).addEventListener('input', calc));
    calc();
  },
};

function bind(root) {
  $$('[data-act]', root).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); act(b.dataset.act, b.dataset); }));
  $$('[data-go]', root).forEach((b) => (b.onclick = () => { view = b.dataset.go; render(); }));
  $$('[data-fund]', root).forEach((r) => (r.onclick = () => fundDetail(r.dataset.fund)));
  $$('[data-range]', root).forEach((b) => (b.onclick = () => { ui.range = b.dataset.range; $$('[data-range]', root).forEach((x) => x.classList.toggle('on', x === b)); AFTER.dashboard(root); }));
}

async function act(a, d) {
  const find = (arr) => arr.find((x) => x.id === d.id);
  switch (a) {
    case 'add-mf': return formMfTx(d.type || 'buy');
    case 'import-cas': return importCas();
    case 'import-sheet': return importSheet();
    case 'sheet-template': return sheetTemplate();
    case 'add-goal': return formGoal();
    case 'add-emergency': return formGoal(null, true);
    case 'edit-goal': return formGoal((state.goals || []).find((g) => g.id === d.id));
    case 'del-goal': {
      const g = state.goals.find((x) => x.id === d.id);
      if (!g) return;
      if (!(await confirmBox(`Delete the goal "${g.name}"? Your holdings are not touched.`, 'Delete goal', true))) return;
      state.goals = state.goals.filter((x) => x !== g); save(); return render();
    }
    case 'privacy': return setPrivacy(!priv());
    case 'add-sip': return formSip();
    case 'edit-sip': return formSip(find(state.sips));
    case 'confirm-sip': {
      const list = assumedOf(d.id);
      if (!(await confirmBox(`Mark ${list.length} instalment${list.length > 1 ? 's' : ''} as paid? Do this once you've seen the debits in your bank statement.`, 'Mark as paid'))) return;
      list.forEach((t) => (t.confirmed = true)); save(); return render();
    }
    case 'toggle-sip': {
      const s = find(state.sips);
      if (s.endDate) { s.endDate = null; s.startDate = Core.todayISO(); toast('SIP resumed'); }
      else { s.endDate = Core.todayISO(); toast('SIP paused. Past instalments are kept.'); }
      save(); return render();
    }
    case 'del-sip': {
      const s = find(state.sips), n = state.mfTx.filter((t) => t.sipId === s.id).length;
      if (!(await confirmBox(`Delete the ${short(s.schemeName)} SIP?\n\nThe ${n} instalments already added stay in your holdings. Use Pause if you only want to stop new ones.`, 'Delete SIP', true))) return;
      state.mfTx.forEach((t) => { if (t.sipId === s.id) { t.sipId = null; t.sipKey = null; } });
      state.sips = state.sips.filter((x) => x !== s); save(); return render();
    }
    case 'add-stock': return formStock();
    case 'edit-stock': return formStock(find(state.stocks));
    case 'del-stock':
      if (!(await confirmBox('Remove this stock?', 'Remove', true))) return;
      state.stocks = state.stocks.filter((s) => s.id !== d.id); save(); return render();
    case 'add-other': return formOther();
    case 'edit-other': return formOther(find(state.others));
    case 'del-other':
      if (!(await confirmBox('Remove this item?', 'Remove', true))) return;
      state.others = state.others.filter((s) => s.id !== d.id); save(); return render();
    case 'export': { const p = await window.api.exportBackup(state); if (p) toast('Backup saved'); return; }
    case 'import': {
      const data = await window.api.importBackup(); if (!data) return;
      if (!(await confirmBox('Replace everything in the app with this backup?', 'Replace', true))) return;
      state = Core.migrate(data); save(); await loadCachedHistories(); render(); return refreshAll({ quiet: true });
    }
    case 'open-folder': return window.api.openDataFolder();
    case 'check-update': { const r = await window.api.checkUpdate(); paintUpdate(r); if (r.status === 'latest') toast('You have the latest version'); return; }
    case 'install-update': return installUpdate();
    case 'test-notify': return notify('Reminders are on', 'This is how Money Hub will remind you about SIPs, goals and tax deadlines.', 'test-' + Date.now());
    case 'family-sheet': return familySheet();
    case 'export-ics': return exportIcs();
    case 'add-policy': return formPolicy();
    case 'add-rule': return formRule();
    case 'hide-checklist': state.settings.hideChecklist = true; save(); return render();
    case 'edit-rule': return formRule(state.rules.find((x) => x.id === d.id));
    case 'pause-rule': { const r = state.rules.find((x) => x.id === d.id); if (r) { r.paused = !r.paused; save(); render(); } return; }
    case 'del-rule': { const r = state.rules.find((x) => x.id === d.id); if (!r || !(await confirmBox('Delete this rule?', 'Delete', true))) return; state.rules = state.rules.filter((x) => x !== r); save(); return render(); }
    case 'edit-policy': return formPolicy(state.policies.find((x) => x.id === d.id));
    case 'del-policy': { const p = state.policies.find((x) => x.id === d.id); if (!p || !(await confirmBox(`Remove ${p.name}?`, 'Remove', true))) return; state.policies = state.policies.filter((x) => x !== p); save(); return render(); }
    case 'add-asset': return formAsset();
    case 'edit-asset': return formAsset(state.assets.find((x) => x.id === d.id));
    case 'reval-asset': return formReval(state.assets.find((x) => x.id === d.id));
    case 'del-asset': { const a = state.assets.find((x) => x.id === d.id); if (!a || !(await confirmBox(`Remove ${a.name}?`, 'Remove', true))) return; state.assets = state.assets.filter((x) => x !== a); save(); return render(); }
    case 'add-loan': return formLoan();
    case 'edit-loan': return formLoan(state.loans.find((x) => x.id === d.id));
    case 'del-loan': { const l = state.loans.find((x) => x.id === d.id); if (!l || !(await confirmBox(`Remove ${l.name}?`, 'Remove', true))) return; state.loans = state.loans.filter((x) => x !== l); save(); return render(); }
    case 'edit-mix': return formMix();
    case 'add-note': return formNote();
    case 'del-note':
      if (!(await confirmBox('Delete this note?', 'Delete', true))) return;
      state.journal = state.journal.filter((e) => e.id !== d.id); save(); return render();
    case 'bk-now': { if (await autoBackup(true)) toast('Backed up'); else if (!state.mfTx.length) toast('Nothing to back up yet'); return render(); }
    case 'bk-dir': { const dir = await window.api.backupChooseDir(); if (!dir) return; state.settings.backupDir = dir; save(); await autoBackup(true); toast('Backups will go to the new folder'); return render(); }
    case 'bk-open': return window.api.backupOpenDir(state.settings.backupDir);
    case 'bk-restore': {
      const data = await window.api.backupRead(d.path, state.settings.backupDir || null).catch(() => null);
      if (!data) return toast("That backup couldn't be read", true);
      const n = (data.mfTx || []).length;
      if (!(await confirmBox(`Restore the backup from ${fmtDate(d.day)}? It has ${n} fund entries. Everything now in the app is replaced, but today's state is backed up first so you can undo.`, 'Restore', true))) return;
      if (!(await safetyCopy())) return;
      const keep = (({ lastBackup, backupDir, autoBackup, theme, privacy, notify, notified, metalDuty, seenVersion, hideChecklist }) => ({ lastBackup, backupDir, autoBackup, theme, privacy, notify, notified, metalDuty, seenVersion, hideChecklist }))(state.settings);
      state = Core.migrate(data); Object.assign(state.settings, keep);
      save(); await loadCachedHistories(); render(); toast('Backup restored. A safety copy of what you had is in the backup list.'); return refreshAll({ quiet: true });
    }
    case 'export-tx': return exportTransactions();
    case 'export-gains': return exportGains();
    case 'force-refresh': return refreshAll({ force: true });
    case 'reset':
      if (!(await confirmBox('Delete all data? Export a backup first if you might want it back.', 'Delete everything', true))) return;
      if (!(await safetyCopy())) return;
      state = Core.migrate({ settings: state.settings }); save(); return render();
  }
}

// ---------- modal ----------
function openModal(title, html, onMount, wide = false) {
  $('#modalTitle').innerHTML = title;
  $('#modalBody').innerHTML = html;
  $('#modalCard').classList.toggle('wide', wide);
  $('#modal').classList.remove('hidden');
  onMount && onMount($('#modalBody'));
  const f = $('#modalBody input:not([type=hidden])'); f && f.focus();
}
function closeModal() { $('#modal').classList.add('hidden'); $('#modalBody').innerHTML = ''; }
$('#modalClose').innerHTML = icon('x');
$('#modalClose').onclick = closeModal;
$('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('#confirm').classList.contains('hidden')) $('#confirmNo').click(); else closeModal();
});

// Instant local fund search over the cached AMFI list
const pickerHTML = `<label>Fund<input class="scheme-q" placeholder="Search by name, e.g. tata small cap" autocomplete="off"/></label><div class="results"></div><div class="picked hidden"></div>`;
function mountPicker(root, onPick) {
  const input = $('.scheme-q', root), list = $('.results', root), picked = $('.picked', root);
  let items = [], sel = 0;
  loadSchemes().catch(() => {});
  const score = (n) => (/direct/i.test(n) ? 4 : 0) + (/growth/i.test(n) ? 2 : 0) - (/idcw|dividend|bonus|payout|reinvest/i.test(n) ? 3 : 0) - (/segregated|matured|fmp|series/i.test(n) ? 5 : 0);
  const choose = (c, n) => {
    onPick({ schemeCode: c, schemeName: n });
    list.innerHTML = ''; input.closest('label').classList.add('hidden');
    picked.classList.remove('hidden');
    picked.innerHTML = `<div><div><b>${esc(short(n))}</b></div><div class="small muted">${esc(planOf(n))} · code ${esc(c)}</div></div><button class="link">Change</button>`;
    $('.link', picked).onclick = () => { picked.classList.add('hidden'); input.closest('label').classList.remove('hidden'); input.value = ''; input.focus(); onPick(null); };
  };
  const draw = () => {
    list.innerHTML = items.map(([c, n], i) => `<div data-i="${i}" class="${i === sel ? 'sel' : ''}">${esc(n)}</div>`).join('');
    $$('[data-i]', list).forEach((el) => (el.onmousedown = (e) => { e.preventDefault(); const [c, n] = items[+el.dataset.i]; choose(c, n); }));
  };
  input.addEventListener('input', async () => {
    const words = input.value.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
    if (!words.length) { list.innerHTML = ''; items = []; return; }
    try {
      const all = await loadSchemes();
      items = all.filter(([, n]) => { const l = n.toLowerCase(); return words.every((w) => l.includes(w)); })
        .sort((a, b) => score(b[1]) - score(a[1]) || a[1].length - b[1].length).slice(0, 30);
      sel = 0; draw();
      if (!items.length) list.innerHTML = '<div class="muted">No fund matches that name</div>';
    } catch { list.innerHTML = '<div class="muted">Fund list needs internet the first time</div>'; }
  });
  input.addEventListener('keydown', (e) => {
    if (!items.length) return;
    if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, items.length - 1); draw(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); draw(); e.preventDefault(); }
    if (e.key === 'Enter') { const [c, n] = items[sel]; choose(c, n); e.preventDefault(); }
  });
}
function busy(btn, on, label) { btn.disabled = on; if (label) btn.textContent = label; }

function formMfTx(type) {
  let scheme = null;
  openModal(type === 'sell' ? 'Redeem units' : 'Add a purchase', `
    <div class="form">${pickerHTML}
      <div class="two"><label>Type<select name="type"><option value="buy">Purchase / lump sum</option><option value="sell">Redemption</option></select></label>
        <label>Date<input type="date" name="date" value="${Core.todayISO()}" max="${Core.todayISO()}"/></label></div>
      <div class="two"><label>Amount (₹)<input type="number" name="amount" min="1" step="0.01"/></label>
        <label>Units<input type="number" name="units" min="0" step="0.001" placeholder="Worked out from NAV"/></label></div>
      <div class="hint">Leave units empty to use that day's NAV. If your statement shows exact units, type them in.</div>
      <div class="foot"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Save</button></div></div>`, (root) => {
    $('[name=type]', root).value = type;
    mountPicker(root, (s) => (scheme = s));
    $('[data-close]', root).onclick = closeModal;
    $('[data-save]', root).onclick = async (e) => {
      const t = $('[name=type]', root).value, date = $('[name=date]', root).value;
      const amount = parseFloat($('[name=amount]', root).value);
      let units = parseFloat($('[name=units]', root).value);
      if (!scheme) return toast('Choose a fund first', true);
      if (!date || !(amount > 0)) return toast('Enter a date and an amount', true);
      busy(e.target, true, 'Saving…');
      try {
        const h = await ensureHist(scheme.schemeCode);
        const nav = Core.navOnOrAfter(h, date) || { date: h[h.length - 1][0], nav: h[h.length - 1][1] };
        if (!(units > 0)) units = Core.round(amount / nav.nav, 3);
        if (t === 'sell') {
          const held = lastSum.mf.find((x) => x.schemeCode === scheme.schemeCode);
          if (!held || held.units + 0.001 < units) { busy(e.target, false, 'Save'); return toast(`You hold ${held ? held.units.toFixed(3) : 0} units of this fund`, true); }
        }
        const info = state.cache.nav[scheme.schemeCode] || {};
        state.mfTx.push({ id: Core.uid(), schemeCode: scheme.schemeCode, schemeName: info.name || scheme.schemeName, category: info.category || '',
          type: t, date, navDate: nav.date, amount, nav: Core.round(amount / units, 4), units, source: 'manual' });
        save(); closeModal(); render(); toast('Saved');
      } catch (err) { busy(e.target, false, 'Save'); toast("Couldn't get the NAV. Check your internet.", true); }
    };
  });
}

function formSip(ex) {
  let scheme = ex ? { schemeCode: ex.schemeCode, schemeName: ex.schemeName } : null;
  openModal(ex ? 'Edit SIP' : 'New SIP', `
    <div class="form">${ex ? `<div class="picked"><div><b>${esc(short(ex.schemeName))}</b><div class="small muted">${esc(planOf(ex.schemeName))}</div></div></div>` : pickerHTML}
      <div class="two"><label>Monthly amount (₹)<input type="number" name="amount" min="100" step="100" value="${ex ? ex.amount : ''}"/></label>
        <label>Day of the month<input type="number" name="day" min="1" max="28" value="${ex ? ex.day : 5}"/></label></div>
      ${ex ? '<div class="hint">A new amount applies from the next instalment. Past ones stay as they were.</div>' : `
      <label>First instalment date<input type="date" name="start" value="${Core.todayISO()}" max="${Core.todayISO()}"/></label>
      <div class="hint">Already running this SIP? Pick the date of your first instalment and every month since then is filled in.</div>`}
      <div class="foot"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>${ex ? 'Save' : 'Add SIP'}</button></div></div>`, (root) => {
    if (!ex) mountPicker(root, (s) => (scheme = s));
    $('[data-close]', root).onclick = closeModal;
    $('[data-save]', root).onclick = async (e) => {
      const amount = parseFloat($('[name=amount]', root).value), day = parseInt($('[name=day]', root).value, 10);
      if (!scheme) return toast('Choose a fund first', true);
      if (!(amount > 0) || !(day >= 1 && day <= 28)) return toast('Enter an amount and a day from 1 to 28', true);
      if (ex) { ex.amount = amount; ex.day = day; save(); closeModal(); return render(); }
      const start = $('[name=start]', root).value;
      busy(e.target, true, 'Adding…');
      try {
        await ensureHist(scheme.schemeCode);
        const info = state.cache.nav[scheme.schemeCode] || {};
        state.sips.push({ id: Core.uid(), schemeCode: scheme.schemeCode, schemeName: info.name || scheme.schemeName, category: info.category || '', amount, day, startDate: start, endDate: null, skipped: [] });
        const added = Core.pendingSipTransactions(state, hist);
        state.mfTx.push(...added);
        save(); closeModal(); render();
        toast(added.length ? `SIP added with ${added.length} past instalment${added.length > 1 ? 's' : ''}` : 'SIP added');
      } catch { busy(e.target, false, 'Add SIP'); toast("Couldn't get the NAV history. Check your internet.", true); }
    };
  });
}

function fundDetail(code) {
  const h = lastSum.mf.find((x) => x.schemeCode === code);
  const txs = state.mfTx.filter((t) => t.schemeCode === code).sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!h && !txs.length) return;
  const name = h ? h.schemeName : txs[0].schemeName, H = hist[code];
  const r1 = Core.cagr(H, 1), r3 = Core.cagr(H, 3);
  openModal(`${esc(short(name))}<div class="small muted" style="font-weight:400;margin-top:2px">${esc((h?.category || '').replace(/^\w+ Scheme - /, ''))} · ${esc(planOf(name))}</div>`, `
    ${h ? `<div class="stats">
      <div><div class="k">Value</div><div class="v">${inr(h.value)}</div></div>
      <div><div class="k">Invested</div><div class="v">${inr(h.cost)}</div></div>
      <div><div class="k">Gain</div><div class="v ${cls(h.gain)}">${signed(h.gain)}</div></div>
      <div><div class="k">Your XIRR</div><div class="v ${cls(h.xirr)}">${pct(h.xirr, 1)}</div></div>
      <div><div class="k">Fund 1Y</div><div class="v ${cls(r1)}">${pct(r1, 1)}</div></div>
      <div><div class="k">Fund 3Y / yr</div><div class="v ${cls(r3)}">${pct(r3, 1)}</div></div></div>` : ''}
    <div class="panel-head"><h2>NAV</h2>${segHTML(['6M', '1Y', '3Y', '5Y', 'All'], ui.navRange, 'data-nr')}</div>
    <div class="chart" id="navChart"></div>
    <div class="panel-head" style="margin-top:18px"><h2>Transactions <span class="note" style="font-family:Plex,sans-serif">${txs.length}</span></h2>
      <div class="actions"><button class="btn" data-fnote>Note</button><button class="btn" data-fadd>${icon('plus')}Add entry</button><button class="btn" data-fswitch>Change fund</button><button class="btn danger" data-fdel>${icon('trash')}Delete fund</button></div></div>
    <table><thead><tr><th>Date</th><th>Type</th><th>Amount</th><th>NAV</th><th>Units</th><th></th></tr></thead><tbody>
    ${txs.map((t) => `<tr><td>${fmtDate(t.date)}</td><td>${t.type === 'sell' ? '<span class="tag warn">Redeemed</span>' : t.sipKey ? (t.source === 'sip' && !t.confirmed ? '<span class="tag warn" title="Added automatically; not yet confirmed by a CAS">SIP · assumed</span>' : '<span class="tag">SIP ✓</span>') : '<span class="tag">Purchase</span>'}</td>
      <td>${inr(t.amount)}</td><td>${nav4(t.nav)}</td><td>${units3(t.units)}</td><td><div class="row-actions"><button class="icon-btn" data-edit="${t.id}" title="Edit">${icon('edit')}</button><button class="icon-btn" data-del="${t.id}" title="Delete">${icon('trash')}</button></div></td></tr>`).join('')}
    </tbody></table>`, (root) => {
    const draw = () => {
      const from = rangeFrom(ui.navRange);
      const rows = (H || []).filter((r) => r[0] >= from).map(([date, nav]) => ({ date, nav }));
      const step = Math.max(1, Math.floor(rows.length / 500));
      lineChart($('#navChart', root), rows.filter((_, i) => i % step === 0 || i === rows.length - 1), [{ key: 'nav', label: 'NAV', color: 'var(--chart-1)', fill: true }], { height: 220, fmt: (v) => '₹' + (v >= 100 ? Math.round(v) : v.toFixed(1)), tipFmt: nav4 });
    };
    requestAnimationFrame(draw);
    $$('[data-nr]', root).forEach((b) => (b.onclick = () => { ui.navRange = b.dataset.nr; $$('[data-nr]', root).forEach((x) => x.classList.toggle('on', x === b)); draw(); }));
    $$('[data-edit]', root).forEach((b) => (b.onclick = () => formTxEdit(state.mfTx.find((x) => x.id === b.dataset.edit))));
    $('[data-fnote]', root).onclick = () => formNote({ code });
    $('[data-fadd]', root).onclick = () => formTxEdit({ schemeCode: code, schemeName: name, type: 'buy', date: Core.todayISO() }, true);
    $('[data-fswitch]', root).onclick = () => formSwitchFund(code, name);
    $('[data-fdel]', root).onclick = async () => {
      const sips = state.sips.filter((x) => x.schemeCode === code);
      if (!(await confirmBox(`Delete ${short(name)} and all ${txs.length} of its entries?` + (sips.length ? `\n\nIts SIP (${inr(sips[0].amount)} a month) will be deleted too.` : '') + '\n\nThis cannot be undone. Export a backup first if unsure.', 'Delete fund', true))) return;
      state.mfTx = state.mfTx.filter((x) => x.schemeCode !== code);
      state.sips = state.sips.filter((x) => x.schemeCode !== code);
      save(); closeModal(); render(); toast(`${short(name)} deleted`);
    };
    $$('[data-del]', root).forEach((b) => (b.onclick = async () => {
      const t = state.mfTx.find((x) => x.id === b.dataset.del);
      if (!(await confirmBox(`Delete the ${inr(t.amount)} entry from ${fmtDate(t.date)}?` + (t.sipKey ? '\n\nThis SIP month will be marked as skipped so it is not added again.' : ''), 'Delete', true))) return;
      if (t.sipKey) { const s = state.sips.find((x) => x.id === t.sipId); if (s) (s.skipped ||= []).push(t.sipKey); }
      state.mfTx = state.mfTx.filter((x) => x !== t); save(); render();
      if (state.mfTx.some((x) => x.schemeCode === code)) fundDetail(code); else closeModal();
    }));
  }, true);
}

// Edit (or add) a single entry of a fund
function formTxEdit(t, isNew = false) {
  if (!t) return;
  const back = () => fundDetail(t.schemeCode);
  openModal(`${isNew ? 'Add entry' : 'Edit entry'}<div class="small muted" style="font-weight:400;margin-top:2px">${esc(short(t.schemeName))}</div>`, `
    <div class="form">
      <div class="two"><label>Type<select name="type"><option value="buy">Purchase / SIP</option><option value="sell">Redemption</option></select></label>
        <label>Date<input type="date" name="date" value="${t.date}" max="${Core.todayISO()}"/></label></div>
      <div class="two"><label>Amount (₹)<input type="number" name="amount" min="0" step="0.01" value="${t.amount ?? ''}"/></label>
        <label>Units<input type="number" name="units" min="0" step="0.001" value="${t.units ?? ''}" placeholder="Worked out from NAV"/></label></div>
      <div class="hint">${t.sipKey ? 'This is an SIP instalment. Fix the amount or units here if they differ from your statement. ' : ''}Clear the units box to recalculate them from that day's NAV.</div>
      <div class="foot"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Save</button></div></div>`, (root) => {
    $('[name=type]', root).value = t.type || 'buy';
    $('[data-close]', root).onclick = back;
    $('[data-save]', root).onclick = async (e) => {
      const type = $('[name=type]', root).value, date = $('[name=date]', root).value;
      const amount = parseFloat($('[name=amount]', root).value);
      let units = parseFloat($('[name=units]', root).value);
      if (!date || !(amount > 0)) return toast('Enter a date and an amount', true);
      busy(e.target, true, 'Saving…');
      let navDate = t.navDate || date;
      if (!(units > 0)) {
        try {
          const h = await ensureHist(t.schemeCode);
          const n = Core.navOnOrAfter(h, date) || { date: h[h.length - 1][0], nav: h[h.length - 1][1] };
          units = Core.round(amount / n.nav, 3); navDate = n.date;
        } catch { busy(e.target, false, 'Save'); return toast("Couldn't get the NAV. Enter the units yourself.", true); }
      }
      const rec = { type, date, navDate, amount: Core.round(amount, 2), units: Core.round(units, 3), nav: Core.round(amount / units, 4) };
      if (isNew) state.mfTx.push({ id: Core.uid(), schemeCode: t.schemeCode, schemeName: t.schemeName, category: state.cache.nav[t.schemeCode]?.category || '', source: 'manual', ...rec });
      else Object.assign(state.mfTx.find((x) => x.id === t.id), rec, { edited: true });
      if (type === 'sell') {
        const units0 = state.mfTx.filter((x) => x.schemeCode === t.schemeCode).reduce((a, x) => a + (x.type === 'sell' ? -x.units : x.units), 0);
        if (units0 < -0.001) toast('Heads up: this fund now has more units sold than bought. Check the entries.', true);
      }
      save(); render(); back(); toast('Saved');
    };
  });
}

// Move a fund's entries (and its SIP) to a different scheme, e.g. when it was matched to the wrong plan
function formSwitchFund(code, name) {
  let pick = null;
  const n = state.mfTx.filter((x) => x.schemeCode === code).length;
  openModal(`Change fund<div class="small muted" style="font-weight:400;margin-top:2px">Now: ${esc(short(name))} · ${esc(planOf(name))}</div>`, `
    <div class="form">${pickerHTML}
      <div class="hint">All ${n} entries${state.sips.some((x) => x.schemeCode === code) ? ' and the SIP' : ''} move to the fund you pick. Amounts and units stay as they are; value and returns use the new fund's NAV.</div>
      <div class="foot"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Move entries</button></div></div>`, (root) => {
    mountPicker(root, (sch) => (pick = sch));
    $('[data-close]', root).onclick = () => fundDetail(code);
    $('[data-save]', root).onclick = async (e) => {
      if (!pick) return toast('Choose the correct fund first', true);
      const to = String(pick.schemeCode);
      if (to === code) return fundDetail(code);
      busy(e.target, true, 'Moving…');
      try { await ensureHist(to); } catch { busy(e.target, false, 'Move entries'); return toast("Couldn't get that fund's NAV history. Check your internet.", true); }
      const info = state.cache.nav[to] || {};
      const newName = info.name || pick.schemeName;
      state.mfTx.forEach((x) => { if (x.schemeCode === code) Object.assign(x, { schemeCode: to, schemeName: newName, category: info.category || '' }); });
      state.sips.forEach((x) => { if (x.schemeCode === code) Object.assign(x, { schemeCode: to, schemeName: newName, category: info.category || '' }); });
      save(); render(); fundDetail(to); toast(`Moved to ${short(newName)}`);
    };
  });
}

function formGoal(ex, emergency = false) {
  const em = emergency || ex?.kind === 'emergency';
  const g = ex || { id: null, kind: em ? 'emergency' : 'custom', name: em ? 'Emergency fund' : '', target: 0, by: Core.addYears(Core.todayISO(), em ? 1 : 3), ret: em ? 6 : 10, inflation: !em, inflationRate: 6, extraMonthly: 0, months: 6, links: {} };
  const vals = Core.assetValues(lastSum);
  const used = Core.linkedShare((state.goals || []).filter((x) => x.id !== g.id));
  const keys = Object.keys(vals).sort((a, b) => {
    const safe = (k) => /Debt|Fixed|Savings|Liquid|PPF|Bonds/i.test(vals[k].bucket + ' ' + vals[k].kind) ? 0 : 1;
    return em ? safe(a) - safe(b) : vals[b].value - vals[a].value;
  });
  openModal(ex ? `Edit ${esc(g.name)}` : em ? 'Emergency fund' : 'New goal', `
    <div class="form">
      ${em ? `<div class="two"><label>Your monthly expenses (₹)<input type="number" name="exp" min="0" step="500" value="${state.settings.monthlyExpense || ''}" placeholder="Rent, food, travel, bills"/></label>
        <label>Months to cover<select name="months">${[3, 6, 9, 12].map((m) => `<option ${m === (g.months || 6) ? 'selected' : ''}>${m}</option>`).join('')}</select></label></div>
        <div class="hint" id="emTarget"></div>`
      : `<div class="two"><label>Goal<input name="name" value="${esc(g.name)}" placeholder="e.g. New laptop, Trip to Japan"/></label>
        <label>Amount needed, in today's money (₹)<input type="number" name="target" min="0" step="1000" value="${g.target || ''}"/></label></div>`}
      <div class="two"><label>${em ? 'Build it by' : 'Target date'}<input type="date" name="by" value="${g.by}" min="${Core.todayISO()}"/></label>
        <label>Expected return a year (%)<input type="number" name="ret" min="0" max="20" step="0.5" value="${g.ret}"/></label></div>
      <div class="two"><label>Extra saving each month, outside SIPs (₹)<input type="number" name="extra" min="0" step="500" value="${g.extraMonthly || 0}"/></label>
        ${em ? '<div></div>' : `<label class="check-row"><input type="checkbox" name="infl" ${g.inflation ? 'checked' : ''}/> Adjust the target for 6% yearly inflation</label>`}</div>
      <div class="hint">${em ? 'A safe return (savings account, FD or liquid fund) is about 3–7%. ' : 'Equity funds have often returned 10–12% a year over long periods; use less for goals under 5 years away. '}SIPs on linked funds count automatically.</div>
      <div><div class="small" style="color:var(--ink-2);margin-bottom:6px">Holdings for this goal, and how much of each</div>
        <div class="link-list">${keys.map((k) => {
          const share = g.links?.[k] != null ? Math.round(g.links[k] * 100) : 0, other = Math.round((used[k] || 0) * 100);
          return `<div class="lr"><span><span>${esc(short(vals[k].name))}</span><span class="small muted"> · ${esc(vals[k].kind)} · ${inr(vals[k].value)}${other ? ` · ${other}% in other goals` : ''}</span></span>
            <span class="pctin"><input type="number" min="0" max="100" step="5" data-k="${k}" value="${share}"/>%</span></div>`;
        }).join('') || '<div class="muted small">Add holdings first, then link them here.</div>'}</div></div>
      <div class="foot"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Save goal</button></div></div>`, (root) => {
    $('[data-close]', root).onclick = closeModal;
    const emT = () => { const e = parseFloat($('[name=exp]', root)?.value) || 0, m = +$('[name=months]', root)?.value; $('#emTarget', root).textContent = e ? `Target: ${inr(e * m)} (${m} × ${inr(e)})` : 'Enter your monthly expenses to set the target.'; };
    if (em) { $('[name=exp]', root).oninput = emT; $('[name=months]', root).onchange = emT; emT(); }
    $('[data-save]', root).onclick = () => {
      const links = {};
      let over = null;
      $$('[data-k]', root).forEach((i) => { const v = Math.max(0, Math.min(100, parseFloat(i.value) || 0)); if (v) { links[i.dataset.k] = v / 100; if ((used[i.dataset.k] || 0) + v / 100 > 1.001) over = vals[i.dataset.k].name; } });
      if (over) return toast(`More than 100% of ${short(over)} is linked across goals`, true);
      const rec = { by: $('[name=by]', root).value, ret: parseFloat($('[name=ret]', root).value) || 0, extraMonthly: parseFloat($('[name=extra]', root).value) || 0, links };
      if (em) {
        const e = parseFloat($('[name=exp]', root).value) || 0, m = +$('[name=months]', root).value;
        if (!e) return toast('Enter your monthly expenses', true);
        state.settings.monthlyExpense = e;
        Object.assign(rec, { kind: 'emergency', name: 'Emergency fund', months: m, target: e * m, inflation: false });
      } else {
        const name = $('[name=name]', root).value.trim(), target = parseFloat($('[name=target]', root).value);
        if (!name || !(target > 0)) return toast('Give the goal a name and an amount', true);
        Object.assign(rec, { kind: 'custom', name, target, inflation: $('[name=infl]', root).checked, inflationRate: 6 });
      }
      if (!rec.by) return toast('Pick a date', true);
      state.goals ||= [];
      if (ex) Object.assign(ex, rec); else state.goals.push({ id: Core.uid(), ...rec });
      save(); closeModal(); view = 'goals'; render(); toast('Goal saved');
    };
  });
}

function formMix() {
  const cur = state.settings.targetMix || {};
  const now = Core.mixNow(state, lastSum, state.settings.mixSkipEmergency !== false);
  const tot = Object.values(now).reduce((a, b) => a + b, 0) || 1;
  const EX = {
    'Mostly large caps': { 'Large cap & index': 60, 'Flexi / multi cap': 15, 'Mid cap': 5, 'Small cap': 5, 'Debt & bonds': 10, Gold: 5 },
    'Balanced growth': { 'Large cap & index': 40, 'Flexi / multi cap': 20, 'Mid cap': 10, 'Small cap': 10, 'Debt & bonds': 15, Gold: 5 },
    'Keep what I have now': Object.fromEntries(Object.entries(now).map(([k, v]) => [k, Math.round((v / tot) * 100)])),
  };
  openModal('Target mix', `
    <div class="form">
      <div class="hint" style="margin:0">Pick a starting point, then adjust. The examples are only examples; choose what fits your goals and how much of a fall you can sit through.</div>
      <div class="actions">${Object.keys(EX).map((k) => `<button class="btn" data-ex="${esc(k)}">${esc(k)}</button>`).join('')}</div>
      <div class="link-list">${Core.CLASSES.map((c) => `<div class="lr"><span>${esc(c)} <span class="small muted">· now ${((now[c] / tot) * 100).toFixed(0)}%</span></span><span class="pctin"><input type="number" min="0" max="100" step="5" data-c="${esc(c)}" value="${cur[c] || 0}"/>%</span></div>`).join('')}</div>
      <div class="hint" id="mixSum"></div>
      <label class="check-row" style="padding:0"><input type="checkbox" id="mixEm" ${state.settings.mixSkipEmergency !== false ? 'checked' : ''}/> Leave out money set aside for my emergency fund</label>
      <div class="foot"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Save target</button></div></div>`, (root) => {
    const sum = () => { const t = $$('[data-c]', root).reduce((a, i) => a + (parseFloat(i.value) || 0), 0); $('#mixSum', root).innerHTML = t === 100 ? '<span class="pos">Adds up to 100%</span>' : `<span class="neg">Adds up to ${t}%. Make it 100%.</span>`; return t; };
    $$('[data-c]', root).forEach((i) => (i.oninput = sum)); sum();
    $$('[data-ex]', root).forEach((b) => (b.onclick = () => { const e = EX[b.dataset.ex]; $$('[data-c]', root).forEach((i) => (i.value = e[i.dataset.c] || 0)); sum(); }));
    $('[data-close]', root).onclick = closeModal;
    $('[data-save]', root).onclick = () => {
      if (Math.abs(sum() - 100) > 0.5) return toast('The target should add up to 100%', true);
      const t = {}; $$('[data-c]', root).forEach((i) => { const v = parseFloat(i.value) || 0; if (v) t[i.dataset.c] = v; });
      state.settings.targetMix = t; state.settings.mixSkipEmergency = $('#mixEm', root).checked;
      save(); closeModal(); render(); toast('Target saved');
    };
  });
}

function formNote(pre = {}) {
  const funds = lastSum.mf;
  openModal('Write a note', `
    <div class="form">
      <div class="two"><label>What are you doing?<select name="kind">${['Note', 'Start SIP', 'Stop SIP', 'Increase SIP', 'Buy', 'Sell', 'Switch', 'Hold'].map((k) => `<option ${k === pre.kind ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
        <label>Fund (optional)<select name="code"><option value="">None</option>${funds.map((f) => `<option value="${f.schemeCode}" ${f.schemeCode === pre.code ? 'selected' : ''}>${esc(short(f.schemeName))}</option>`).join('')}</select></label></div>
      <label>Why?<textarea name="text" rows="4" placeholder="e.g. Stopping the Tata SIP for 2 months to build the emergency fund first. Restart in Feb."></textarea></label>
      <div class="two"><label>Remind me to look back<select name="rev"><option value="182">In 6 months</option><option value="91">In 3 months</option><option value="365">In 1 year</option><option value="0">No reminder</option></select></label><div></div></div>
      <div class="foot"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Save note</button></div></div>`, (root) => {
    $('[data-close]', root).onclick = closeModal;
    $('[data-save]', root).onclick = () => {
      const text = $('[name=text]', root).value.trim();
      if (!text) return toast('Write a line on why', true);
      const rev = +$('[name=rev]', root).value;
      (state.journal ||= []).push({ id: Core.uid(), date: Core.todayISO(), kind: $('[name=kind]', root).value, code: $('[name=code]', root).value || null, text, revisit: rev ? Core.addDays(Core.todayISO(), rev) : null });
      save(); closeModal(); if (view === 'plan') render(); toast('Note saved');
    };
  });
}

function formAsset(ex) {
  const a = ex || { type: 'Fixed deposit' };
  const types = Object.entries(ASSET_TYPES).reduce((g, [k, v]) => ((g[v.group] ||= []).push(k), g), {});
  openModal(ex ? `Edit ${esc(a.name)}` : 'Add an asset', `
    <div class="form" id="af">
      <div class="two"><label>Type<select name="type">${Object.entries(types).map(([g, l]) => `<optgroup label="${esc(g)}">${l.map((t) => `<option ${t === a.type ? 'selected' : ''}>${esc(t)}</option>`).join('')}</optgroup>`).join('')}</select></label>
        <label>Name<input name="name" value="${esc(a.name || '')}" placeholder="e.g. SBI FD, Home in Coimbatore"/></label></div>
      <div id="af-fields"></div>
      <div class="two"><label>Owner<input name="owner" value="${esc(a.owner || '')}" placeholder="Me, or a family member"/></label>
        <label>Nominee / where the papers are<input name="notes" value="${esc(a.notes || '')}" placeholder="e.g. Nominee: Amma · bond in the blue file"/></label></div>
      <div class="foot"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Save</button></div></div>`, (root) => {
    const fields = () => {
      const t = $('[name=type]', root).value, def = ASSET_TYPES[t], m = def.method;
      const v = (k, d = '') => (ex && ex.type === t ? a[k] ?? d : d);
      const rate = v('rate', def.rate ?? '');
      const rateNote = def.rate != null ? `<div class="hint">Default is the current rate (${RATES_AS_OF}). Use the rate on your certificate or receipt: it stays fixed for its whole term.</div>` : '';
      const f = {
        deposit: `<div class="two"><label>Amount invested (₹)<input type="number" name="principal" value="${v('principal')}" min="0"/></label><label>Interest rate (% a year)<input type="number" name="rate" step="0.01" value="${rate}"/></label></div>
          <div class="two"><label>Start date<input type="date" name="start" value="${v('start', Core.todayISO())}"/></label><label>Maturity date<input type="date" name="maturity" value="${v('maturity')}"/></label></div>
          <div class="two"><label>Interest added<select name="compounding">${[[4, 'Quarterly'], [12, 'Monthly'], [2, 'Half-yearly'], [1, 'Yearly']].map(([n, l]) => `<option value="${n}" ${n === (v('compounding', def.compounding)) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          <label class="check-row"><input type="checkbox" name="payout" ${v('payout', def.payout) ? 'checked' : ''}/> Interest is paid out to my bank (not reinvested)</label></div>${rateNote}`,
        recurring: `<div class="two"><label>Balance now, from passbook / statement (₹)<input type="number" name="openAmt" value="${v('opening')?.amount ?? ''}" min="0"/></label><label>As on<input type="date" name="openDate" value="${v('opening')?.date ?? Core.todayISO()}"/></label></div>
          <div class="two"><label>Regular contribution (₹)<input type="number" name="planAmt" value="${v('plan')?.amount ?? ''}" min="0" placeholder="${t === 'EPF' ? 'Your share + employer share' : ''}"/></label><label>How often<select name="planEvery"><option value="month" ${v('plan')?.every !== 'year' ? 'selected' : ''}>Every month</option><option value="year" ${v('plan')?.every === 'year' ? 'selected' : ''}>Every year</option></select></label></div>
          <div class="two"><label>Interest rate (% a year)<input type="number" name="rate" step="0.01" value="${rate}"/></label><label>Maturity / lock-in ends (optional)<input type="date" name="maturity" value="${v('maturity')}"/></label></div>${rateNote}
          <div class="hint">Contributions are added from the "as on" date onwards. ${t === 'PPF' ? 'PPF credits interest once a year on the lowest monthly balance, so the estimate can differ slightly; update the balance from your passbook each April.' : ''}</div>`,
        appreciate: `<div class="two"><label>Bought for, incl. registration (₹)<input type="number" name="cost" value="${v('cost')}" min="0"/></label><label>Bought on<input type="date" name="date" value="${v('date', Core.todayISO())}"/></label></div>
          <div class="two"><label>Expected growth (% a year)<input type="number" name="rate" step="0.5" value="${rate}"/></label><label>Current market value, if you know it (₹)<input type="number" name="reval" min="0" placeholder="Leave empty to estimate"/></label></div>
          <div class="hint">Property prices vary a lot by area. A valuation, recent sale nearby or a bank estimate is better than a growth rate; update it once a year.</div>`,
        depreciate: `<div class="two"><label>Bought for (₹)<input type="number" name="cost" value="${v('cost')}" min="0"/></label><label>Bought on<input type="date" name="date" value="${v('date', Core.todayISO())}"/></label></div>
          <div class="two"><label>Loses value (% a year)<input type="number" name="rate" step="1" value="${rate}"/></label><div></div></div>`,
        grams: `<div class="two"><label>Weight (grams)<input type="number" name="grams" step="0.001" value="${v('grams')}" min="0"/></label><label>Paid (₹)<input type="number" name="cost" value="${v('cost')}" min="0"/></label></div>
          <div class="two"><label>Bought on<input type="date" name="date" value="${v('date', Core.todayISO())}"/></label><label>Adjust price by (%)<input type="number" name="premiumPct" step="0.5" value="${v('premiumPct', t.startsWith('Gold (coins') ? -8 : 0)}"/></label></div>
          <div class="hint">${t === 'Sovereign Gold Bond' ? 'Enter 1 g for each unit. SGBs also pay 2.5% a year interest to your bank, not shown here.' : 'Jewellery usually sells for less than the 24-carat rate (lower purity, making charges), so a negative adjustment is realistic. For 22K, use about −8%.'}</div>`,
        manual: `<div class="two"><label>Value now (₹)<input type="number" name="value" value="${v('value')}" min="0"/></label><label>Amount put in (₹, optional)<input type="number" name="cost" value="${v('cost')}" min="0"/></label></div>`,
      }[m];
      $('#af-fields', root).innerHTML = f;
    };
    fields();
    $('[name=type]', root).onchange = fields;
    $('[data-close]', root).onclick = closeModal;
    $('[data-save]', root).onclick = () => {
      const t = $('[name=type]', root).value, def = ASSET_TYPES[t];
      const g = (n) => $(`[name=${n}]`, root), num = (n) => { const x = parseFloat(g(n)?.value); return isNaN(x) ? null : x; };
      const name = g('name').value.trim() || t;
      const rec = { type: t, method: def.method, name, owner: g('owner').value.trim(), notes: g('notes').value.trim(), metal: def.metal };
      switch (def.method) {
        case 'deposit': Object.assign(rec, { principal: num('principal'), rate: num('rate'), start: g('start').value, maturity: g('maturity').value || null, compounding: +g('compounding').value, payout: g('payout').checked });
          if (!(rec.principal > 0) || rec.rate == null || !rec.start) return toast('Enter the amount, rate and start date', true); break;
        case 'recurring': {
          const od = g('openDate').value;
          if (!od) return toast('Enter the "as on" date for the balance', true);
          const nextStart = (d, every) => { const x = Core.parseISO(d); const n = new Date(x.getFullYear() + (every === 'year' ? 1 : 0), x.getMonth() + (every === 'year' ? 0 : 1), 1); return Core.toISO(new Date(n.getFullYear(), n.getMonth(), Math.min(x.getDate(), new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate()))); };
          Object.assign(rec, { rate: num('rate'), compounding: def.compounding, maturity: g('maturity').value || null, opening: num('openAmt') ? { amount: num('openAmt'), date: od } : null, plan: num('planAmt') ? { amount: num('planAmt'), every: g('planEvery').value, from: nextStart(od, g('planEvery').value), day: Core.parseISO(od).getDate() } : null, revals: [] });
          if (!rec.opening && !rec.plan) return toast('Enter the balance or a regular contribution', true); break;
        }
        case 'appreciate': Object.assign(rec, { cost: num('cost'), date: g('date').value, rate: num('rate') ?? 0, revals: ex && ex.method === 'appreciate' ? ex.revals || [] : [] });
          if (num('reval')) rec.revals = [...rec.revals, { date: Core.todayISO(), value: num('reval') }];
          if (!(rec.cost > 0)) return toast('Enter what you paid', true); break;
        case 'depreciate': Object.assign(rec, { cost: num('cost'), date: g('date').value, rate: num('rate') ?? 15 });
          if (!(rec.cost > 0)) return toast('Enter what you paid', true); break;
        case 'grams': Object.assign(rec, { grams: num('grams'), cost: num('cost') || 0, date: g('date').value, premiumPct: num('premiumPct') || 0 });
          if (!(rec.grams > 0)) return toast('Enter the weight in grams', true); break;
        default: {
          const v = num('value') ?? 0;
          const keepRevals = ex && ex.method === 'manual' ? ex.revals || [] : [];
          const cur = ex && ex.method === 'manual' ? Core.assetValue(ex).value : null;
          Object.assign(rec, { value: v, cost: num('cost'), revals: cur != null && Math.abs(cur - v) > 0.5 ? [...keepRevals, { date: Core.todayISO(), value: v }] : keepRevals });
        }
      }
      state.assets ||= [];
      if (ex) Object.assign(ex, rec); else state.assets.push({ id: Core.uid(), added: Core.todayISO(), ...rec });
      save(); closeModal(); view = 'networth'; render();
      if (def.method === 'grams' && !state.cache.metal) fetchMetals().then(() => { save(); render(); }).catch(() => {});
    };
  });
}

function formReval(a) {
  if (!a) return;
  const cur = Core.assetValue(a, Core.todayISO(), state.cache.metal || {});
  openModal(`Update ${esc(a.name)}`, `
    <div class="form"><div class="two"><label>${a.method === 'recurring' ? 'Balance from passbook / statement (₹)' : 'Value today (₹)'}<input type="number" name="v" value="${Math.round(cur.value)}" min="0"/></label><label>As on<input type="date" name="d" value="${Core.todayISO()}"/></label></div>
      <div class="hint">${a.method === 'appreciate' ? 'From here on the estimate grows from this value at ' + a.rate + '% a year.' : 'The latest value you enter is what counts.'}</div>
      ${(a.revals || []).length ? `<div class="small muted">Earlier: ${(a.revals || []).slice(-4).map((r) => `${fmtDate(r.date, false)} ${inr(r.value)}`).join(' · ')}</div>` : ''}
      <div class="foot"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Save</button></div></div>`, (root) => {
    $('[data-close]', root).onclick = closeModal;
    $('[data-save]', root).onclick = () => {
      const v = parseFloat($('[name=v]', root).value), d = $('[name=d]', root).value;
      if (!(v >= 0) || !d) return toast('Enter a value and date', true);
      if (a.method === 'recurring') { a.opening = { amount: v, date: d }; if (a.plan) { const x = Core.parseISO(d); const n = a.plan.every === 'year' ? new Date(x.getFullYear() + 1, x.getMonth(), 1) : new Date(x.getFullYear(), x.getMonth() + 1, 1); a.plan.from = Core.toISO(new Date(n.getFullYear(), n.getMonth(), Math.min(a.plan.day || x.getDate(), new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate()))); } a.revals = []; }
      else (a.revals ||= []).push({ date: d, value: v });
      if (a.method === 'manual') a.value = v;
      save(); closeModal(); render(); toast('Updated');
    };
  });
}

function formLoan(ex) {
  const l = ex || {};
  openModal(ex ? `Edit ${esc(l.name)}` : 'Add a loan', `
    <div class="form">
      <div class="two"><label>Type<select name="type">${LOAN_TYPES.map((t) => `<option ${t === l.type ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label>Name<input name="name" value="${esc(l.name || '')}" placeholder="e.g. SBI education loan"/></label></div>
      <div class="two"><label>Loan amount (₹)<input type="number" name="principal" value="${l.principal ?? ''}" min="0"/></label><label>Interest rate (% a year)<input type="number" name="rate" step="0.05" value="${l.rate ?? ''}"/></label></div>
      <div class="two"><label>Tenure (months)<input type="number" name="months" value="${l.months ?? ''}" min="1"/></label><label>First EMI date<input type="date" name="start" value="${l.start || Core.todayISO()}"/></label></div>
      <div class="two"><label>EMI (₹, optional)<input type="number" name="emi" value="${l.emi ?? ''}" placeholder="Worked out if empty"/></label><label>Outstanding per lender (₹, optional)<input type="number" name="override" value="${l.override ?? ''}" placeholder="Overrides the estimate"/></label></div>
      <div class="hint">For an education loan still in its moratorium, put the first EMI date in the future; the outstanding stays at the loan amount until then. Interest that builds up during the moratorium isn't added, so use "Outstanding per lender" for the exact figure; it stays fixed until you change it, so update it from your loan statement now and then.</div>
      <div class="foot"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Save</button></div></div>`, (root) => {
    $('[data-close]', root).onclick = closeModal;
    $('[data-save]', root).onclick = () => {
      const n = (k) => { const x = parseFloat($(`[name=${k}]`, root).value); return isNaN(x) ? null : x; };
      const rec = { type: $('[name=type]', root).value, name: $('[name=name]', root).value.trim() || $('[name=type]', root).value, principal: n('principal'), rate: n('rate') ?? 0, months: n('months'), start: $('[name=start]', root).value, emi: n('emi'), override: n('override') };
      if (!(rec.principal > 0) || !(rec.months > 0)) return toast('Enter the loan amount and tenure', true);
      state.loans ||= [];
      if (ex) Object.assign(ex, rec); else state.loans.push({ id: Core.uid(), ...rec });
      save(); closeModal(); view = 'networth'; render();
    };
  });
}

function formPolicy(ex) {
  const p = ex || { type: 'Term insurance', frequency: 'yearly' };
  const TYPES = ['Term insurance', 'Health insurance', 'Employer health cover', 'Life / endowment / ULIP', 'Vehicle insurance', 'Personal accident', 'Other'];
  openModal(ex ? `Edit ${esc(p.name)}` : 'Add a policy', `
    <div class="form">
      <div class="two"><label>Type<select name="type">${TYPES.map((t) => `<option ${t === p.type ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label>Name<input name="name" value="${esc(p.name || '')}" placeholder="e.g. HDFC Click 2 Protect"/></label></div>
      <div class="two"><label>Insurer<input name="insurer" value="${esc(p.insurer || '')}"/></label><label>Policy number<input name="number" value="${esc(p.number || '')}"/></label></div>
      <div class="two"><label>Cover / sum insured (₹)<input type="number" name="cover" value="${p.cover ?? ''}" min="0"/></label><label>Premium (₹)<input type="number" name="premium" value="${p.premium ?? ''}" min="0"/></label></div>
      <div class="two"><label>Paid<select name="frequency">${['yearly', 'half-yearly', 'quarterly', 'monthly'].map((f) => `<option ${f === p.frequency ? 'selected' : ''}>${f}</option>`).join('')}</select></label><label>Next premium due<input type="date" name="nextDue" value="${p.nextDue || ''}"/></label></div>
      <div class="two"><label>Policy started on (optional)<input type="date" name="since" value="${p.since || ''}"/></label><label>Policy ends / renews on<input type="date" name="renewal" value="${p.renewal || ''}"/></label></div>
      <label>Nominee<input name="nominee" value="${esc(p.nominee || '')}"/></label>
      <label>Notes (where the policy document is, agent contact)<input name="notes" value="${esc(p.notes || '')}"/></label>
      <div class="foot"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Save</button></div></div>`, (root) => {
    $('[data-close]', root).onclick = closeModal;
    $('[data-save]', root).onclick = () => {
      const g = (n) => $(`[name=${n}]`, root).value.trim(), n = (k) => { const x = parseFloat(g(k)); return isNaN(x) ? null : x; };
      const rec = { type: g('type'), name: g('name') || g('type'), insurer: g('insurer'), number: g('number'), cover: n('cover'), premium: n('premium'), frequency: g('frequency'), nextDue: g('nextDue') || null, since: g('since') || null, renewal: g('renewal') || null, nominee: g('nominee'), notes: g('notes') };
      state.policies ||= [];
      if (ex) Object.assign(ex, rec); else state.policies.push({ id: Core.uid(), ...rec });
      save(); closeModal(); view = 'insurance'; render();
    };
  });
}

// .ics file with the next year of dates, for Google Calendar / Outlook import
async function exportIcs() {
  const ev = Core.upcomingEvents(state, Core.todayISO(), 365);
  const dt = (d) => d.replace(/-/g, '');
  const escI = (t) => String(t).replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, ' ');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Money Hub//EN', 'CALSCALE:GREGORIAN'];
  ev.forEach((e) => {
    const next = Core.addDays(e.date, 1);
    lines.push('BEGIN:VEVENT', `UID:${e.key.replace(/[^\w:.-]/g, '')}@moneyhub`, `DTSTAMP:${dt(Core.todayISO())}T000000Z`, `DTSTART;VALUE=DATE:${dt(e.date)}`, `DTEND;VALUE=DATE:${dt(next)}`,
      `SUMMARY:${escI(e.title + (e.amount && !priv() ? ' (₹' + inrF.format(Math.round(e.amount)) + ')' : ''))}`, 'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', 'DESCRIPTION:Reminder', 'END:VALARM', 'END:VEVENT');
  });
  lines.push('END:VCALENDAR', '');
  // RFC 5545: fold lines longer than 75 octets (continuation lines start with a space), without splitting a UTF-8 character
  const enc = new TextEncoder();
  const fold = (line) => { const out = []; let cur = '', bytes = 0, limit = 75; for (const ch of line) { const b = enc.encode(ch).length; if (bytes + b > limit) { out.push(cur); cur = ' '; bytes = 1; limit = 75; } cur += ch; bytes += b; } out.push(cur); return out.join('\r\n'); };
  const p = await window.api.saveText(`money-hub-calendar-${Core.todayISO()}.ics`, lines.map(fold).join('\r\n'), 'ics', false);
  if (p) toast(`${ev.length} dates saved. Open the file to add them to your calendar.`);
}

function formStock(ex = {}) {
  const editing = !!ex.id;
  const m = (ex.symbol || '').match(/^(.*)\.(NS|BO)$/); const base = m ? m[1] : ex.symbol || '', suffix = m ? m[2] : null;
  openModal(editing ? 'Edit stock' : 'Add stock', `
    <div class="form">
      <div class="two"><label>Symbol<input name="sym" value="${esc(base || '')}" placeholder="e.g. INFY" style="text-transform:uppercase"/></label>
        <label>Exchange<select name="ex"><option value="NS">NSE</option><option value="BO">BSE</option><option value="US">US (NASDAQ / NYSE)</option></select></label></div>
      <div class="two"><label>Quantity<input type="number" name="qty" min="0" step="1" value="${ex.qty ?? ''}"/></label>
        <label id="avgLab">Average buy price (₹)<input type="number" name="avg" min="0" step="0.01" value="${ex.avgLocal ?? ex.avgPrice ?? ''}"/></label></div>
      <div class="two hidden" id="fxRow"><label>US$ to ₹ rate when you bought<input type="number" name="buyfx" step="0.01" value="${ex.buyFx ?? state.cache.fx?.USD?.toFixed(2) ?? ''}" placeholder="e.g. 83.5"/></label><div class="hint" style="align-self:end">Enter the price in US$. Your cost in rupees uses this rate, so currency moves show up in your gain.</div></div>
      <label>Buy date<input type="date" name="date" value="${ex.date || Core.todayISO()}" max="${Core.todayISO()}"/></label>
      <div class="foot"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Save</button></div></div>`, (root) => {
    if (suffix) $('[name=ex]', root).value = suffix; else if (ex.symbol) $('[name=ex]', root).value = 'US';
    const syncEx = () => { const us = $('[name=ex]', root).value === 'US'; $('#fxRow', root).classList.toggle('hidden', !us); $('#avgLab', root).firstChild.textContent = us ? 'Average buy price (US$)' : 'Average buy price (₹)'; };
    $('[name=ex]', root).onchange = syncEx; syncEx();
    $('[data-close]', root).onclick = closeModal;
    $('[data-save]', root).onclick = async (e) => {
      const exch = $('[name=ex]', root).value, sym = $('[name=sym]', root).value.trim().toUpperCase(), symbol = exch === 'US' ? sym : `${sym}.${exch}`;
      const qty = parseFloat($('[name=qty]', root).value), avgPrice = parseFloat($('[name=avg]', root).value), date = $('[name=date]', root).value;
      if (!sym || !(qty > 0) || !(avgPrice > 0)) return toast('Fill in the symbol, quantity and price', true);
      busy(e.target, true, 'Checking…');
      try { await fetchStock(symbol); } catch (err) { busy(e.target, false, 'Save'); return toast(err.message === 'no exchange rate' ? "Couldn't get the dollar rate. Check your internet." : `Couldn't find ${symbol}. Use the ${exch === 'US' ? 'US ticker, e.g. AAPL' : 'NSE/BSE ticker'}.`, true); }
      if (exch === 'US' && state.cache.prices[symbol]?.currency !== 'USD') { busy(e.target, false, 'Save'); return toast(`${symbol} isn't priced in US dollars. Only US-listed stocks are supported for now.`, true); }
      let rec = { symbol, name: state.cache.prices[symbol]?.name || sym, qty, avgPrice, date };
      if (exch !== 'US') rec = { ...rec, avgLocal: undefined, buyFx: undefined, currency: undefined };
      if (exch === 'US') {
        const bf = parseFloat($('[name=buyfx]', root).value) || state.cache.prices[symbol]?.fx;
        if (!(bf > 0)) { busy(e.target, false, 'Save'); return toast('Enter the US$ to ₹ rate when you bought', true); }
        rec = { ...rec, avgLocal: avgPrice, buyFx: bf, avgPrice: avgPrice * bf, currency: 'USD' };
      }
      if (editing) Object.assign(ex, rec); else state.stocks.push({ id: Core.uid(), ...rec });
      save(); closeModal(); render();
    };
  });
}

function formOther(ex = {}) {
  const editing = !!ex.id;
  const cats = ['Gold', 'Silver', 'Savings account', 'Fixed deposit', 'Liquid fund', 'Bonds', 'PPF / EPF', 'Crypto', 'Real estate', 'Other'];
  openModal(editing ? `Update ${esc(ex.name)}` : 'Add investment', `
    <div class="form">
      <div class="two"><label>Name<input name="name" value="${esc(ex.name || '')}" placeholder="e.g. Digital gold"/></label>
        <label>Type<select name="cat">${cats.map((c) => `<option ${c === ex.category ? 'selected' : ''}>${c}</option>`).join('')}</select></label></div>
      <div class="two"><label>Amount invested (₹)<input type="number" name="inv" min="0" step="0.01" value="${ex.invested ?? ''}"/></label>
        <label>Value today (₹)<input type="number" name="cur" min="0" step="0.01" value="${ex.currentValue ?? ''}" placeholder="Same as invested"/></label></div>
      <div class="two"><label>Invested on<input type="date" name="date" value="${ex.date || Core.todayISO()}" max="${Core.todayISO()}"/></label>
        <label>Note<input name="notes" value="${esc(ex.notes || '')}" placeholder="e.g. 2 g, 7.1% till 2028"/></label></div>
      <div class="foot"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Save</button></div></div>`, (root) => {
    $('[data-close]', root).onclick = closeModal;
    if (editing) setTimeout(() => $('[name=cur]', root).select(), 0);
    $('[data-save]', root).onclick = () => {
      const name = $('[name=name]', root).value.trim(), invested = parseFloat($('[name=inv]', root).value);
      let cur = parseFloat($('[name=cur]', root).value);
      if (!name || !(invested >= 0)) return toast('Enter a name and the amount invested', true);
      if (!(cur >= 0)) cur = invested;
      const rec = { name, category: $('[name=cat]', root).value, invested, currentValue: cur, date: $('[name=date]', root).value, notes: $('[name=notes]', root).value.trim(), updatedAt: Core.todayISO() };
      if (editing) Object.assign(ex, rec); else state.others.push({ id: Core.uid(), ...rec });
      save(); closeModal(); render();
    };
  });
}

// ---------- CAS import ----------
async function importCas() {
  const file = await window.api.casPick();
  if (!file) return;
  let res = await window.api.casParse(file.path, null);
  if (res.error === 'need-password') {
    res = await askCasPassword(file);
    if (!res) return;
  }
  if (res.error) return toast(res.message || "Couldn't read that PDF", true);
  casPreview(file, res);
}

function askCasPassword(file) {
  return new Promise((resolve) => {
    openModal('Unlock your statement', `
      <div class="form">
        <div class="muted">${esc(file.name)} is password-protected. CAMS and KFintech statements usually use your <b>PAN in capitals</b> (for example ABCDE1234F), or the password you set when requesting it.</div>
        <label>Password<input type="password" name="pw" autocomplete="off" spellcheck="false"/></label>
        <div class="hint" id="pwErr">Used only to open the file on this laptop. It is never saved.</div>
        <div class="foot"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Unlock</button></div></div>`, (root) => {
      const input = $('[name=pw]', root), btn = $('[data-save]', root);
      const go = async () => {
        if (!input.value) return;
        busy(btn, true, 'Reading…');
        const r = await window.api.casParse(file.path, input.value);
        if (r.error === 'wrong-password') {
          busy(btn, false, 'Unlock');
          $('#pwErr', root).innerHTML = '<span class="neg">That password didn\'t work. Check capitals and try again.</span>';
          input.select(); return;
        }
        input.value = '';
        resolve(r);
      };
      btn.onclick = go;
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      $('[data-close]', root).onclick = () => { closeModal(); resolve(null); };
    });
  });
}

function casPreview(file, parsed) {
  const held = {};
  state.mfTx.forEach((t) => { held[t.schemeCode] = (held[t.schemeCode] || 0) + 1; });
  const funds = parsed.funds;
  const chosen = new Set(funds.filter((f) => f.schemeCode).map((f) => f.isin));
  const row = (f, i) => {
    const inv = f.txns.reduce((a, t) => a + (t.type === 'buy' ? t.amount : 0), 0) || f.costValue || 0;
    const status = !f.schemeCode ? '<span class="tag warn">Not matched</span>'
      : held[f.schemeCode] ? `<span class="tag">Replaces ${held[f.schemeCode]} entr${held[f.schemeCode] > 1 ? 'ies' : 'y'}</span>` : '<span class="tag pos">New</span>';
    return `<tr>
      <td style="width:28px"><input type="checkbox" data-i="${i}" ${chosen.has(f.isin) ? 'checked' : ''} ${f.schemeCode ? '' : 'disabled'}></td>
      <td><div class="name">${esc(short(f.schemeName || f.name))}</div>
        <div class="meta">${f.schemeCode ? `${esc(planOf(f.schemeName || f.name))} · matched by ${f.matchedBy === 'isin' ? 'ISIN' : 'name, please check'}` : `${esc(f.name)} · <button class="link" data-match="${i}">Choose the fund</button>`}</div>
        <div class="match-slot" id="ms${i}"></div></td>
      <td>${f.summaryOnly ? 'Summary only' : f.txns.length}</td>
      <td>${units3(f.closingUnits ?? f.parsedUnits)} ${f.unitsMatch ? '' : `<div class="meta neg">we read ${units3(f.parsedUnits)}</div>`}</td>
      <td>${inr(inv)}</td><td>${status}</td></tr>`;
  };
  const draw = () => openModal(`Import from CAS<div class="small muted" style="font-weight:400;margin-top:2px">${esc(file.name)}${parsed.period ? ` · ${fmtDate(parsed.period.from)} to ${fmtDate(parsed.period.to)}` : ''}</div>`, `
    ${parsed.warnings.map((w) => `<div class="check watch"><div><div class="b">${esc(w)}</div></div></div>`).join('')}
    ${funds.some((f) => f.partial) ? '<div class="check watch"><div><div class="b">Some funds were bought before this statement starts. Their earlier units are added at the statement\'s NAV, so invested amount and returns for them will be rough. For exact numbers, download a CAS for the period "Since inception".</div></div></div>' : ''}
    ${funds.length ? `<table class="ptable"><thead><tr><th></th><th>Fund</th><th>Entries</th><th>Units</th><th>Invested</th><th>In Money Hub</th></tr></thead><tbody>${funds.map(row).join('')}</tbody></table>` : ''}
    <p class="small muted" style="margin:14px 0 0">Ticked funds are replaced by the statement's transactions. Your SIP setups stay, and their months are linked to the statement so nothing is counted twice. Check the units against your PDF before importing.</p>
    <div class="foot" style="margin-top:14px"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Import ${chosen.size} fund${chosen.size === 1 ? '' : 's'}</button></div>`, (root) => {
    $('[data-close]', root).onclick = closeModal;
    $$('[data-i]', root).forEach((cb) => (cb.onchange = () => { const f = funds[+cb.dataset.i]; cb.checked ? chosen.add(f.isin) : chosen.delete(f.isin); $('[data-save]', root).textContent = `Import ${chosen.size} fund${chosen.size === 1 ? '' : 's'}`; }));
    $$('[data-match]', root).forEach((b) => (b.onclick = () => {
      const i = +b.dataset.match, slot = $('#ms' + i, root);
      slot.innerHTML = `<div class="form" style="margin-top:8px">${pickerHTML}</div>`;
      mountPicker(slot, (sch) => { if (!sch) return; const f = funds[i]; f.schemeCode = sch.schemeCode; f.schemeName = sch.schemeName; f.matchedBy = 'you'; chosen.add(f.isin); draw(); });
      $('.scheme-q', slot).value = short(funds[i].name); $('.scheme-q', slot).dispatchEvent(new Event('input'));
    }));
    $('[data-save]', root).onclick = async (e) => {
      if (!chosen.size) return toast('Tick at least one fund', true);
      busy(e.target, true, 'Importing…');
      const codes = funds.filter((f) => chosen.has(f.isin) && f.schemeCode).map((f) => String(f.schemeCode));
      await pool(codes, 5, (c) => ensureHist(c).catch(() => null));
      if (!(await safetyCopy())) { busy(e.target, false, 'Import'); return; }
      const stats = Core.applyCas(state, parsed, [...chosen]);
      const added = Core.pendingSipTransactions(state, hist);
      state.mfTx.push(...added);
      save(); closeModal(); view = 'funds'; render();
      toast(`Imported ${stats.funds} fund${stats.funds === 1 ? '' : 's'} · ${stats.txns} entries` + (stats.sipLinked ? ` · ${stats.sipLinked} SIP months linked` : ''));
    };
  }, true);
  draw();
}

// ---------- automatic backups ----------
// Daily copy (auto) or a safety copy before something destructive. Returns true if a copy was written.
async function autoBackup(force = false, safety = false) {
  if (!force && state.settings.autoBackup === false) return false;
  const today = Core.todayISO();
  if (!force && state.settings.lastBackup === today) return true;
  if (!state.mfTx.length && !state.stocks.length && !state.others.length && !(state.goals || []).length && !(state.assets || []).length) return false;
  try {
    await window.api.backupRun(state, state.settings.backupDir || null, 30, today, safety);
    if (!safety) { state.settings.lastBackup = today; save(); }
    return true;
  } catch (e) { if (force) toast("Couldn't back up: " + (e.message || 'folder not available'), true); return false; }
}
// Before replacing or deleting data: take a safety copy, and ask before going on if that failed.
async function safetyCopy() {
  if (await autoBackup(true, true)) return true;
  return confirmBox("Money Hub couldn't save a safety copy first (the backup folder may be missing or offline). Continue anyway?", 'Continue without a copy', true);
}
async function paintBackups(main) {
  const dirEl = $('#bkDir', main); if (!dirEl) return;
  dirEl.textContent = state.settings.backupDir || (await window.api.backupDefaultDir()) + ' (default)';
  const list = await window.api.backupList(state.settings.backupDir || null);
  $('#bkList', main).innerHTML = list.length ? `<div class="small muted" style="margin-bottom:6px">${list.length} backup${list.length > 1 ? 's' : ''} in this folder</div>` + list.slice(0, 8).map((b) => `<div class="hbar" style="grid-template-columns:1fr auto auto"><span>${fmtDate(b.day)}${b.safety ? ` <span class="small muted">· safety copy ${b.time}</span>` : ''}</span><span class="small muted">${(b.bytes / 1024).toFixed(0)} KB</span><button class="btn" data-act="bk-restore" data-path="${esc(b.path)}" data-day="${b.day}">Restore</button></div>`).join('') : '<div class="small muted">No backups in this folder yet.</div>';
  bind($('#bkList', main));
}

// ---------- my rules ----------
function ruleContext() {
  const an = Analyzer.analyze({ state, sum: lastSum || Core.summary(state, hist), histories: hist, bench, benches });
  // market-only index of your funds (new money and withdrawals removed), drawdown from its 1-year high
  const ser = Core.mfSeries(state, hist).filter((r) => r.date >= Core.addYears(Core.todayISO(), -1));
  const allHist = ser.length && Object.keys(hist).length >= new Set(state.mfTx.map((t) => t.schemeCode)).size;
  const portDD = allHist && ser.length > 5 ? Core.drawdown(Core.flowIndex(ser), 366)?.fromPeak ?? null : null;
  let mixDrift = null;
  if (state.settings.targetMix) {
    const now = Core.mixNow(state, lastSum, state.settings.mixSkipEmergency !== false), tot = Object.values(now).reduce((a, b) => a + b, 0), t = state.settings.targetMix, ts = Object.values(t).reduce((a, b) => a + b, 0);
    if (tot) mixDrift = Math.max(...Core.CLASSES.map((c) => Math.abs((now[c] || 0) / tot - (t[c] || 0) / ts)));
  }
  return { niftyDD: bench?.hist?.length ? Core.drawdown(bench.hist).fromPeak : null, portDD, mixDrift, funds: an.funds.map((f) => ({ ...f, name: short(f.schemeName) })) };
}
function runRules() {
  if (!(state.rules || []).length) return [];
  const fired = Core.evaluateRules(state.rules, ruleContext());
  if (fired.length) save();
  fired.forEach((r) => notify('One of your rules applies now', `You wrote: "${r.text.slice(0, 140)}" ${r.status?.now ? '(' + r.status.now + ')' : ''}`, `rule:${r.id}:${r.firedAt}`));
  return fired;
}
const TRIGGERS = {
  'nifty-fall': { label: 'The Nifty 50 falls from its 1-year high by', unit: '%', def: 20 },
  'portfolio-fall': { label: 'My funds fall from their 1-year high by', unit: '%', def: 15 },
  'fund-behind': { label: 'A fund trails its own index (3-year, a year) by', unit: 'points', def: 3 },
  'mix-drift': { label: 'My mix drifts from my target by', unit: 'points', def: 10 },
  none: { label: 'No trigger: just keep it visible', unit: '', def: 0 },
};
const triggerText = (t) => (!t || t.type === 'none' ? 'Always shown' : `${TRIGGERS[t.type].label} ${t.pct ?? t.pts}${TRIGGERS[t.type].unit === '%' ? '%' : ' ' + TRIGGERS[t.type].unit}`);
function formRule(ex) {
  const r = ex || { trigger: { type: 'nifty-fall', pct: 20 } };
  openModal(ex ? 'Edit rule' : 'Write a rule for later', `
    <div class="form">
      <div class="hint" style="margin:0">Decide now, while you're calm, what you'll do when something happens. When it does, Money Hub shows you your own words.</div>
      <label>When<select name="type">${Object.entries(TRIGGERS).map(([k, v]) => `<option value="${k}" ${k === r.trigger?.type ? 'selected' : ''}>${v.label}${v.unit ? '…' : ''}</option>`).join('')}</select></label>
      <label id="thrWrap">Amount<input type="number" name="thr" step="1" min="1" value="${r.trigger?.pct ?? r.trigger?.pts ?? 20}"/></label>
      <label>I will…<textarea name="text" rows="3" placeholder="e.g. Keep every SIP running and put an extra ₹2,000 into the large cap fund. Not check the app daily.">${esc(r.text || '')}</textarea></label>
      <div class="foot"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Save rule</button></div></div>`, (root) => {
    const sync = (changed) => { const t = $('[name=type]', root).value; $('#thrWrap', root).classList.toggle('hidden', t === 'none'); $('#thrWrap', root).firstChild.textContent = TRIGGERS[t].unit === '%' ? 'By how much (%)' : 'By how many points'; if (changed || !ex) $('[name=thr]', root).value = TRIGGERS[t].def; };
    $('[name=type]', root).onchange = () => sync(true); sync(false); if (ex) $('[name=thr]', root).value = r.trigger?.pct ?? r.trigger?.pts ?? TRIGGERS[r.trigger?.type || 'none'].def;
    $('[data-close]', root).onclick = closeModal;
    $('[data-save]', root).onclick = () => {
      const type = $('[name=type]', root).value, v = parseFloat($('[name=thr]', root).value), text = $('[name=text]', root).value.trim();
      if (!text) return toast('Write what you will do', true);
      if (type !== 'none' && !(v > 0)) return toast('Enter how much', true);
      const trigger = type === 'none' ? { type } : TRIGGERS[type].unit === '%' ? { type, pct: v } : { type, pts: v };
      state.rules ||= [];
      const same = ex && JSON.stringify(ex.trigger) === JSON.stringify(trigger);
      if (ex) Object.assign(ex, { text, trigger, active: same ? ex.active : false }); else state.rules.push({ id: Core.uid(), created: Core.todayISO(), text, trigger });
      runRules(); save(); closeModal(); render();
    };
  });
}

// ---------- family info sheet (PDF) ----------
async function familySheet() {
  const s = lastSum, nw = Core.netWorth(state, s), today = Core.todayISO();
  const r = (n) => ((n || 0) < 0 ? '−₹' : '₹') + inrF.format(Math.abs(Math.round(n || 0)));
  const h = (x) => esc(x == null ? '' : String(x));
  const rows = (head, list) => list.length ? `<table><tr>${head.map((x) => `<th>${x}</th>`).join('')}</tr>${list.map((c) => `<tr>${c.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</table>` : '<p class="none">None</p>';
  const folios = state.folios || {};
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Money Hub family sheet</title><style>
    body{font:11pt Georgia,serif;color:#222;margin:0} h1{font-size:22pt;margin:0 0 4px} h2{font-size:13pt;margin:22px 0 6px;border-bottom:1px solid #c4552b;padding-bottom:3px;color:#9b3a1e}
    .sub{color:#666;font:9.5pt Arial,sans-serif} table{width:100%;border-collapse:collapse;font:9.5pt Arial,sans-serif} th{text-align:left;color:#666;font-weight:normal;border-bottom:1px solid #ccc;padding:4px 6px} td{border-bottom:1px solid #eee;padding:5px 6px;vertical-align:top}
    .box{border:1px solid #ddd;border-radius:6px;padding:10px 12px;font:10pt Arial,sans-serif;background:#faf6ef} .none{color:#888;font:9.5pt Arial,sans-serif}</style></head><body>
    <h1>If you need to find my money</h1><div class="sub">Prepared with Money Hub on ${fmtDate(today)}. Values are estimates as of this date. Keep this somewhere safe.</div>
    <h2>Summary</h2><div class="box">Net worth about <b>${r(nw.net)}</b>: investments ${r(nw.investments)}, other assets ${r(nw.physical)}, loans ${r(nw.debt)}.</div>
    <h2>Mutual funds</h2><p class="sub">Contact the fund house (AMC) or the registrar (CAMS / KFintech) with the folio number and a death certificate to transmit units to the nominee. A consolidated statement (CAS) from camsonline.com lists every folio.</p>
    ${rows(['Fund', 'Fund house', 'Folio', 'Units', 'Value'], s.mf.map((m) => [h(m.schemeName), h(m.house), h(folios[m.schemeCode] || 'see CAS'), m.units.toFixed(3), r(m.value)]))}
    <h2>Stocks</h2>${rows(['Company', 'Symbol', 'Quantity', 'Value'], s.st.map((x) => [h(x.name), h(x.symbol), x.qty, r(x.value)]))}
    <h2>Deposits, savings, property and other assets</h2>${rows(['What', 'Type', 'Owner', 'Value (approx.)', 'Matures', 'Nominee / where the papers are'], [...nw.items.map((i) => [h(i.a.name), h(i.a.type), h(i.a.owner || 'Me'), r(i.value), i.a.maturity ? fmtDate(i.a.maturity) : '', h(i.a.notes)]), ...s.ot.map((o) => [h(o.name), h(o.category), 'Me', r(o.value), '', h(o.notes)])])}
    <h2>Loans</h2>${rows(['Loan', 'Type', 'Outstanding', 'EMI', 'Ends'], nw.loans.map((l) => [h(l.l.name), h(l.l.type), r(l.outstanding), r(l.emi), l.left ? l.left + ' months left' : 'Closed']))}
    <h2>Insurance</h2><p class="sub">To claim on a life policy, the nominee contacts the insurer with the policy number and a death certificate.</p>${rows(['Policy', 'Type', 'Insurer', 'Policy no.', 'Cover', 'Nominee', 'Notes'], (state.policies || []).map((p) => [h(p.name), h(p.type), h(p.insurer), h(p.number), r(p.cover), h(p.nominee), h(p.notes)]))}
    <h2>SIPs running</h2>${rows(['Fund', 'Amount', 'Date each month'], state.sips.filter((x) => !x.endDate).map((x) => [h(x.schemeName), r(x.amount), ordinal(x.day)]))}
    <h2>Notes</h2><div class="box" style="min-height:80px">Bank accounts, insurance policies, password manager and anything else to know:</div>
    </body></html>`;
  const p = await window.api.savePdf(html, `money-hub-family-sheet-${today}.pdf`);
  if (p) toast('Saved. Keep it somewhere safe, and tell someone you trust where it is.');
}

// ---------- exports ----------
const csv = (rows) => rows.map((r) => r.map((c) => { let v = c == null ? '' : String(c); if (typeof c === 'string' && /^[=+\-@\t\r]/.test(v) && isNaN(+v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',')).join('\r\n');
async function exportTransactions() {
  const rows = [['Date', 'Asset type', 'Name', 'Scheme code / symbol', 'Type', 'Amount (INR)', 'Units / qty', 'Price / NAV', 'Source']];
  [...state.mfTx].sort((a, b) => (a.date < b.date ? -1 : 1)).forEach((t) => rows.push([t.date, 'Mutual fund', state.cache.nav[t.schemeCode]?.name || t.schemeName, t.schemeCode, t.type === 'sell' ? 'Redemption' : t.sipKey ? 'SIP' : 'Purchase', t.amount.toFixed(2), t.units, t.nav, t.source === 'sip' && !t.confirmed ? 'auto (unconfirmed)' : t.source]));
  state.stocks.forEach((x) => rows.push([x.date, 'Stock', x.name, x.symbol, 'Holding', (x.qty * x.avgPrice).toFixed(2), x.qty, x.avgPrice, 'manual']));
  state.others.forEach((x) => rows.push([x.date, x.category, x.name, '', 'Holding', x.invested.toFixed(2), '', '', 'manual']));
  const p = await window.api.saveText(`money-hub-transactions-${Core.todayISO()}.csv`, csv(rows));
  if (p) toast('Transactions exported');
}
async function exportGains() {
  const all = Core.realisedAll(state);
  if (!all.length) return toast('No redemptions yet, so there are no capital gains to report.');
  const fys = [...new Set(all.map((r) => Core.fyRange(r.date).label))].sort().reverse();
  const pick = fys.length === 1 ? fys[0] : await new Promise((res) => openModal('Capital gains report', `<div class="form"><label>Financial year<select name="fy">${fys.map((f) => `<option>${f}</option>`).join('')}</select></label>
    <div class="hint">Sales are matched to purchases first-in-first-out, as the tax rules require.</div>
    <div class="foot"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Export</button></div></div>`, (root) => {
      $('[data-close]', root).onclick = () => { closeModal(); res(null); };
      $('[data-save]', root).onclick = () => { const v = $('[name=fy]', root).value; closeModal(); res(v); };
    }));
  if (!pick) return;
  const use = all.filter((r) => Core.fyRange(r.date).label === pick);
  const rows = [['Fund', 'Scheme code', 'Type', 'Bought on', 'Sold on', 'Days held', 'Units', 'Cost (INR)', 'Sale value (INR)', 'Gain (INR)', 'Term']];
  use.forEach((r) => rows.push([r.name, r.code, r.equity ? 'Equity-oriented' : 'Debt / other', r.buyDate, r.date, r.days, r.units.toFixed(3), r.cost.toFixed(2), r.proceeds.toFixed(2), r.gain.toFixed(2), r.term]));
  const eq = use.filter((r) => r.equity), lt = eq.filter((r) => r.term === 'Long-term').reduce((a, r) => a + r.gain, 0), st = eq.filter((r) => r.term === 'Short-term').reduce((a, r) => a + r.gain, 0);
  rows.push([]); rows.push(['Equity long-term total', '', '', '', '', '', '', '', '', lt.toFixed(2)]); rows.push(['Equity short-term total', '', '', '', '', '', '', '', '', st.toFixed(2)]);
  if (use.some((r) => !r.equity)) rows.push(['Debt / other funds: gains on units bought after 1 Apr 2023 are taxed at your slab rate; older units follow earlier rules. Check these rows with your CAS.']);
  rows.push(['Note: FIFO matching. Cost includes stamp duty. Grandfathering for units bought before 1 Feb 2018 is not applied. Check against your CAS capital-gains statement before filing.']);
  const p = await window.api.saveText(`capital-gains-${pick.replace(/\s+/g, '-')}.csv`, csv(rows));
  if (p) toast(`${pick} capital gains exported`);
}

// ---------- reminders (Windows notifications) ----------
function notify(title, body, key) {
  if (state.settings.notify === false) return false;
  state.settings.notified ||= {};
  if (key && state.settings.notified[key]) return false;
  try {
    const n = new Notification(title, { body: priv() ? body.replace(/(₹|Rs\.?|INR)\s?[\d,.]+(\s?(k|lakh|L|cr|crore))?/gi, '₹ ••••') : body, silent: false });
    n.onclick = () => { window.api.show(); if (key && key.startsWith('review:')) { view = 'review'; ui.month = key.slice(7); render(); } };
  } catch { return false; }
  if (key) { state.settings.notified[key] = Core.todayISO(); save(); }
  return true;
}
function takeSnapshot() {
  const s = Core.summary(state, hist);
  if (!s.value && !(state.assets || []).length) return;
  state.snapshots ||= {};
  const nw = Core.netWorth(state, s);
  state.snapshots[Core.todayISO().slice(0, 7)] = { value: Math.round(s.value), invested: Math.round(s.invested), assets: Math.round(nw.assets), debt: Math.round(nw.debt), net: Math.round(nw.net), at: Core.todayISO() };
  save();
}
function checkReminders() {
  takeSnapshot();
  autoBackup();
  try { runRules(); } catch { /* rules need data; skip */ }
  if (state.settings.notify === false) return;
  const today = Core.todayISO();
  if (today.slice(8) <= '05') { const d = new Date(); const pm = new Date(d.getFullYear(), d.getMonth() - 1, 1); const ym = `${pm.getFullYear()}-${String(pm.getMonth() + 1).padStart(2, '0')}`;
    if (state.mfTx.length) notify(`Your ${pm.toLocaleDateString('en-IN', { month: 'long' })} review is ready`, 'Two minutes: what you put in, what the market did, and anything to do this month.', `review:${ym}`); }
  // forget keys older than 400 days
  for (const [k, d] of Object.entries(state.settings.notified || {})) if (!k.startsWith('goal:') && Core.daysBetween(d, today) > 400) delete state.settings.notified[k];
  for (const sp of state.sips) {
    const next = Core.nextSipDate(sp, today);
    if (next && Core.daysBetween(today, next) === 1) notify('SIP goes out tomorrow', `₹${inrF.format(sp.amount)} for ${short(sp.schemeName)} on ${fmtDate(next, false)}. Keep the balance in your bank so it doesn't bounce.`, `sipdue:${sp.id}:${next}`);
  }
  for (const e of state.journal || []) if (e.revisit && e.revisit <= today) notify('Time to look back on a decision', `On ${fmtDate(e.date, false)} you wrote: "${e.text.slice(0, 120)}${e.text.length > 120 ? '…' : ''}" Was it the right call?`, `journal:${e.id}`);
  for (const e of Core.upcomingEvents(state, today, 31)) {
    const dd = Core.daysBetween(today, e.date);
    if (e.kind === 'maturity' && (dd === 30 || dd === 7 || dd === 1)) notify(e.title + (dd === 1 ? ' tomorrow' : ` in ${dd} days`), 'Decide now where the money goes next, so it doesn\'t sit idle or auto-renew at a lower rate.', `${e.key}:${dd}`);
    if (e.kind === 'emi' && dd === 2) notify(`${e.title} in 2 days`, `₹${inrF.format(Math.round(e.amount))} will be debited. Keep the balance ready.`, e.key);
    if (e.kind === 'premium' && (dd === 7 || dd === 1)) notify(e.title + (dd === 1 ? ' due tomorrow' : ' due in a week'), e.amount ? `₹${inrF.format(Math.round(e.amount))}. A missed premium can let the policy lapse.` : 'Check the renewal.', `${e.key}:${dd}`);
    if (e.kind === 'tax' && dd === 0) notify('Money deadline', e.title, e.key);
  }
  const sum = Core.summary(state, hist);
  for (const g of state.goals || []) {
    const st = Core.goalStatus(g, state, sum, today);
    if (st.status === 'reached') notify(`Goal reached: ${g.name}`, `You've got ₹${inrF.format(Math.round(st.target))} set aside. Well done.`, `goal:${g.id}`);
  }
  const an = Analyzer.analyze({ state, sum, histories: hist, bench, benches });
  const md = today.slice(5);
  if (md >= '02-15' && md <= '03-25' && an.tax.harvest > 5000) notify('Tax-free gains window closes 31 March', `You can book about ₹${inrF.format(Math.round(an.tax.harvest))} of long-term gains tax-free this financial year. Open Money Hub → Analyzer to see how.`, `harvest:${an.tax.fy.label}`);
  const dd = bench?.hist ? Core.drawdown(bench.hist) : null;
  if (dd && dd.fromPeak < -0.1) notify('Markets are down from their high', `The Nifty 50 is ${Math.round(-dd.fromPeak * 100)}% below its 1-year high. Your SIPs are buying more units for the same money. Stopping them now is the most common costly mistake.`, `fall:${today.slice(0, 7)}`);
}

// ---------- spreadsheet import ----------
async function sheetTemplate() {
  const rows = [['Date', 'Fund', 'Type', 'Amount', 'Units'], ['05-09-2024', 'Canara Robeco Large Cap Fund - Direct Plan - Growth', 'SIP', '3000', ''], ['10-10-2025', '118269', 'Redemption', '5000', '62.5'], ['01-11-2025', 'INF277K010X3', 'Purchase', '10000', '']];
  const p = await window.api.saveText('money-hub-import-template.csv', csv(rows));
  if (p) toast('Template saved. Fund can be the full name, AMFI scheme code or ISIN; units are optional.');
}
async function importSheet() {
  let f;
  try { f = await window.api.openText('Choose a CSV exported from Excel / Google Sheets', ['csv', 'txt']); } catch (e) { return toast(e.message, true); }
  if (!f) return;
  const { items, problems } = Core.readSheet(Core.parseCSV(f.text));
  if (!items.length) return toast(problems[0] || 'No rows found', true);
  const groups = {};
  items.forEach((it) => (groups[it.fund] ||= { key: it.fund, items: [] }).items.push(it));
  const list = Object.values(groups);
  let all = []; try { all = await loadSchemes(); } catch { /* offline */ }
  const isins = list.map((g) => g.key.toUpperCase()).filter((k) => /^INF[A-Z0-9]{9}$/.test(k));
  const byIsin = isins.length ? await window.api.isinLookup(isins) : {};
  const norm = (x) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  for (const g of list) {
    const k = g.key.trim();
    let m = /^\d{5,6}$/.test(k) ? all.find(([c]) => c === k) : byIsin[k.toUpperCase()] || all.find(([, n]) => norm(n) === norm(k));
    if (!m && k.length > 8) { const w = norm(k).split(' ').filter((x) => x.length > 2); m = all.filter(([, n]) => w.every((x) => norm(n).includes(x))).sort((a, b) => a[1].length - b[1].length)[0]; }
    if (m) { g.code = String(m[0]); g.name = m[1]; }
  }
  sheetPreview(f.name, list, problems);
}
function sheetPreview(file, list, problems) {
  const held = new Set(state.mfTx.map((t) => t.schemeCode));
  const draw = () => openModal(`Import from spreadsheet<div class="small muted" style="font-weight:400;margin-top:2px">${esc(file)} · ${list.reduce((a, g) => a + g.items.length, 0)} rows</div>`, `
    ${problems.length ? `<div class="check watch"><div><div class="b">${esc(problems.slice(0, 3).join(' · '))}${problems.length > 3 ? ` and ${problems.length - 3} more` : ''}</div></div></div>` : ''}
    <table class="ptable"><thead><tr><th></th><th>In your sheet → matched fund</th><th>Rows</th><th>Amount</th><th>Status</th></tr></thead><tbody>
    ${list.map((g, i) => `<tr><td></td><td><div class="small muted">${esc(g.key)}</div><div class="name">${g.code ? esc(short(g.name)) : `<button class="link" data-pick="${i}">Choose the fund</button>`}</div><div class="match-slot" id="sm${i}"></div></td>
      <td>${g.items.length}</td><td>${inr(g.items.reduce((a, x) => a + (x.type === 'sell' ? -x.amount : x.amount), 0))}</td>
      <td>${!g.code ? '<span class="tag warn">Not matched</span>' : held.has(g.code) ? '<span class="tag">Adds to existing</span>' : '<span class="tag pos">New</span>'}</td></tr>`).join('')}
    </tbody></table>
    <label class="check-row" style="padding:12px 0 0"><input type="checkbox" id="shReplace"/> Replace what Money Hub already has for these funds (otherwise rows are added)</label>
    <p class="small muted" style="margin:8px 0 0">Rows without units get them from that day's NAV. Unmatched funds are skipped.</p>
    <div class="foot" style="margin-top:12px"><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Import</button></div>`, (root) => {
    $('[data-close]', root).onclick = closeModal;
    $$('[data-pick]', root).forEach((b) => (b.onclick = () => {
      const i = +b.dataset.pick, slot = $('#sm' + i, root);
      slot.innerHTML = `<div class="form" style="margin-top:6px">${pickerHTML}</div>`;
      mountPicker(slot, (sch) => { if (!sch) return; list[i].code = String(sch.schemeCode); list[i].name = sch.schemeName; draw(); });
      $('.scheme-q', slot).value = list[i].key; $('.scheme-q', slot).dispatchEvent(new Event('input'));
    }));
    $('[data-save]', root).onclick = async (e) => {
      const use = list.filter((g) => g.code);
      if (!use.length) return toast('Match at least one fund', true);
      busy(e.target, true, 'Importing…');
      if (!(await safetyCopy())) { busy(e.target, false, 'Import'); return; }
      await pool([...new Set(use.map((g) => g.code))], 5, (c) => ensureHist(c).catch(() => null));
      const replace = $('#shReplace', root).checked;
      let added = 0, skipped = 0, dupes = 0;
      for (const g of use) {
        if (replace) state.mfTx = state.mfTx.filter((t) => t.schemeCode !== g.code);
        const h = hist[g.code], info = state.cache.nav[g.code] || {};
        for (const it of g.items) {
          let units = it.units, navDate = it.date;
          if (!(units > 0)) { const n = h && Core.navOnOrAfter(h, it.date); if (!n || Core.daysBetween(it.date, n.date) > 7) { skipped++; continue; } units = Core.round(it.amount / n.nav, 3); navDate = n.date; }
          if (!replace && state.mfTx.some((t) => t.schemeCode === g.code && t.date === it.date && t.type === it.type && Math.abs(t.amount - it.amount) < 1)) { dupes++; continue; }
          state.mfTx.push({ id: Core.uid(), schemeCode: g.code, schemeName: info.name || g.name, category: info.category || '', type: it.type, date: it.date, navDate, amount: Core.round(it.amount, 2), units: Core.round(units, 3), nav: Core.round(it.amount / units, 4), source: 'sheet' });
          added++;
        }
      }
      save(); closeModal(); view = 'funds'; render();
      toast(`Added ${added} entr${added === 1 ? 'y' : 'ies'}` + (skipped ? ` · ${skipped} skipped (no NAV near that date; add units in the sheet)` : '') + (dupes ? ` · ${dupes} already in Money Hub` : ''));
    };
  }, true);
  draw();
}

// ---------- privacy ----------
function setPrivacy(on) {
  state.settings.privacy = on; save();
  paintPrivacy(); render();
  if (!$('#modal').classList.contains('hidden')) closeModal();
}
function paintPrivacy() {
  const b = $('#privBtn'); if (!b) return;
  b.innerHTML = `${icon(priv() ? 'eyeoff' : 'eye')}${priv() ? 'Show amounts' : 'Hide amounts'}<span class="kbd">Ctrl H</span>`;
  b.classList.toggle('on', priv());
}

// ---------- what's new (shown once after an update) ----------
const CHANGELOG = [
  ['3.4', 'Tax page and spreadsheet import', ['Tax: gains booked this tax year, tax-free limit left, and tax-saving investments under Section 123 (was 80C) and 126 (was 80D).', 'Import transactions from an Excel / Google Sheets CSV, with a template.']],
  ['3.3', 'Find things faster', ['Press Ctrl+K to jump to any page, fund, asset or action.', 'A getting-started checklist on the Portfolio page.', 'This "What\'s new" note after each update.']],
  ['3.2', 'Rules for hard times', ['Plan & journal → My rules: write what you\'ll do if markets fall; Money Hub shows your own words when it happens.', 'Net worth shows your mix across everything (equity, debt, gold, property, cash).', 'US stocks, priced in rupees.']],
  ['3.1', 'Calendar and insurance', ['Calendar: every SIP, EMI, maturity, premium and tax deadline in one list, with export to Google Calendar.', 'Insurance: term, health and other policies with premium reminders.', 'How quickly you could reach your money in an emergency.']],
  ['3.0', 'Your whole net worth', ['Net worth page: FDs, PPF/EPF, NSC/KVP, gold by grams at live prices, property, vehicles, cash and loans.', 'A "For my family" PDF listing where everything is.', 'Automatic daily backups with one-click restore, and a "can you trust these numbers?" check.']],
  ['2.7', 'Monthly review and planning', ['Monthly review with a to-do list and one idea to learn.', 'Target mix that tells you where new money should go, and a decision journal.', 'CSV export and a capital-gains report for tax filing.']],
  ['2.6', 'Fairer comparisons', ['Each fund is compared with an index fund for its own category.', 'SIP instalments marked "assumed" until a CAS confirms them.', 'Windows reminders and start-with-Windows.']],
  ['2.5', 'Goals', ['Goals with on-track status, and an emergency fund measured in months of expenses.']],
];
const modalOpen = () => !$('#modal').classList.contains('hidden') || !$('#confirm').classList.contains('hidden');
function whatsNew(force = false) {
  if (!force && modalOpen()) { setTimeout(whatsNew, 5000); return; } // never replace a form the user is filling in
  const seen = state.settings.seenVersion;
  const hasData = state.mfTx.length || state.stocks.length || (state.assets || []).length || state.others.length;
  window.api.version().then((v) => {
    if (!force && (!hasData || seen === v)) { if (seen !== v) { state.settings.seenVersion = v; save(); } return; }
    const newer = CHANGELOG.filter(([ver]) => force || !seen || cmpVer(ver, seen) > 0);
    if (!newer.length) { state.settings.seenVersion = v; save(); return; }
    openModal(`What's new in Money Hub ${esc(v)}`, `<div class="changelog">${newer.map(([ver, title, items]) => `<div><div class="small muted">Version ${ver}</div><h4>${esc(title)}</h4><ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('')}</div>
      <div class="foot" style="margin-top:14px"><button class="btn primary" data-close>Got it</button></div>`, (root) => { $$('[data-close]', root).forEach((b) => (b.onclick = closeModal)); }, true);
    state.settings.seenVersion = v; save();
  });
}
const cmpVer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };

// ---------- quick search (Ctrl+K) ----------
function quickSearch() {
  const items = [
    ...NAV.map(([k, l]) => ({ label: l, hint: 'Page', run: () => { view = k; render(); } })),
    { label: 'Import CAS statement', hint: 'Action', run: () => importCas() },
    { label: 'Import spreadsheet (CSV)', hint: 'Action', run: () => importSheet() },
    { label: 'Add an asset', hint: 'Action', run: () => formAsset() },
    { label: 'Add a loan', hint: 'Action', run: () => formLoan() },
    { label: 'New SIP', hint: 'Action', run: () => formSip() },
    { label: 'Add a purchase', hint: 'Action', run: () => formMfTx('buy') },
    { label: 'Write a journal note', hint: 'Action', run: () => formNote() },
    { label: 'Write a rule', hint: 'Action', run: () => formRule() },
    { label: 'Add insurance policy', hint: 'Action', run: () => formPolicy() },
    { label: 'New goal', hint: 'Action', run: () => formGoal() },
    { label: 'Update prices', hint: 'Action', run: () => refreshAll() },
    { label: 'Back up now', hint: 'Action', run: () => autoBackup(true).then((ok) => ok && toast('Backed up')) },
    { label: 'Export capital gains report', hint: 'Action', run: () => exportGains() },
    { label: 'Family info PDF', hint: 'Action', run: () => familySheet() },
    { label: 'Toggle privacy mode', hint: 'Ctrl H', run: () => setPrivacy(!priv()) },
    { label: "What's new", hint: 'Help', run: () => whatsNew(true) },
    ...(lastSum?.mf || []).map((h) => ({ label: short(h.schemeName), hint: 'Fund', run: () => fundDetail(h.schemeCode) })),
    ...(state.assets || []).map((a) => ({ label: a.name, hint: a.type, run: () => formAsset(a) })),
    ...(state.goals || []).map((g) => ({ label: g.name, hint: 'Goal', run: () => { view = 'goals'; render(); } })),
    ...state.stocks.map((x) => ({ label: x.name || x.symbol, hint: 'Stock', run: () => { view = 'stocks'; render(); } })),
  ];
  openModal('Go to…', `<div class="form"><input class="qs" placeholder="Type a page, fund, asset or action" autocomplete="off"/><div class="results qs-list"></div></div>`, (root) => {
    const input = $('.qs', root), list = $('.qs-list', root); let sel = 0, shown = [];
    const draw = () => {
      const q = input.value.toLowerCase().trim();
      shown = (q ? items.filter((i) => (i.label + ' ' + i.hint).toLowerCase().includes(q)) : items.slice(0, 12)).slice(0, 12);
      sel = Math.min(sel, Math.max(0, shown.length - 1));
      list.innerHTML = shown.map((i, k) => `<div data-k="${k}" class="${k === sel ? 'sel' : ''}"><span>${esc(i.label)}</span><span class="small muted" style="float:right">${esc(i.hint)}</span></div>`).join('') || '<div class="muted">Nothing found</div>';
      $$('[data-k]', list).forEach((el) => (el.onmousedown = (e) => { e.preventDefault(); go(+el.dataset.k); }));
    };
    const go = (k) => { const it = shown[k]; if (!it) return; closeModal(); it.run(); };
    input.oninput = () => { sel = 0; draw(); };
    input.onkeydown = (e) => { if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, shown.length - 1); draw(); e.preventDefault(); } if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); draw(); e.preventDefault(); } if (e.key === 'Enter') { go(sel); e.preventDefault(); } };
    draw(); input.focus();
  });
}
document.addEventListener('keydown', (e) => { if (e.ctrlKey && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); if (modalOpen()) return; quickSearch(); } });

// ---------- auto-update ----------
let upd = null;
function paintUpdate(u) {
  if (!u) return;
  upd = u;
  const bar = $('#updateBar');
  if (u.status === 'ready') {
    bar.innerHTML = `<div><b>Version ${esc(u.version)} is ready</b><div class="small muted">Installs when you restart</div></div><button class="btn primary" id="updNow">Restart</button>`;
    bar.classList.remove('hidden');
    $('#updNow').onclick = installUpdate;
  } else if (u.status === 'downloading') {
    bar.innerHTML = `<div class="small">Downloading v${esc(u.version || '')} · ${Math.round((u.progress || 0) * 100)}%</div><div class="upd-track"><i style="width:${Math.round((u.progress || 0) * 100)}%"></i></div>`;
    bar.classList.remove('hidden');
  } else bar.classList.add('hidden');
  const t = $('#updText'), note = $('#verNote');
  if (note) note.textContent = 'Version ' + (u.current || '');
  if (t) {
    t.textContent = ({
      dev: 'Running from source (npm start), so updates are off. Installed copies update themselves from GitHub.',
      idle: 'The app checks GitHub for new versions when it opens and every 4 hours.',
      checking: 'Checking for a new version…',
      latest: "You're on the latest version.",
      downloading: `Downloading version ${u.version}…`,
      ready: `Version ${u.version} is downloaded. Restart to install, or it installs next time you close the app.` + (u.notes ? `\n\nWhat's new: ${u.notes}` : ''),
      error: `Couldn't check for updates: ${u.error || 'unknown error'}.`,
    })[u.packaged === false ? 'dev' : u.status] || '';
    t.style.whiteSpace = 'pre-line';
    $('#updInstall')?.classList.toggle('hidden', u.status !== 'ready');
  }
}
async function installUpdate() {
  if (!(await confirmBox(`Restart Money Hub to install version ${upd?.version}? It takes a few seconds and your data stays as it is.`, 'Restart now'))) return;
  await autoBackup(true, true);
  await window.api.save(state);
  window.api.installUpdate();
}
window.api.onUpdate(paintUpdate);
window.api.updateState().then(paintUpdate);

// ---------- boot ----------
$('.brand').innerHTML = '<svg viewBox="0 0 24 24" fill="none">' + Array.from({ length: 8 }, (_, i) => { const a = (i * Math.PI) / 8; return `<line x1="${12 + 3 * Math.cos(a)}" y1="${12 + 3 * Math.sin(a)}" x2="${12 + 10 * Math.cos(a)}" y2="${12 + 10 * Math.sin(a)}"/><line x1="${12 - 3 * Math.cos(a)}" y1="${12 - 3 * Math.sin(a)}" x2="${12 - 10 * Math.cos(a)}" y2="${12 - 10 * Math.sin(a)}"/>`; }).join('') + '</svg>Money Hub';
$('#refreshBtn').innerHTML = `${icon('refresh')}Update prices`;
$('#refreshBtn').onclick = () => refreshAll();
$('#privBtn').onclick = () => setPrivacy(!priv());
document.addEventListener('keydown', (e) => { if (e.ctrlKey && (e.key === 'h' || e.key === 'H')) { e.preventDefault(); setPrivacy(!priv()); } });
$$('#themeSeg button').forEach((b) => (b.onclick = () => { applyTheme(b.dataset.theme); save(); }));
let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => AFTER[view]?.($('#main')), 120); });

(async function init() {
  state = Core.migrate(await window.api.load());
  await applyTheme(state.settings.theme || 'light');
  paintPrivacy();
  render();                       // 1. instant: last saved numbers
  await loadCachedHistories();    // 2. fast: histories from disk, no network
  render();
  const stale = !state.settings.lastRefresh || Date.now() - state.settings.lastRefresh > 30 * 60 * 1000;
  if (stale) refreshAll({ quiet: true }); // 3. background: only what changed
  setTimeout(() => whatsNew(), 1500);
  loadSchemes().catch(() => {});  // warm up fund search
  setTimeout(checkReminders, 20000);
  setInterval(() => { refreshAll({ quiet: true }).catch(() => {}).finally(checkReminders); }, 60 * 60 * 1000); // hourly while open
})();
