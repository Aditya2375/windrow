/*
 * Tests for the Windrow engine. Run with:  node test/engine.test.js
 * Plain assertions, no test framework, so it runs anywhere Node does.
 */
var assert = require('node:assert');
var W = require('../engine.js');

var passed = 0;
var failures = [];
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ok   ' + name);
  } catch (e) {
    failures.push({ name: name, error: e });
    console.log('  FAIL ' + name + '\n       ' + e.message);
  }
}

function near(actual, expected, tolerance, what) {
  assert.ok(Math.abs(actual - expected) <= tolerance,
    (what || 'value') + ': expected ' + expected + ' +-' + tolerance + ', got ' + actual);
}

console.log('\nmaterial arithmetic');

test('carbon, nitrogen, water and volume for one material', function () {
  var t = W.sumParts([{ id: 'kitchen', kg: 10 }]);
  near(t.carbon, 0.47 * 10 * 0.25, 1e-9, 'carbon');
  near(t.nitrogen, (0.47 * 10 * 0.25) / 17, 1e-9, 'nitrogen');
  near(t.water, 7.5, 1e-9, 'water');
  near(t.volume, 10 / 350, 1e-9, 'volume');
  near(t.cn, 17, 1e-6, 'C:N');
  near(t.moisture, 0.75, 1e-9, 'moisture');
});

test('mixing two materials averages correctly', function () {
  var t = W.sumParts([{ id: 'kitchen', kg: 4 }, { id: 'leaves', kg: 1 }]);
  near(t.wet, 5, 1e-9, 'wet mass');
  near(t.water, 4 * 0.75 + 1 * 0.20, 1e-9, 'water');
  assert.ok(t.cn > 17 && t.cn < 55, 'C:N sits between the two materials');
});

test('zero and negative masses are ignored', function () {
  var t = W.sumParts([{ id: 'kitchen', kg: 0 }, { id: 'leaves', kg: -3 }]);
  assert.strictEqual(t.wet, 0);
});

console.log('\nrecipe solver');

test('solved recipe lands on 30:1 and 55% moisture', function () {
  var r = W.solveRecipe([{ id: 'kitchen', kg: 5 }], 'leaves', { weeks: 6 });
  // A wet mix gets a little extra brown to reach 55%, which nudges C:N up.
  near(r.batch.cn, 30, 1.5, 'batch C:N');
  near(r.batch.moisture, 0.55, 0.02, 'batch moisture');
  assert.ok(r.weeklyBrown > 0, 'a brown is required for kitchen scraps');
});

test('every brown material produces a solvable plan', function () {
  W.MATERIALS.filter(function (m) { return !m.green; }).forEach(function (brown) {
    var r = W.solveRecipe([{ id: 'kitchen', kg: 4 }, { id: 'grass', kg: 1 }], brown.id, { weeks: 4 });
    assert.ok(r.batch.cn >= 29 && r.batch.cn <= 50, 'C:N with ' + brown.id + ' was ' + r.batch.cn);
    near(r.batch.moisture, 0.55, 0.02, 'moisture with ' + brown.id);
    assert.ok(r.weeklyBrown >= 0, 'non-negative browns for ' + brown.id);
    assert.ok(r.batch.volume > 0, 'volume for ' + brown.id);
  });
});

test('a very wet mix adds browns instead of water', function () {
  var r = W.solveRecipe([{ id: 'fruit', kg: 6 }], 'leaves', { weeks: 4 });
  assert.strictEqual(r.waterL, 0, 'no water added to a wet mix');
  assert.ok(r.extraBrownKg > 0, 'extra browns soak up the water');
  near(r.batch.moisture, 0.55, 0.02, 'moisture comes down to target');
});

test('carbon-rich scraps need no browns at all', function () {
  var r = W.solveRecipe([{ id: 'leaves', kg: 5 }], 'leaves', { weeks: 4 });
  assert.strictEqual(r.brownKg, 0);
  assert.strictEqual(r.brownShort, true);
});

test('a small household gets a warning about batch size', function () {
  var r = W.solveRecipe([{ id: 'kitchen', kg: 1.5 }], 'leaves', { weeks: 4 });
  assert.ok(r.warnings.some(function (w) { return /small/.test(w); }), 'size warning present');
});

test('batch mass is the weekly mix times the weeks', function () {
  var r = W.solveRecipe([{ id: 'kitchen', kg: 5 }], 'leaves', { weeks: 6 });
  var expected = 6 * (5 + r.weeklyBrown);
  near(r.batch.wet, expected, 0.2, 'batch wet mass');
});

console.log('\nsimulation');

function defaultRun(ambient) {
  var r = W.solveRecipe([{ id: 'kitchen', kg: 5 }], 'leaves', { weeks: 6 });
  var perWeek = [{ id: 'kitchen', kg: 5 }, { id: 'leaves', kg: r.weeklyBrown }];
  var turns = W.turningPlan(r.batch.volume).days.filter(function (d) { return d >= 7; });
  var additions = [];
  for (var w = 0; w < 6; w++) additions.push({ day: w * 7, parts: perWeek, waterL: r.weeklyWaterL });
  var sim = W.simulate(r, { ambient: ambient === undefined ? 26 : ambient, days: 200, turnDays: turns, additions: additions });
  return { recipe: r, sim: sim };
}

