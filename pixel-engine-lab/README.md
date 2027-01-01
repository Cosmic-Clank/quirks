# Pixel engine lab

An engine, clutch, gearbox and car, simulated 48,000 times a second in your browser. The pictures and the sound both come out of that one simulation.

**This one was made with AI.** I saw an engine simulation online and wanted to see if AI could recreate something like it. Claude Opus 5.6 wrote the code, and this is what it came up with.

## Run it

Serve the folder with any static file server and open the address it prints, for example with `pnpm dlx serve`. Opening `index.html` straight from disk won't work, because browsers don't let a page start background workers that way. Click once to let the browser play sound.

There is nothing to build. Edit a file and reload.

## Drive it

| Key | Does |
| --- | --- |
| W or up | gentle gas, 40% unless you change it |
| F | full gas |
| , and . | less or more gas on the W key |
| S or down or space | brake |
| Shift or C | clutch |
| 1 to 9, N, R | pick a gear |
| E / Q | gear up / down |
| I | starter and off switch |
| T | slow motion on and off |
| Z | zoom the engine |

You can also drag the pedals and the lever, or use a gamepad (triggers, LB is the clutch, A shifts up, X shifts down, Y starts).

"Clutch help" works the clutch for you. Turn it off to do it yourself, and to be able to stall. On a phone, swipe the row of switches at the bottom sideways to see them all.

## Where things are

```
index.html, style.css   the page
sim/                    the simulation. Runs in the background, knows nothing about the page
  config.js             engine layouts, ready-made engines, everything you can change
  engine.js             gas, fire, pipes, turbo and crankshaft
  driveline.js          clutch, gearboxes, tyres and the car
  sound.js              microphones around the car
  worker.js             runs the four above and talks to the page
ui/                     everything you see and touch
  pix.js                the tiny 32-color screen all windows are drawn with
  engineview.js         the engine cutaway
  gearview.js           clutch and gearbox
  cars.js               what each of the 33 cars and bikes looks like
  roadview.js           the car on the road
  panels.js             the windows with graphs
  cockpit.js            dials and gear lever
  audio.js, speaker.js  from the simulation to your speakers
  app.js                ties it all together
check.js                tests the simulation (see below)
```

Good places to start reading: `ui/pix.js` is small and stands on its own. `ui/roadview.js` shows how a window is drawn. In `sim/engine.js`, read the explanation at the top, then `step()`.

## Add a car

1. In `sim/config.js`, copy a `preset(...)`, give it a new id and fill in the real car's numbers. Add the id to `ES.PRESET_GROUPS` so it shows up in the menu.
2. In `ui/cars.js`, draw it under the same id. Points are in centimetres, so a side-view photo and the real length and height get you most of the way.
3. Run `node check.js your-id` to compare it with the real one, and adjust `flow`, `ivc` and the pipe lengths until it is close.

## What is really simulated

- **Cylinders:** gas mass, temperature and pressure in each one, every step. Valves open along cam curves and flow depends on the pressure on both sides. Burning follows a Wiebe curve (a standard S-shaped burn curve). Heat leaks into the walls by Woschni's formula, and a little gas leaks past the piston rings. Knock uses the Douaud and Eyzat formula and the computer retards the spark when it happens.
- **Diesel:** no spark. The fuel waits, then lights itself, with the delay from Watson's formula.
- **Pipes:** pressure waves travel up and down every intake and exhaust pipe, bounce at joints and open ends, and steepen when they are strong. Gas also rubs along the pipe walls and cools down on its way. Header length and layout change the power because of this.
- **Turbo and supercharger:** the turbo is a spinning mass pushed by exhaust gas, so lag is real. It can surge. The supercharger takes its drive power from the crank.
- **Warming up:** oil, coolant and cylinder walls heat up from the energy the engine really loses, until a thermostat opens.
- **Crank:** each bang speeds it up and each squeeze slows it down. Rev an engine too far and the rods break when the pull of the pistons gets too strong, so heavy pistons and a long stroke break sooner. Shaking force comes from the moving masses.
- **Clutch and gearboxes:** friction plates that slip or lock, synchros, dog teeth, a twin-clutch, a fluid coupling with lock-up, and a belt box. Also driveline slop, shaft twist, power lost in the gears and their oil, tyre grip and weight moving backwards. Traction control works like a real one: it lights the spark later and eases the throttle.
- **Sound:** the sound at the tailpipe is how fast the flow leaving the simulated pipe changes. There are no recordings and no loops.

## What is simplified

