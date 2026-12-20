# Windrow

A compost planner for one household. You tell it what your kitchen throws out in a
week; it works out the browns and the water that put the pile at 30:1 carbon to
nitrogen and 55% moisture, sizes the bin, and then runs the pile forward day by day
to predict how hot it gets and when the batch will be ready.

It is a static site. No server, no build step, no dependencies, no account.

Live: https://aditya2375.github.io/windrow/

## Why

Wet waste is roughly half of what an Indian household throws out by weight. Composted
at home it becomes soil; sent to a landfill it rots without air and makes methane.
Most home piles fail on three numbers rather than on effort: the carbon to nitrogen
ratio, the moisture, and how much air the pile can hold. All three can be worked out
before the first scrap goes in.

## What is in the box

```
index.html    the page
styles.css    the styling
engine.js     the model: material data, the recipe solver, the simulation, diagnostics
app.js        the page logic and the drawings
test/         engine tests, plain Node, no framework
```

## Run it

Any static server works:

```
python3 -m http.server 8000
```

then open http://localhost:8000. Opening `index.html` from disk also works, apart
from saving your plan, which needs a real origin.

## Tests

```
node test/engine.test.js
```

The engine is plain CommonJS, so the same file that the browser loads can be required
in Node. The tests cover the material arithmetic, the recipe solver (including the wet
and carbon rich cases), the simulation (heating, maturity, winter, batch size,
determinism, turning), the diagnostics, and the yearly diversion estimate.

## The model

- Dry matter is split into three pools, readily, slowly and resistant, each with its
  own first order decay rate.
- Decomposition is limited by temperature, moisture, oxygen and available nitrogen,
  so a pile that is too dry, too wet, too cold or too rich in carbon slows down on its
  own rather than by a special case.
- Heat is 20 MJ per kilo of carbon oxidised, against losses through the pile surface,
  which is why a small batch cannot hold heat.
- The recipe solver is two closed form equations: the ratio gives the browns, then the
  water follows from the mass balance. See section 05 of the page.

Decay rates, the surface heat transfer coefficient and the share of heat spent
evaporating water are calibrated to typical backyard behaviour, not measured. The
C:N and moisture figures for the materials are typical values from the standard
composting references. The page says all of this where it matters.

## What it does not do

It does not promise pathogen kill, it does not model rain, pests or leachate, it uses
one C:N figure per material where reality is a range, and it treats turning as perfect
mixing.

## Licence

MIT. See LICENSE.
