/*
 * Windrow engine
 * A mass-and-heat model of a backyard compost pile.
 *
 * No dependencies. Loads as a plain script (window.Windrow) or with
 * require() under Node so the model can be tested outside a browser.
 *
 * What it tracks, per day:
 *   - dry mass in three degradable pools (readily, slowly, resistant)
 *   - carbon and nitrogen, hence the C:N ratio of the whole pile
 *   - water, hence moisture, and the pile's volume as it settles
 *   - temperature, from microbial heat against losses through the surface
 *   - how much of the degradable carbon added so far has been oxidised
 *
 * Constants marked CALIBRATED are set so a typical household batch behaves the
 * way backyard piles are reported to behave: heats within two or three days,
 * holds 45 to 65 C for one to two weeks, finishes in about three months. They
 * are not measured values, and the app says so on its "how it works" page.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Windrow = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------------------------------------------------------------- constants

  var C_FRACTION = 0.47;      // kg carbon per kg dry organic matter
  var MICROBE_CN = 24;        // C:N of the microbial biomass doing the work
  var N_RECYCLED = 0.55;      // share of consumed N that stays in the pile (CALIBRATED)
  var HEAT_PER_KG_C = 20000;  // kJ released per kg carbon oxidised
  var CP_DRY = 1.3;           // kJ per kg dry matter per K
  var CP_WATER = 4.18;        // kJ per kg water per K
  var LATENT_HEAT = 2400;     // kJ per kg water evaporated
  var U_SURFACE = 0.65;       // W per m2 per K lost through the surface (CALIBRATED)
  var EVAP = 0.15;            // share of microbial heat spent evaporating water (CALIBRATED)

  // First-order decay rates per day at optimum temperature and moisture.
  var K0 = { r: 0.100, s: 0.009, t: 0.0012 }; // CALIBRATED

  // Material table. C:N and moisture are typical values from the standard
  // composting references (Cornell's compost pages, US EPA's compost guide).
  // r/s/t split dry matter into readily, slowly and resistant fractions.
  var MATERIALS = [
    { id: 'kitchen',  name: 'Kitchen scraps (peels, tea leaves, leftovers)', cn: 17,  moisture: 0.75, bulk: 350, r: 0.55, s: 0.35, t: 0.10, green: true },
    { id: 'cooked',   name: 'Cooked food, no oil or meat',                   cn: 14,  moisture: 0.78, bulk: 500, r: 0.75, s: 0.20, t: 0.05, green: true },
    { id: 'fruit',    name: 'Fruit waste',                                   cn: 35,  moisture: 0.82, bulk: 400, r: 0.70, s: 0.25, t: 0.05, green: true },
    { id: 'flowers',  name: 'Flowers and temple waste',                      cn: 25,  moisture: 0.70, bulk: 250, r: 0.60, s: 0.30, t: 0.10, green: true },
    { id: 'grass',    name: 'Grass clippings, fresh',                        cn: 17,  moisture: 0.80, bulk: 300, r: 0.50, s: 0.40, t: 0.10, green: true },
    { id: 'dung',     name: 'Cow dung',                                      cn: 20,  moisture: 0.65, bulk: 600, r: 0.40, s: 0.45, t: 0.15, green: true },
    { id: 'eggshell', name: 'Eggshells, crushed',                            cn: 12,  moisture: 0.02, bulk: 700, r: 0.05, s: 0.15, t: 0.80, green: true },
    { id: 'leaves',   name: 'Dry leaves',                                    cn: 55,  moisture: 0.20, bulk: 120, r: 0.05, s: 0.65, t: 0.30, green: false },
    { id: 'straw',    name: 'Straw or hay',                                  cn: 80,  moisture: 0.12, bulk: 100, r: 0.05, s: 0.60, t: 0.35, green: false },
    { id: 'paper',    name: 'Newspaper, shredded',                           cn: 175, moisture: 0.07, bulk: 80,  r: 0.10, s: 0.70, t: 0.20, green: false },
    { id: 'cardboard',name: 'Cardboard, shredded',                           cn: 350, moisture: 0.08, bulk: 90,  r: 0.05, s: 0.75, t: 0.20, green: false },
    { id: 'sawdust',  name: 'Sawdust, untreated',                            cn: 325, moisture: 0.15, bulk: 200, r: 0.02, s: 0.40, t: 0.58, green: false },
    { id: 'coir',     name: 'Coir pith',                                     cn: 110, moisture: 0.25, bulk: 150, r: 0.05, s: 0.45, t: 0.50, green: false }
  ];

  function material(id) {
    for (var i = 0; i < MATERIALS.length; i++) if (MATERIALS[i].id === id) return MATERIALS[i];
    throw new Error('unknown material: ' + id);
  }

  // ------------------------------------------------------------------ helpers

  function carbonOf(m, kg) { return C_FRACTION * kg * (1 - m.moisture); }
  function nitrogenOf(m, kg) { return carbonOf(m, kg) / m.cn; }
  function waterOf(m, kg) { return kg * m.moisture; }

  function round(x, p) {
    var f = Math.pow(10, p === undefined ? 2 : p);
    return Math.round(x * f) / f;
  }

  // Sum a list of {id, kg} into carbon, nitrogen, water, wet mass and volume.
  function sumParts(parts) {
    var t = { carbon: 0, nitrogen: 0, water: 0, wet: 0, volume: 0, pools: { r: 0, s: 0, t: 0 } };
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (!p || !p.kg || p.kg <= 0) continue;
      var m = material(p.id);
      var dry = p.kg * (1 - m.moisture);
      t.carbon += carbonOf(m, p.kg);
      t.nitrogen += nitrogenOf(m, p.kg);
      t.water += waterOf(m, p.kg);
      t.wet += p.kg;
      t.volume += p.kg / m.bulk;
      t.pools.r += dry * m.r;
      t.pools.s += dry * m.s;
      t.pools.t += dry * m.t;
    }
    t.cn = t.nitrogen > 0 ? t.carbon / t.nitrogen : 0;
    t.moisture = t.wet > 0 ? t.water / t.wet : 0;
    return t;
  }

  // ------------------------------------------------------------ recipe solver
  //
  // The household answers one question per week: how much brown do I add to a
  // kilo of kitchen waste? Two targets, two unknowns: the mass of brown
  // material and the litres of water. C:N does not depend on water, so it is
  // solved first in closed form, then the water that remains is solved:
  //
  //   (C0 + c*x) / (N0 + n*x) = 30     ->  x = (C0 - 30*N0) / (30*n - c)
  //   (W0 + w) / (M0 + x + w) = 0.55   ->  w = (0.55*(M0 + x) - W0) / (1 - 0.55)
  //
  // Inputs are per week; the batch is `weeks` of them, and the bin, volume and
  // turning schedule are sized for the batch.

  function solveRecipe(weeklyParts, brownId, opts) {
    opts = opts || {};
    var targetCN = opts.targetCN || 30;
    var targetMoisture = opts.targetMoisture || 0.55;
    var weeks = opts.weeks || 6;

    var greens = sumParts(weeklyParts);
    var brown = material(brownId);
    var c = carbonOf(brown, 1);
    var n = nitrogenOf(brown, 1);
    var mb = brown.moisture;

    // Browns that the carbon to nitrogen ratio asks for.
    var denom = targetCN * n - c;
    var brownKg = denom !== 0 ? (greens.carbon - targetCN * greens.nitrogen) / denom : 0;
    var brownShort = brownKg < 0;
    if (brownShort) brownKg = 0;

    // Water, counting the water the browns bring with them.
    var waterL = (targetMoisture * (greens.wet + brownKg) - (greens.water + brownKg * mb)) / (1 - targetMoisture);
    var tooWet = waterL < 0;
    var extraBrownKg = 0;

    if (tooWet) {
      waterL = 0;
      // Dry it with browns instead: the mass that brings the pile to the
      // target moisture, minus the browns already counted above.
      var needed = (targetMoisture * greens.wet - greens.water) / (mb - targetMoisture);
      extraBrownKg = Math.max(0, needed - brownKg);
    }

    var weeklyBrown = brownKg + extraBrownKg;
    var batchParts = [];
    for (var w = 0; w < weeks; w++) {
      for (var q = 0; q < weeklyParts.length; q++) {
        batchParts.push({ id: weeklyParts[q].id, kg: weeklyParts[q].kg });
      }
      batchParts.push({ id: brownId, kg: weeklyBrown });
    }
    var batch = sumParts(batchParts);
    var plan = turningPlan(batch.volume);

    return {
      weeks: weeks,
      brownId: brownId,
      brownName: brown.name,
      brownKg: round(brownKg, 2),
      extraBrownKg: round(extraBrownKg, 2),
      weeklyBrown: round(weeklyBrown, 2),
      waterL: round(waterL, 1),
      brownShort: brownShort,
      tooWet: tooWet,
      greens: {
        wet: round(greens.wet, 2),
        carbon: round(greens.carbon, 3),
        nitrogen: round(greens.nitrogen, 3),
        cn: round(greens.cn, 1),
        moisture: round(greens.moisture, 3)
      },
      batch: {
        wet: round(batch.wet, 1),
        carbon: round(batch.carbon, 2),
        nitrogen: round(batch.nitrogen, 3),
        cn: round(batch.cn, 1),
        moisture: round(batch.moisture, 3),
        volume: round(batch.volume, 3)
      },
      bin: binSize(batch.volume),
      turnEveryDays: plan.everyDays,
      warnings: buildWarnings(greens, batch, brownShort, tooWet, weeklyBrown, targetCN, targetMoisture)
    };
  }

  function buildWarnings(greens, batch, brownShort, tooWet, weeklyBrown, targetCN, targetMoisture) {
    var w = [];
    if (brownShort) {
      w.push('Your scraps already carry more carbon than the target, so no browns are needed for the ratio itself.');
    }
    if (tooWet) {
      w.push('This mix is wetter than ' + Math.round(targetMoisture * 100) + '%. The plan adds ' +
        round(weeklyBrown, 1) + ' kg of browns a week to soak it up, which lands C:N at about ' +
        round(batch.cn, 1) + '. Spreading the scraps in the sun for a day keeps the ratio instead.');
    }
    if (batch.cn > targetCN + 10) {
      w.push('C:N ends up high at ' + round(batch.cn, 1) + ':1. The pile will still work, just slower. Mix in a mug of dung or a handful of kitchen scraps if you want it faster.');
    }
    if (batch.cn < 18) {
      w.push('C:N ends up low at ' + round(batch.cn, 1) + ':1. Expect ammonia smells; keep extra browns by the bin.');
    }
    if (greens.wet < 3) {
      w.push('Under about 3 kg of greens a week the batch stays small and loses heat quickly. Consider a bigger bin or a longer filling period.');
    }
    return w;
  }

  // ------------------------------------------------------------- the simulate
  //
  // State: dry mass per pool (kg), nitrogen (kg), water (kg), volume (m3),
  // temperature (C). Additions arrive as weekly pulses; turns reset aeration
  // and knock the temperature down.

  function tempFactor(T) {
    if (T <= 5) return 0;
    if (T < 40) return (T - 5) / 35;
    if (T <= 62) return 1;
    if (T < 80) return 1 - 0.65 * ((T - 62) / 18);
    return 0;
  }

  function moistureFactor(m) {
    if (m <= 0.20) return 0;
    if (m < 0.45) return (m - 0.20) / 0.25;
    if (m <= 0.65) return 1;
    if (m < 0.85) return 1 - (m - 0.65) / 0.20;
    return 0;
  }

  function simulate(recipe, opts) {
    opts = opts || {};
    var ambient = opts.ambient === undefined ? 26 : opts.ambient;
    var days = opts.days || 180;
    var turnDays = opts.turnDays || [];
    var additions = opts.additions || [];   // [{day, parts:[{id,kg}], waterL}]
    var dt = 0.25;                          // quarter-day steps keep it stable

    var st = { r: 0, s: 0, t: 0, n: 0, water: 0, volume: 0, temp: ambient };
    var degradableAdded = 0;
    var degradableOxidised = 0;
    var dryAdded = 0;
    var sinceTurn = 0;
    var series = [];
    var turnsDone = {};
    var addIndex = 0;
    var totalWetIn = 0;

    function addParts(parts, waterL) {
      var t = sumParts(parts);
      st.r += t.pools.r; st.s += t.pools.s; st.t += t.pools.t;
      st.n += t.nitrogen;
      st.water += t.water + (waterL || 0);
      st.volume += t.volume + (waterL || 0) / 1000;
      degradableAdded += t.pools.r + t.pools.s;
      dryAdded += t.pools.r + t.pools.s + t.pools.t;
      totalWetIn += t.wet + (waterL || 0);
    }

    while (addIndex < additions.length && additions[addIndex].day <= 0) {
      addParts(additions[addIndex].parts, additions[addIndex].waterL);
      addIndex++;
    }

    var peak = st.temp;
    var thermo = 0;

    for (var d = 0; d <= days; d++) {
      if (d > 0) {
        while (addIndex < additions.length && additions[addIndex].day <= d) {
          addParts(additions[addIndex].parts, additions[addIndex].waterL);
          addIndex++;
        }
        if (turnDays.indexOf(d) !== -1 && !turnsDone[d]) {
          turnsDone[d] = true;
          st.temp = ambient + 0.35 * (st.temp - ambient);
          st.water *= 0.97;
          sinceTurn = 0;
        }
      }

      var dry = st.r + st.s + st.t;
      var wet = dry + st.water;
      var moisture = wet > 0 ? st.water / wet : 0;
      var cn = st.n > 0 ? (C_FRACTION * dry) / st.n : 0;
      var area = 4.8 * Math.pow(Math.max(st.volume, 0.002), 2 / 3);   // heap surface
      var anaerobic = moisture > 0.72 || sinceTurn > 12;
      var fO = anaerobic ? 0.30 : 1;

      var fT = tempFactor(st.temp);
      var fM = moistureFactor(moisture);
      var fN = cn > 30 ? Math.min(1, 30 / cn) : 1;

      if (d > 0) {
        for (var step = 0; step < 4; step++) {
          var heat = 0;
          var wetBefore = st.r + st.s + st.t + st.water;
          var pools = ['r', 's', 't'];
          for (var i = 0; i < pools.length; i++) {
            var key = pools[i];
            if (st[key] <= 0) continue;
            var k = K0[key] * fT * fM * fO * fN;
            if (k <= 0) continue;
            var decay = st[key] * (1 - Math.exp(-k * dt));
            var dC = C_FRACTION * decay;
            var needN = dC / MICROBE_CN;
            if (needN > st.n && needN > 0) {
              var scale = st.n / needN;
              decay *= scale; dC *= scale; needN = st.n;
            }
            st[key] -= decay;
            st.n -= needN * (1 - N_RECYCLED);
            degradableOxidised += (key === 't' ? 0 : decay);
            heat += dC * HEAT_PER_KG_C;
            st.water += decay * 0.45;
          }

          // Temperature: microbial heat against loss through the surface.
          var dryNow = st.r + st.s + st.t;
          var heatCapacity = dryNow * CP_DRY + st.water * CP_WATER; // kJ/K
          var lossKj = (U_SURFACE / 1000) * area * (st.temp - ambient) * (dt * 86400);
          if (heatCapacity > 0) st.temp += (heat - lossKj) / heatCapacity;
          if (st.temp < ambient) st.temp = ambient;

          // Evaporation: about a third of the heat a pile makes goes into
          // turning water into vapour, plus a little from the warm surface.
          var evapKj = EVAP * heat + 0.12 * area * Math.max(0, st.temp - ambient) * (dt * 86400) / 1000;
          var evap = Math.min(st.water, evapKj / LATENT_HEAT);
          if (evap > 0) st.water -= evap;

          // The pile settles as it loses mass, a little faster than the mass
          // loss because the structure collapses as it goes.
          var wetNow = st.r + st.s + st.t + st.water;
          if (wetBefore > 0 && wetNow > 0 && st.volume > 0) {
            st.volume *= Math.pow(wetNow / wetBefore, 1.15);
          }
        }
      }

      sinceTurn += 1;
      if (st.temp > peak) peak = st.temp;
      if (st.temp >= 45) thermo += 1;

      var dryAfter = st.r + st.s + st.t;
      var wetAfter = dryAfter + st.water;
      var degraded = degradableAdded > 0 ? Math.min(1, degradableOxidised / degradableAdded) : 0;
      var mature = degraded >= 0.55 && st.temp < ambient + 12;

      series.push({
        day: d,
        temp: round(st.temp, 1),
        moisture: round(wetAfter > 0 ? st.water / wetAfter : 0, 3),
        cn: round(st.n > 0 ? (C_FRACTION * dryAfter) / st.n : 0, 1),
        dryMass: round(dryAfter, 2),
        wetMass: round(wetAfter, 2),
        volume: round(st.volume, 3),
        degraded: round(degraded, 3),
        mature: mature
      });
    }

    var maturityDay = null;
    for (var j = 0; j < series.length; j++) {
      if (series[j].mature) { maturityDay = series[j].day; break; }
    }

    var last = series[series.length - 1];
    return {
      series: series,
      peakTemp: round(peak, 1),
      thermophilicDays: thermo,
      maturityDay: maturityDay,
      finalDegraded: last.degraded,
      massLostPct: dryAdded > 0 ? round(100 * (1 - last.dryMass / dryAdded), 1) : 0,
      volumeStart: series.length ? series[0].volume : 0,
      volumeEnd: last.volume,
      wetIn: round(totalWetIn, 1)
    };
  }

  // ---------------------------------------------------------------- diagnostics

  function diagnose(entry, context) {
    context = context || {};
    var day = entry.day || 0;
    var temp = entry.temp;
    var moisture = entry.moisture;
    var smell = entry.smell || 'earthy';
    var cn = context.cn || 0;
    var fixes = [];

    if (smell === 'ammonia') {
      fixes.push({
        problem: 'Ammonia smell',
        cause: 'More nitrogen than the pile can use, so it escapes as gas. C:N is below about 20.',
        fix: 'Turn in 1 to 2 kg of shredded cardboard or dry leaves, and cover every fresh batch of scraps with browns.'
      });
    }
    if (smell === 'rotten' && !(moisture !== undefined && moisture > 0.70)) {
      fixes.push({
        problem: 'Rotten smell',
        cause: 'The pile has gone anaerobic: too wet, or not enough air in it.',
        fix: 'Turn it now, then mix in 1 to 2 kg of dry browns. Stop adding water.'
      });
    }
    if (moisture !== undefined && moisture > 0.70) {
      fixes.push({
        problem: 'Too wet at ' + Math.round(moisture * 100) + '%' + (smell === 'rotten' ? ', and it smells rotten' : ''),
        cause: 'Water fills the air spaces, so the pile turns anaerobic and cools down.',
        fix: 'Add ' + round(Math.max(0.5, (moisture - 0.55) * 6), 1) + ' kg of dry browns, turn it, and leave the lid off for a day.'
      });
    }
    if (moisture !== undefined && moisture < 0.40) {
      fixes.push({
        problem: 'Too dry at ' + Math.round(moisture * 100) + '%',
        cause: 'Microbes need a film of water. Below about 40% the pile stalls.',
        fix: 'Add ' + round(Math.max(1, (0.55 - moisture) * 5), 1) + ' litres of water while turning.'
      });
    }
    if (temp !== undefined && day >= 4 && temp < 35 && smell !== 'ammonia') {
      if (cn > 40) {
        fixes.push({
          problem: 'Pile is cold at ' + temp + ' C',
          cause: 'C:N is around ' + Math.round(cn) + ':1, so there is not enough nitrogen to feed the pile.',
          fix: 'Mix in 1 kg of kitchen scraps or a mug of dung slurry, and turn it in.'
        });
      } else if (moisture !== undefined && moisture >= 0.40 && moisture <= 0.70) {
        fixes.push({
          problem: 'Pile is cold at ' + temp + ' C',
          cause: 'Moisture and C:N are both in range, so the batch is probably too small to hold heat, or it has already finished.',
          fix: 'Add the next week of scraps to the middle, or start a second bin and turn the two together.'
        });
      }
    }
    if (temp !== undefined && temp > 65) {
      fixes.push({
        problem: 'Too hot at ' + temp + ' C',
        cause: 'Above about 65 C the useful microbes start to die off and nitrogen is lost.',
        fix: 'Turn the pile to release heat. If it keeps climbing, spread it out or add a little water.'
      });
    }
    if (!fixes.length) {
      fixes.push({
        problem: 'Nothing looks wrong',
        cause: 'Temperature, moisture and smell are all inside the working range for day ' + day + '.',
        fix: 'Keep to the turning schedule and log again in a week.'
      });
    }
    return fixes;
  }

  // ------------------------------------------------------------- turning plan

  function turningPlan(volumeM3) {
    var every = volumeM3 >= 0.5 ? 5 : (volumeM3 >= 0.2 ? 7 : 10);
    var days = [];
    for (var d = every; d <= 120; d += every) days.push(d);
    return { everyDays: every, days: days };
  }

  function binSize(volumeM3) {
    // A cubic bin with 25% headroom, given as a side length in cm.
    var side = Math.cbrt(Math.max(volumeM3, 0.01) * 1.25) * 100;
    return { sideCm: Math.round(side / 5) * 5, litres: Math.round(Math.max(volumeM3, 0.01) * 1.25 * 1000) };
  }

  // -------------------------------------------------------------- diversion

  function diversion(wetKgPerWeek, weeks) {
    weeks = weeks || 52;
    var wetYear = wetKgPerWeek * weeks;
    var dryYear = wetYear * 0.45;
    // Estimate only: 0.5 kg CH4 per kg dry organic matter landfilled,
    // 28 kg CO2e per kg CH4, before any landfill capture.
    var methane = dryYear * 0.5;
    return {
      wetPerYear: round(wetYear, 1),
      dryPerYear: round(dryYear, 1),
      methaneKg: round(methane, 1),
      co2eKg: round(methane * 28, 0),
      compostKg: round(dryYear * 0.35, 1)
    };
  }

  return {
    MATERIALS: MATERIALS,
    material: material,
    sumParts: sumParts,
    solveRecipe: solveRecipe,
    simulate: simulate,
    diagnose: diagnose,
    turningPlan: turningPlan,
    binSize: binSize,
    diversion: diversion,
    constants: {
      C_FRACTION: C_FRACTION, MICROBE_CN: MICROBE_CN, K0: K0,
      HEAT_PER_KG_C: HEAT_PER_KG_C, U_SURFACE: U_SURFACE, N_RECYCLED: N_RECYCLED
    }
  };
}));