- Each cylinder is one well-mixed lump of gas. There is no 3D flow or flame shape.
- Pipes carry waves in one direction along their length only. Bends and pipe walls ringing are left out.
- The metallic engine noise, gear whine, wind, tyre squeal and room echo follow simple rules of thumb and are not worked out from the real metal and air.
- Oil and coolant share one temperature, and the air outside is always 25°C.
- How fast the flame spreads follows measured formulas and is not worked out from the fuel's chemistry. Whether unburnt fuel goes off in the exhaust is partly down to chance.
- Tyres don't heat up or wear, and there is no downforce.
- What the computers do (idle, fuel, boost, shifting) is a program, as it is in a real car.
- The car only drives in a straight line.
- The gears and the cutaway are drawn to show how they work. Gear tooth counts are not the real ones, but the ratios are.
- The exhaust system of each real car is a guess based on its type.

## How close is it

The cam timing, pipe lengths and port flow of the real engines are not all published, so those were tuned until the peaks landed near the published ones. The shape of the curves, and what happens when you change a part, then follow from the physics. Treat the match as "set up to be close", not as an independent prediction.

| Car | Power, sim / published (hp) | Twist, sim / published (N·m) | 0 to 100 km/h, sim / published (s) |
| --- | --- | --- | --- |
| Porsche 911 GT3 (991.2) | 491 / 500 | 451 / 460 | 4.0 / 3.9 |
| Porsche 911 Carrera RS 2.7 | 208 / 207 | 254 / 255 | 5.9 / 6.3 |
| Porsche 911 Turbo 3.3 (930) | 286 / 296 | 425 / 412 | 5.3 / 5.4 |
| Porsche 959 | 447 / 444 | 490 / 500 | 3.9 / 3.9 |
| Porsche Carrera GT | 601 / 603 | 583 / 590 | 4.2 / 3.9 |
| Porsche 911 Turbo S (992) | 631 / 641 | 791 / 800 | 2.7 / 2.7 |
| Chevrolet Corvette C6 | 431 / 430 | 584 / 575 | 5.0 / 4.5 |
| Ford Shelby GT350 | 519 / 526 | 565 / 582 | 5.0 / 4.5 |
| Dodge Challenger Hellcat | 707 / 707 | 892 / 881 | 5.0 / 3.9 |
| Ferrari F40 | 466 / 471 | 551 / 577 | 4.5 / 4.1 |
| Ferrari 458 Italia | 562 / 562 | 512 / 540 | 3.9 / 3.4 |
| Lamborghini Countach LP5000 QV | 452 / 449 | 500 / 500 | 5.0 / 4.9 |
| Lamborghini Aventador | 684 / 690 | 683 / 690 | 3.1 / 2.9 |
| Mercedes C63 AMG (W204) | 451 / 451 | 623 / 600 | 5.1 / 4.5 |
| BMW M3 E46 | 334 / 343 | 347 / 365 | 6.3 / 5.2 |
| BMW M5 E60 | 510 / 500 | 524 / 520 | 5.2 / 4.7 |
| Audi Sport Quattro | 303 / 302 | 348 / 350 | 4.6 / 4.9 |
| VW Golf 2.0 TDI | 148 / 148 | 352 / 340 | 8.8 / 8.6 |
| VW Beetle 1600 | 48 / 49 | 108 / 103 | not compared |
| McLaren F1 | 600 / 618 | 629 / 650 | 4.2 / 3.4 |
| Toyota Supra Mk4 (US) | 312 / 320 | 442 / 427 | 6.0 / 4.9 |
| Nissan Skyline GT-R R34 | 277 / 276 | 387 / 392 | 5.3 / 5.2 |
| Mazda RX-7 FD (US) | 248 / 255 | 294 / 294 | 6.0 / 5.3 |
| Lexus LFA | 541 / 552 | 481 / 480 | 4.5 / 3.7 |
| Honda S2000 | 231 / 240 | 208 / 208 | 6.3 / 6.2 |
| Mazda MX-5 ND2 | 181 / 181 | 208 / 205 | 7.2 / 6.5 |
| Mazda RX-8 | 230 / 228 | 227 / 211 | 6.5 / 6.4 |
| Subaru WRX STI | 296 / 300 | 410 / 407 | 5.3 / 5.2 |
| Harley-Davidson Softail (Milwaukee-Eight 107) | 89 / 89 | 151 / 150 | not compared |

These are the numbers `node check.js` prints. It also drives every engine with every gearbox and makes sure none of them stalls.

The test launches the way magazines do, with the revs up first. Published times often come from a prepared drag strip with sticky tyres, and some leave out the first 30 cm. That is probably part of why the powerful rear-wheel-drive cars are slower here. Tyre grip is set from typical braking distances.

`check.js` also checks the laws of physics for every engine: all the energy in the fuel is accounted for (99.4 to 100%), as much gas comes out of the tailpipe as went in (minus what leaks past the rings), and the tyres never push harder than their grip.

The other four (V12 grand tourer, radial hot rod, drag car, thumper) are invented.

The car names belong to their makers. This is a fan project and none of them have anything to do with it.

Known gaps: the diesel's boost wanders by around a tenth when you hold one speed flat out.

## Fonts

Pixelify Sans and VT323, both under the SIL Open Font License. The licence texts are in `fonts/`.
