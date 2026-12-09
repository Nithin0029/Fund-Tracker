// Money Hub — portfolio maths (no DOM, no network). Shared by the app and the Node tests.
// NAV histories are ascending arrays of [isoDate, nav].
(function (root) {
  const DAY = 86400000;
  const pad = (n) => String(n).padStart(2, '0');
  const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const todayISO = () => toISO(new Date());
  const addDays = (iso, n) => { const d = parseISO(iso); d.setDate(d.getDate() + n); return toISO(d); };
  const addYears = (iso, n) => { const d = parseISO(iso); d.setFullYear(d.getFullYear() + n); return toISO(d); };
  const daysBetween = (a, b) => Math.round((parseISO(b) - parseISO(a)) / DAY);
  const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
  const round = (n, dp) => Math.round(n * 10 ** dp) / 10 ** dp;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

  // ---------- NAV lookups ----------
  function navOnOrAfter(hist, iso) {
    let lo = 0, hi = hist.length - 1, ans = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (hist[mid][0] >= iso) { ans = mid; hi = mid - 1; } else lo = mid + 1; }
    return ans < 0 ? null : { date: hist[ans][0], nav: hist[ans][1] };
  }
  function navOnOrBefore(hist, iso) {
    let lo = 0, hi = hist.length - 1, ans = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (hist[mid][0] <= iso) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
    return ans < 0 ? null : { date: hist[ans][0], nav: hist[ans][1] };
  }

  // ---------- SIP engine ----------
  function sipDueDates(sip, today = todayISO()) {
    const out = [];
    const start = parseISO(sip.startDate);
    const last = sip.endDate && sip.endDate < today ? sip.endDate : today;
    let y = start.getFullYear(), m = start.getMonth();
    for (let g = 0; g < 1200; g++) {
      const due = toISO(new Date(y, m, Math.min(sip.day, daysInMonth(y, m))));
      if (due > last) break;
      if (due >= sip.startDate) out.push({ due, key: `${sip.id}:${due.slice(0, 7)}` });
      if (++m > 11) { m = 0; y++; }
    }
    return out;
  }
  function nextSipDate(sip, today = todayISO()) {
    if (sip.endDate) return null;
    const t = parseISO(today);
    for (let i = 0; i < 3; i++) {
      const y = t.getFullYear(), m = t.getMonth() + i;
      const d = new Date(y, m, 1);
      const due = toISO(new Date(d.getFullYear(), d.getMonth(), Math.min(sip.day, daysInMonth(d.getFullYear(), d.getMonth()))));
      if (due > today && due >= sip.startDate) return due;
    }
    return null;
  }
  function pendingSipTransactions(state, histories, today = todayISO()) {
    const logged = new Set(state.mfTx.filter((t) => t.sipKey).map((t) => t.sipKey));
    const created = [];
    for (const sip of state.sips) {
      const skipped = new Set(sip.skipped || []);
      const hist = histories[sip.schemeCode];
      if (!hist || !hist.length) continue;
      for (const { due, key } of sipDueDates(sip, today)) {
        if (logged.has(key) || skipped.has(key)) continue;
        const nav = navOnOrAfter(hist, due);
        if (!nav || nav.date > today) continue;
        created.push({
          id: uid(), schemeCode: sip.schemeCode, schemeName: sip.schemeName, category: sip.category || '',
          type: 'buy', date: due, navDate: nav.date, amount: sip.amount, nav: nav.nav,
          units: round(sip.amount / nav.nav, 3), source: 'sip', sipId: sip.id, sipKey: key,
        });
      }
    }
    return created;
  }

  // ---------- returns ----------
  function xirr(flows) {
    const f = flows.filter((x) => x.amount !== 0).sort(byDate);
    if (f.length < 2 || !f.some((x) => x.amount > 0) || !f.some((x) => x.amount < 0)) return null;
    const t0 = parseISO(f[0].date).getTime();
    const yrs = f.map((x) => (parseISO(x.date).getTime() - t0) / DAY / 365);
    if (yrs[yrs.length - 1] < 30 / 365) return null; // under a month the annualised number is meaningless
    const npv = (r) => f.reduce((s, x, i) => s + x.amount / Math.pow(1 + r, yrs[i]), 0);
    let lo = -0.9999, hi = 10, flo = npv(lo);
    if (flo * npv(hi) > 0) return null;
    for (let i = 0; i < 200; i++) {
      const mid = (lo + hi) / 2, fm = npv(mid);
      if (Math.abs(fm) < 1e-7) return mid;
      if (flo * fm < 0) hi = mid; else { lo = mid; flo = fm; }
    }
    return (lo + hi) / 2;
  }
  function cagr(hist, years, today = todayISO()) {
    if (!hist || hist.length < 2) return null;
    const last = hist[hist.length - 1];
    const then = navOnOrBefore(hist, addYears(last[0], -years));
    if (!then || daysBetween(then.date, last[0]) < years * 365 - 10) return null;
    return Math.pow(last[1] / then.nav, 1 / years) - 1;
  }
  function drawdown(hist, days = 365) {
    if (!hist || hist.length < 2) return null;
    const from = addDays(hist[hist.length - 1][0], -days);
    let peak = 0, maxDD = 0;
    for (const [d, n] of hist) {
      if (d < from) continue;
      peak = Math.max(peak, n);
      maxDD = Math.min(maxDD, n / peak - 1);
    }
    return { fromPeak: hist[hist.length - 1][1] / peak - 1, maxDD };
  }

  // ---------- FIFO lots (how Indian capital-gains tax counts units) ----------
  function fifo(txs) {
    const lots = [], realised = [];
    for (const t of [...txs].sort(byDate)) {
      if (t.type === 'sell') {
        let left = t.units;
        const ppu = t.amount / t.units;
        while (left > 1e-6 && lots.length) {
          const lot = lots[0], u = Math.min(left, lot.units);
          realised.push({ date: t.date, buyDate: lot.date, units: u, cost: u * lot.cpu, proceeds: u * ppu, days: daysBetween(lot.date, t.date) });
          lot.units -= u; left -= u;
          if (lot.units <= 1e-6) lots.shift();
        }
      } else if (t.units > 0) {
        lots.push({ date: t.date, units: t.units, cpu: t.amount / t.units });
      }
    }
    return { lots, realised };
  }

  // ---------- fund categories ----------
  function bucketOf(category, name = '') {
    const c = `${category} ${name}`;
    if (/Debt|Liquid|Gilt|Money Market|Overnight|Duration|Bond|Credit Risk|Banking and PSU|Floater/i.test(category)) return 'Debt';
    if (/Gold|Silver/i.test(c)) return 'Gold';
    if (/Hybrid|Arbitrage|Balanced/i.test(category)) return 'Hybrid';
    if (/Index|ETF/i.test(c)) return 'Index';
    if (/Small Cap/i.test(category)) return 'Small cap';
    if (/Large & Mid/i.test(category)) return 'Flexi / multi cap';
    if (/Mid Cap/i.test(category)) return 'Mid cap';
    if (/Large Cap/i.test(category)) return 'Large cap';
    if (/Sectoral|Thematic/i.test(category)) return 'Sector / theme';
    if (/Flexi|Multi|Focused|Value|Contra|ELSS|Dividend Yield/i.test(category)) return 'Flexi / multi cap';
    return 'Other';
  }

  // ---------- holdings ----------
  function mfHoldings(state, histories = {}, today = todayISO()) {
    const groups = {};
    for (const t of state.mfTx) (groups[t.schemeCode] ||= []).push(t);
    return Object.entries(groups).map(([code, txs]) => {
      const info = state.cache.nav[code] || {};
      const first = txs[0];
      const { lots, realised } = fifo(txs);
      const units = lots.reduce((s, l) => s + l.units, 0);
      const cost = lots.reduce((s, l) => s + l.units * l.cpu, 0);
      const nav = info.nav ?? null;
      const value = nav != null ? units * nav : cost;
      const flows = txs.map((t) => ({ date: t.date, amount: t.type === 'sell' ? t.amount : -t.amount }));
      const ltCut = addDays(today, -365);
      let ltUnits = 0, ltCost = 0, soonLT = 0;
      for (const l of lots) {
        if (l.date <= ltCut) { ltUnits += l.units; ltCost += l.units * l.cpu; }
        else if (l.date <= addDays(ltCut, 60)) soonLT += l.units;
      }
      const category = info.category || first.category || '';
      return {
        schemeCode: code, schemeName: info.name || first.schemeName, category, bucket: bucketOf(category, first.schemeName),
        units: round(units, 3), cost, nav, navDate: info.date || null, prevNav: info.prevNav ?? null,
        avgNav: units > 0 ? cost / units : 0, value, gain: value - cost, gainPct: cost > 0 ? (value - cost) / cost : 0,
        dayChange: nav != null && info.prevNav ? units * (nav - info.prevNav) : 0,
        xirr: xirr([...flows, { date: today, amount: value }]),
        txCount: txs.length, lots, realised,
        ltUnits, ltGain: nav != null ? ltUnits * nav - ltCost : 0, stUnits: units - ltUnits,
        stGain: nav != null ? (units - ltUnits) * nav - (cost - ltCost) : 0, soonLT,
        firstDate: [...txs].sort(byDate)[0].date, house: fundHouse(info, info.name || first.schemeName),
      };
    }).filter((h) => h.units > 0.0005);
  }

  function stockHoldings(state, today = todayISO()) {
    return state.stocks.map((s) => {
      const p = state.cache.prices[s.symbol];
      const invested = s.qty * s.avgPrice;
      const price = p ? p.price : null;
      const value = price != null ? s.qty * price : invested;
      return {
        ...s, invested, price, value, gain: value - invested, gainPct: invested > 0 ? (value - invested) / invested : 0,
        dayChange: p && p.prevClose ? s.qty * (p.price - p.prevClose) : 0,
        xirr: s.date ? xirr([{ date: s.date, amount: -invested }, { date: today, amount: value }]) : null,
      };
    });
  }

  function otherHoldings(state, today = todayISO()) {
    return state.others.map((o) => ({
      ...o, value: o.currentValue, gain: o.currentValue - o.invested,
      gainPct: o.invested > 0 ? (o.currentValue - o.invested) / o.invested : 0,
      xirr: o.date ? xirr([{ date: o.date, amount: -o.invested }, { date: today, amount: o.currentValue }]) : null,
    }));
  }

  function summary(state, histories = {}, today = todayISO()) {
    const mf = mfHoldings(state, histories, today), st = stockHoldings(state, today), ot = otherHoldings(state, today);
    const sum = (a, k) => a.reduce((s, x) => s + (x[k] || 0), 0);
    const invested = sum(mf, 'cost') + sum(st, 'invested') + sum(ot, 'invested');
    const value = sum(mf, 'value') + sum(st, 'value') + sum(ot, 'value');

    const buckets = {};
    const add = (k, v) => { buckets[k] = (buckets[k] || 0) + v; };
    mf.forEach((h) => add(h.bucket === 'Gold' ? 'Gold' : h.bucket === 'Debt' ? 'Debt funds' : 'Equity funds', h.value));
    st.forEach((h) => add('Stocks', h.value));
    ot.forEach((h) => add(h.category || 'Other', h.value));

    const flows = [];
    state.mfTx.forEach((t) => flows.push({ date: t.date, amount: t.type === 'sell' ? t.amount : -t.amount }));
    state.stocks.forEach((s) => s.date && flows.push({ date: s.date, amount: -s.qty * s.avgPrice }));
    state.others.forEach((o) => o.date && flows.push({ date: o.date, amount: -o.invested }));
    flows.push({ date: today, amount: value });

    return {
      mf, st, ot, invested, value, gain: value - invested, gainPct: invested > 0 ? (value - invested) / invested : 0,
      dayChange: sum(mf, 'dayChange') + sum(st, 'dayChange'), xirr: xirr(flows),
      allocation: Object.entries(buckets).map(([name, v]) => ({ name, value: v })).filter((b) => b.value > 0).sort((a, b) => b.value - a.value),
      monthlySip: state.sips.filter((s) => !s.endDate).reduce((s, x) => s + x.amount, 0),
    };
  }

  // Value vs invested over time for the mutual-fund part (we have daily NAVs for those).
  function mfSeries(state, histories, today = todayISO()) {
    const txs = [...state.mfTx].sort(byDate);
    if (!txs.length) return [];
    const start = txs[0].date, span = daysBetween(start, today);
    const step = Math.max(1, Math.round(span / 300));
    const units = {}, lots = {}, ptr = {};
    let i = 0, invested = 0;
    const out = [];
    const navAt = (code, d) => {
      const h = histories[code]; if (!h) return null;
      let p = ptr[code] ?? 0;
      while (p + 1 < h.length && h[p + 1][0] <= d) p++;
      ptr[code] = p;
      return h[p][0] <= d ? h[p][1] : null;
    };
    for (let d = start; ; d = addDays(d, step)) {
      if (d > today) d = today;
      while (i < txs.length && txs[i].date <= d) {
        const t = txs[i++], q = (lots[t.schemeCode] ||= []);
        if (t.type === 'sell') {
          let left = t.units;
          while (left > 1e-6 && q.length) { const u = Math.min(left, q[0].units); invested -= u * q[0].cpu; q[0].units -= u; left -= u; if (q[0].units <= 1e-6) q.shift(); }
          units[t.schemeCode] = (units[t.schemeCode] || 0) - t.units;
        } else {
          q.push({ units: t.units, cpu: t.amount / t.units }); invested += t.amount;
          units[t.schemeCode] = (units[t.schemeCode] || 0) + t.units;
        }
      }
      let value = 0;
      for (const code in units) {
        if (units[code] <= 1e-6) continue;
        const n = navAt(code, d);
        value += n != null ? units[code] * n : (lots[code] || []).reduce((s, l) => s + l.units * l.cpu, 0);
      }
      out.push({ date: d, value, invested });
      if (d === today) break;
    }
    return out;
  }

  // "What if every rupee had gone into the benchmark index fund on the same days?"
  function benchmarkCompare(state, benchHist, today = todayISO()) {
    if (!benchHist || !benchHist.length || !state.mfTx.length) return null;
    let units = 0;
    const flows = [];
    for (const t of [...state.mfTx].sort(byDate)) {
      const n = navOnOrAfter(benchHist, t.date) || { nav: benchHist[benchHist.length - 1][1] };
      if (t.type === 'sell') { units -= t.amount / n.nav; flows.push({ date: t.date, amount: t.amount }); }
      else { units += t.amount / n.nav; flows.push({ date: t.date, amount: -t.amount }); }
    }
    const value = Math.max(units, 0) * benchHist[benchHist.length - 1][1];
    return { value, xirr: xirr([...flows, { date: today, amount: value }]) };
  }

  // Indian financial year containing `today`.
  function fyRange(today = todayISO()) {
    const d = parseISO(today), y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
    return { start: `${y}-04-01`, end: `${y + 1}-03-31`, label: `FY ${y}-${String(y + 1).slice(2)}` };
  }

  // SIP future value with optional yearly step-up. Monthly compounding, invested at start of month.
  function sipFutureValue(monthly, years, annualReturn, stepUp = 0) {
    const r = Math.pow(1 + annualReturn, 1 / 12) - 1;
    let fv = 0, invested = 0, amt = monthly;
    for (let m = 0; m < years * 12; m++) {
      if (m > 0 && m % 12 === 0) amt *= 1 + stepUp;
      fv = (fv + amt) * (1 + r); invested += amt;
    }
    return { fv, invested };
  }

  // Apply a parsed CAS. Each chosen fund's entries are replaced by the statement's transactions,
  // and existing SIPs on those funds are linked to the matching statement entries so nothing is added twice.
  function applyCas(state, parsed, chosen, today = todayISO()) {
    const stats = { funds: 0, txns: 0, replaced: 0, sipLinked: 0 };
    const periodFrom = parsed.period?.from || null, periodTo = parsed.period?.to || today;
    for (const f of parsed.funds) {
      if (!f.schemeCode || !chosen.includes(f.isin)) continue;
      const code = String(f.schemeCode), info = state.cache.nav[code] || {};
      const name = info.name || f.schemeName || f.name, category = info.category || '';
      const before = state.mfTx.length;
      state.mfTx = state.mfTx.filter((t) => t.schemeCode !== code);
      stats.replaced += before - state.mfTx.length;
      const add = [];
      if (f.summaryOnly || f.partial) {
        // Units held before the statement starts: book them once at cost (or statement NAV) on the start date.
        const u = f.summaryOnly ? f.closingUnits : f.openingUnits;
        const amt = f.summaryOnly && f.costValue ? f.costValue : u * (f.nav || 0);
        if (u > 0 && amt > 0) add.push({ type: 'buy', date: periodFrom || today, amount: amt, units: u, source: 'cas-opening' });
      }
      for (const t of f.txns) add.push({ type: t.type, date: t.date, amount: t.amount, units: t.units, source: 'cas' });
      for (const t of add) {
        state.mfTx.push({ id: uid(), schemeCode: code, schemeName: name, category, type: t.type, date: t.date, navDate: t.date,
          amount: round(t.amount, 2), units: round(t.units, 3), nav: round(t.amount / t.units, 4), source: t.source });
      }
      stats.funds++; stats.txns += add.length;
      for (const sip of state.sips.filter((x) => x.schemeCode === code)) {
        const free = state.mfTx.filter((t) => t.schemeCode === code && t.type === 'buy' && t.source === 'cas' && !t.sipKey);
        const skipped = new Set(sip.skipped || []);
        for (const { due, key } of sipDueDates(sip, periodTo)) {
          const hit = free.find((t) => !t.sipKey && t.date >= addDays(due, -3) && t.date <= addDays(due, 7));
          if (hit) { hit.sipKey = key; hit.sipId = sip.id; skipped.delete(key); stats.sipLinked++; }
          else skipped.add(key); // the statement shows no instalment that month
        }
        sip.skipped = [...skipped];
      }
    }
    const units = {};
    for (const f of parsed.funds) if (f.schemeCode && chosen.includes(f.isin) && f.closingUnits != null) units[String(f.schemeCode)] = f.closingUnits;
    state.settings.lastCas = { at: today, period: parsed.period || null, funds: stats.funds, units };
    state.folios ||= {};
    for (const f of parsed.funds) if (f.schemeCode && chosen.includes(f.isin) && f.folio) state.folios[String(f.schemeCode)] = f.folio;
    return stats;
  }

  function fundHouse(info, name = '') {
    if (info && info.house) return info.house.replace(/\s*Mutual Fund$/i, '');
    const m = String(name).match(/^(.*?)\s+(Large|Mid|Small|Flexi|Multi|Focused|Nifty|Sensex|ELSS|Tax|Value|Contra|Liquid|Overnight|Gilt|Corporate|Short|Banking|Balanced|Hybrid|Equity|Dynamic|Arbitrage|Gold|Silver|India|Bluechip|Emerging|Index)\b/i);
    return m ? m[1] : String(name).split(' ').slice(0, 2).join(' ');
  }

  // ---------- goals ----------
  // asset keys: 'mf:<schemeCode>', 'st:<id>', 'ot:<id>'
  function assetValues(sum) {
    const v = {};
    sum.mf.forEach((h) => { v['mf:' + h.schemeCode] = { value: h.value, name: h.schemeName, kind: 'Mutual fund', bucket: h.bucket }; });
    sum.st.forEach((h) => { v['st:' + h.id] = { value: h.value, name: h.name || h.symbol, kind: 'Stock', bucket: 'Stocks' }; });
    sum.ot.forEach((h) => { v['ot:' + h.id] = { value: h.value, name: h.name, kind: h.category, bucket: h.category }; });
    return v;
  }
  // future value of a monthly SIP for n months at annual rate r (start-of-month contributions)
  function annuity(monthly, months, r) {
    const m = Math.pow(1 + r, 1 / 12) - 1;
    if (months <= 0) return 0;
    if (Math.abs(m) < 1e-9) return monthly * months;
    return monthly * ((Math.pow(1 + m, months) - 1) / m) * (1 + m);
  }
  function goalStatus(goal, state, sum, today = todayISO()) {
    const vals = assetValues(sum);
    const links = goal.links || {};
    let current = 0, monthly = 0;
    const parts = [];
    for (const [key, frac] of Object.entries(links)) {
      const f = Math.max(0, Math.min(1, frac || 0));
      if (!f) continue;
      const a = vals[key];
      if (a) { current += a.value * f; parts.push({ key, name: a.name, kind: a.kind, value: a.value * f, share: f }); }
      if (key.startsWith('mf:')) {
        const code = key.slice(3);
        monthly += state.sips.filter((x) => x.schemeCode === code && !x.endDate).reduce((s, x) => s + x.amount, 0) * f;
      }
    }
    monthly += goal.extraMonthly || 0;
    const r = (goal.ret ?? 10) / 100;
    const days = daysBetween(today, goal.by);
    const months = days < 0 ? 0 : Math.max(1, Math.ceil(days / 30.44));
    const years = months / 12;
    const target = goal.inflation ? goal.target * Math.pow(1 + (goal.inflationRate ?? 6) / 100, years) : goal.target;
    const growth = Math.pow(1 + r, years);
    const projected = current * growth + annuity(monthly, months, r);
    const af = annuity(1, months, r);
    const needMonthly = months > 0 ? Math.max(0, (target - current * growth) / af) : Math.max(0, target - current);
    const progress = target > 0 ? Math.min(1, current / target) : 0;
    let status = 'on-track';
    if (current >= target) status = 'reached';
    else if (days < 0) status = 'overdue';
    else if (projected < target * 0.97) status = 'behind';
    return { goal, current, monthly, target, months, projected, needMonthly, gapMonthly: Math.max(0, needMonthly - monthly), progress, status, parts };
  }
  // how much of each asset is already promised to goals (to warn about double counting)
  function linkedShare(goals) {
    const out = {};
    for (const g of goals || []) for (const [k, f] of Object.entries(g.links || {})) out[k] = (out[k] || 0) + (f || 0);
    return out;
  }
  function emergencyCover(state, sum, today = todayISO()) {
    const exp = state.settings.monthlyExpense || 0;
    const g = (state.goals || []).find((x) => x.kind === 'emergency');
    if (!exp || !g) return null;
    const st = goalStatus(g, state, sum, today);
    return { months: st.current / exp, targetMonths: g.months || 6, status: st };
  }

  // ---------- reports ----------
  // Every sale across all funds (including funds you've fully exited), FIFO-matched to purchases.
  function realisedAll(state) {
    const groups = {};
    for (const t of state.mfTx) (groups[t.schemeCode] ||= []).push(t);
    const out = [];
    for (const [code, txs] of Object.entries(groups)) {
      const name = state.cache.nav[code]?.name || txs[0].schemeName || code;
      const cat = state.cache.nav[code]?.category || txs[0].category || '';
      const b = bucketOf(cat, name);
      const equity = !!cat && !['Debt', 'Gold', 'Other'].includes(b) && !/International|Overseas|Global|Fund of Fund|FoF|US Equity|Nasdaq/i.test(cat + ' ' + name);
      for (const r of fifo(txs).realised) out.push({ code, name, category: cat, equity, ...r, gain: r.proceeds - r.cost, term: !equity ? 'Check: debt/other rules' : r.days > 365 ? 'Long-term' : 'Short-term' });
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : 1));
  }
  const monthEnd = (ym) => { const [y, m] = ym.split('-').map(Number); return toISO(new Date(y, m, 0)); };
  // What happened in one month: money in/out, value change and how much of it was the market.
  function monthReview(state, histories, ym, today = todayISO()) {
    const start = `${ym}-01`, end0 = monthEnd(ym), end = end0 > today ? today : end0;
    const prevEnd = addDays(start, -1);
    // exact values on both dates (the series clamps its last point to the date asked for)
    const first = state.mfTx.reduce((m, t) => (t.date < m ? t.date : m), '9999');
    const valAt = (d) => (d < first ? { value: 0, invested: 0 } : mfSeries(state, histories, d).at(-1) || { value: 0, invested: 0 });
    const a = valAt(prevEnd), b = valAt(end);
    const txs = state.mfTx.filter((t) => t.date >= start && t.date <= end);
    const putIn = txs.filter((t) => t.type !== 'sell').reduce((x, t) => x + t.amount, 0);
    const tookOut = txs.filter((t) => t.type === 'sell').reduce((x, t) => x + t.amount, 0);
    const change = b.value - a.value;
    const market = change - putIn + tookOut;
    const heldBy = (c, d) => state.mfTx.filter((t) => t.schemeCode === c && t.date <= d).reduce((u, t) => u + (t.type === 'sell' ? -t.units : t.units), 0);
    const funds = Object.keys(histories).filter((c) => heldBy(c, end) > 0.001 || txs.some((t) => t.schemeCode === c)).map((c) => {
      const h = histories[c]; const n0 = navOnOrBefore(h, prevEnd), n1 = navOnOrBefore(h, end);
      return { code: c, ret: n0 && n1 ? n1.nav / n0.nav - 1 : null, bought: txs.filter((t) => t.schemeCode === c && t.type !== 'sell').reduce((x, t) => x + t.amount, 0) };
    });
    return { ym, start, end, startValue: a.value, endValue: b.value, putIn, tookOut, change, market, marketPct: a.value > 0 ? market / a.value : null, txs, funds };
  }

  // ---------- target mix ----------
  const CLASSES = ['Large cap & index', 'Flexi / multi cap', 'Mid cap', 'Small cap', 'Direct stocks', 'Debt & bonds', 'Gold', 'Other'];
  function classOf(kind, bucket) {
    if (kind === 'st') return 'Direct stocks';
    if (kind === 'mf') return ({ 'Large cap': 'Large cap & index', Index: 'Large cap & index', 'Flexi / multi cap': 'Flexi / multi cap', 'Mid cap': 'Mid cap', 'Small cap': 'Small cap', Debt: 'Debt & bonds', Gold: 'Gold', Hybrid: 'Flexi / multi cap', 'Sector / theme': 'Other' })[bucket] || 'Other';
    if (/Gold|Silver/i.test(bucket)) return 'Gold';
    if (/Fixed|Bond|PPF|Savings|Liquid/i.test(bucket)) return 'Debt & bonds';
    return 'Other';
  }
  // current value per class; optionally leaving out money promised to the emergency fund
  function mixNow(state, sum, excludeEmergency = true) {
    const em = excludeEmergency ? (state.goals || []).find((g) => g.kind === 'emergency') : null;
    const out = Object.fromEntries(CLASSES.map((c) => [c, 0]));
    const take = (key, v) => v * (1 - Math.min(1, em?.links?.[key] || 0));
    sum.mf.forEach((h) => { out[classOf('mf', h.bucket)] += take('mf:' + h.schemeCode, h.value); });
    sum.st.forEach((h) => { out['Direct stocks'] += take('st:' + h.id, h.value); });
    sum.ot.forEach((h) => { out[classOf('ot', h.category)] += take('ot:' + h.id, h.value); });
    return out;
  }
  // Split new money so the mix moves toward the target without selling anything.
  function steer(current, target, amount) {
    const tot = Object.values(current).reduce((a, b) => a + b, 0) + amount;
    const tsum = Object.values(target).reduce((a, b) => a + b, 0) || 1;
    const want = {}, gap = {};
    for (const c of Object.keys(target)) { want[c] = (target[c] / tsum) * tot; gap[c] = Math.max(0, want[c] - (current[c] || 0)); }
    const gapSum = Object.values(gap).reduce((a, b) => a + b, 0);
    const put = {};
    for (const c of Object.keys(target)) put[c] = gapSum > 0 ? (gap[c] / gapSum) * amount : (target[c] / tsum) * amount;
    return put;
  }
  function monthsToTarget(current, target, monthly, tol = 0.02) {
    const cur = { ...current }, tsum = Object.values(target).reduce((a, b) => a + b, 0) || 1;
    for (let m = 0; m <= 240; m++) {
      const tot = Object.values(cur).reduce((a, b) => a + b, 0);
      const off = tot ? Math.max(...Object.keys(target).map((c) => Math.abs((cur[c] || 0) / tot - target[c] / tsum))) : 1;
      if (off <= tol) return m;
      if (!monthly) return null;
      const put = steer(cur, target, monthly);
      for (const c of Object.keys(put)) cur[c] = (cur[c] || 0) + put[c];
    }
    return null;
  }

  // ---------- data health ----------
  function workingDaysBetween(a, b) {
    let n = 0;
    for (let d = addDays(a, 1); d <= b; d = addDays(d, 1)) { const w = parseISO(d).getDay(); if (w !== 0 && w !== 6) n++; }
    return n;
  }
  function unitsOn(state, code, date) {
    return state.mfTx.filter((t) => t.schemeCode === code && t.date <= date).reduce((u, t) => u + (t.type === 'sell' ? -t.units : t.units), 0);
  }
  // Each check: { level: 'ok' | 'warn' | 'info', title, detail }
  function dataHealth(state, today = todayISO(), now = Date.now()) {
    const out = [];
    const codes = [...new Set(state.mfTx.map((t) => t.schemeCode))].filter((c) => unitsOn(state, c, today) > 0.001);
    const stale = codes.filter((c) => { const n = state.cache.nav[c]; return !n || !n.date || workingDaysBetween(n.date, today) > 3; });
    if (codes.length) out.push(stale.length
      ? { level: 'warn', title: `${stale.length} fund price${stale.length > 1 ? 's are' : ' is'} more than 3 working days old`, detail: 'Values use the last saved NAV. Press Update prices when you are online.', codes: stale }
      : { level: 'ok', title: 'Fund prices are current', detail: `Latest NAVs from AMFI, up to ${state.cache.nav[codes[0]]?.date || ''}.` });
    const syms = state.stocks.map((x) => x.symbol);
    const oldStocks = syms.filter((x) => { const p = state.cache.prices[x]; return !p || now - p.fetchedAt > 4 * 86400000; });
    if (syms.length && oldStocks.length) out.push({ level: 'warn', title: `${oldStocks.length} stock price${oldStocks.length > 1 ? 's' : ''} not updated in 4+ days`, detail: oldStocks.join(', ') });
    const lc = state.settings.lastCas;
    if (!lc) { if (codes.length) out.push({ level: 'info', title: 'No CAS imported yet', detail: 'Import your CAMS/KFintech statement once and Money Hub can check its units against the real record.' }); }
    else {
      const age = daysBetween(lc.at, today);
      if (age > 45) out.push({ level: 'warn', title: `Last CAS import was ${age} days ago`, detail: 'Import a fresh statement to confirm recent SIPs and catch anything missed.' });
      const asOf = lc.period?.to || lc.at, bad = [];
      const checked = Object.entries(lc.units || {}).filter(([code]) => state.mfTx.some((t) => t.schemeCode === code)); // skip funds deleted since
      for (const [code, cu] of checked) {
        const mine = unitsOn(state, code, asOf);
        if (Math.abs(mine - cu) > 0.01) bad.push({ code, mine, cas: cu, diff: mine - cu });
      }
      if (checked.length) out.push(bad.length
        ? { level: 'warn', title: `${bad.length} fund${bad.length > 1 ? 's don\'t' : ' doesn\'t'} match your last CAS`, detail: `Units in the app on ${asOf} differ from the statement. An entry was probably edited or added after the import.`, mismatches: bad }
        : { level: 'ok', title: 'Units match your last CAS', detail: `Checked against the statement up to ${asOf}.` });
    }
    const unconf = state.mfTx.filter((t) => t.source === 'sip' && !t.confirmed && daysBetween(t.date, today) > 5).length;
    if (unconf) out.push({ level: 'warn', title: `${unconf} SIP instalment${unconf > 1 ? 's' : ''} not confirmed`, detail: 'Added automatically. Import a CAS or tick them on the SIPs page once you have seen the debits.' });
    const manual = state.others.filter((o) => o.kind !== 'fd' && (!o.updatedAt || daysBetween(o.updatedAt, today) > 30));
    if (manual.length) out.push({ level: 'warn', title: `${manual.length} value${manual.length > 1 ? 's' : ''} you enter by hand ${manual.length > 1 ? 'are' : 'is'} over a month old`, detail: manual.map((o) => o.name).join(', ') });
    const lb = state.settings.lastBackup;
    out.push(!lb || daysBetween(lb, today) > 14
      ? { level: 'warn', title: lb ? `Last backup ${daysBetween(lb, today)} days ago` : 'No backup yet', detail: 'Turn on automatic backups in Settings.' }
      : { level: 'ok', title: 'Backed up', detail: `Latest copy from ${lb}.` });
    return out;
  }

  // ---------- all assets & liabilities ----------
  // Asset valuation methods:
  //  manual     : value typed by the user (with revaluation history)
  //  deposit    : FD / bond / NSC / KVP — principal compounding at rate, n times a year, until maturity (payout: interest paid out, value stays at principal)
  //  recurring  : PPF / EPF / RD / SSY / NPS-like — dated contributions growing at an annual rate, compounded yearly or monthly
  //  appreciate : property / land — purchase price growing at an expected yearly rate, overridden by the latest revaluation
  //  depreciate : vehicle / gadgets — purchase price falling at a yearly rate (reducing balance), floor at a % of cost
  //  grams      : gold / silver — grams × live price per gram (with an optional premium or discount)
  const yearsBetween = (a, b) => daysBetween(a, b) / 365;
  function assetValue(a, today = todayISO(), prices = {}) {
    const latestReval = (a.revals || []).filter((r) => r.date <= today).sort((x, y) => (x.date < y.date ? 1 : -1))[0];
    switch (a.method) {
      case 'deposit': {
        if (!a.start || !a.principal) return { value: a.principal || 0, invested: a.principal || 0 };
        const end = a.maturity && a.maturity < today ? a.maturity : today;
        const t = Math.max(0, yearsBetween(a.start, end));
        const n = a.compounding || 4, r = (a.rate || 0) / 100;
        const grown = a.principal * Math.pow(1 + r / n, n * t);
        const value = a.payout ? a.principal : grown;
        const atMaturity = a.maturity ? (a.payout ? a.principal : a.principal * Math.pow(1 + r / n, n * Math.max(0, yearsBetween(a.start, a.maturity)))) : null;
        return { value, invested: a.principal, interest: grown - a.principal, atMaturity, matured: !!(a.maturity && a.maturity <= today) };
      }
      case 'recurring': {
        const r = (a.rate || 0) / 100, monthly = a.compounding === 12;
        let value = 0, invested = 0;
        // an opening balance plus a regular contribution plan (monthly or yearly) since that date
        const contribs = [...(a.contribs || [])];
        const okDate = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
        if (a.opening && okDate(a.opening.date)) contribs.push({ date: a.opening.date, amount: a.opening.amount });
        if (a.plan && a.plan.amount > 0 && okDate(a.plan.from)) {
          const step = a.plan.every === 'year' ? 12 : 1;
          const s0 = parseISO(a.plan.from), day = a.plan.day || s0.getDate();
          const stopAt = [a.plan.until, a.maturity].filter(okDate).sort()[0];
          for (let i = 0; i < 1200; i++) {
            const y = s0.getFullYear(), m = s0.getMonth() + i * step;
            const d = toISO(new Date(y, m, Math.min(day, daysInMonth(y, m))));
            if (d > today || (stopAt && d > stopAt)) break;
            contribs.push({ date: d, amount: a.plan.amount });
          }
        }
        const asOf = a.maturity && okDate(a.maturity) && a.maturity < today ? a.maturity : today; // growth stops at maturity
        for (const c of contribs) {
          if (!okDate(c.date) || c.date > today || !(c.amount > 0)) continue;
          const t = yearsBetween(c.date, asOf);
          value += c.amount * (monthly ? Math.pow(1 + r / 12, 12 * t) : Math.pow(1 + r, t));
          invested += c.amount;
        }
        if (latestReval && !contribs.some((c) => c.date > latestReval.date && c.date <= today)) value = latestReval.value; // a balance from the passbook wins until new money goes in
        return { value, invested, interest: value - invested };
      }
      case 'appreciate': {
        const base = latestReval ? latestReval : { date: a.date, value: a.cost };
        const t = Math.max(0, yearsBetween(base.date || today, today));
        const value = base.value * Math.pow(1 + (a.rate || 0) / 100, t);
        return { value, invested: (a.cost || 0) + (a.extraCost || 0), estimated: !latestReval || t > 0.01 };
      }
      case 'depreciate': {
        const t = Math.max(0, yearsBetween(a.date || today, today));
        const floor = (a.cost || 0) * ((a.floorPct ?? 10) / 100);
        const value = latestReval && latestReval.date > (a.date || '') ? latestReval.value * Math.pow(1 - (a.rate ?? 15) / 100, yearsBetween(latestReval.date, today)) : Math.max(floor, (a.cost || 0) * Math.pow(1 - (a.rate ?? 15) / 100, t));
        return { value: Math.max(floor, value), invested: a.cost || 0, estimated: true };
      }
      case 'grams': {
        const p = prices[a.metal || 'gold'];
        const perGram = p ? p * (1 + (a.premiumPct || 0) / 100) : null;
        const value = perGram ? (a.grams || 0) * perGram : latestReval ? latestReval.value : a.cost || 0;
        return { value, invested: a.cost || 0, perGram, estimated: !perGram };
      }
      default: {
        const v = latestReval ? latestReval.value : a.value ?? a.cost ?? 0;
        return { value: v, invested: a.cost ?? v };
      }
    }
  }

  // Loans: standard reducing-balance EMI. Outstanding after k payments.
  function emi(principal, ratePct, months) {
    const r = ratePct / 1200;
    return r ? (principal * r * Math.pow(1 + r, months)) / (Math.pow(1 + r, months) - 1) : principal / months;
  }
  function loanStatus(l, today = todayISO()) {
    const months = l.months || 12, r = (l.rate || 0) / 1200;
    const pay = l.emi || emi(l.principal, l.rate || 0, months);
    const start = parseISO(l.start || today), now = parseISO(today);
    let paid = (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth()) + (now.getDate() >= Math.min(start.getDate(), daysInMonth(now.getFullYear(), now.getMonth())) ? 1 : 0);
    paid = Math.max(0, Math.min(months, paid));
    let bal = l.principal, interestPaid = 0;
    for (let i = 0; i < paid; i++) { const int = bal * r; interestPaid += int; bal = Math.max(0, bal + int - pay); }
    if (l.prepaid) bal = Math.max(0, bal - l.prepaid);
    const outstanding = l.override != null ? l.override : bal;
    const next = paid < months ? toISO(new Date(start.getFullYear(), start.getMonth() + paid, Math.min(start.getDate(), daysInMonth(start.getFullYear(), start.getMonth() + paid)))) : null;
    return { emi: pay, paid, left: months - paid, outstanding, interestPaid, next, done: outstanding <= 0.5 };
  }

  function netWorth(state, sum, today = todayISO()) {
    const prices = state.cache.metal || {};
    const items = (state.assets || []).map((a) => ({ a, ...assetValue(a, today, prices) }));
    const loans = (state.loans || []).map((l) => ({ l, ...loanStatus(l, today) }));
    const investments = sum.value;
    const physical = items.reduce((x, i) => x + i.value, 0);
    const debt = loans.reduce((x, l) => x + l.outstanding, 0);
    return { investments, physical, assets: investments + physical, debt, net: investments + physical - debt, items, loans };
  }

  // ---------- calendar & liquidity ----------
  function nextDue(from, monthsStep, today) {
    if (!from) return null;
    let d = from;
    const s0 = parseISO(from);
    for (let i = 0; i < 1200 && d < today; i++) { const y = s0.getFullYear(), m = s0.getMonth() + (i + 1) * monthsStep; d = toISO(new Date(y, m, Math.min(s0.getDate(), daysInMonth(y, m)))); }
    return d;
  }
  const FREQ_MONTHS = { monthly: 1, quarterly: 3, 'half-yearly': 6, yearly: 12 };
  // Everything with a date in the next `days` days. kind decides the icon/colour; key is stable for reminders.
  function upcomingEvents(state, today = todayISO(), days = 90) {
    const end = addDays(today, days), ev = [];
    const add = (date, kind, title, amount, key) => { if (date && date >= today && date <= end) ev.push({ date, kind, title, amount, key }); };
    for (const sp of state.sips) {
      if (sp.endDate || !sp.day) continue;
      const from = sp.startDate || today;
      for (let i = 0; i < 400; i++) {
        const t = parseISO(today), y = t.getFullYear(), m = t.getMonth() + i;
        const d = toISO(new Date(y, m, Math.min(sp.day, daysInMonth(y, m))));
        if (d > end) break;
        if (d >= from) add(d, 'sip', `SIP: ${sp.schemeName.replace(/\s*-\s*(Direct|Regular).*$/i, '')}`, sp.amount, `sip:${sp.id}:${d}`);
      }
    }
    for (const l of state.loans || []) {
      if (!l.start) continue;
      const st = loanStatus(l, today);
      if (st.done || !st.next) continue;
      const s0 = parseISO(l.start);
      for (let k = st.paid; k < (l.months || 0); k++) {
        const y = s0.getFullYear(), m = s0.getMonth() + k;
        const d = toISO(new Date(y, m, Math.min(s0.getDate(), daysInMonth(y, m))));
        if (d > end) break;
        add(d, 'emi', `EMI: ${l.name}`, st.emi, `emi:${l.id}:${d}`);
      }
    }
    for (const a of state.assets || []) {
      if (a.maturity) add(a.maturity, 'maturity', `${a.name} matures`, assetValue(a, a.maturity, state.cache.metal || {}).atMaturity ?? null, `mat:${a.id}:${a.maturity}`);
    }
    for (const p of state.policies || []) {
      const step = FREQ_MONTHS[p.frequency] || 12;
      let d = nextDue(p.nextDue, step, today);
      const s0 = p.nextDue ? parseISO(p.nextDue) : null;
      for (let k = 0; d && d <= end && k < 400; k++) {
        if (p.renewal && d >= p.renewal) break; // no premiums after the policy ends
        add(d, 'premium', `Premium: ${p.name}`, p.premium, `prem:${p.id}:${d}`);
        const back = Math.round(daysBetween(p.nextDue, d) / 30.44 / step) + 1;
        const y = s0.getFullYear(), m = s0.getMonth() + back * step; d = toISO(new Date(y, m, Math.min(s0.getDate(), daysInMonth(y, m))));
      }
      if (p.renewal) add(p.renewal, 'premium', `${p.name} ends / renews`, null, `ren:${p.id}:${p.renewal}`);
    }
    for (const g of state.goals || []) add(g.by, 'goal', `Goal date: ${g.name}`, null, `goaldate:${g.id}`);
    for (const e of state.journal || []) if (e.revisit) add(e.revisit, 'journal', 'Look back on a decision', null, `jr:${e.id}`);
    // fixed calendar items
    const y = +today.slice(0, 4);
    for (const yy of [y, y + 1]) {
      if ((state.assets || []).some((a) => a.type === 'PPF' || a.type === 'Sukanya Samriddhi (SSY)')) add(`${yy}-03-25`, 'tax', 'Deposit at least the yearly minimum in PPF/SSY before 31 March (₹500 PPF, ₹250 SSY) or the account goes inactive', null, `ppfmin:${yy}`);
      if (state.mfTx.length) add(`${yy}-03-15`, 'tax', 'Last fortnight to book tax-free long-term gains this financial year', null, `harvest:${yy}`);
      add(`${yy}-07-31`, 'tax', 'Income tax return due for ITR-1 / ITR-2 filers (31 August for non-audit business or professional income)', null, `itr:${yy}`);
      for (const q of ['01-01', '04-01', '07-01', '10-01']) if ((state.assets || []).some((a) => /PPF|Sukanya|NSC|KVP|SCSS|Post Office/i.test(a.type || ''))) add(`${yy}-${q}`, 'info', 'New small-savings rates apply this quarter; new deposits use the new rate', null, `rates:${yy}-${q}`);
    }
    return ev.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }

  // How quickly money could be reached in an emergency.
  function liquidity(state, sum, today = todayISO()) {
    const b = { 'Within a day': 0, 'Within a week': 0, 'Locked or penalty to break': 0, 'Hard to sell quickly': 0 };
    sum.mf.forEach((h) => { b[h.bucket === 'Debt' && /liquid|overnight|money market/i.test(h.category) ? 'Within a day' : 'Within a week'] += h.value; });
    sum.st.forEach((h) => { b['Within a week'] += h.value; });
    sum.ot.forEach((h) => { b[/Savings|Liquid/i.test(h.category) ? 'Within a day' : /Real estate/i.test(h.category) ? 'Hard to sell quickly' : /Fixed|PPF|Bonds/i.test(h.category) ? 'Locked or penalty to break' : 'Within a week'] += h.value; });
    for (const a of state.assets || []) {
      const v = assetValue(a, today, state.cache.metal || {}).value;
      const t = a.type || '';
      const k = /Bank|cash/i.test(t) ? 'Within a day'
        : /House|Land|Car|Two-wheeler|Gadget|ESOP|lent/i.test(t) ? 'Hard to sell quickly'
        : /PPF|EPF|SSY|Sukanya|NSC|KVP|SCSS|NPS|Fixed|Recurring|Post Office|Bond|Insurance/i.test(t) ? (a.maturity && a.maturity <= today ? 'Within a day' : 'Locked or penalty to break')
        : 'Within a week';
      b[k] += v;
    }
    return Object.entries(b).map(([name, value]) => ({ name, value }));
  }

  // ---------- spreadsheet import ----------
  function parseCSV(text) {
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
      else if (c === '"') q = true;
      else if (c === ',' || c === ';' || c === '\t') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some((x) => x));
  }
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  // Returns ISO date or null. Rejects impossible dates instead of rolling them over (31-02 is not 2 March).
  function parseDateAny(s, monthFirst = false) {
    s = String(s || '').trim().replace(/[ T]\d{1,2}:\d{2}(:\d{2})?(\.\d+)?\s*(AM|PM)?$/i, '');
    let m, y, mo, d;
    const yr = (v) => (v.length === 2 ? 2000 + +v : +v);
    if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) [y, mo, d] = [+m[1], +m[2], +m[3]];
    else if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/))) [d, mo, y] = monthFirst ? [+m[2], +m[1], yr(m[3])] : [+m[1], +m[2], yr(m[3])];
    else if ((m = s.match(/^(\d{1,2})[-/ ]([A-Za-z]{3})[A-Za-z]*[-/ ,]+(\d{2}|\d{4})$/)) && MON[m[2].toLowerCase()]) [d, mo, y] = [+m[1], MON[m[2].toLowerCase()], yr(m[3])];
    else return null;
    const dt = new Date(y, mo - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d ? toISO(dt) : null;
  }
  const money = (x) => { const t = String(x || '').trim(), neg = /^\(.*\)$/.test(t); const v = parseFloat(t.replace(/[₹,\s()]|Rs\.?|INR/gi, '')); return isNaN(v) ? null : neg ? -v : v; };
  // Map a sheet's header row to the fields we need; returns rows of { date, fund, type, amount, units } plus problems.
  function readSheet(rows) {
    if (!rows.length) return { items: [], problems: ['The file is empty'] };
    const h = rows[0].map((x) => x.toLowerCase().trim());
    // try each name in order; exact header first, then contains; skip columns that only look similar
    const find = (names, avoid = /$^/) => { for (const n of names) { const i = h.findIndex((x) => x === n); if (i >= 0) return i; } for (const n of names) { const i = h.findIndex((x) => x.includes(n) && !avoid.test(x)); if (i >= 0) return i; } return -1; };
    const ix = {
      date: find(['date', 'transaction date', 'trade date', 'txn date'], /nav|maturity|due/),
      fund: find(['scheme code', 'amfi code', 'isin', 'scheme name', 'scheme', 'fund name', 'fund'], /house|amc|type|category|manager/),
      type: find(['type', 'transaction type', 'txn type', 'transaction', 'action'], /scheme|plan|fund|asset/),
      amount: find(['amount', 'invested amount', 'purchase amount', 'investment'], /current|market|nav|units/),
      units: find(['units', 'unit', 'quantity', 'qty'], /price|nav/),
    };
    const problems = [];
    if (ix.date < 0 || ix.fund < 0 || ix.amount < 0) return { items: [], problems: ['Need at least these columns: Date, Fund (name, scheme code or ISIN) and Amount'] };
    const items = [];
    // if any day-first reading is impossible but month-first works (e.g. 9/25/2024), the whole file is US-style
    const monthFirst = rows.slice(1).some((r) => { const v = String(r[ix.date] || ''); const m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.]/); return m && +m[2] > 12 && +m[1] <= 12; });
    rows.slice(1).forEach((r, n) => {
      const date = parseDateAny(r[ix.date], monthFirst), amount = money(r[ix.amount]), units = ix.units >= 0 ? money(r[ix.units]) : null;
      const t = (ix.type >= 0 ? r[ix.type] : '').toLowerCase();
      if (/dividend|idcw|stamp|stt|tds|reversal|rejected|bonus|charges/.test(t)) { problems.push(`Row ${n + 2} skipped (${t})`); return; }
      const type = /sell|redeem|redemption|withdraw|switch.?out|stp.?out|swp/.test(t) ? 'sell' : 'buy';
      if (!date || !(Math.abs(amount) > 0) || !r[ix.fund]) { problems.push(`Row ${n + 2} skipped (missing date, fund or amount)`); return; }
      items.push({ date, fund: r[ix.fund], type: amount < 0 ? 'sell' : type, amount: Math.abs(amount), units: units != null ? Math.abs(units) : null });
    });
    return { items, problems, monthFirst };
  }

  // ---------- tax year summary ----------
  // Indian tax year (1 Apr – 31 Mar). Old-regime deductions: Section 123 (was 80C, ₹1.5 lakh) and Section 124 (was 80D, health insurance).
  function taxYear(state, fyStart, today = todayISO()) {
    const fy = fyRange(fyStart), inFy = (d) => d && d >= fy.start && d <= fy.end;
    const gains = realisedAll(state).filter((r) => inFy(r.date));
    const eq = gains.filter((r) => r.equity);
    const ltcg = eq.filter((r) => r.term === 'Long-term').reduce((a, r) => a + r.gain, 0);
    const stcg = eq.filter((r) => r.term === 'Short-term').reduce((a, r) => a + r.gain, 0);
    const other = gains.filter((r) => !r.equity).reduce((a, r) => a + r.gain, 0);
    // Section 123 items
    const items = [];
    const elss = state.mfTx.filter((t) => t.type !== 'sell' && inFy(t.date) && /ELSS|Tax Saver/i.test(`${t.category} ${t.schemeName} ${state.cache.nav[t.schemeCode]?.category || ''}`)).reduce((a, t) => a + t.amount, 0);
    if (elss) items.push({ name: 'ELSS tax-saver funds', amount: elss });
    for (const a of state.assets || []) {
      if (!/PPF|Sukanya|NSC/i.test(a.type || '')) continue; // EPF: your own share is entered by hand on the Tax page
      let amt = 0;
      if (a.method === 'recurring') {
        // the opening balance is money deposited in earlier years, so only the regular plan counts here
        if (a.plan && a.plan.amount > 0 && a.plan.from) {
          const step = a.plan.every === 'year' ? 12 : 1, s0 = parseISO(a.plan.from), day = a.plan.day || s0.getDate();
          const stop = [a.plan.until, a.maturity].filter(Boolean).sort()[0];
          for (let i = 0; i < 1200; i++) { const y = s0.getFullYear(), m = s0.getMonth() + i * step; const d = toISO(new Date(y, m, Math.min(day, daysInMonth(y, m)))); if (d > fy.end || d > today || (stop && d > stop)) break; if (inFy(d)) amt += a.plan.amount; }
        }
      } else if (a.method === 'deposit' && inFy(a.start)) amt += a.principal || 0;
      if (amt) items.push({ name: a.name, amount: amt });
    }
    const lifePrem = (state.policies || []).filter((p) => /Term|Life/i.test(p.type)).reduce((a, p) => a + premiumsInFy(p, fy, today), 0);
    if (lifePrem) items.push({ name: 'Life / term insurance premiums', amount: lifePrem });
    const extra = state.settings.taxExtra?.[fy.start] || 0;
    if (extra) items.push({ name: 'Other items you added (EPF own share, home-loan principal, tuition fees…)', amount: extra });
    const s123 = items.reduce((a, x) => a + x.amount, 0);
    const health = (state.policies || []).filter((p) => /Health/i.test(p.type) && !/Employer/i.test(p.type)).reduce((a, p) => a + premiumsInFy(p, fy, today), 0);
    return { fy, gains, ltcg, stcg, other, s123Items: items, s123, s123Limit: 150000, health, healthLimit: 25000 };
  }
  function premiumsInFy(p, fy, today = todayISO()) {
    if (!p.nextDue || !p.premium) return 0;
    const from = p.since || (fy.start <= today && today <= fy.end ? fy.start : '9999'); // without a start date, only the current year is counted
    const step = ({ monthly: 1, quarterly: 3, 'half-yearly': 6, yearly: 12 })[p.frequency] || 12, s0 = parseISO(p.nextDue);
    let n = 0;
    for (let i = -240; i < 240; i++) { const y = s0.getFullYear(), m = s0.getMonth() + i * step; const d = toISO(new Date(y, m, Math.min(s0.getDate(), daysInMonth(y, m)))); if (d >= fy.start && d <= fy.end && d <= today && d >= from && (!p.renewal || d <= p.renewal)) n++; }
    return n * p.premium;
  }

  // ---------- whole-wealth mix ----------
  const WEALTH = ['Equity', 'Debt & fixed income', 'Gold & silver', 'Real estate', 'Cash'];
  function wealthMix(state, sum, today = todayISO()) {
    const m = Object.fromEntries(WEALTH.map((k) => [k, 0]));
    sum.mf.forEach((h) => { m[h.bucket === 'Debt' || /Arbitrage/i.test(h.category) ? 'Debt & fixed income' : h.bucket === 'Gold' ? 'Gold & silver' : 'Equity'] += h.value; }); // hybrid counted as equity (most hold 65%+ equity)
    sum.st.forEach((h) => { m.Equity += h.value; });
    sum.ot.forEach((h) => { const c = h.category || ''; const k = /Gold|Silver/i.test(c) ? 'Gold & silver' : /Fixed|Bond|PPF|Liquid/i.test(c) ? 'Debt & fixed income' : /Savings/i.test(c) ? 'Cash' : /Real estate/i.test(c) ? 'Real estate' : /Crypto/i.test(c) ? 'Equity' : null; if (k) m[k] += h.value; });
    for (const a of state.assets || []) {
      const v = assetValue(a, today, state.cache.metal || {}).value, t = a.type || '';
      if (/Car|Two-wheeler|Gadget/i.test(t)) continue; // things you use, not investments
      const k = /Bank|cash/i.test(t) ? 'Cash' : /House|Land/i.test(t) ? 'Real estate' : a.method === 'grams' ? 'Gold & silver'
        : /NPS|US \/ foreign|ESOP|Crypto/i.test(t) ? 'Equity' : /Insurance|lent|^Other$/i.test(t) ? null : 'Debt & fixed income';
      if (k) m[k] += v;
    }
    const total = Object.values(m).reduce((a, b) => a + b, 0);
    return WEALTH.map((name) => ({ name, value: m[name], share: total ? m[name] / total : 0 }));
  }

  // Time-weighted index of the fund portfolio: market movement only, new money and withdrawals removed.
  // idx_t = idx_{t-1} × (V_t − flow_t) / V_{t-1}, where flow is the change in money put in between samples.
  function flowIndex(series) {
    const out = []; let idx = 100;
    for (let i = 0; i < series.length; i++) {
      const p = series[i];
      if (i > 0) { const q = series[i - 1]; const flow = p.invested - q.invested; if (q.value > 0) idx *= Math.max(0, (p.value - flow) / q.value); }
      out.push([p.date, idx]);
    }
    return out;
  }

  // ---------- my rules ----------
  // trigger: { type: 'nifty-fall' | 'portfolio-fall', pct } | { type: 'fund-behind', pts } | { type: 'mix-drift', pts } | { type: 'none' }
  function ruleState(rule, ctx) {
    const t = rule.trigger || { type: 'none' };
    switch (t.type) {
      case 'nifty-fall': { const dd = ctx.niftyDD; if (dd == null) return { known: false }; return { known: true, hit: -dd >= t.pct / 100, rearm: -dd < t.pct / 200, now: `Nifty 50 is ${(Math.max(0, -dd) * 100).toFixed(1)}% below its 1-year high` }; }
      case 'portfolio-fall': { const dd = ctx.portDD; if (dd == null) return { known: false }; return { known: true, hit: -dd >= t.pct / 100, rearm: -dd < t.pct / 200, now: `Your funds are ${(Math.max(0, -dd) * 100).toFixed(1)}% below their 1-year high` }; }
      case 'fund-behind': { const fs = ctx.funds || []; if (!fs.some((f) => f.r3 != null && f.ix?.r3 != null)) return { known: false }; const bad = fs.filter((f) => f.r3 != null && f.ix?.r3 != null && (f.ix.r3 - f.r3) * 100 >= t.pts); return { known: true, hit: bad.length > 0, rearm: bad.length === 0, now: bad.length ? `${bad.map((f) => f.name).join(', ')} trail${bad.length === 1 ? 's' : ''} its index by ${t.pts}+ points a year over 3 years` : 'No fund trails its index by that much' }; }
      case 'mix-drift': { const d = ctx.mixDrift; if (d == null) return { known: false }; return { known: true, hit: d * 100 >= t.pts, rearm: d * 100 < t.pts / 2, now: `Your mix is up to ${(d * 100).toFixed(1)} points off target` }; }
      default: return { known: true, hit: false, rearm: true, now: '' };
    }
  }
  // Updates fired/armed flags; returns rules that just fired (once per episode until conditions ease).
  function evaluateRules(rules, ctx, today = todayISO()) {
    const fired = [];
    for (const r of rules || []) {
      if (r.paused) continue;
      const st = ruleState(r, ctx);
      r.status = st;
      if (!st.known) continue;
      if (st.hit && !r.active) { r.active = true; r.firedAt = today; fired.push(r); }
      else if (!st.hit && st.rearm) r.active = false;
    }
    return fired;
  }

  function emptyState() {
    return { version: 2, mfTx: [], sips: [], stocks: [], others: [], goals: [], snapshots: {}, journal: [], assets: [], loans: [], policies: [], rules: [], cache: { nav: {}, prices: {} }, settings: { theme: 'light', sipConfirmMigrated: true } };
  }
  function migrate(s) {
    const e = emptyState();
    if (!s || typeof s !== 'object') return e;
    if (s.mfTx && !(s.settings && s.settings.sipConfirmMigrated)) {
      // instalments added before the SIP-confirmation check existed are treated as already confirmed
      s.mfTx.forEach((t) => { if (t.source === 'sip') t.confirmed = true; });
      s.settings = { ...(s.settings || {}), sipConfirmMigrated: true };
    }
    return {
      ...e, ...s, version: 2,
      mfTx: s.mfTx || [], sips: s.sips || [], stocks: s.stocks || [], others: s.others || [], goals: s.goals || [], snapshots: s.snapshots || {}, journal: s.journal || [], assets: s.assets || [], loans: s.loans || [], policies: s.policies || [], rules: s.rules || [],
      cache: { nav: s.cache?.nav || {}, prices: s.cache?.prices || {}, metal: s.cache?.metal || null },
      settings: { ...e.settings, ...(s.settings || {}) },
    };
  }

  const Core = {
    toISO, parseISO, todayISO, addDays, addYears, daysBetween, uid, round,
    navOnOrAfter, navOnOrBefore, sipDueDates, nextSipDate, pendingSipTransactions,
    xirr, cagr, drawdown, fifo, bucketOf, mfHoldings, stockHoldings, otherHoldings, summary,
    mfSeries, benchmarkCompare, fyRange, applyCas, fundHouse, parseCSV, parseDateAny, readSheet, taxYear, flowIndex, WEALTH, wealthMix, ruleState, evaluateRules, upcomingEvents, liquidity, nextDue, assetValue, emi, loanStatus, netWorth, workingDaysBetween, unitsOn, dataHealth, CLASSES, classOf, mixNow, steer, monthsToTarget, realisedAll, monthReview, monthEnd, assetValues, annuity, goalStatus, linkedShare, emergencyCover, sipFutureValue, emptyState, migrate,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Core;
  else root.Core = Core;
})(typeof window !== 'undefined' ? window : globalThis);
