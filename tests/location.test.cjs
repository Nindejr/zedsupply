const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const sandbox = { window: {} };
for (const file of ['catalogue', 'catalogue-sample']) vm.runInNewContext(fs.readFileSync(`js/${file}.js`, 'utf8'), sandbox);
const S = sandbox.window.ZS_CATALOGUE.settings;
const X = sandbox.window.ZS_SAMPLE;
const provinceIds = S.provinces.map(p => p[0]);

test('checkout preserves collection when choosing an address and requires delivery for fallback parcels', () => {
  const src = fs.readFileSync('js/main.js', 'utf8');
  const grab = name => src.slice(src.indexOf('  function ' + name + '('), src.indexOf('\n  }\n', src.indexOf('  function ' + name + '(')) + 4);
  const storage = { setItem() {}, removeItem() {} };
  const context = { loc: { mode: 'collection' }, pendingMode: 'delivery', mem: {},
    localStorage: storage, sessionStorage: storage, refreshLoc() {}, townInfo: () => ({ province: 'lusaka' }),
    collectionAt: seller => seller && seller.collection ? seller : null };
  vm.runInNewContext(grab('saveLoc') + grab('checkoutNeedsDelivery'), context);
  // Run the actual saved-address operation from the checkout handler.
  context.chosenAddress = { town: 'Lusaka', area: 'Woodlands', landmark: 'School' };
  context.coMode = () => context.loc.mode;
  // The handler is in js/checkout.js, where the location is read through K.loc
  context.K = { get loc() { return context.loc; } };
  const handler = fs.readFileSync('js/checkout.js', 'utf8').match(/saveLoc\(\{ town: chosenAddress\.town,[\s\S]*?\}\);/)[0];
  vm.runInNewContext(handler, context);
  assert.equal(context.loc.mode, 'collection');
  assert.equal(context.loc.province, 'lusaka');
  const collect = { s: { collection: true } }, deliver = { s: { collection: false } };
  assert.equal(context.checkoutNeedsDelivery([collect], 'collection'), false);
  assert.equal(context.checkoutNeedsDelivery([collect, deliver], 'collection'), true);
  assert.equal(context.checkoutNeedsDelivery([deliver], 'collection'), true);
  assert.equal(context.checkoutNeedsDelivery([collect], 'delivery'), true);
});

test('provinces and towns are complete and inside Zambia', () => {
  assert.equal(S.provinces.length, 10);
  assert.equal(new Set(provinceIds).size, 10);
  assert.equal(new Set(S.towns.map(t => t[0].toLowerCase())).size, S.towns.length, 'town names are unique');
  for (const [name, province, lat, lng] of S.towns) {
    assert(provinceIds.includes(province), name);
    assert(lat > -18.2 && lat < -8.1 && lng > 21.9 && lng < 33.8, name + ' is inside Zambia');
  }
  for (const id of provinceIds) assert(S.towns.some(t => t[1] === id), id + ' has at least one town');
});

test('delivery settings are well formed', () => {
  for (const [zone, e] of Object.entries(S.delivery.estimates)) {
    assert(['town', 'province', 'country', 'world'].includes(zone), zone);
    if (e !== null) assert(Array.isArray(e) && e.length === 2 && e[0] <= e[1], zone);
  }
  for (const [zone, e] of Object.entries(X.deliveryEstimates)) if (e !== null) assert(e[0] <= e[1], zone);
  // same-day delivery configuration
  assert(Number.isInteger(S.delivery.sameDay.cutoff) && S.delivery.sameDay.cutoff >= 0 && S.delivery.sameDay.cutoff <= 23);
  assert(Array.isArray(S.delivery.sameDay.towns));
  assert(Number.isInteger(X.sameDay.cutoff) && X.sameDay.cutoff >= 0 && X.sameDay.cutoff <= 23);
  assert(Array.isArray(X.sameDay.towns) && X.sameDay.towns.length > 0);
  for (const t of X.sameDay.towns) assert(S.towns.some(town => town[0] === t), 'unknown demo same-day town: ' + t);
  for (const t of S.delivery.sameDay.towns) assert(S.towns.some(town => town[0] === t), 'unknown live same-day town: ' + t);
  // seller deadlines configuration
  assert('acceptHours' in S.sellerDeadlines && 'dispatchHours' in S.sellerDeadlines);
  assert(X.sellerDeadlines.acceptHours > 0 && X.sellerDeadlines.dispatchHours > 0);
});