test('the pile heats up within three days', function () {
  var run = defaultRun();
  assert.ok(run.sim.series[3].temp > 40, 'day 3 temperature was ' + run.sim.series[3].temp);
  assert.ok(run.sim.peakTemp > 45, 'peak was ' + run.sim.peakTemp);
});

test('it reaches maturity and loses most of its dry mass', function () {
  var run = defaultRun();
  assert.ok(run.sim.maturityDay !== null, 'maturity day exists');
  assert.ok(run.sim.maturityDay > 40 && run.sim.maturityDay < 160, 'maturity day ' + run.sim.maturityDay);
  assert.ok(run.sim.massLostPct > 40, 'dry mass lost ' + run.sim.massLostPct + '%');
});

test('a cold pile in winter heats far less', function () {
  var warm = defaultRun(26);
  var cold = defaultRun(15);
  assert.ok(cold.sim.peakTemp < warm.sim.peakTemp - 5, 'winter peak ' + cold.sim.peakTemp + ' vs summer ' + warm.sim.peakTemp);
  assert.ok((cold.sim.maturityDay || 999) > warm.sim.maturityDay, 'winter takes longer');
});

test('a bigger batch runs hotter than a small one', function () {
  function peakFor(kg) {
    var r = W.solveRecipe([{ id: 'kitchen', kg: kg }], 'leaves', { weeks: 6 });
    var perWeek = [{ id: 'kitchen', kg: kg }, { id: 'leaves', kg: r.weeklyBrown }];
    var additions = [];
    for (var w = 0; w < 6; w++) additions.push({ day: w * 7, parts: perWeek, waterL: r.weeklyWaterL });
    return W.simulate(r, { days: 120, turnDays: [7, 14, 21], additions: additions }).peakTemp;
  }
  var small = peakFor(1.5);
  var large = peakFor(9);
  assert.ok(large > small, 'large batch peak ' + large + ' vs small ' + small);
});

test('the same input always gives the same output', function () {
  var a = defaultRun().sim.series[40];
  var b = defaultRun().sim.series[40];
  assert.deepStrictEqual(a, b);
});

test('turning knocks the temperature down', function () {
  var r = W.solveRecipe([{ id: 'kitchen', kg: 5 }], 'leaves', { weeks: 4 });
  var perWeek = [{ id: 'kitchen', kg: 5 }, { id: 'leaves', kg: r.weeklyBrown }];
  var additions = [{ day: 0, parts: perWeek, waterL: 0 }];
  var noTurn = W.simulate(r, { days: 30, turnDays: [], additions: additions });
  var withTurn = W.simulate(r, { days: 30, turnDays: [12], additions: additions });
  assert.ok(withTurn.series[12].temp < noTurn.series[12].temp, 'turn day is cooler');
});

test('moisture stays inside a workable band for the default plan', function () {
  var run = defaultRun();
  [10, 30, 60, 90].forEach(function (d) {
    var m = run.sim.series[d].moisture;
    assert.ok(m > 0.35 && m < 0.75, 'day ' + d + ' moisture ' + m);
  });
});

console.log('\ndiagnostics');

test('a wet pile is told to add browns', function () {
  var d = W.diagnose({ day: 10, temp: 38, moisture: 0.78, smell: 'rotten' }, { cn: 26 });
  assert.ok(d.some(function (f) { return /Too wet/.test(f.problem); }), 'wet finding');
  assert.ok(d.some(function (f) { return /anaerobic/.test(f.cause); }), 'rotten finding');
});

test('a dry pile is told to water it', function () {
  var d = W.diagnose({ day: 12, temp: 30, moisture: 0.30, smell: 'earthy' }, { cn: 28 });
  assert.ok(d.some(function (f) { return /Too dry/.test(f.problem); }), 'dry finding');
});

test('a cold pile with high C:N is told it lacks nitrogen', function () {
  var d = W.diagnose({ day: 9, temp: 29, moisture: 0.55, smell: 'earthy' }, { cn: 48 });
  assert.ok(d.some(function (f) { return /C:N/.test(f.cause); }), 'C:N finding');
});

test('an ammonia smell points at too much nitrogen', function () {
  var d = W.diagnose({ day: 6, temp: 44, moisture: 0.60, smell: 'ammonia' }, { cn: 18 });
  assert.ok(d.some(function (f) { return /Ammonia/.test(f.problem); }), 'ammonia finding');
});

test('a healthy pile gets a plain answer', function () {
  var d = W.diagnose({ day: 8, temp: 52, moisture: 0.55, smell: 'earthy' }, { cn: 29 });
  assert.strictEqual(d.length, 1);
  assert.ok(/Nothing looks wrong/.test(d[0].problem));
});

console.log('\nsizing and diversion');

test('bin size grows with volume', function () {
  assert.ok(W.binSize(0.4).sideCm > W.binSize(0.1).sideCm);
  assert.ok(W.binSize(0.1).litres > 100);
});

test('turning gets more frequent as the pile gets bigger', function () {
  assert.ok(W.turningPlan(0.6).everyDays < W.turningPlan(0.1).everyDays);
});

test('yearly diversion adds up', function () {
  var d = W.diversion(5, 52);
  near(d.wetPerYear, 260, 1e-9, 'wet waste per year');
  assert.ok(d.co2eKg > 1000, 'CO2e estimate is in the tonnes-of-waste range: ' + d.co2eKg);
});

console.log('\n' + passed + ' passed, ' + failures.length + ' failed\n');
if (failures.length) process.exit(1);
