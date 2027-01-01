// controllerview.js: a picture of your controller, live.
//
// Buttons light up when you press them. The bars on the sides are the triggers: how far
// you press them, and how stiff each part of their travel is right now. On a DualSense
// you can feel exactly that.
(function () {
	"use strict";
	const { COLOR, dither } = window.PX;

	// Half of the controller's outline, from the top middle to the bottom middle. The other
	// half is its mirror image.
	const HALF = [
		[0, -30],
		[34, -32],
		[52, -30],
		[64, -18],
		[74, 10],
		[80, 38],
		[72, 50],
		[60, 48],
		[46, 26],
		[36, 20],
		[0, 20],
	];

	// How stiff a trigger zone is, as a color.
	const STIFFNESS = [
		COLOR.plum, COLOR.slate, COLOR.deepTeal, COLOR.teal, COLOR.mint,
		COLOR.amber, COLOR.orange, COLOR.red, COLOR.magenta,
	];

	// The list of buttons on each side: how far from the middle it starts, and how much room
	// it needs. On narrow screens the same list is shown as text below the picture.
	const LABELS_START = 116;
	const LABELS_WIDTH = 135;

	class ControllerView {
		constructor(screen) {
			this.p = screen;
		}

		draw(controller, cfg) {
			const screen = this.p;
			const width = screen.W;
			const height = screen.H;
			screen.clear(COLOR.night);
			for (let y = 0; y < height; y += 8) {
				for (let x = ((y / 8) & 1) * 4; x < width; x += 8) {
					screen.px(x, y, COLOR.plum);
				}
			}
			const pad = controller.pad;
			if (!pad) {
				return;
			}
			const scale = Math.min(1.25, width / 230, height / 112);
			const cx = Math.round(width / 2);
			const cy = Math.round(height / 2 + 2 * scale);
			this.at = (x, y) => [cx + x * scale, cy + y * scale];
			this.scale = scale;
			this.down = i => !!(pad.buttons[i] && pad.buttons[i].pressed);

			this.drawTrigger(-102, controller.feel.left, pad.buttons[6].value, controller.names.leftTrigger);
			this.drawTrigger(102, controller.feel.right, pad.buttons[7].value, controller.names.rightTrigger);
			this.drawBody(controller);
			this.drawButtons(controller, pad);
			this.drawStick(-26, 14, pad.axes[0], pad.axes[1], this.down(10));
			this.drawStick(26, 14, pad.axes[2], pad.axes[3], this.down(11));
			if (cx - LABELS_START * scale > LABELS_WIDTH) {
				this.drawLabels(controller, cfg, cx);
			}
		}

		drawBody(controller) {
			const screen = this.p;
			const points = [...HALF, ...HALF.slice(1, -1).reverse().map(([x, y]) => [-x, y])];
			const shape = points.map(([x, y]) => this.at(x, y)).flat();
			// bumpers stick out behind the body
			for (const [x, i] of [
				[-48, 4],
				[48, 5],
			]) {
				const [bx, by] = this.at(x - 13, -38);
				screen.rect(bx, by, 26 * this.scale, 9 * this.scale, this.down(i) ? COLOR.amber : COLOR.steel);
			}
			const isPlayStation = controller.isPlayStation;
			const light = isPlayStation ? COLOR.pale : COLOR.slate;
			const shade = isPlayStation ? COLOR.silver : COLOR.plum;
			const middle = this.at(0, 20)[1];
			screen.poly(shape, (x, y) => (dither(x, y) < (y - middle) / (24 * this.scale) ? shade : light));
			screen.outline(shape, COLOR.ink);

			if (isPlayStation) {
				// the touchpad, with the light bar around it and the small lights below
				const [x, y] = this.at(-20, -27);
				const w = 40 * this.scale;
				const h = 22 * this.scale;
				screen.rect(x - 2, y - 1, w + 4, h + 1, controller.feel.lightColor);
				screen.rect(x, y - 1, w, h, this.down(17) ? COLOR.amber : COLOR.cream);
				for (let i = 0; i < 5; i++) {
					const [lx, ly] = this.at((i - 2) * 5, -1);
					screen.rect(lx - 1, ly, 2, 2, controller.feel.leds & (1 << i) ? COLOR.sky : COLOR.steel);
				}
			} else {
				screen.disc(...this.at(0, -18), 5 * this.scale, controller.feel.lightColor);
			}
			// the two small buttons next to the middle
			for (const [x, i] of [
				[-27, 8],
				[27, 9],
			]) {
				const [bx, by] = this.at(x, -24);
				screen.rect(bx - 1, by, 3, 5, this.down(i) ? COLOR.amber : COLOR.ink);
			}
		}

		drawButtons(controller, pad) {
			const screen = this.p;
			const r = 4.2 * this.scale;
			// the four round ones, in the colors people know them by
			const colors = controller.isPlayStation
				? [COLOR.blue, COLOR.red, COLOR.magenta, COLOR.teal]
				: [COLOR.green, COLOR.red, COLOR.blue, COLOR.amber];
			const places = [
				[50, 4],
				[60, -6],
				[40, -6],
				[50, -16],
			];
			places.forEach(([x, y], i) => {
				screen.disc(...this.at(x, y), r + 1, COLOR.ink);
				screen.disc(...this.at(x, y), r, this.down(i) ? COLOR.cream : colors[i]);
			});
			// the arrows
			const arrows = [
				[-50, -13, 12],
				[-50, 1, 13],
				[-57, -6, 14],
				[-43, -6, 15],
			];
			for (const [x, y, i] of arrows) {
				const [ax, ay] = this.at(x, y);
				const size = 6 * this.scale;
				screen.rect(ax - size / 2, ay - size / 2, size, size, this.down(i) ? COLOR.amber : COLOR.ink);
			}
			screen.rect(...this.at(-53, -9), 6 * this.scale, 6 * this.scale, COLOR.ink);
		}

		drawStick(x, y, dx = 0, dy = 0, pressed) {
			const screen = this.p;
			screen.disc(...this.at(x, y), 11 * this.scale, COLOR.ink);
			screen.ring(...this.at(x, y), 11 * this.scale, COLOR.steel);
			const [sx, sy] = this.at(x + dx * 5, y + dy * 5);
			screen.disc(sx, sy, 7.5 * this.scale, pressed ? COLOR.amber : COLOR.plum);
			screen.ring(sx, sy, 5 * this.scale, COLOR.steel);
		}

		// Ten blocks, one for each zone of the trigger, colored by stiffness. They wobble when
		// the trigger shakes. The white line is how far you press.
		drawTrigger(x, effect, pressed, name) {
			const screen = this.p;
			const [tx, top] = this.at(x, -40);
			const w = 14 * this.scale;
			const step = 7.4 * this.scale;
			const shakes = effect && effect.hz;
			for (let i = 0; i < 10; i++) {
				const wobble = shakes && effect.zones[i] ? Math.round(Math.random() * 2 - 1) : 0;
				const color = STIFFNESS[effect ? effect.zones[i] : 0];
				screen.rect(tx - w / 2 + wobble, top + i * step, w, step - 1, color);
			}
			const y = top + pressed * step * 10;
			screen.rect(tx - w / 2 - 3, y - 1, w + 6, 2, COLOR.cream);
			screen.textC(tx, top - 8, name, COLOR.sand);
		}

		// What everything does, on both sides of the picture.
		drawLabels(controller, cfg, cx) {
			const screen = this.p;
			const names = controller.names;
			const clutch = controller.clutchOnTrigger;
			const manual = cfg && cfg.box === "manual";
			const left = [
				[names.leftTrigger, clutch ? "CLUTCH" : "BRAKE"],
				[names.leftBumper, "GEAR DOWN, REVERSE"],
				["LEFT STICK DOWN", clutch ? "BRAKE" : "CLUTCH"],
				["ARROWS < >", "CHANGE CAR"],
				["ARROW UP", "ZOOM"],
				["ARROW DOWN", "SLOW MOTION"],
			];
			const right = [
				[names.rightTrigger, "GAS"],
				[names.rightBumper, "GEAR UP"],
				[names.north, "START / STOP"],
				[names.east, "NEUTRAL"],
				[names.south, clutch ? "BRAKE" : "CLUTCH"],
				[names.west, "LISTEN ELSEWHERE"],
				["RIGHT STICK", manual ? "GEARS, LIKE THE H" : "PULL: UP  PUSH: DOWN"],
			];
			const gap = Math.min(13, (screen.H - 24) / 7);
			const edge = LABELS_START * this.scale;
			left.forEach(([button, what], i) => {
				const y = 14 + i * gap;
				screen.textR(cx - edge, y, what, COLOR.cream);
				screen.textR(cx - edge - what.length * 4 - 5, y, button, COLOR.amber);
			});
			right.forEach(([button, what], i) => {
				const y = 14 + i * gap;
				const end = screen.text(cx + edge, y, button, COLOR.amber);
				screen.text(end + 4, y, what, COLOR.cream);
			});
		}
	}

	window.ControllerView = ControllerView;
})();
