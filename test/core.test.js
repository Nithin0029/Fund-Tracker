const assert = require('assert');
const C = require('../core.js');
const A = require('../analyzer.js');
const mk = (g) => { const h = []; let n = 100; for (let d = new Date(2022,0,3); d <= new Date(2026,11,4); d.setDate(d.getDate()+1)) { if (d.getDay()%6===0) continue; n *= 1+g; h.push([C.toISO(d), +n.toFixed(4)]); } return h; };
const hist = mk(0.0005), bench = mk(0.0004);
assert.equal(C.navOnOrAfter(hist,'2025-02-01').date,'2025-02-03');
assert.equal(C.navOnOrBefore(hist,'2025-02-01').date,'2025-01-31');
const s = C.emptyState();
s.sips.push({ id:'a', schemeCode:'1', schemeName:'Test Small Cap Fund - Direct Plan - Growth', category:'Equity Scheme - Small Cap Fund', amount:3000, day:31, startDate:'2025-01-15', endDate:null, skipped:['a:2025-03'] });
assert.equal(C.sipDueDates(s.sips[0],'2026-12-05').length, 23);
const tx = C.pendingSipTransactions(s, {'1':hist}, '2026-12-05');
assert.equal(tx.length, 22);
s.mfTx.push(...tx);
assert.equal(C.pendingSipTransactions(s, {'1':hist}, '2026-12-05').length, 0);
s.cache.nav['1'] = { nav: hist.at(-1)[1], prevNav: hist.at(-2)[1], date: hist.at(-1)[0], category:'Equity Scheme - Small Cap Fund' };
// a redemption to exercise FIFO
s.mfTx.push({ id:'r', schemeCode:'1', schemeName:'x', type:'sell', date:'2026-06-01', amount: 5000, units: 5000/C.navOnOrAfter(hist,'2026-06-01').nav });
const sum = C.summary(s, {'1':hist}, '2026-12-05');
assert(Math.abs(sum.xirr - (Math.pow(1.0005,261)-1)) < 0.01, 'xirr ' + sum.xirr);
const h = sum.mf[0];
assert(Math.abs(h.realised.reduce((a,r)=>a+r.proceeds,0) - 5000) < 0.01);
assert(h.realised.every(r => r.days > 365)); // FIFO sells oldest (Jan 2025) lots first
const series = C.mfSeries(s, {'1':hist}, '2026-12-05');
assert.equal(series.at(-1).date, '2026-12-05');
assert(Math.abs(series.at(-1).value - h.value) < 1, 'series end matches holding');
assert(Math.abs(series.at(-1).invested - h.cost) < 1, 'series invested matches FIFO cost');
assert(Math.abs(C.xirr([{date:'2025-01-01',amount:-1000},{date:'2026-01-01',amount:1100}]) - 0.1) < 1e-4);
const fv = C.sipFutureValue(1000, 1, 0, 0); assert.equal(Math.round(fv.fv), 12000);
assert.equal(C.fyRange('2026-12-05').label, 'FY 2026-27'); assert.equal(C.fyRange('2027-02-01').start, '2026-04-01');
assert.equal(C.bucketOf('Equity Scheme - Large & Mid Cap Fund'), 'Flexi / multi cap');
assert.equal(C.bucketOf('Other Scheme - Index Funds'), 'Index');
const an = A.analyze({ state: s, sum, histories: {'1':hist}, bench: { hist: bench, name: 'Nifty' }, today: '2026-12-05' });
console.log(an.checks.map(c => `[${c.level}] ${c.title}`).join('\n'));
console.log('tax', JSON.stringify({ ...an.tax, soon: an.tax.soon.length, under1y: an.tax.under1y.length }));
assert(an.benchCompare.value > 0);
// goals
{
  const g = C.emptyState();
  g.others.push({ id: 'fd', name: 'FD', category: 'Fixed deposit', invested: 30000, currentValue: 30000, date: '2026-01-01' });
  g.settings.monthlyExpense = 10000;
  g.goals.push({ id: 'e', kind: 'emergency', name: 'Emergency fund', months: 6, target: 60000, by: '2027-12-09', ret: 6, links: { 'ot:fd': 1 }, extraMonthly: 2000 });
  const sm = C.summary(g, {}, '2026-12-09');
  const st = C.goalStatus(g.goals[0], g, sm, '2026-12-09');
  assert.equal(Math.round(st.current), 30000); assert.equal(st.months, 12);
  // 30000*1.06 + ~24.7k of contributions ≈ 56.5k < 60k -> behind
  assert.equal(st.status, 'behind', JSON.stringify(st));
  // the extra needed must close the gap exactly
  const fixed = C.goalStatus({ ...g.goals[0], extraMonthly: st.needMonthly }, g, sm, '2026-12-09');
  assert(Math.abs(fixed.projected - 60000) < 1, 'needMonthly closes the gap: ' + fixed.projected);
  assert.equal(Math.round(C.emergencyCover(g, sm).months), 3);
  assert.equal(Math.round(C.annuity(1000, 12, 0)), 12000);
}
// goal due in 10 days is not 'overdue'
{
  const g2 = C.emptyState();
  const sm2 = C.summary(g2, {}, '2026-12-09');
  const st2 = C.goalStatus({ id: 'x', name: 'x', target: 1000, by: '2026-12-19', ret: 0, links: {}, extraMonthly: 0 }, g2, sm2, '2026-12-09');
  assert.notEqual(st2.status, 'overdue'); assert.equal(st2.months, 1);
  assert.equal(C.goalStatus({ id: 'y', name: 'y', target: 1000, by: '2026-12-01', ret: 0, links: {} }, g2, sm2, '2026-12-09').status, 'overdue');
}
console.log('all tests passed');
{
  const r = C.realisedAll(s);
  assert(r.length > 0 && r.every((x) => x.term === 'Long-term'));
  const mr = C.monthReview(s, { '1': hist }, '2026-06', '2026-12-05');
  assert(mr.tookOut === 5000 && mr.putIn === 3000, JSON.stringify({ i: mr.putIn, o: mr.tookOut }));
  // value change = money in - money out + market move
  assert(Math.abs(mr.change - (mr.putIn - mr.tookOut + mr.market)) < 1e-6);
  assert(mr.market > 0);
  console.log('report tests passed');
}
{
  const cur = { A: 800, B: 200 }, tgt = { A: 50, B: 50 };
  const put = C.steer(cur, tgt, 1000);
  assert(Math.abs(put.A + put.B - 1000) < 1e-6);
  assert(Math.abs(put.A - 200) < 1e-6 && Math.abs(put.B - 800) < 1e-6, JSON.stringify(put)); // lands exactly on 50/50
  const put2 = C.steer({ A: 500, B: 500 }, tgt, 100); assert(Math.abs(put2.A - 50) < 1e-6);
  const m = C.monthsToTarget({ A: 8000, B: 2000 }, tgt, 1000); assert(m === 6, 'months ' + m);
  assert.equal(C.monthsToTarget({ A: 8000, B: 2000 }, tgt, 0), null);
  console.log('mix tests passed');
}
{
  // month-start value must be exact even with sparse series sampling
  const long = C.emptyState(); const h9 = []; let n = 10;
  for (let d = new Date(2017, 0, 2); d <= new Date(2026, 11, 4); d.setDate(d.getDate() + 1)) { if (d.getDay() % 6 === 0) continue; n *= 1.0004; h9.push([C.toISO(d), +n.toFixed(4)]); }
  long.sips.push({ id: 'z', schemeCode: '9', schemeName: 'Z', amount: 1000, day: 28, startDate: '2017-01-28', endDate: null, skipped: [] });
  long.mfTx.push(...C.pendingSipTransactions(long, { '9': h9 }, '2026-12-05'));
  const mr = C.monthReview(long, { '9': h9 }, '2026-10', '2026-12-05');
  const units = long.mfTx.filter((t) => t.date <= '2026-09-30').reduce((a, t) => a + t.units, 0);
  const exact = units * C.navOnOrBefore(h9, '2026-09-30').nav;
  assert(Math.abs(mr.startValue - exact) < 1, `start ${mr.startValue} vs ${exact}`);
  // new installs never get their SIP rows auto-confirmed by migrate()
  const fresh = C.migrate(null); fresh.mfTx.push({ source: 'sip' });
  assert(!C.migrate(JSON.parse(JSON.stringify(fresh))).mfTx[0].confirmed);
  console.log('review fixes verified');
}
{
  assert.equal(C.workingDaysBetween('2026-12-04', '2026-12-07'), 1); // Fri -> Mon
  const h = C.emptyState();
  h.mfTx.push({ schemeCode: '1', type: 'buy', date: '2026-10-05', amount: 1000, units: 10, source: 'cas' }, { schemeCode: '1', type: 'buy', date: '2026-11-05', amount: 1000, units: 9, source: 'cas' });
  h.cache.nav['1'] = { nav: 100, date: '2026-12-08' };
  h.settings.lastCas = { at: '2026-12-01', period: { to: '2026-11-30' }, units: { '1': 19 } };
  h.settings.lastBackup = '2026-12-09';
  let r = C.dataHealth(h, '2026-12-09');
  assert(r.every((x) => x.level === 'ok'), JSON.stringify(r));
  h.mfTx[1].units = 9.5; h.cache.nav['1'].date = '2026-12-01';
  r = C.dataHealth(h, '2026-12-09');
  assert(r.find((x) => x.mismatches)?.mismatches[0].diff.toFixed(1) === '0.5');
  assert(r.some((x) => /more than 3 working days/.test(x.title)));
  console.log('health tests passed');
}
{
  // FD: ₹1,00,000 at 7% quarterly for exactly 1 year (365 days) -> 107,185.9
  const fd = C.assetValue({ method: 'deposit', principal: 100000, rate: 7, compounding: 4, start: '2025-01-01', maturity: '2027-01-01' }, '2026-01-01');
  assert(Math.abs(fd.value - 107185.9) < 1, 'fd ' + fd.value);
  assert(Math.abs(fd.atMaturity - 114888.0) < 5, 'fd maturity ' + fd.atMaturity);
  // payout FD keeps principal as value
  assert.equal(C.assetValue({ method: 'deposit', principal: 50000, rate: 7, start: '2025-01-01', payout: true }, '2026-01-01').value, 50000);
  // PPF-like: 12000 deposited a year ago at 7.1% yearly
  const ppf = C.assetValue({ method: 'recurring', rate: 7.1, compounding: 1, contribs: [{ date: '2025-01-01', amount: 12000 }] }, '2026-01-01');
  assert(Math.abs(ppf.value - 12852) < 1, 'ppf ' + ppf.value);
  // property 50L at 5%/yr for 2 years -> 55.125L ; revaluation overrides
  assert(Math.abs(C.assetValue({ method: 'appreciate', cost: 5000000, rate: 5, date: '2024-01-01' }, '2026-01-01').value - 5512500) < 2000);
  assert(Math.abs(C.assetValue({ method: 'appreciate', cost: 5000000, rate: 5, date: '2024-01-01', revals: [{ date: '2026-01-01', value: 6000000 }] }, '2026-01-01').value - 6000000) < 1);
  // bike 1L, 15%/yr, 2 years -> 72,250
  assert(Math.abs(C.assetValue({ method: 'depreciate', cost: 100000, rate: 15, date: '2024-01-01' }, '2026-01-01').value - 72250) < 300);
  // gold grams
  assert.equal(C.assetValue({ method: 'grams', grams: 2, metal: 'gold' }, '2026-01-01', { gold: 7000 }).value, 14000);
  // loan: 5L at 10% for 60 months -> EMI 10,623.52 ; after 12 payments outstanding ~4,18,0xx
  assert(Math.abs(C.emi(500000, 10, 60) - 10623.52) < 0.05);
  const ln = C.loanStatus({ principal: 500000, rate: 10, months: 60, start: '2025-01-05' }, '2025-12-10');
  assert.equal(ln.paid, 12); assert(ln.outstanding > 410000 && ln.outstanding < 420000, 'loan ' + ln.outstanding);
  console.log('asset tests passed');
}
{
  // EPF: opening 50,000 on 2025-04-01 + 3,600/month from 2025-04-01, 8.25% yearly, valued 2026-04-01
  const e = C.assetValue({ method: 'recurring', rate: 8.25, compounding: 1, opening: { date: '2025-04-01', amount: 50000 }, plan: { amount: 3600, every: 'month', from: '2025-04-01' } }, '2026-04-01');
  assert.equal(e.invested, 50000 + 13 * 3600);
  assert(e.value > e.invested && e.value < e.invested * 1.0825, 'epf ' + e.value);
  console.log('recurring plan tests passed');
}
{
  assert.equal(C.migrate({ cache: { metal: { gold: 9000 } } }).cache.metal.gold, 9000);
  const bad = C.assetValue({ method: 'recurring', rate: 7, opening: { date: '', amount: 100 } }, '2026-01-01');
  assert(!isNaN(bad.value));
  // plan from 28 Feb with day 31 keeps every month incl. Feb (clamped)
  const pl = C.assetValue({ method: 'recurring', rate: 0, plan: { amount: 100, every: 'month', from: '2026-02-28', day: 31 } }, '2026-12-31');
  assert.equal(pl.invested, 1100);
  // maturity stops contributions & growth
  const mt = C.assetValue({ method: 'recurring', rate: 10, maturity: '2026-06-30', plan: { amount: 100, every: 'month', from: '2026-01-01' } }, '2027-01-01');
  assert.equal(mt.invested, 600);
  // loan first EMI 31 Jan counts on 28 Feb
  assert.equal(C.loanStatus({ principal: 100000, rate: 10, months: 12, start: '2026-01-31' }, '2026-02-28').paid, 2);
  console.log('v3 review fixes verified');
}
{
  const c = C.emptyState();
  c.sips.push({ id: 's', schemeName: 'X Fund - Direct Plan - Growth', amount: 1000, day: 5, startDate: '2026-01-05' });
  c.loans.push({ id: 'l', name: 'Edu', principal: 100000, rate: 10, months: 24, start: '2026-01-10' });
  c.assets.push({ id: 'f', type: 'Fixed deposit', method: 'deposit', name: 'FD', principal: 1000, rate: 7, start: '2026-01-01', maturity: '2027-01-15' }, { id: 'p', type: 'PPF', method: 'recurring', name: 'PPF', rate: 7.1, opening: { date: '2026-04-01', amount: 1000 } });
  c.policies.push({ id: 'i', name: 'Term plan', premium: 9000, frequency: 'yearly', nextDue: '2025-12-20' });
  const ev = C.upcomingEvents(c, '2026-12-10', 60);
  const kinds = ev.map((e) => e.kind);
  assert(kinds.includes('sip') && kinds.includes('emi') && kinds.includes('maturity') && kinds.includes('premium'), JSON.stringify(ev));
  assert(ev.find((e) => e.kind === 'premium').date === '2026-12-20');
  assert(ev.some((e) => e.key.startsWith('rates:2027-01-01')));
  assert(ev.every((e, i) => i === 0 || ev[i - 1].date <= e.date));
  const lq = C.liquidity(c, C.summary(c, {}, '2026-12-10'), '2026-12-10');
  assert(lq.find((x) => x.name === 'Locked or penalty to break').value > 0);
  console.log('calendar tests passed');
}
{
  const c = C.emptyState();
  c.loans.push({ id: 'x', name: 'No start', principal: 1000, rate: 10, months: 12 }); // must not crash
  c.sips.push({ id: 's', schemeName: 'A', amount: 100, day: 5, startDate: '2026-01-05' });
  c.loans.push({ id: 'l', name: 'L', principal: 100000, rate: 10, months: 24, start: '2026-01-31' });
  c.policies.push({ id: 'm', name: 'Monthly', premium: 500, frequency: 'monthly', nextDue: '2026-01-31', renewal: '2027-06-30' }, { id: 'q', name: 'Q', premium: 1, frequency: 'quarterly', nextDue: '2026-02-15', renewal: '2027-02-15' });
  const ev = C.upcomingEvents(c, '2026-12-10', 365);
  assert.equal(ev.filter((e) => e.kind === 'sip').length, 12);
  assert.equal(ev.filter((e) => e.kind === 'emi').length, 12); // 24 EMIs from Jan 2026: 13 left after Dec 10, 12 fall within a year
  const mp = ev.filter((e) => e.key.startsWith('prem:m:')); assert.equal(mp.length, 6, JSON.stringify(mp.map((e) => e.date))); // policy ends 30 Jun 2027
  assert(mp.some((e) => e.date === '2027-02-28'));
  assert(!ev.some((e) => e.key.startsWith('prem:q:') && e.date >= '2027-02-15'));
  assert(new Set(ev.map((e) => e.key)).size === ev.length, 'unique keys');
  console.log('calendar fixes verified');
}
{
  const rules = [{ id: 'r', text: 'Keep SIPs, add 2000', trigger: { type: 'nifty-fall', pct: 20 } }];
  assert.equal(C.evaluateRules(rules, { niftyDD: -0.1 }).length, 0);
  assert.equal(C.evaluateRules(rules, { niftyDD: -0.22 }).length, 1);
  assert.equal(C.evaluateRules(rules, { niftyDD: -0.25 }).length, 0, 'fires once per episode');
  C.evaluateRules(rules, { niftyDD: -0.15 }); assert(rules[0].active, 'stays active until it eases below half');
  C.evaluateRules(rules, { niftyDD: -0.05 }); assert(!rules[0].active);
  assert.equal(C.evaluateRules(rules, { niftyDD: -0.21 }).length, 1, 're-armed');
  const w = C.emptyState(); w.assets.push({ type: 'Car', method: 'depreciate', cost: 500000, rate: 15, date: '2026-01-01' }, { type: 'Land / plot', method: 'appreciate', cost: 100000, rate: 0, date: '2026-01-01' }, { type: 'Bank account / cash', method: 'manual', value: 100000 });
  const mix = C.wealthMix(w, C.summary(w, {}, '2026-06-01'), '2026-06-01');
  assert.equal(mix.find((x) => x.name === 'Real estate').share, 0.5); // car excluded
  console.log('rules & mix tests passed');
}
{
  // adding money with a flat market is not a fall
  const ix = C.flowIndex([{ date: 'a', value: 130, invested: 100 }, { date: 'b', value: 230, invested: 200 }, { date: 'c', value: 207, invested: 200 }]);
  assert(Math.abs(ix[1][1] - 100) < 1e-9, 'flat after new money');
  assert(Math.abs(ix[2][1] - 90) < 1e-9, '10% real fall');
  console.log('flow index tests passed');
}
{
  const t = C.emptyState();
  t.mfTx.push({ schemeCode: 'e', schemeName: 'Axis ELSS Tax Saver Fund', category: 'Equity Scheme - ELSS', type: 'buy', date: '2026-05-10', amount: 12000, units: 100 });
  t.assets.push({ type: 'PPF', method: 'recurring', name: 'PPF', rate: 7.1, plan: { amount: 5000, every: 'month', from: '2026-01-05' } });
  t.policies.push({ type: 'Term insurance', name: 'Term', premium: 9000, frequency: 'yearly', nextDue: '2025-06-01' }, { type: 'Health insurance', name: 'H', premium: 14000, frequency: 'yearly', nextDue: '2025-09-01' });
  const ty = C.taxYear(t, '2026-06-01', '2027-03-31');
  assert.equal(ty.fy.label, 'FY 2026-27');
  assert.equal(ty.s123Items.find((x) => /ELSS/.test(x.name)).amount, 12000);
  assert.equal(ty.s123Items.find((x) => x.name === 'PPF').amount, 60000); // Apr 2026 – Mar 2027: 12 deposits
  assert.equal(ty.s123Items.find((x) => /Life/.test(x.name)).amount, 9000); // due 1 Jun 2026, counted in the current year
  assert.equal(ty.health, 14000);
  console.log('tax year tests passed');
}
{
  const rows = C.parseCSV('Date,Fund,Type,Amount,Units\r\n05/09/2024,"Canara Robeco Large Cap Fund - Direct Plan - Growth",SIP,"3,000",50.9\n10-Oct-2026,118269,Redemption,5000,\n2026-11-05,INF760K01EI4,Purchase,₹2500,\n,,,\n');
  const r = C.readSheet(rows);
  assert.equal(r.items.length, 3, JSON.stringify(r));
  assert.equal(r.items[0].date, '2024-09-05'); assert.equal(r.items[0].amount, 3000); assert.equal(r.items[0].units, 50.9);
  assert.equal(r.items[1].type, 'sell'); assert.equal(r.items[1].date, '2026-10-10'); assert.equal(r.items[1].units, null);
  assert.equal(r.items[2].amount, 2500);
  assert.equal(C.parseDateAny('31-12-2025'), '2025-12-31');
  console.log('sheet import tests passed');
}
{
  assert.equal(C.parseDateAny('31-02-2024'), null);
  assert.equal(C.parseDateAny('2024-09-05 00:00:00'), '2024-09-05');
  assert.equal(C.parseDateAny('05/09/24'), '2024-09-05');
  const us = C.readSheet(C.parseCSV('Date,Fund,Amount\n9/25/2024,X,100\n10/1/2024,X,100\n'));
  assert.equal(us.items[0].date, '2024-09-25'); assert.equal(us.items[1].date, '2024-10-01');
  const hdr = C.readSheet(C.parseCSV('NAV Date,Date,Fund House,Scheme Type,Scheme Name,Current Value,Amount,Type\n2024-01-01,2024-02-02,Canara Robeco,Equity,Canara Robeco Large Cap Fund,999,500,Purchase\n'));
  assert.equal(hdr.items[0].fund, 'Canara Robeco Large Cap Fund'); assert.equal(hdr.items[0].date, '2024-02-02'); assert.equal(hdr.items[0].amount, 500);
  const par = C.readSheet(C.parseCSV('Date,Fund,Amount,Type\n2024-01-01,X,(500),\n2024-01-02,X,10,Stamp Duty\n'));
  assert.equal(par.items.length, 1); assert.equal(par.items[0].type, 'sell');
  // premium on renewal date counts; future instalments of this year don't
  const t2 = C.emptyState(); t2.policies.push({ type: 'Health insurance', name: 'H', premium: 100, frequency: 'monthly', nextDue: '2026-04-10', renewal: '2027-04-10' });
  assert.equal(C.taxYear(t2, '2026-06-01', '2026-12-15').health, 900); // Apr..Dec 2026
  console.log('v3.4 review fixes verified');
}
