const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const sandbox = { window: {} };
sandbox.window.window = sandbox.window;
vm.runInNewContext(fs.readFileSync('js/delivery.js', 'utf8'), sandbox.window);
sandbox.ZS_DELIVERY = sandbox.window.ZS_DELIVERY;
vm.runInNewContext(fs.readFileSync('js/earnings-calculator.js', 'utf8'), sandbox);
const E = sandbox.window.ZSEarnings;
const base = { price: '100', cost: '60', qty: '2', commission: '10', packaging: '5', cashout: '1', taxMode: 'turnover', taxRate: '5',
  handover: '10', ownTrip: '30', ownTime: '1', ownRate: '20', keepFee: true, buyerFee: '45', collectCost: '2' };
const by = (rows, id) => rows.find(r => r.id === id);

test('each way of delivering is worked out from the same sale, line by line', () => {
  const rows = E.calc(base);
  assert.equal(rows.map(r => r.id).join(), 'zs,own,collect');
  // K200 sales, K20 commission, K10 turnover tax, K120 goods, K5 packaging
  assert.equal(by(rows, 'zs').payout, 180);
  assert.equal(by(rows, 'zs').profit, 33.2);          // 180 − 1.80 cash-out − 120 − 10 − 5 − 10 hand-over
  assert.equal(by(rows, 'own').payout, 225);          // keeps the buyer's K45 fee in this "what if"
  assert.equal(by(rows, 'own').profit, 37.75);        // 225 − 2.25 − 120 − 10 − 5 − (30 + 1 h × 20)
  assert.equal(by(rows, 'collect').profit, 41.2);
  assert.equal(by(rows, 'collect').perItem, 20.6);
  assert.equal(by(rows, 'collect').margin, 20.6);
});

test('the lowest price that covers costs really leaves nothing', () => {
  const zs = by(E.calc(base), 'zs');
  assert.equal(zs.breakEven, 80.26);
  const atBreakEven = by(E.calc({ ...base, price: String(zs.breakEven) }), 'zs');
  assert.ok(Math.abs(atBreakEven.profit) < 0.05, 'profit at the break-even price is about zero: ' + atBreakEven.profit);
});

test('without a commission figure nothing is taken off, and the delivery fee stays with Zed Supply unless asked', () => {
  const rows = E.calc({ ...base, commission: '', keepFee: false });
  assert.equal(by(rows, 'zs').payout, 200);
  assert.equal(by(rows, 'own').payout, 200);
  assert.match(by(rows, 'zs').lines.find(l => l[0] === 'Commission')[2], /not set yet/);
  assert.ok(!by(rows, 'own').lines.some(l => /delivery fee you keep/.test(l[0])));
});

test('VAT included in the price is the part above the net amount', () => {
  const rows = E.calc({ price: '116', cost: '0', qty: '1', taxMode: 'vat', taxRate: '16' });
  assert.equal(by(rows, 'collect').profit, 100);
  assert.equal(by(rows, 'collect').lines.find(l => l[0] === 'VAT in the price')[1], -16);
});

test('the buyer\'s fee comes from the rate card when the shop has one', () => {
  const rates = [{ zone: 'town', speed: 'standard', fee: 45, kg: 5, perKg: 5 }];
  assert.equal(E.rateCardFee(rates, 'town', 7.2), 60);   // K45 for 5 kg, then 3 more kilograms at K5
  assert.equal(E.rateCardFee(rates, 'country', 1), null);
  assert.equal(E.rateCardFee([], 'town', 1), null);
});
