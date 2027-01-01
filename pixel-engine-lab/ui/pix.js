// pix.js: a tiny software screen with 32 colors.
//
// Every window in the lab is drawn with this. Instead of using the canvas
// drawing functions, which blur edges, we keep our own grid with one color
// number (0-31) per pixel, draw into that, and copy the finished grid to a small
// canvas. The browser then blows the canvas up with hard edges, and that is the
// whole retro look.
//
// There are no in-between colors. Shading is done the old way, by "dithering":
// mixing pixels of two colors in a checkered pattern so they blend by eye.
(function () {
	"use strict";

	// The palette. The order matters: a color's place in this list is its number.
	const PALETTE = [
		["ink", "#14121f"],
		["night", "#241f3a"],
		["plum", "#3b2f55"],
		["slate", "#4a4f6b"],
		["steel", "#6f7896"],
		["silver", "#a3abc2"],
		["pale", "#d6dbe6"],
		["cream", "#fdf6e3"],
		["sand", "#d9cdb0"],
		["taupe", "#a8997c"],
		["mud", "#6e624f"],
		["deepTeal", "#1d4a52"],
		["teal", "#2f7f7f"],
		["mint", "#63b8a4"],
		["paleMint", "#b4e3c2"],
		["navy", "#253b7a"],
		["blue", "#3d6bd6"],
		["sky", "#78b6f2"],
		["purple", "#7a48b5"],
		["magenta", "#c24aa0"],
		["pink", "#f08fb0"],
		["maroon", "#7a1f33"],
		["red", "#cf3242"],
		["orange", "#f0782c"],
		["amber", "#f7b23b"],
		["yellow", "#fbe870"],
		["forest", "#2c5e3a"],
		["green", "#59a845"],
		["lime", "#a8d94f"],
		["brown", "#5b3a2e"],
		["clay", "#94604a"],
		["peach", "#e5b48a"],
	];

	// COLOR.red gives the number of red, so drawing code can use names.
	const COLOR = {};
	// The same colors packed the way the canvas stores them: alpha, blue, green, red.
	const PACKED = new Uint32Array(256);
	PALETTE.forEach(([name, hex], i) => {
		COLOR[name] = i;
		const rgb = parseInt(hex.slice(1), 16);
		const red = (rgb >> 16) & 255;
		const green = (rgb >> 8) & 255;
		const blue = rgb & 255;
		PACKED[i] = 0xff000000 | (blue << 16) | (green << 8) | red;
	});

	// The dither pattern (a "Bayer matrix"): a 4x4 tile of thresholds from 0 to 1,
	// arranged so that any cut-off lights up evenly spread pixels.
	const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16);

	// Threshold for one pixel. To mix 30% of color B into color A:
	// dither(x, y) < 0.3 ? B : A
	const dither = (x, y) => BAYER[((y & 3) << 2) | (x & 3)];

	// Small letters, 3 pixels wide and 5 tall. Each digit is one row, read as three
	// on/off pixels in binary: 7 is ###, 5 is #.#, 2 is .#.
	const SMALL_FONT = {
		A: "75755",
		B: "65656",
		C: "34443",
		D: "65556",
		E: "74647",
		F: "74644",
		G: "34553",
		H: "55755",
		I: "72227",
		J: "11152",
		K: "55655",
		L: "44447",
		M: "57755",
		N: "65555",
		O: "25552",
		P: "65644",
		Q: "25563",
		R: "65655",
		S: "34216",
		T: "72222",
		U: "55557",
		V: "55552",
		W: "55775",
		X: "55255",
		Y: "55222",
		Z: "71247",
		0: "75557",
		1: "26227",
		2: "71747",
		3: "71317",
		4: "55711",
		5: "74717",
		6: "74757",
		7: "71122",
		8: "75757",
		9: "75717",
		".": "00002",
		",": "00024",
		":": "02020",
		"-": "00700",
		"+": "02720",
		"/": "11244",
		"%": "51245",
		"(": "24442",
		")": "21112",
		"=": "07070",
		">": "42124",
		"<": "12421",
		"!": "22202",
		"?": "71302",
		"'": "22000",
		"°": "25200",
		"×": "05250",
		"·": "00200",
		"#": "57575",
		_: "00007",
		"*": "52725",
		λ: "42355",
		"²": "61600",
		"½": "41235",
		"&": "25253",
		"↑": "27222",
		"↓": "22272",
		"→": "02720",
	};

	// Big numerals for the dials, 5 wide and 7 tall, one string per row.
	const BIG_FONT = {
		0: "01110 10001 10011 10101 11001 10001 01110",
		1: "00100 01100 00100 00100 00100 00100 01110",
		2: "01110 10001 00001 00110 01000 10000 11111",
		3: "01110 10001 00001 00110 00001 10001 01110",
		4: "00010 00110 01010 10010 11111 00010 00010",
		5: "11111 10000 11110 00001 00001 10001 01110",
		6: "00110 01000 10000 11110 10001 10001 01110",
		7: "11111 00001 00010 00100 01000 01000 01000",
		8: "01110 10001 10001 01110 10001 10001 01110",
		9: "01110 10001 10001 01111 00001 00010 01100",
		N: "10001 11001 10101 10011 10001 10001 10001",
		R: "11110 10001 10001 11110 10100 10010 10001",
		P: "11110 10001 10001 11110 10000 10000 10000",
		D: "11100 10010 10001 10001 10001 10010 11100",
		"-": "00000 00000 00000 11111 00000 00000 00000",
		".": "00000 00000 00000 00000 00000 01100 01100",
		" ": "00000 00000 00000 00000 00000 00000 00000",
		A: "01110 10001 10001 11111 10001 10001 10001",
		M: "10001 11011 10101 10001 10001 10001 10001",
	};

	class Pix {
		// scale: how many CSS pixels wide one of our pixels is
		constructor(canvas, scale) {
			this.c = canvas;
			this.s = scale || 2;
			this.context = canvas.getContext("2d", { alpha: false });
			this.W = 0;
			this.H = 0;
			this.fit(true);
		}

		// Match the grid to the canvas's size on the page. Returns true if it changed.
		fit(force) {
			const box = this.c.getBoundingClientRect();
			const w = Math.max(16, Math.floor(box.width / this.s));
			const h = Math.max(16, Math.floor(box.height / this.s));
			if (!force && w === this.W && h === this.H) {
				return false;
			}
			this.W = w;
			this.H = h;
			this.c.width = w;
			this.c.height = h;
			this.image = this.context.createImageData(w, h);
			this.imagePixels = new Uint32Array(this.image.data.buffer);
			this.b = new Uint8Array(w * h); // the grid: one color number per pixel
			return true;
		}

		clear(color) {
			this.b.fill(color);
		}

		// Turn color numbers into real colors and put them on the page.
		show() {
			const grid = this.b;
			const out = this.imagePixels;
			for (let i = 0; i < grid.length; i++) {
				out[i] = PACKED[grid[i]];
			}
			this.context.putImageData(this.image, 0, 0);
		}

		// "x |= 0" below is a quick way to drop the decimals of a number.

		// One pixel.
		px(x, y, color) {
			x |= 0;
			y |= 0;
			if (x >= 0 && y >= 0 && x < this.W && y < this.H) {
				this.b[y * this.W + x] = color;
			}
		}

		// Horizontal line.
		h(x, y, w, color) {
			x |= 0;
			y |= 0;
			w |= 0;
			if (y < 0 || y >= this.H) {
				return;
			}
			// Cut off whatever sticks out of the screen on the left and right.
			if (x < 0) {
				w += x;
				x = 0;
			}
			if (x + w > this.W) {
				w = this.W - x;
			}
			if (w > 0) {
				this.b.fill(color, y * this.W + x, y * this.W + x + w);
			}
		}

		// Vertical line.
		v(x, y, h, color) {
			for (let i = 0; i < h; i++) {
				this.px(x, y + i, color);
			}
		}

		// Filled rectangle.
		rect(x, y, w, h, color) {
			x |= 0;
			y |= 0;
			w |= 0;
			h |= 0;
			for (let j = 0; j < h; j++) {
				this.h(x, y + j, w, color);
			}
		}

		// Outline of a rectangle.
		box(x, y, w, h, color) {
			this.h(x, y, w, color);
			this.h(x, y + h - 1, w, color);
			this.v(x, y, h, color);
			this.v(x + w - 1, y, h, color);
		}

		// Rectangle that mixes two colors: amount 0 is all a, 1 is all b.
		dith(x, y, w, h, a, b, amount) {
			x |= 0;
			y |= 0;
			w |= 0;
			h |= 0;
			for (let j = 0; j < h; j++) {
				for (let i = 0; i < w; i++) {
					this.px(x + i, y + j, dither(x + i, y + j) < amount ? b : a);
				}
			}
		}

		// Straight line (Bresenham's algorithm): walk pixel by pixel, and keep track
		// of how far we have drifted from the true line to know when to step sideways.
		line(x0, y0, x1, y1, color) {
			x0 |= 0;
			y0 |= 0;
			x1 |= 0;
			y1 |= 0;
			const dx = Math.abs(x1 - x0);
			const dy = -Math.abs(y1 - y0);
			const stepX = x0 < x1 ? 1 : -1;
			const stepY = y0 < y1 ? 1 : -1;
			let drift = dx + dy;
			let steps = 0;
			for (;;) {
				this.px(x0, y0, color);
				// The step limit is a safety net against absurdly long lines.
				if ((x0 === x1 && y0 === y1) || steps++ > 4000) {
					break;
				}
				const twice = 2 * drift;
				if (twice >= dy) {
					drift += dy;
					x0 += stepX;
				}
				if (twice <= dx) {
					drift += dx;
					y0 += stepY;
				}
			}
		}

		// Filled shape. points is a flat list: [x, y, x, y, ...].
		// style is a color, or a function (x, y) that returns one (-1 = leave the pixel alone).
		poly(points, style) {
			const count = points.length / 2;
			let top = 1e9;
			let bottom = -1e9;
			for (let i = 0; i < count; i++) {
				const y = points[2 * i + 1];
				if (y < top) {
					top = y;
				}
				if (y > bottom) {
					bottom = y;
				}
			}
			top = Math.max(0, Math.ceil(top - 0.5));
			bottom = Math.min(this.H - 1, Math.floor(bottom - 0.5 + 0.999));

			const crossings = this.crossings || (this.crossings = []);
			const isFunction = typeof style === "function";
			for (let y = top; y <= bottom; y++) {
				// Find where the edges of the shape cross this row...
				const middle = y + 0.5;
				let found = 0;
				for (let i = 0, j = count - 1; i < count; j = i++) {
					const y0 = points[2 * i + 1];
					const y1 = points[2 * j + 1];
					if (y0 <= middle !== y1 <= middle) {
						crossings[found++] =
							points[2 * i] + ((middle - y0) * (points[2 * j] - points[2 * i])) / (y1 - y0);
					}
				}
				// ...sort them left to right...
				for (let i = 1; i < found; i++) {
					const x = crossings[i];
					let j = i - 1;
					while (j >= 0 && crossings[j] > x) {
						crossings[j + 1] = crossings[j];
						j--;
					}
					crossings[j + 1] = x;
				}
				// ...and fill between each pair. In at the first, out at the second.
				for (let i = 0; i + 1 < found; i += 2) {
					const start = Math.max(0, Math.round(crossings[i]));
					const end = Math.min(this.W, Math.round(crossings[i + 1]));
					this.fillRow(y, start, end, style, isFunction);
				}
			}
		}

		// Color one row from start up to (not including) end.
		fillRow(y, start, end, style, isFunction) {
			const row = y * this.W;
			if (isFunction) {
				for (let x = start; x < end; x++) {
					const color = style(x, y);
					if (color >= 0) {
						this.b[row + x] = color;
					}
				}
			} else if (end > start) {
				this.b.fill(style, row + start, row + end);
			}
		}

		// Just the edges of a shape.
		outline(points, color) {
			const n = points.length;
			for (let i = 0; i < n; i += 2) {
				this.line(points[i], points[i + 1], points[(i + 2) % n], points[(i + 3) % n], color);
			}
		}

		// Filled circle. style works like it does in poly().
		disc(x, y, r, style) {
			const isFunction = typeof style === "function";
			for (let j = Math.max(0, Math.ceil(y - r)); j <= Math.min(this.H - 1, y + r); j++) {
				const half = Math.sqrt(r * r - (j - y) * (j - y)); // half the circle's width on this row
				const start = Math.max(0, Math.round(x - half));
				const end = Math.min(this.W, Math.round(x + half) + 1);
				this.fillRow(j, start, end, style, isFunction);
			}
		}

		// Outline of a circle.
		ring(x, y, r, color) {
			const n = Math.max(8, Math.ceil(r * 7));
			for (let i = 0; i < n; i++) {
				const a = (i / n) * 6.2832;
				this.px(Math.round(x + r * Math.cos(a)), Math.round(y + r * Math.sin(a)), color);
			}
		}

		// Thick line with square ends, going from w0 wide to w1 wide.
		bar(x0, y0, x1, y1, w0, w1, style) {
			const length = Math.hypot(x1 - x0, y1 - y0) || 1;
			// Half a pixel sideways, at a right angle to the line.
			const nx = -(y1 - y0) / length / 2;
			const ny = (x1 - x0) / length / 2;
			this.poly(
				[
					x0 + nx * w0,
					y0 + ny * w0,
					x1 + nx * w1,
					y1 + ny * w1,
					x1 - nx * w1,
					y1 - ny * w1,
					x0 - nx * w0,
					y0 - ny * w0,
				],
				style,
			);
		}

		// Small text, starting at x. background is optional.
		text(x, y, string, color, background) {
			string = String(string).toUpperCase();
			x |= 0;
			y |= 0;
			if (background != null) {
				this.rect(x - 1, y - 1, string.length * 4 + 1, 7, background);
			}
			for (const letter of string) {
				const rows = SMALL_FONT[letter];
				if (rows) {
					for (let j = 0; j < 5; j++) {
						for (let i = 0; i < 3; i++) {
							if ((rows[j] >> (2 - i)) & 1) {
								this.px(x + i, y + j, color);
							}
						}
					}
				}
				x += 4;
			}
			return x;
		}

		// Small text, centered on x.
		textC(x, y, string, color, background) {
			string = String(string);
			return this.text(Math.round(x - string.length * 2), y, string, color, background);
		}

		// Small text, ending at x.
		textR(x, y, string, color, background) {
			string = String(string);
			return this.text(Math.round(x - string.length * 4 + 1), y, string, color, background);
		}

		// Big numerals, k times their normal size.
		big(x, y, string, color, k) {
			k = k || 1;
			for (const letter of String(string).toUpperCase()) {
				const rows = BIG_FONT[letter];
				if (rows) {
					for (let j = 0; j < 7; j++) {
						for (let i = 0; i < 5; i++) {
							// 6 characters per row: 5 pixels and a space
							if (rows[j * 6 + i] === "1") {
								this.rect(x + i * k, y + j * k, k, k, color);
							}
						}
					}
				}
				x += (letter === "." ? 4 : 6) * k;
			}
			return x;
		}
	}

	// Gas temperature (in kelvin) to color: blue is cool air, then purple, red,
	// orange, yellow, and white for burning. Between two steps the colors are dithered.
	const HEAT_STEPS = [
		[280, COLOR.sky],
		[420, COLOR.blue],
		[620, COLOR.purple],
		[850, COLOR.magenta],
		[1150, COLOR.red],
		[1500, COLOR.orange],
		[1950, COLOR.amber],
		[2400, COLOR.yellow],
		[2800, COLOR.cream],
	];
	function heatColor(temp, x, y) {
		if (temp <= 280) {
			return COLOR.sky;
		}
		for (let i = 1; i < HEAT_STEPS.length; i++) {
			const [temp1, color1] = HEAT_STEPS[i];
			if (temp < temp1) {
				const [temp0, color0] = HEAT_STEPS[i - 1];
				const amount = (temp - temp0) / (temp1 - temp0);
				return dither(x, y) < amount ? color1 : color0;
			}
		}
		return COLOR.cream;
	}

	// Pressure wave (-1 to 1) to color: blue is suction, dark is still air,
	// and red to yellow is squeezed air.
	const SQUEEZE = [
		COLOR.plum,
		COLOR.maroon,
		COLOR.red,
		COLOR.orange,
		COLOR.amber,
		COLOR.yellow,
		COLOR.cream,
	];
	const SUCTION = [COLOR.plum, COLOR.navy, COLOR.blue, COLOR.sky, COLOR.pale];
	function waveColor(pressure, x, y) {
		const ramp = pressure >= 0 ? SQUEEZE : SUCTION;
		const place = Math.min(0.999, Math.abs(pressure)) * (ramp.length - 1);
		const i = place | 0;
		return dither(x, y) < place - i ? ramp[i + 1] : ramp[i];
	}

	window.Pix = Pix;
	window.PX = { COLOR, dither, heatColor, waveColor };
})();