test('demo sellers and regional promotions use known places', () => {
  for (const s of X.sellers) {
    const l = s.location;
    assert(l && S.towns.some(t => t[0] === l.town), s.id + ' has a known town');
    assert(l.deliversTo === 'all' || l.deliversTo.every(p => provinceIds.includes(p)), s.id);
    if (l.collection && l.collection.enabled) assert(l.collection.address, s.id + ' collection needs an address');
  }
  for (const pr of X.promotions) if (pr.areas) assert(pr.areas.length && pr.areas.every(p => provinceIds.includes(p)), pr.id);
});

test('a device position is matched to the nearest town by the storefront code', () => {
  const src = fs.readFileSync('js/main.js', 'utf8');
  const grab = name => src.slice(src.indexOf('  function ' + name + '('), src.indexOf('\n  }\n', src.indexOf('  function ' + name + '(')) + 4);
  const context = { TOWNS: S.towns.map(t => ({ name: t[0], province: t[1], lat: t[2], lng: t[3] })) };
  vm.runInNewContext(grab('kmBetween') + grab('nearestTown'), context);
  const near = (lat, lng) => context.nearestTown(lat, lng);
  assert.equal(near(-12.81, 28.22).town.name, 'Kitwe');                   // central Kitwe
  assert.equal(near(-15.40, 28.32).town.name, 'Lusaka');                  // Lusaka east
  assert.equal(near(-17.85, 25.86).town.province, 'southern');            // Livingstone
  assert(Math.abs(context.kmBetween(-15.417, 28.283, -12.802, 28.213) - 291) < 10, 'Lusaka to Kitwe is about 290 km');
  assert(near(-33.92, 18.42).km > S.location.gpsMaxKm, 'Cape Town is too far to match');
});


test('delivery promises use the current Zambia clock, cutoff and closed days', () => {
  const src = fs.readFileSync('js/main.js', 'utf8');
  const grab = name => src.slice(src.indexOf('  function ' + name + '('), src.indexOf('\n  }\n', src.indexOf('  function ' + name + '(')) + 4);
  let clock = Date.parse('2026-11-04T08:59:00Z');
  class Clock extends Date { static now() { return clock; } }
  const context = { Date: Clock, DELIVERY: { sameDay: { cutoff: 11, towns: ['Lusaka'] }, cutoff: 14, closedDays: [0] },
    loc: { town: ' Lusaka ', mode: 'delivery' }, sellerLoc: s => s,
    provinceOf: () => 'lusaka', sameDayTown: t => t.trim().toLowerCase() === 'lusaka',
    hourText: h => h + ':00', shift: (d, n) => new Clock(d.getFullYear(), d.getMonth(), d.getDate() + n) };
  vm.runInNewContext(['zoneFor', 'deliveryNow', 'workingDay', 'sameDayFor'].map(grab).join('\n'), context);
  const seller = { town: 'Lusaka', province: 'lusaka', sameDay: true };
  assert.equal(context.zoneFor(seller), 'town');
  assert.match(context.sameDayFor(seller), /Arrives today/);
  clock = Date.parse('2026-11-04T09:00:00Z');
  assert.equal(context.sameDayFor(seller), '', '11:00 Zambia cutoff applies even while page remains open');
  clock = Date.parse('2026-11-07T22:30:00Z');
  assert.equal(context.sameDayFor(seller), '', 'Sunday in Zambia is closed');
  clock = Date.parse('2026-11-04T12:00:00Z');
  assert.equal(context.workingDay(1).getDate(), 6, '14:00 Zambia cutoff moves the estimate forward');
  context.DELIVERY.cutoff = 0;
  clock = Date.parse('2026-11-04T06:00:00Z');
  assert.equal(context.workingDay(1).getDate(), 6, 'a midnight cutoff applies throughout the day');
  context.loc.mode = 'collection';
  clock = Date.parse('2026-11-04T07:00:00Z');
  assert.equal(context.sameDayFor(seller), '');
});
