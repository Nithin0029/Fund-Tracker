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
