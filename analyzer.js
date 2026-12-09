// Money Hub — rule-based portfolio analyzer. Pure functions; works offline on data already in the app.
// Tax rules used (FY 2026-27, equity-oriented funds & listed shares): LTCG after 12 months at 12.5% above ₹1.25 lakh a year; STCG 20%.
(function (root) {
  const C = typeof module !== 'undefined' && module.exports ? require('./core.js') : root.Core;
  const LTCG_EXEMPT = 125000, LTCG_RATE = 0.125, STCG_RATE = 0.2;

  let MASK = false;
  const inr = (n) => (MASK ? '₹ ••••' : '₹' + Math.round(n).toLocaleString('en-IN'));
  const pc = (n, dp = 1) => (n * 100).toFixed(dp) + '%';

  function analyze({ state, sum, histories, bench, benches = {}, today = C.todayISO(), privacy = false }) {
    MASK = !!privacy;
    const checks = [];
    const push = (level, title, body) => checks.push({ level, title, body });
    const mf = sum.mf;
    const equityMf = mf.filter((h) => h.bucket !== 'Debt' && h.bucket !== 'Gold');
    const mfValue = mf.reduce((s, h) => s + h.value, 0);
    const total = sum.value;

    // 1. Benchmark: same cash flows into a Nifty 50 index fund
    let benchCompare = null;
    if (bench && bench.hist && mf.length) {
      benchCompare = C.benchmarkCompare(state, bench.hist, today);
      const firstDate = state.mfTx.reduce((m, t) => (t.date < m ? t.date : m), today);
      if (C.daysBetween(firstDate, today) < 180) {
        push('info', 'Too early to judge fund performance', 'Your first fund entry is under six months old. Fund returns over short periods are mostly noise, so give it at least a year before comparing.');
      } else if (benchCompare) {
        const diff = mfValue - benchCompare.value;
        push(diff >= 0 ? 'good' : 'watch',
          diff >= 0 ? `Your funds are ahead of the Nifty 50 by ${inr(diff)}` : `Your funds are behind the Nifty 50 by ${inr(-diff)}`,
          `If every rupee you put into funds had gone into a Nifty 50 index fund on the same days, it would be worth ${inr(benchCompare.value)} today, versus ${inr(mfValue)} now.` +
          (benchCompare.xirr != null && sum.mf.length ? ` That is an XIRR of ${pc(benchCompare.xirr)} for the index.` : ''));
      }
    }

    // 2. Per-fund trailing returns vs benchmark
    const b1 = bench?.hist ? C.cagr(bench.hist, 1) : null;
    const b3 = bench?.hist ? C.cagr(bench.hist, 3) : null;
    const funds = mf.map((h) => {
      const hist = histories[h.schemeCode];
      // compare each fund with the index of its own category (falls back to the Nifty 50)
      const own = benches[h.bucket] && benches[h.bucket].hist ? benches[h.bucket] : bench;
      const ix = own?.hist ? { label: own.label || 'Nifty 50', r1: C.cagr(own.hist, 1), r3: C.cagr(own.hist, 3), r5: C.cagr(own.hist, 5) } : null;
      const bxFlows = own?.hist ? C.benchmarkCompare({ mfTx: state.mfTx.filter((t) => t.schemeCode === h.schemeCode) }, own.hist, today) : null;
      return { ...h, r1: C.cagr(hist, 1), r3: C.cagr(hist, 3), r5: C.cagr(hist, 5), dd: C.drawdown(hist), ix, ixSame: bxFlows };
    });
    for (const f of funds) {
      if (f.bucket === 'Debt' || f.bucket === 'Gold') continue;
      if (f.r3 != null && f.ix?.r3 != null && f.r3 < f.ix.r3 - 0.02) {
        push('watch', `${short(f.schemeName)} has trailed its index over 3 years`,
          `It grew ${pc(f.r3)} a year over 3 years against ${pc(f.ix.r3)} for the ${f.ix.label} index fund, which you could buy for a much lower fee. One bad stretch isn't a verdict; check again in 6 months.`);
      }
      if (f.dd && f.dd.fromPeak < -0.15) {
        push('info', `${short(f.schemeName)} is ${pc(-f.dd.fromPeak, 0)} below its 1-year high`,
          'Falls like this are normal for equity funds. SIP instalments during a fall buy more units at lower prices.');
      }
    }

    // 3. Plan type
    for (const h of mf) {
      if (/regular/i.test(h.schemeName)) push('watch', `${short(h.schemeName)} is a Regular plan`, 'Regular plans include distributor commission, usually 0.5–1.5% a year more in expenses than the Direct plan of the same fund. Over 10+ years that difference adds up.');
      if (/idcw|dividend/i.test(h.schemeName)) push('info', `${short(h.schemeName)} pays out IDCW`, 'Payouts are taxed at your slab rate. The Growth option keeps money compounding and is taxed only when you sell.');
    }

    // 4. Mix within equity funds
    const eqVal = equityMf.reduce((s, h) => s + h.value, 0);
    const mix = {};
    equityMf.forEach((h) => { mix[h.bucket] = (mix[h.bucket] || 0) + h.value; });
    const mixList = Object.entries(mix).map(([name, v]) => ({ name, value: v, share: eqVal ? v / eqVal : 0 })).sort((a, b) => b.value - a.value);
    const small = (mix['Small cap'] || 0) + (mix['Mid cap'] || 0) * 0.5;
    if (eqVal > 0 && (mix['Small cap'] || 0) / eqVal > 0.35) {
      push('watch', `Small caps are ${pc((mix['Small cap'] || 0) / eqVal, 0)} of your equity funds`,
        'Small cap funds have historically fallen 40–60% in bad markets and can take years to recover. Fine for money you will not need for 7+ years; riskier for anything sooner.');
    }
    if (eqVal > 0 && (mix['Sector / theme'] || 0) / eqVal > 0.2) {
      push('watch', 'Large share in sector or theme funds', 'These depend on one industry doing well. Most diversified portfolios keep them small.');
    }
    const byBucket = {};
    equityMf.forEach((h) => (byBucket[h.bucket] ||= []).push(h));
    for (const [b, list] of Object.entries(byBucket)) {
      if (list.length > 1 && b !== 'Index') push('info', `${list.length} funds in the same category (${b})`, `${list.map((h) => short(h.schemeName)).join(' and ')} likely hold many of the same stocks, so the second one adds little diversification.`);
    }

    // 5. Asset mix
    const share = (name) => (sum.allocation.find((a) => a.name === name)?.value || 0) / (total || 1);
    const stable = share('Debt funds') + share('Gold') + share('Fixed deposit') + share('Bonds') + share('PPF / EPF') + share('Silver');
    if (total > 0 && stable < 0.05) {
      push('info', 'Almost everything is in equity', 'Your portfolio has little in debt, gold or deposits. That suits long-term goals; for money needed within 3 years, or an emergency fund, a steadier option avoids having to sell during a fall.');
    }
    const top = [...sum.mf.map((h) => ({ n: short(h.schemeName), v: h.value })), ...sum.st.map((h) => ({ n: h.name || h.symbol, v: h.value })), ...sum.ot.map((h) => ({ n: h.name, v: h.value }))].sort((a, b) => b.v - a.v);
    if (top.length > 1 && top[0].v / total > 0.5) push('info', `${top[0].n} is ${pc(top[0].v / total, 0)} of everything`, 'One holding drives most of your results. That is common early on and evens out as you add more.');
    for (const s of sum.st) if (total > 0 && s.value / total > 0.2) push('watch', `${s.name || s.symbol} is ${pc(s.value / total, 0)} of your portfolio`, 'A single company can fall sharply on its own news. Funds spread that risk across many companies.');

    // 5b. Emergency fund
    const goals = state.goals || [];
    const em = goals.find((g) => g.kind === 'emergency');
    if (!em && total > 0) push('info', 'No emergency fund set up', 'Keeping 3 to 6 months of expenses somewhere safe means a surprise bill never forces you to sell funds during a fall. Set it up on the Goals page.');
    else if (em && state.settings.monthlyExpense) {
      const cov = C.emergencyCover(state, sum, today);
      if (cov && cov.months < 3) push('watch', `Emergency fund covers ${cov.months.toFixed(1)} months`, `The aim is ${cov.targetMonths} months (${inr(cov.status.target)}). Building this first protects your SIPs: you won't need to stop or sell them when something unexpected comes up.`);
      else if (cov) push('good', `Emergency fund covers ${cov.months.toFixed(1)} months`, cov.months >= cov.targetMonths ? 'Target reached. New savings can go to your other goals.' : `On the way to ${cov.targetMonths} months.`);
    }
    for (const g of goals.filter((x) => x.kind !== 'emergency')) {
      const st = C.goalStatus(g, state, sum, today);
      if (st.status === 'behind') push('watch', `"${g.name}" is behind`, `Expected ${inr(st.projected)} by ${g.by.slice(0, 7)} against ${inr(st.target)}. About ${inr(st.gapMonthly)} more a month would close the gap.`);
    }

    // 6. Housekeeping
    for (const o of state.others) {
      if (o.updatedAt && C.daysBetween(o.updatedAt, today) > 60) push('info', `Update the value of ${o.name}`, `Last updated ${C.daysBetween(o.updatedAt, today)} days ago, so its gain and your totals may be off.`);
    }
    const skipped = state.sips.reduce((s, x) => s + (x.skipped || []).length, 0);
    if (skipped) push('info', `${skipped} SIP instalment${skipped > 1 ? 's' : ''} marked as skipped`, 'If any of these were actually paid, add them back as purchases so your returns stay accurate.');

    // 7. Tax for this financial year (FIFO, equity-oriented funds + stocks)
    const fy = C.fyRange(today);
    let realisedLT = 0, realisedST = 0;
    for (const h of mf) {
      if (h.bucket === 'Debt') continue;
      for (const r of h.realised) if (r.date >= fy.start && r.date <= fy.end) (r.days > 365 ? (realisedLT += r.proceeds - r.cost) : (realisedST += r.proceeds - r.cost));
    }
    const unrealLT = equityMf.reduce((s, h) => s + Math.max(0, h.ltGain), 0);
    const unrealST = equityMf.reduce((s, h) => s + h.stGain, 0);
    const room = Math.max(0, LTCG_EXEMPT - Math.max(0, realisedLT));
    const harvest = Math.min(room, unrealLT);
    const soon = equityMf.filter((h) => h.soonLT > 0.001);
    const tax = {
      fy, realisedLT, realisedST, unrealLT, unrealST, room, harvest,
      estTaxIfSoldAll: Math.max(0, realisedLT + unrealLT - LTCG_EXEMPT) * LTCG_RATE + Math.max(0, realisedST + unrealST) * STCG_RATE,
      soon: soon.map((h) => ({ name: short(h.schemeName), units: h.soonLT })),
      under1y: equityMf.filter((h) => h.stUnits > 0.001).map((h) => ({ name: short(h.schemeName), units: h.stUnits, gain: h.stGain })),
    };
    if (harvest > 1000) {
      push('good', `You can book about ${inr(harvest)} of gains tax-free this ${fy.label}`,
        `Long-term gains on equity funds up to ₹1.25 lakh a year are tax-free. Selling units older than a year and buying them back resets your cost, so this part of the gain is never taxed later. Do it before 31 March.`);
    }
    if (soon.length) push('info', 'Some units turn long-term within 60 days', `${soon.map((s) => short(s.schemeName)).join(', ')}: selling these units now would be taxed at 20% (short-term) instead of 12.5% after they cross one year.`);

    // 8. Fund houses
    const houses = {};
    mf.forEach((h) => { houses[h.house] = (houses[h.house] || 0) + h.value; });
    const amc = Object.entries(houses).map(([name, v]) => ({ name, value: v, share: mfValue ? v / mfValue : 0 })).sort((a, b) => b.value - a.value);
    if (amc.length > 1 && amc[0].share > 0.6) push('info', `${pc(amc[0].share, 0)} of your fund money is with ${amc[0].name}`, 'Funds are held in trust, so this is not a safety risk, but one fund house\'s investing style drives most of your results.');

    // 9. Best & worst (absolute return on your own money)
    const ranked = [...mf].sort((a, b) => b.gainPct - a.gainPct).map((h) => ({ schemeCode: h.schemeCode, name: short(h.schemeName), gainPct: h.gainPct, gain: h.gain, xirr: h.xirr }));

    // 10. Keep / Review / Consider exiting, one card per fund
    const actions = funds.map((f) => {
      const exit = [], review = [];
      const isEq = f.bucket !== 'Debt' && f.bucket !== 'Gold';
      const smallMid = /Small|Mid/.test(f.bucket);
      if (/regular/i.test(f.schemeName)) exit.push('Regular plan: the Direct plan of the same fund costs about 0.5–1.5% a year less.');
      const ix = f.ix;
      if (isEq && f.r3 != null && ix?.r3 != null) {
        const gap = ix.r3 - f.r3;
        const sameIndex = ix.label !== 'Nifty 50' || !smallMid;
        if (gap > 0.04 && f.r1 != null && ix.r1 != null && f.r1 < ix.r1 && sameIndex) exit.push(`Behind the ${ix.label} index by ${(gap * 100).toFixed(1)} points a year over 3 years, and behind over the last year too.`);
        else if (gap > 0.02) review.push(`Behind the ${ix.label} index by ${(gap * 100).toFixed(1)} points a year over 3 years.`);
      } else if (isEq && f.r3 == null && f.r1 != null && ix?.r1 != null && f.r1 < ix.r1 - 0.06) {
        review.push(`Behind the ${ix.label} index by ${((ix.r1 - f.r1) * 100).toFixed(1)} points over the last year (too new for a 3-year view).`);
      }
      const twins = funds.filter((g) => g !== f && g.bucket === f.bucket && isEq && f.bucket !== 'Index');
      for (const g of twins) {
        const mine = f.r3 ?? f.r1, theirs = g.r3 ?? g.r1;
        if (mine != null && theirs != null && theirs - mine > 0.015) (f.r3 != null && g.r3 != null && theirs - mine > 0.03 ? exit : review).push(`Overlaps with ${short(g.schemeName)} (same category), which has done better.`);
      }
      if (/idcw|dividend/i.test(f.schemeName)) review.push('IDCW option: payouts are taxed at your slab rate; Growth usually suits long-term money.');
      if (f.bucket === 'Sector / theme') review.push('Sector or theme fund: depends on one industry.');
      if (f.dd && f.dd.fromPeak < -0.25) review.push(`Down ${pc(-f.dd.fromPeak, 0)} from its 1-year high.`);
      const level = exit.length ? 'exit' : review.length ? 'review' : 'keep';
      const reasons = exit.length ? exit.concat(review) : review.length ? review : [
        f.r3 != null && ix?.r3 != null ? `Grew ${pc(f.r3)} a year over 3 years vs ${pc(ix.r3)} for the ${ix.label} index.` : f.r1 != null && ix?.r1 != null ? `Grew ${pc(f.r1)} over the last year vs ${pc(ix.r1)} for the ${ix.label} index.` : 'Nothing flagged by the rules.'];
      const note = level === 'exit' && f.stUnits > 0.001 ? `${f.stUnits.toFixed(1)} units are under a year old: selling those means 20% tax and usually a 1% exit load.` : null;
      return { schemeCode: f.schemeCode, name: short(f.schemeName), bucket: f.bucket, value: f.value, level, reasons, note };
    });

    const order = { watch: 0, good: 1, info: 2 };
    checks.sort((a, b) => order[a.level] - order[b.level]);
    return { checks, funds, bench1: b1, bench3: b3, benchCompare, mixList, tax, smallTilt: eqVal ? small / eqVal : 0, amc, ranked, actions };
  }

  function short(n) { return String(n || '').replace(/\s*-\s*(Direct|Regular) Plan.*$/i, '').replace(/\s+Fund$/i, ''); }

  const Analyzer = { analyze, LTCG_EXEMPT, LTCG_RATE, STCG_RATE };
  if (typeof module !== 'undefined' && module.exports) module.exports = Analyzer;
  else root.Analyzer = Analyzer;
})(typeof window !== 'undefined' ? window : globalThis);
