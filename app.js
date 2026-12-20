/* Windrow, the page.
   Everything is computed here in the browser from engine.js. Nothing is sent
   anywhere; the only thing kept is your own plan and log, in localStorage. */

(function () {
  'use strict';

  var W = window.Windrow;
  var STORE = 'windrow.v1';

  var GREENS = ['kitchen', 'cooked', 'fruit', 'flowers', 'grass', 'dung', 'eggshell'];
  var BROWNS = W.MATERIALS.filter(function (m) { return !m.green; });

  var state = {
    streams: { kitchen: 5, cooked: 0, fruit: 0, flowers: 0, grass: 0, dung: 0, eggshell: 0 },
    brown: 'leaves',
    weeks: 6,
    ambient: 26,
    log: []
  };

  // -------------------------------------------------------------- utilities

  function $(sel) { return document.querySelector(sel); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function fmt(x, d) {
    if (x === null || x === undefined || isNaN(x)) return '·';
    var p = d === undefined ? 1 : d;
    return Number(x).toFixed(p);
  }
  function pct(x) { return Math.round(x * 100) + '%'; }
  function svg(tag, attrs) {
    var n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (var k in attrs) if (attrs.hasOwnProperty(k)) n.setAttribute(k, attrs[k]);
    return n;
  }

  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* private mode */ }
  }
  function load() {
    try {
      var raw = localStorage.getItem(STORE);
      if (!raw) return;
      var saved = JSON.parse(raw);
      if (saved && saved.streams) state.streams = Object.assign(state.streams, saved.streams);
      if (saved && saved.brown) state.brown = saved.brown;
      if (saved && saved.weeks) state.weeks = saved.weeks;
      if (saved && typeof saved.ambient === 'number') state.ambient = saved.ambient;
      if (saved && Array.isArray(saved.log)) state.log = saved.log;
    } catch (e) { /* start fresh */ }
  }

  // ---------------------------------------------------------------- compute

  var model = null;

  function weeklyParts() {
    return GREENS
      .filter(function (id) { return state.streams[id] > 0; })
      .map(function (id) { return { id: id, kg: state.streams[id] }; });
  }

  function compute() {
    var parts = weeklyParts();
    var recipe = W.solveRecipe(parts, state.brown, { weeks: state.weeks });
    var perWeek = parts.concat([{ id: state.brown, kg: recipe.weeklyBrown }]);
    var turns = W.turningPlan(recipe.batch.volume).days.filter(function (d) { return d >= 7; });
    var additions = [];
    for (var w = 0; w < state.weeks; w++) {
      additions.push({ day: w * 7, parts: perWeek, waterL: recipe.waterL });
    }
    var sim = W.simulate(recipe, {
      ambient: state.ambient,
      days: 180,
      turnDays: turns,
      additions: additions
    });
    model = { recipe: recipe, sim: sim, turns: turns, parts: parts };
    return model;
  }

  // ---------------------------------------------------------------- render

  function renderStreams() {
    var body = $('#streams');
    body.innerHTML = '';
    GREENS.forEach(function (id) {
      var m = W.material(id);
      var tr = el('tr');
      var name = el('td', null, m.name);
      var inputCell = el('td', 'num');
      var input = el('input');
      input.type = 'number';
      input.min = '0';
      input.max = '60';
      input.step = '0.5';
      input.value = state.streams[id] || 0;
      input.setAttribute('aria-label', m.name + ' in kilograms per week');
      input.addEventListener('input', function () {
        var v = parseFloat(input.value);
        state.streams[id] = isNaN(v) || v < 0 ? 0 : v;
        update();
      });
      inputCell.appendChild(input);
      tr.appendChild(name);
      tr.appendChild(inputCell);
      tr.appendChild(el('td', 'num', String(m.cn)));
      tr.appendChild(el('td', 'num', pct(m.moisture)));
      body.appendChild(tr);
    });
  }

  function renderBrownPicker() {
    var sel = $('#brown');
    sel.innerHTML = '';
    BROWNS.forEach(function (m) {
      var o = el('option', null, m.name);
      o.value = m.id;
      if (m.id === state.brown) o.selected = true;
      sel.appendChild(o);
    });
    sel.addEventListener('change', function () {
      state.brown = sel.value;
      update();
    });
  }

  function figure(value, unit, what) {
    var d = el('div', 'figure');
    var v = el('span', 'value');
    v.appendChild(document.createTextNode(value));
    if (unit) {
      var u = el('small', null, unit);
      v.appendChild(u);
    }
    d.appendChild(v);
    d.appendChild(el('span', 'what', what));
    return d;
  }

  function renderRecipe() {
    var r = model.recipe;
    var greens = weeklyParts();
    var greensKg = greens.reduce(function (s, p) { return s + p.kg; }, 0);

    var figs = $('#figures');
    figs.innerHTML = '';
    figs.appendChild(figure(fmt(r.weeklyBrown, 1), 'kg', 'of ' + r.brownName.toLowerCase() + ' a week'));
    figs.appendChild(figure(r.waterL > 0.05 ? fmt(r.waterL, 1) : '0', 'L', r.waterL > 0.05 ? 'of water a week' : 'water needed, the scraps carry it'));
    figs.appendChild(figure(fmt(r.batch.cn, 1), ':1', 'carbon to nitrogen in the batch'));
    figs.appendChild(figure(Math.round(r.batch.moisture * 100), '%', 'moisture when the bin closes'));

    var steps = $('#weekly-steps');
    steps.innerHTML = '';
    function step(k, v) {
      var li = el('li');
      li.appendChild(el('span', 'k', k));
      li.appendChild(el('span', 'v', v));
      steps.appendChild(li);
    }
    step('Greens in', fmt(greensKg, 1) + ' kg');
    step('Browns in', fmt(r.weeklyBrown, 1) + ' kg');
    step('Water in', r.waterL > 0.05 ? fmt(r.waterL, 1) + ' L' : 'none');
    step('Ratio after mixing', fmt(r.batch.cn, 1) + ' : 1');
    step('Moisture after mixing', Math.round(r.batch.moisture * 100) + '%');

    var stats = $('#batch-stats');
    stats.innerHTML = '';
    function stat(k, v) {
      stats.appendChild(el('dt', null, k));
      stats.appendChild(el('dd', null, v));
    }
    stat('Weeks filling', String(state.weeks));
    stat('Wet mass', fmt(r.batch.wet, 1) + ' kg');
    stat('Volume', fmt(r.batch.volume * 1000, 0) + ' L');
    stat('Bin, a cube', r.bin.sideCm + ' cm a side');
    stat('Turn every', r.turnEveryDays + ' days');
    stat('Carbon', fmt(r.batch.carbon, 2) + ' kg');
    stat('Nitrogen', fmt(r.batch.nitrogen, 3) + ' kg');

    var alt = $('#alternatives');
    alt.innerHTML = '';
    BROWNS.forEach(function (m) {
      var test = W.solveRecipe(greens, m.id, { weeks: state.weeks });
      var tr = el('tr');
      if (m.id === state.brown) tr.style.fontWeight = '600';
      tr.appendChild(el('td', null, m.name));
      tr.appendChild(el('td', 'num', String(m.cn)));
      tr.appendChild(el('td', 'num', fmt(test.weeklyBrown, 1)));
      tr.appendChild(el('td', 'num', fmt(test.weeklyBrown * state.weeks, 1)));
      alt.appendChild(tr);
    });

    var warnings = $('#warnings');
    warnings.innerHTML = '';
    if (!greensKg) {
      var empty = el('div', 'warn');
      empty.innerHTML = '<b>Nothing in the bin yet.</b> Put a few kilos of kitchen scraps in section 01 and the plan appears here.';
      warnings.appendChild(empty);
    } else {
      r.warnings.forEach(function (text) {
        var d = el('div', 'warn', text);
        if (/low|ammonia/i.test(text)) d.className = 'warn stop';
        warnings.appendChild(d);
      });
    }

    var readout = $('#household-readout');
    var perYear = greensKg * 52;
    readout.innerHTML = '';
    readout.appendChild(document.createTextNode('That is '));
    readout.appendChild(el('b', null, fmt(greensKg, 1) + ' kg'));
    readout.appendChild(document.createTextNode(' of greens a week, about '));
    readout.appendChild(el('b', null, fmt(perYear / 1000, 2) + ' tonnes'));
    readout.appendChild(document.createTextNode(' a year, which would otherwise go to a landfill or a dump truck. '));
    if (greensKg > 0) {
      var d = W.diversion(greensKg, 52);
      readout.appendChild(document.createTextNode('Composted, that is roughly '));
      readout.appendChild(el('b', null, d.co2eKg.toLocaleString('en-IN') + ' kg CO₂e'));
      readout.appendChild(document.createTextNode(' of methane avoided at the estimate used in section 05.'));
    }
  }

  function referenceRun(ambient) {
    var recipe = model.recipe;
    var perWeek = model.parts.concat([{ id: state.brown, kg: recipe.weeklyBrown }]);
    var additions = [];
    for (var w = 0; w < state.weeks; w++) additions.push({ day: w * 7, parts: perWeek, waterL: recipe.waterL });
    return W.simulate(recipe, { ambient: ambient, days: 180, turnDays: model.turns, additions: additions });
  }

  function renderSimFigures() {
    var s = model.sim;
    var figs = $('#sim-figures');
    figs.innerHTML = '';
    figs.appendChild(figure(fmt(s.peakTemp, 0), '°C', 'hottest the middle gets'));
    figs.appendChild(figure(String(s.thermophilicDays), 'days', 'above 45 °C'));
    figs.appendChild(figure(s.maturityDay === null ? '180+' : String(s.maturityDay), 'days', 'until the batch is ready'));
    figs.appendChild(figure(fmt(s.massLostPct, 0), '%', 'of the dry mass burnt off'));
    figs.appendChild(figure(fmt(s.volumeEnd * 1000, 0), 'L', 'left when it finishes'));

    var turnDays = $('#turn-days');
    var shown = model.turns.filter(function (d) { return d <= 120; });
    turnDays.textContent = 'Days ' + shown.slice(0, 12).join(', ') +
      (shown.length > 12 ? ', and then every ' + model.recipe.turnEveryDays + ' days until it stops reheating.' : '.');
    $('#turn-line').textContent = 'Turn every ' + model.recipe.turnEveryDays + ' days, starting on day ' +
      model.recipe.turnEveryDays + ', until the batch stops reheating.';

    var note = $('#ambient-note');
    var mild = referenceRun(26);
    if (state.ambient === 26) {
      note.textContent = 'Move this to see what the same batch does in a cold week or a hot one. At 26 °C it is the run above.';
    } else {
      var delta = (model.sim.maturityDay === null ? 180 : model.sim.maturityDay) - (mild.maturityDay === null ? 180 : mild.maturityDay);
      var part = state.ambient < 26
        ? 'Cooler air pulls heat out of the pile. The same batch now peaks at ' + Math.round(model.sim.peakTemp) +
          ' °C instead of ' + Math.round(mild.peakTemp) + ' °C and is ready ' +
          (delta >= 0 ? Math.abs(Math.round(delta)) + ' days later' : Math.abs(Math.round(delta)) + ' days sooner') + '.'
        : 'Warmer air holds the heat in and dries the pile out faster. It now peaks at ' + Math.round(model.sim.peakTemp) +
          ' °C instead of ' + Math.round(mild.peakTemp) + ' °C and is ready ' +
          (delta >= 0 ? Math.abs(Math.round(delta)) + ' days later' : Math.abs(Math.round(delta)) + ' days sooner') + '.';
      note.textContent = part + (state.ambient <= 17 ? ' Below about 18 °C a small batch often never gets thermophilic at all, so insulate the bin or build a bigger batch.' : '');
    }
  }

  // ------------------------------------------------------------------ chart

  function renderChart() {
    var host = $('#chart');
    host.innerHTML = '';
    var series = model.sim.series;
    var lastDay = series.length - 1;
    var endDay = Math.min(lastDay, Math.max(60, (model.sim.maturityDay || 120) + 20));

    var width = 900, height = 360;
    var m = { l: 46, r: 46, t: 14, b: 30 };
    var plotH = 210;
    var stripH = 74;
    var stripTop = m.t + plotH + 30;
    var innerW = width - m.l - m.r;

    var root = svg('svg', { viewBox: '0 0 ' + width + ' ' + height, role: 'img', 'aria-label': 'Pile temperature, moisture and C:N over ' + endDay + ' days' });

    function x(day) { return m.l + (day / endDay) * innerW; }
    function yTemp(t) { return m.t + plotH - (t / 70) * plotH; }
    function yMoist(v) { return stripTop + stripH - (v / 1) * stripH; }

    // thermophilic band
    root.appendChild(svg('rect', {
      x: m.l, y: yTemp(65), width: innerW, height: yTemp(45) - yTemp(65),
      fill: 'rgba(138,58,42,0.06)'
    }));

    // horizontal grid
    [0, 15, 30, 45, 60].forEach(function (t) {
      root.appendChild(svg('line', { x1: m.l, x2: m.l + innerW, y1: yTemp(t), y2: yTemp(t), stroke: '#d3c8b0', 'stroke-width': 1 }));
      var lab = svg('text', { x: m.l - 8, y: yTemp(t) + 4, 'text-anchor': 'end', 'font-size': 11, fill: '#6f6759', 'font-family': 'ui-monospace, monospace' });
      lab.textContent = t + '°';
      root.appendChild(lab);
    });
    var bandLab = svg('text', { x: m.l + innerW - 6, y: yTemp(65) + 14, 'text-anchor': 'end', 'font-size': 10.5, fill: '#8a3a2a', 'font-family': 'ui-monospace, monospace', 'letter-spacing': '0.06em' });
    bandLab.textContent = 'THERMOPHILIC';
    root.appendChild(bandLab);

    // vertical grid, every 15 days
    for (var d = 0; d <= endDay; d += 15) {
      root.appendChild(svg('line', { x1: x(d), x2: x(d), y1: m.t, y2: stripTop + stripH, stroke: '#e2d9c4', 'stroke-width': 1 }));
      var t2 = svg('text', { x: x(d), y: m.t + plotH + 16, 'text-anchor': 'middle', 'font-size': 11, fill: '#6f6759', 'font-family': 'ui-monospace, monospace' });
      t2.textContent = d;
      root.appendChild(t2);
    }
    var xlab = svg('text', { x: m.l + innerW, y: stripTop + stripH + 18, 'text-anchor': 'end', 'font-size': 10.5, fill: '#6f6759', 'font-family': 'ui-monospace, monospace', 'letter-spacing': '0.06em' });
    xlab.textContent = 'DAYS';
    root.appendChild(xlab);

    // turn ticks
    model.turns.forEach(function (day) {
      if (day > endDay) return;
      root.appendChild(svg('line', { x1: x(day), x2: x(day), y1: m.t + plotH - 12, y2: m.t + plotH, stroke: '#bfb29a', 'stroke-width': 1 }));
    });

    // temperature area and line
    var area = 'M' + x(0) + ',' + yTemp(series[0].temp);
    for (var i = 1; i <= endDay; i++) area += ' L' + x(i) + ',' + yTemp(series[i].temp);
    area += ' L' + x(endDay) + ',' + (m.t + plotH) + ' L' + x(0) + ',' + (m.t + plotH) + ' Z';
    root.appendChild(svg('path', { d: area, fill: 'rgba(61,81,51,0.07)' }));

    var line = '';
    for (var j = 0; j <= endDay; j++) line += (j ? ' L' : 'M') + x(j) + ',' + yTemp(series[j].temp);
    root.appendChild(svg('path', { d: line, fill: 'none', stroke: '#1b1915', 'stroke-width': 1.8, 'stroke-linejoin': 'round' }));

    // maturity marker
    if (model.sim.maturityDay !== null && model.sim.maturityDay <= endDay) {
      var md = model.sim.maturityDay;
      root.appendChild(svg('line', { x1: x(md), x2: x(md), y1: m.t, y2: stripTop + stripH, stroke: '#3d5133', 'stroke-width': 1, 'stroke-dasharray': '3 4' }));
      var ml = svg('text', { x: x(md) - 6, y: m.t + 12, 'text-anchor': 'end', 'font-size': 10.5, fill: '#3d5133', 'font-family': 'ui-monospace, monospace', 'letter-spacing': '0.06em' });
      ml.textContent = 'READY DAY ' + md;
      root.appendChild(ml);
    }

    // strip: moisture, with the working band shaded
    root.appendChild(svg('rect', {
      x: m.l, y: yMoist(0.65), width: innerW, height: yMoist(0.40) - yMoist(0.65),
      fill: 'rgba(156,99,37,0.07)'
    }));
    root.appendChild(svg('line', { x1: m.l, x2: m.l + innerW, y1: stripTop, y2: stripTop, stroke: '#d3c8b0', 'stroke-width': 1 }));
    root.appendChild(svg('line', { x1: m.l, x2: m.l + innerW, y1: stripTop + stripH, y2: stripTop + stripH, stroke: '#bfb29a', 'stroke-width': 1 }));

    var moist = '';
    for (var k = 0; k <= endDay; k++) moist += (k ? ' L' : 'M') + x(k) + ',' + yMoist(series[k].moisture);
    root.appendChild(svg('path', { d: moist, fill: 'none', stroke: '#9c6325', 'stroke-width': 1.5 }));

    [[0.40, '40%'], [0.65, '65%']].forEach(function (pair) {
      var lab = svg('text', { x: m.l - 8, y: yMoist(pair[0]) + 4, 'text-anchor': 'end', 'font-size': 10.5, fill: '#9c6325', 'font-family': 'ui-monospace, monospace' });
      lab.textContent = pair[1];
      root.appendChild(lab);
    });
    var slab = svg('text', { x: m.l + 6, y: stripTop + 12, 'font-size': 10.5, fill: '#6f6759', 'font-family': 'ui-monospace, monospace', 'letter-spacing': '0.06em' });
    slab.textContent = 'MOISTURE, 55% IS THE TARGET';
    root.appendChild(slab);

    // hover layer
    var hover = svg('g', { opacity: 0 });
    var hline = svg('line', { y1: m.t, y2: stripTop + stripH, stroke: '#1b1915', 'stroke-width': 1, 'stroke-dasharray': '2 3' });
    var hdot = svg('circle', { r: 3.2, fill: '#1b1915' });
    hover.appendChild(hline);
    hover.appendChild(hdot);
    root.appendChild(hover);

    var tip = svg('g', { opacity: 0 });
    var tipBg = svg('rect', { width: 132, height: 62, fill: '#f4efe3', stroke: '#1b1915', 'stroke-width': 1 });
    var tipT = svg('text', { x: 10, y: 18, 'font-size': 11, fill: '#1b1915', 'font-family': 'ui-monospace, monospace' });
    var tipT2 = svg('text', { x: 10, y: 34, 'font-size': 11, fill: '#4b463c', 'font-family': 'ui-monospace, monospace' });
    var tipT3 = svg('text', { x: 10, y: 50, 'font-size': 11, fill: '#4b463c', 'font-family': 'ui-monospace, monospace' });
    tip.appendChild(tipBg); tip.appendChild(tipT); tip.appendChild(tipT2); tip.appendChild(tipT3);
    root.appendChild(tip);

    var hit = svg('rect', { x: m.l, y: m.t, width: innerW, height: stripTop + stripH - m.t, fill: 'transparent' });
    root.appendChild(hit);

    function move(evt) {
      var box = root.getBoundingClientRect();
      var px = ((evt.clientX - box.left) / box.width) * width;
      var day = Math.round(((px - m.l) / innerW) * endDay);
      day = Math.max(0, Math.min(endDay, day));
      var s = series[day];
      hover.setAttribute('opacity', 1);
      hline.setAttribute('x1', x(day));
      hline.setAttribute('x2', x(day));
      hdot.setAttribute('cx', x(day));
      hdot.setAttribute('cy', yTemp(s.temp));
      var tx = x(day) + 10;
      if (tx + 140 > width - m.r) tx = x(day) - 142;
      tip.setAttribute('opacity', 1);
      tip.setAttribute('transform', 'translate(' + tx + ',' + (m.t + 4) + ')');
      tipT.textContent = 'day ' + day;
      tipT2.textContent = s.temp + ' °C  ' + Math.round(s.moisture * 100) + '% water';
      tipT3.textContent = s.cn + ':1  ' + Math.round(s.degraded * 100) + '% broken down';
    }
    hit.addEventListener('mousemove', move);
    hit.addEventListener('mouseleave', function () {
      hover.setAttribute('opacity', 0);
      tip.setAttribute('opacity', 0);
    });

    host.appendChild(root);
  }

  // ------------------------------------------------------------------- pile

  function renderPile(day) {
    var host = $('#pile');
    host.innerHTML = '';
    var s = model.sim.series[Math.min(day, model.sim.series.length - 1)];
    var maturity = s.degraded;
    var heat = Math.max(0, Math.min(1, (s.temp - state.ambient) / 35));

    var width = 420, height = 200;
    var root = svg('svg', { viewBox: '0 0 ' + width + ' ' + height, role: 'img', 'aria-label': 'Cross section of the pile on day ' + day });

    // ground line
    root.appendChild(svg('line', { x1: 20, x2: 400, y1: 168, y2: 168, stroke: '#bfb29a', 'stroke-width': 1 }));

    // heap, settled by how much has broken down
    var h = 116 - 26 * maturity;
    var w = 300 - 40 * maturity;
    var cx = 190;
    var left = cx - w / 2, right = cx + w / 2;
    var top = 168 - h;

    var fresh = '#7a6738', cured = '#3a2b1d';
    var fill = mix(fresh, cured, maturity);
    var defs = svg('defs');
    var grad = svg('linearGradient', { id: 'pileGrad', x1: '0', y1: '0', x2: '0', y2: '1' });
    grad.appendChild(svg('stop', { offset: '0', 'stop-color': mix(fill, '#ffffff', 0.16) }));
    grad.appendChild(svg('stop', { offset: '1', 'stop-color': mix(fill, '#000000', 0.18) }));
    defs.appendChild(grad);
    root.appendChild(defs);
    root.appendChild(svg('ellipse', { cx: cx, cy: 169, rx: w / 2 + 6, ry: 4, fill: 'rgba(27,25,21,0.10)' }));
    var heap = 'M' + left + ',168 C' + (left + 24) + ',' + (top + 34) + ' ' + (cx - 54) + ',' + top + ' ' + cx + ',' + top +
      ' C' + (cx + 54) + ',' + top + ' ' + (right - 24) + ',' + (top + 34) + ' ' + right + ',168 Z';
    root.appendChild(svg('path', { d: heap, fill: 'url(#pileGrad)', stroke: '#2b2118', 'stroke-width': 1 }));

    // strata, three bands showing the pools
    var band1 = top + h * 0.30, band2 = top + h * 0.62;
    [band1, band2].forEach(function (yy, idx) {
      root.appendChild(svg('path', {
        d: 'M' + (left + 6 + idx * 6) + ',' + yy + ' Q' + cx + ',' + (yy + 8 - idx * 4) + ' ' + (right - 6 - idx * 6) + ',' + yy,
        fill: 'none', stroke: 'rgba(244,239,227,0.35)', 'stroke-width': 1
      }));
    });

    // steam when hot
    if (heat > 0.35) {
      for (var i = 0; i < 3; i++) {
        var sx = cx - 30 + i * 30;
        root.appendChild(svg('path', {
          d: 'M' + sx + ',' + (top - 6) + ' c -6,-10 6,-14 0,-24 c -6,-10 6,-14 0,-22',
          fill: 'none', stroke: 'rgba(27,25,21,' + (0.14 + heat * 0.3).toFixed(2) + ')', 'stroke-width': 1.2,
          'stroke-linecap': 'round'
        }));
      }
    }

    // thermometer
    var tx = 352;
    root.appendChild(svg('rect', { x: tx - 4, y: 44, width: 8, height: 108, rx: 4, fill: 'none', stroke: '#1b1915', 'stroke-width': 1 }));
    root.appendChild(svg('circle', { cx: tx, cy: 156, r: 9, fill: '#8a3a2a', stroke: '#1b1915', 'stroke-width': 1 }));
    var mercury = 104 * Math.max(0.05, Math.min(1, s.temp / 70));
    root.appendChild(svg('rect', { x: tx - 2, y: 148 - mercury, width: 4, height: mercury, fill: '#8a3a2a' }));
    var tl = svg('text', { x: tx, y: 34, 'text-anchor': 'middle', 'font-size': 11, fill: '#1b1915', 'font-family': 'ui-monospace, monospace' });
    tl.textContent = Math.round(s.temp) + '°';
    root.appendChild(tl);

    // labels
    var l1 = svg('text', { x: 24, y: 190, 'font-size': 11, fill: '#6f6759', 'font-family': 'ui-monospace, monospace' });
    l1.textContent = Math.round(s.wetMass) + ' KG · ' + Math.round(s.volume * 1000) + ' L';
    root.appendChild(l1);
    var l2 = svg('text', { x: 396, y: 190, 'text-anchor': 'end', 'font-size': 11, fill: '#6f6759', 'font-family': 'ui-monospace, monospace' });
    l2.textContent = Math.round(s.moisture * 100) + '% WATER';
    root.appendChild(l2);

    host.appendChild(root);
  }

  function mix(a, b, t) {
    function parse(c) {
      if (c.charAt(0) === '#') {
        return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
      }
      var m = c.match(/rgba?\(([^)]+)\)/);
      if (m) return m[1].split(',').slice(0, 3).map(function (v) { return Math.round(parseFloat(v)); });
      return [0, 0, 0];
    }
    var A = parse(a), B = parse(b);
    var out = A.map(function (v, i) { return Math.round(v + (B[i] - v) * t); });
    return 'rgb(' + out.join(',') + ')';
  }

  function renderScrub(day) {
    var s = model.sim.series[Math.min(day, model.sim.series.length - 1)];
    $('#scrub-day').textContent = String(day);
    var stats = $('#scrub-stats');
    stats.innerHTML = '';
    function stat(k, v) { stats.appendChild(el('dt', null, k)); stats.appendChild(el('dd', null, v)); }
    stat('Temperature', Math.round(s.temp) + ' °C');
    stat('Moisture', Math.round(s.moisture * 100) + '%');
    stat('C:N', fmt(s.cn, 0) + ' : 1');
    stat('Wet mass', Math.round(s.wetMass) + ' kg');
    stat('Broken down', Math.round(s.degraded * 100) + '%');
    stat('State', s.mature ? 'ready' : (s.temp > 45 ? 'working' : (s.temp > state.ambient + 6 ? 'curing' : 'cold')));
    renderPile(day);
  }

  // -------------------------------------------------------------------- log

  function renderLog() {
    var out = $('#log-out');
    out.innerHTML = '';
    if (!state.log.length) {
      out.appendChild(el('p', 'empty', 'No readings yet. The first one should be about three days after the bin is full, and then weekly.'));
      return;
    }
    var sorted = state.log.slice().sort(function (a, b) { return a.day - b.day; });
    sorted.forEach(function (entry) {
      var wrap = el('div', 'log-entry');
      var when = el('div', 'when');
      when.appendChild(document.createTextNode('Day'));
      when.appendChild(el('b', null, String(entry.day)));
      wrap.appendChild(when);

      var body = el('div');
      var predicted = model.sim.series[Math.min(entry.day, model.sim.series.length - 1)];
      var reading = el('p', 'reading');
      reading.innerHTML = 'Measured <span>' + entry.temp + ' °C</span>' +
        (entry.moisture !== null && entry.moisture !== undefined ? ' and <span>' + entry.moisture + '% water</span>' : '') +
        (entry.smell && entry.smell !== 'earthy' ? ', <span>' + entry.smell + ' smell</span>' : '') +
        '. The model expected <span>' + Math.round(predicted.temp) + ' °C</span>' +
        (entry.moisture !== null && entry.moisture !== undefined ? ' and <span>' + Math.round(predicted.moisture * 100) + '% water</span>' : '') + '.';
      body.appendChild(reading);

      if (entry.note) body.appendChild(el('p', 'hint', entry.note));

      var ul = el('ul', 'diag');
      W.diagnose({
        day: entry.day,
        temp: entry.temp,
        moisture: entry.moisture === null || entry.moisture === undefined ? undefined : entry.moisture / 100,
        smell: entry.smell
      }, { cn: predicted.cn }).forEach(function (f) {
        var li = el('li');
        li.innerHTML = '<b>' + f.problem + '.</b> ' + f.cause + ' ' + f.fix;
        ul.appendChild(li);
      });
      body.appendChild(ul);
      wrap.appendChild(body);
      out.appendChild(wrap);
    });
  }

  function bindLogForm() {
    var form = $('#log-form');
    form.addEventListener('submit', function (evt) {
      evt.preventDefault();
      var day = parseInt($('#log-day').value, 10);
      var temp = parseFloat($('#log-temp').value);
      if (isNaN(day) || isNaN(temp)) return;
      var moistureRaw = $('#log-moisture').value;
      var moisture = moistureRaw === '' ? null : parseFloat(moistureRaw);
      state.log.push({
        day: day,
        temp: temp,
        moisture: isNaN(moisture) ? null : moisture,
        smell: $('#log-smell').value,
        note: $('#log-note').value.trim()
      });
      form.reset();
      $('#log-smell').value = 'earthy';
      save();
      renderLog();
    });
  }

  // ----------------------------------------------------------------- update

  function update() {
    compute();
    renderRecipe();
    renderSimFigures();
    renderChart();
    var scrub = $('#scrub');
    scrub.max = String(model.sim.series.length - 1);
    renderScrub(parseInt(scrub.value, 10) || 0);
    renderLog();
    save();
  }

  function bindControls() {
    var weeks = $('#weeks');
    weeks.value = String(state.weeks);
    weeks.addEventListener('input', function () {
      var v = parseInt(weeks.value, 10);
      if (!isNaN(v) && v >= 3 && v <= 12) { state.weeks = v; update(); }
    });

    var ambient = $('#ambient');
    ambient.value = String(state.ambient);
    $('#ambient-label').textContent = state.ambient + ' °C';
    ambient.addEventListener('input', function () {
      state.ambient = parseInt(ambient.value, 10);
      $('#ambient-label').textContent = state.ambient + ' °C';
      update();
    });

    $('#scrub').addEventListener('input', function (evt) {
      renderScrub(parseInt(evt.target.value, 10));
    });

    $('#print-plan').addEventListener('click', function () { window.print(); });

    document.querySelectorAll('.chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        var preset = chip.getAttribute('data-preset');
        if (preset === 'flat') state.streams = { kitchen: 5, cooked: 0.5, fruit: 0, flowers: 0, grass: 0, dung: 0, eggshell: 0.2 };
        if (preset === 'family') state.streams = { kitchen: 8, cooked: 1, fruit: 1, flowers: 0.3, grass: 0, dung: 0, eggshell: 0.3 };
        if (preset === 'mess') state.streams = { kitchen: 24, cooked: 6, fruit: 4, flowers: 1, grass: 0, dung: 0, eggshell: 1 };
        if (preset === 'clear') state.streams = { kitchen: 0, cooked: 0, fruit: 0, flowers: 0, grass: 0, dung: 0, eggshell: 0 };
        renderStreams();
        update();
      });
    });
  }

  function bindNav() {
    var links = Array.prototype.slice.call(document.querySelectorAll('.index a'));
    var sections = links.map(function (a) { return document.querySelector(a.getAttribute('href')); });
    function mark() {
      var best = 0;
      sections.forEach(function (s, i) {
        if (s && s.getBoundingClientRect().top < 140) best = i;
      });
      links.forEach(function (a, i) { a.className = i === best ? 'on' : ''; });
    }
    window.addEventListener('scroll', mark, { passive: true });
    mark();
  }

  function start() {
    load();
    renderStreams();
    renderBrownPicker();
    bindControls();
    bindLogForm();
    bindNav();
    update();
    $('#log-day').value = String(Math.min(14, Math.max(3, Math.round(state.weeks * 7 / 2))));
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
}());
