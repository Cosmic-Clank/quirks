// cars.js: what each car looks like from the side.
//
// Every drawing is a list of points, [x, height], in centimetres. x = 0 is halfway
// between the wheels and the car faces right, so the nose has a positive x. Height 0 is
// the road. The points roughly follow the real car's length, height and wheelbase, which
// is why a Challenger looks huge next to an old 911.
//
// What a car can have:
//   paint, dark   its color, and the same color in the shade
//   body          the outline
//   glass         windows
//   behind, front extra pieces drawn before and after the body (see piece() below)
//   head, tail    where the lights are. Tail lights glow when you brake
//   rim, spokes   color of the wheels, and how many spokes they have
//   exhaust       where the flames come out
(function () {
	"use strict";
	const { COLOR } = window.PX;

	// The color each paint turns where the sun catches it.
	const SHINE = {
		[COLOR.mint]: COLOR.paleMint,
		[COLOR.teal]: COLOR.mint,
		[COLOR.cream]: COLOR.cream,
		[COLOR.green]: COLOR.lime,
		[COLOR.silver]: COLOR.cream,
		[COLOR.yellow]: COLOR.cream,
		[COLOR.navy]: COLOR.blue,
		[COLOR.purple]: COLOR.pink,
		[COLOR.steel]: COLOR.pale,
		[COLOR.sky]: COLOR.cream,
		[COLOR.red]: COLOR.pink,
		[COLOR.lime]: COLOR.yellow,
		[COLOR.pale]: COLOR.cream,
		[COLOR.orange]: COLOR.yellow,
		[COLOR.blue]: COLOR.sky,
		[COLOR.maroon]: COLOR.red,
		[COLOR.forest]: COLOR.green,
		[COLOR.clay]: COLOR.peach,
		[COLOR.magenta]: COLOR.pink,
	};

	// Three kinds of extra piece:
	const fill = (color, ...points) => ({ color, points }); // a filled shape
	const line = (color, width, ...points) => ({ color, width, points }); // a line, width in cm
	const dot = (color, x, height, radius) => ({ color, radius, points: [[x, height]] });

	// Someone at the wheel, for cars without a roof.
	const driver = (x, height, helmet) => [
		fill(COLOR.plum, [x - 16, height - 34], [x - 10, height - 8], [x + 8, height - 8], [x + 14, height - 34]),
		dot(helmet, x, height, 11),
		line(COLOR.navy, 7, [x + 2, height + 1], [x + 11, height + 1]),
	];

	// A big wing on two posts.
	const wing = (color, x, deck, top, length) => [
		line(COLOR.ink, 5, [x - 4, deck], [x - 8, top]),
		line(color, 7, [x - length / 2 - 6, top + 2], [x + length / 2 - 6, top]),
		line(color, 5, [x - length / 2 - 8, top - 5], [x - length / 2 - 8, top + 6]),
	];

	// prettier-ignore
	const CARS = {
		// --- Porsche ---
		boxer6: { // 911 GT3
			paint: COLOR.mint, dark: COLOR.teal, rim: COLOR.steel, spokes: 10, exhaust: [-230, 30],
			body: [[-226, 20], [-233, 42], [-231, 62], [-222, 80], [-190, 92], [-150, 106], [-105, 120], [-60, 128], [-25, 129], [8, 126], [40, 113], [72, 94], [98, 90], [125, 86], [155, 77], [188, 64], [208, 50], [217, 34], [214, 14]],
			glass: [[[-112, 99], [-92, 111], [-58, 120], [-24, 122], [6, 118], [34, 106], [58, 93], [0, 91], [-90, 92]]],
			behind: wing(COLOR.night, -182, 90, 126, 52),
			front: [line(COLOR.mint, 5, [-30, 92], [-36, 122]), line(COLOR.teal, 4, [-34, 88], [-32, 30]), line(COLOR.ink, 6, [-85, 18], [85, 18]), fill(COLOR.ink, [180, 30], [212, 34], [210, 20], [184, 18]), line(COLOR.ink, 4, [-24, 82], [-10, 82])],
			head: [178, 64], tail: [-226, 72],
		},
		carrera27: { // 911 Carrera RS 2.7, with the ducktail
			paint: COLOR.cream, dark: COLOR.sand, rim: COLOR.red, spokes: 5, exhaust: [-196, 24],
			body: [[-194, 24], [-202, 42], [-200, 62], [-190, 76], [-160, 92], [-125, 108], [-85, 122], [-45, 131], [-15, 131], [8, 127], [36, 101], [46, 92], [75, 86], [110, 85], [142, 78], [165, 66], [178, 50], [185, 38], [182, 22]],
			glass: [[[-100, 103], [-80, 116], [-44, 124], [-14, 124], [4, 120], [28, 96], [-88, 94]]],
			behind: [fill(COLOR.cream, [-186, 72], [-214, 92], [-206, 94], [-160, 92])],
			front: [line(COLOR.cream, 5, [-34, 94], [-36, 126]), line(COLOR.sand, 4, [-34, 90], [-32, 34]), line(COLOR.red, 8, [-78, 38], [78, 38]), line(COLOR.red, 3, [-206, 88], [-176, 84]), line(COLOR.silver, 4, [150, 42], [184, 42]), line(COLOR.ink, 3, [-24, 82], [-12, 82])],
			head: [160, 66], tail: [-198, 58],
		},
		turbos: { // 911 Turbo S
			paint: COLOR.green, dark: COLOR.forest, rim: COLOR.silver, spokes: 10, exhaust: [-232, 30],
			body: [[-228, 20], [-235, 42], [-233, 64], [-222, 82], [-190, 93], [-150, 107], [-105, 121], [-60, 129], [-25, 130], [8, 127], [40, 114], [72, 95], [98, 91], [125, 87], [155, 78], [188, 65], [208, 51], [218, 34], [215, 14]],
			glass: [[[-112, 100], [-92, 112], [-58, 121], [-24, 123], [6, 119], [34, 107], [58, 94], [0, 92], [-90, 93]]],
			behind: [line(COLOR.ink, 5, [-198, 88], [-204, 100]), line(COLOR.green, 7, [-228, 101], [-178, 104])],
			front: [line(COLOR.green, 5, [-30, 93], [-36, 123]), line(COLOR.forest, 4, [-34, 89], [-32, 30]), fill(COLOR.ink, [-98, 78], [-72, 82], [-78, 56], [-92, 54]), line(COLOR.ink, 6, [-85, 18], [85, 18]), fill(COLOR.ink, [176, 34], [214, 36], [212, 20], [180, 20]), line(COLOR.ink, 4, [-24, 83], [-10, 83])],
			head: [178, 65], tail: [-226, 74],
		},
		carreragt: {
			paint: COLOR.silver, dark: COLOR.steel, rim: COLOR.pale, spokes: 5, exhaust: [-232, 42],
			body: [[-224, 18], [-231, 45], [-229, 78], [-205, 88], [-160, 94], [-110, 100], [-78, 110], [-45, 116], [0, 115], [34, 103], [82, 80], [132, 80], [170, 67], [202, 50], [220, 32], [217, 12]],
			glass: [[[-48, 84], [-44, 107], [-2, 107], [30, 96], [60, 81]]],
			behind: wing(COLOR.silver, -188, 88, 112, 50),
			front: [fill(COLOR.ink, [-92, 74], [-46, 78], [-60, 38], [-96, 42]), line(COLOR.steel, 4, [-130, 98], [-90, 104]), line(COLOR.steel, 4, [-44, 76], [-40, 26]), line(COLOR.ink, 5, [-90, 15], [90, 15]), fill(COLOR.ink, [184, 32], [216, 30], [214, 16], [188, 16]), line(COLOR.night, 4, [-30, 72], [-16, 72])],
			head: [176, 62], tail: [-226, 70],
		},

		turbo930: { // the wide 1980s Turbo with its tea-tray wing
			paint: COLOR.red, dark: COLOR.maroon, rim: COLOR.silver, spokes: 5, exhaust: [-200, 24],
			body: [[-198, 24], [-208, 44], [-206, 64], [-194, 78], [-160, 93], [-125, 108], [-85, 122], [-45, 131], [-15, 131], [8, 127], [36, 101], [46, 92], [75, 87], [110, 86], [142, 79], [165, 67], [180, 52], [194, 46], [198, 32], [192, 20]],
			glass: [[[-100, 103], [-80, 116], [-44, 124], [-14, 124], [4, 120], [28, 96], [-88, 94]]],
			behind: [fill(COLOR.ink, [-178, 82], [-226, 98], [-228, 104], [-218, 104], [-150, 96])],
			front: [line(COLOR.red, 5, [-34, 94], [-36, 126]), line(COLOR.maroon, 4, [-34, 90], [-32, 34]), fill(COLOR.ink, [-86, 46], [-74, 46], [-74, 28], [-86, 28]), line(COLOR.ink, 6, [-76, 24], [76, 24]), line(COLOR.ink, 5, [172, 46], [196, 42]), line(COLOR.ink, 5, [-206, 50], [-186, 50]), line(COLOR.ink, 3, [-24, 82], [-12, 82])],
			head: [162, 67], tail: [-203, 62],
		},
		p959: {
			paint: COLOR.pale, dark: COLOR.silver, rim: COLOR.steel, spokes: 5, exhaust: [-212, 26],
			body: [[-204, 20], [-216, 44], [-216, 70], [-204, 88], [-170, 97], [-128, 109], [-88, 121], [-45, 128], [-15, 128], [8, 124], [38, 102], [50, 92], [80, 89], [115, 86], [150, 76], [180, 60], [204, 40], [206, 26], [200, 16]],
			glass: [[[-102, 102], [-82, 114], [-44, 121], [-14, 121], [4, 117], [30, 96], [-90, 93]]],
			behind: [line(COLOR.pale, 9, [-226, 96], [-214, 102], [-176, 100]), line(COLOR.silver, 7, [-210, 80], [-216, 98])],
			front: [line(COLOR.pale, 5, [-34, 93], [-36, 123]), line(COLOR.silver, 4, [-34, 88], [-32, 28]), fill(COLOR.ink, [-92, 76], [-74, 78], [-76, 58], [-90, 58]), line(COLOR.silver, 4, [-196, 62], [180, 54]), line(COLOR.ink, 5, [-80, 18], [80, 18]), fill(COLOR.ink, [178, 32], [205, 32], [202, 20], [180, 20]), line(COLOR.ink, 3, [-24, 80], [-12, 80])],
			head: [168, 64], tail: [-211, 72],
		},

		// --- America ---
		muscle: { // Corvette C6
			paint: COLOR.yellow, dark: COLOR.amber, rim: COLOR.pale, spokes: 5, exhaust: [-208, 30],
			body: [[-196, 24], [-208, 45], [-210, 75], [-206, 94], [-170, 101], [-125, 113], [-80, 122], [-45, 125], [-12, 122], [20, 110], [58, 92], [78, 87], [130, 86], [180, 74], [215, 56], [232, 38], [226, 16]],
			glass: [[[-112, 100], [-74, 114], [-42, 118], [-14, 115], [12, 105], [42, 91], [-50, 90]]],
			front: [line(COLOR.ink, 6, [-42, 91], [-50, 120]), fill(COLOR.ink, [56, 66], [88, 70], [74, 40], [60, 40]), line(COLOR.amber, 4, [-46, 86], [-42, 28]), line(COLOR.ink, 5, [-88, 18], [88, 18]), line(COLOR.amber, 4, [90, 72], [190, 62])],
			head: [188, 64], tail: [-207, 80],
		},
		gt350: {
			paint: COLOR.navy, dark: COLOR.night, rim: COLOR.silver, spokes: 10, exhaust: [-232, 32],
			body: [[-222, 24], [-233, 50], [-235, 85], [-231, 104], [-205, 109], [-150, 117], [-105, 130], [-65, 137], [-30, 138], [0, 133], [45, 108], [62, 103], [120, 100], [180, 92], [215, 80], [229, 66], [233, 42], [228, 16]],
			glass: [[[-78, 110], [-62, 128], [-34, 131], [-4, 127], [36, 105]], [[-112, 113], [-92, 124], [-74, 128], [-88, 111]]],
			front: [line(COLOR.cream, 6, [-85, 30], [85, 30]), line(COLOR.cream, 4, [66, 102], [120, 99], [180, 91], [212, 80]), line(COLOR.cream, 4, [-100, 132], [-65, 138], [-30, 139], [0, 134]), line(COLOR.cream, 4, [-230, 105], [-200, 110]), line(COLOR.ink, 4, [-62, 100], [-56, 34]), fill(COLOR.ink, [214, 66], [231, 58], [231, 28], [212, 30]), line(COLOR.silver, 3, [-46, 94], [-32, 94])],
			head: [206, 78], tail: [-232, 92],
		},
		hellcat: {
			paint: COLOR.purple, dark: COLOR.plum, rim: COLOR.steel, spokes: 5, exhaust: [-246, 32],
			body: [[-232, 26], [-246, 50], [-249, 85], [-247, 106], [-200, 111], [-165, 113], [-122, 128], [-85, 142], [-40, 145], [-5, 142], [42, 113], [62, 107], [130, 105], [200, 101], [237, 96], [245, 80], [245, 52], [236, 18]],
			glass: [[[-84, 112], [-76, 134], [-42, 138], [-10, 135], [32, 111]], [[-122, 113], [-106, 124], [-90, 131], [-98, 112]]],
			behind: [line(COLOR.night, 6, [-250, 114], [-214, 115])],
			front: [fill(COLOR.ink, [96, 104], [108, 112], [150, 110], [162, 102]), line(COLOR.magenta, 4, [-240, 92], [-130, 96], [150, 92], [236, 84]), line(COLOR.plum, 4, [-72, 104], [-66, 34]), fill(COLOR.ink, [234, 88], [246, 82], [246, 62], [234, 62]), fill(COLOR.ink, [226, 42], [246, 46], [242, 24], [226, 24]), line(COLOR.ink, 6, [-92, 22], [92, 22]), line(COLOR.ink, 3, [-56, 98], [-42, 98])],
			head: [238, 78], tail: [-246, 90],
		},

		// --- Italy, Germany and Britain: the icons ---
		f40: {
			paint: COLOR.red, dark: COLOR.maroon, rim: COLOR.silver, spokes: 5, exhaust: [-214, 34],
			body: [[-206, 18], [-215, 40], [-215, 74], [-206, 88], [-150, 92], [-104, 103], [-60, 112], [-20, 112], [12, 103], [66, 77], [110, 72], [160, 62], [200, 44], [222, 30], [224, 20], [214, 10]],
			glass: [[[-58, 82], [-52, 105], [-22, 106], [8, 97], [44, 79]], [[-98, 92], [-84, 101], [-62, 106], [-66, 88]]],
			behind: [fill(COLOR.red, [-214, 76], [-222, 118], [-208, 118], [-178, 84]), line(COLOR.red, 8, [-228, 120], [-172, 116])],
			front: [line(COLOR.ink, 5, [-212, 52], [216, 40]), fill(COLOR.ink, [-96, 74], [-78, 76], [-82, 62], [-98, 62]), fill(COLOR.ink, [66, 62], [82, 62], [78, 50], [66, 50]), line(COLOR.maroon, 3, [-196, 94], [-120, 100]), line(COLOR.maroon, 4, [-58, 80], [-52, 20]), line(COLOR.maroon, 4, [48, 76], [44, 20]), fill(COLOR.ink, [196, 28], [222, 26], [216, 14], [198, 14])],
			head: [176, 56], tail: [-212, 64],
		},
		countach: {
			paint: COLOR.cream, dark: COLOR.sand, rim: COLOR.amber, spokes: 5, exhaust: [-206, 30],
			body: [[-196, 20], [-208, 38], [-206, 74], [-190, 86], [-130, 92], [-80, 100], [-44, 106], [-18, 106], [10, 98], [78, 72], [130, 62], [180, 48], [210, 32], [212, 20], [204, 10]],
			glass: [[[-52, 78], [-44, 100], [-20, 101], [8, 93], [56, 74]]],
			behind: [fill(COLOR.cream, [-196, 80], [-214, 116], [-204, 116], [-166, 86]), line(COLOR.cream, 9, [-222, 120], [-160, 114])],
			front: [fill(COLOR.ink, [-104, 88], [-62, 94], [-58, 76], [-98, 76]), fill(COLOR.ink, [-78, 62], [-34, 66], [-44, 48], [-78, 44]), line(COLOR.sand, 4, [-50, 74], [-20, 24]), line(COLOR.sand, 4, [52, 70], [38, 24]), line(COLOR.ink, 6, [-196, 26], [-160, 26]), line(COLOR.ink, 5, [-82, 14], [82, 14]), fill(COLOR.cream, [86, 56], [170, 56], [166, 46], [90, 46]), line(COLOR.sand, 3, [88, 56], [168, 54]), line(COLOR.ink, 4, [180, 26], [208, 24])],
			head: [176, 42], tail: [-204, 64],
		},
		m5: {
			paint: COLOR.navy, dark: COLOR.night, rim: COLOR.silver, spokes: 10, exhaust: [-240, 32],
			body: [[-230, 22], [-243, 48], [-244, 82], [-236, 104], [-200, 110], [-172, 112], [-130, 132], [-92, 143], [-40, 147], [2, 145], [38, 134], [80, 110], [98, 105], [150, 99], [204, 88], [228, 72], [240, 50], [238, 16]],
			glass: [[[-28, 111], [-28, 140], [0, 138], [32, 128], [64, 110]], [[-108, 112], [-92, 136], [-36, 140], [-36, 111]], [[-156, 113], [-130, 126], [-102, 134], [-116, 112]]],
			front: [line(COLOR.night, 4, [-32, 107], [-30, 32]), line(COLOR.blue, 3, [-232, 88], [-90, 94], [120, 90], [204, 80]), fill(COLOR.silver, [84, 76], [102, 78], [100, 66], [84, 66]), fill(COLOR.ink, [214, 50], [240, 48], [238, 22], [216, 22]), fill(COLOR.ink, [226, 74], [238, 66], [238, 56], [226, 56]), line(COLOR.ink, 5, [-94, 20], [94, 20]), line(COLOR.silver, 3, [-22, 98], [-8, 98]), line(COLOR.silver, 3, [-104, 98], [-90, 98])],
			head: [214, 78], tail: [-238, 92],
		},
		quattro: { // the short Sport Quattro, ready for a rally stage
			paint: COLOR.cream, dark: COLOR.sand, rim: COLOR.pale, spokes: 6, exhaust: [-200, 26],
			body: [[-192, 26], [-202, 46], [-203, 82], [-198, 98], [-162, 102], [-142, 104], [-112, 124], [-80, 134], [-30, 135], [-2, 133], [32, 108], [46, 102], [110, 98], [170, 92], [198, 86], [206, 70], [208, 46], [202, 22]],
			glass: [[[-58, 104], [-58, 127], [-28, 128], [-6, 126], [20, 106]], [[-126, 105], [-102, 121], [-78, 127], [-66, 127], [-66, 104]]],
			behind: [line(COLOR.ink, 7, [-206, 106], [-172, 104])],
			front: [line(COLOR.sand, 4, [-62, 100], [-56, 34]), fill(COLOR.red, [-190, 64], [-78, 64], [-112, 50], [-196, 50]), fill(COLOR.amber, [-192, 48], [-116, 48], [-128, 41], [-194, 41]), fill(COLOR.ink, [194, 80], [208, 78], [208, 62], [194, 62]), fill(COLOR.ink, [112, 101], [120, 105], [148, 101], [150, 96]), line(COLOR.ink, 5, [-76, 24], [76, 24]), line(COLOR.ink, 4, [180, 50], [208, 50]), line(COLOR.ink, 3, [-50, 92], [-36, 92])],
			head: [200, 76], tail: [-200, 86],
		},
		beetle: {
			paint: COLOR.sky, dark: COLOR.blue, rim: COLOR.cream, spokes: 8, exhaust: [-188, 28],
			body: [[-172, 30], [-186, 44], [-190, 62], [-186, 82], [-172, 102], [-150, 122], [-118, 138], [-80, 148], [-30, 150], [0, 146], [24, 112], [34, 103], [64, 101], [98, 94], [128, 80], [150, 62], [164, 44], [160, 30]],
			glass: [[[-52, 108], [-50, 139], [-20, 140], [-2, 137], [14, 108]], [[-110, 110], [-96, 130], [-60, 139], [-60, 109]]],
			behind: [line(COLOR.pale, 5, [-198, 46], [-178, 46]), line(COLOR.pale, 5, [156, 44], [184, 44])],
			front: [line(COLOR.blue, 4, [-56, 104], [-56, 38]), line(COLOR.blue, 4, [18, 104], [14, 38]), fill(COLOR.blue, [-176, 36], [-182, 58], [-162, 80], [-130, 86], [-96, 78], [-80, 48], [-80, 38]), fill(COLOR.blue, [78, 38], [84, 62], [104, 80], [132, 82], [156, 68], [168, 42]), fill(COLOR.ink, [-80, 36], [78, 36], [78, 28], [-80, 28]), line(COLOR.pale, 3, [-176, 92], [-60, 96], [64, 94]), line(COLOR.pale, 3, [-46, 98], [-34, 98]), dot(COLOR.pale, 150, 72, 9)],
			head: [152, 72], tail: [-180, 66],
		},
		mclarenf1: {
			paint: COLOR.orange, dark: COLOR.clay, rim: COLOR.silver, spokes: 5, exhaust: [-212, 40],
			body: [[-202, 18], [-212, 42], [-211, 72], [-196, 84], [-150, 90], [-104, 102], [-62, 113], [-24, 114], [12, 105], [72, 80], [118, 78], [158, 68], [194, 50], [216, 32], [217, 20], [208, 10]],
			glass: [[[-56, 84], [-48, 106], [-24, 108], [10, 99], [54, 81]], [[-98, 92], [-80, 103], [-58, 108], [-64, 86]]],
			front: [fill(COLOR.ink, [-84, 66], [-50, 70], [-60, 48], [-84, 46]), line(COLOR.clay, 4, [-58, 82], [-36, 22]), line(COLOR.clay, 4, [58, 78], [50, 22]), line(COLOR.ink, 4, [-30, 110], [-90, 100]), fill(COLOR.ink, [76, 60], [90, 60], [84, 40], [76, 40]), line(COLOR.ink, 5, [-90, 14], [90, 14]), fill(COLOR.ink, [190, 32], [215, 28], [210, 16], [192, 16]), line(COLOR.ink, 3, [-26, 66], [-14, 66])],
			head: [172, 62], tail: [-208, 68],
		},

		// --- Europe ---
		c63: {
			paint: COLOR.steel, dark: COLOR.slate, rim: COLOR.silver, spokes: 7, exhaust: [-230, 32],
			body: [[-220, 24], [-232, 48], [-233, 80], [-226, 101], [-195, 107], [-165, 109], [-125, 129], [-90, 140], [-40, 144], [0, 142], [34, 132], [74, 109], [92, 104], [140, 99], [190, 90], [212, 77], [223, 54], [222, 18]],
			glass: [[[-28, 108], [-28, 137], [-2, 135], [28, 126], [58, 108]], [[-104, 109], [-88, 133], [-36, 137], [-36, 108]], [[-150, 110], [-124, 123], [-98, 131], [-112, 109]]],
			behind: [line(COLOR.slate, 5, [-232, 104], [-212, 108])],
			front: [line(COLOR.slate, 4, [-32, 104], [-30, 32]), line(COLOR.silver, 3, [-210, 88], [-90, 92], [120, 88], [190, 80]), fill(COLOR.ink, [200, 52], [224, 52], [222, 24], [202, 24]), line(COLOR.ink, 5, [-88, 22], [88, 22]), line(COLOR.pale, 3, [-22, 97], [-8, 97]), line(COLOR.pale, 3, [-100, 97], [-86, 97])],
			head: [202, 78], tail: [-226, 90],
		},
		sixpack: { // BMW M3 E46
			paint: COLOR.sky, dark: COLOR.blue, rim: COLOR.silver, spokes: 10, exhaust: [-214, 30],
			body: [[-205, 24], [-214, 48], [-216, 84], [-210, 103], [-175, 108], [-145, 110], [-108, 128], [-72, 137], [-30, 137], [0, 134], [50, 107], [66, 102], [130, 98], [185, 90], [212, 78], [223, 54], [222, 16]],
			glass: [[[-58, 108], [-56, 130], [-28, 130], [-4, 127], [36, 106]], [[-122, 110], [-98, 124], [-72, 130], [-64, 130], [-66, 108]]],
			front: [line(COLOR.blue, 4, [-62, 104], [-56, 32]), line(COLOR.ink, 4, [72, 76], [92, 78]), line(COLOR.blue, 4, [-200, 86], [190, 80]), fill(COLOR.ink, [202, 50], [224, 48], [222, 24], [204, 24]), line(COLOR.ink, 3, [-50, 96], [-36, 96])],
			head: [204, 78], tail: [-212, 90],
		},
		exotic: { // Ferrari 458 Italia
			paint: COLOR.red, dark: COLOR.maroon, rim: COLOR.pale, spokes: 5, exhaust: [-214, 46],
			body: [[-206, 18], [-215, 46], [-213, 78], [-196, 91], [-150, 97], [-100, 109], [-55, 120], [-20, 121], [15, 112], [78, 85], [112, 84], [142, 81], [180, 64], [212, 44], [225, 28], [218, 10]],
			glass: [[[-62, 88], [-50, 112], [-20, 114], [12, 105], [56, 85]]],
			front: [line(COLOR.maroon, 4, [-120, 98], [-62, 112]), line(COLOR.maroon, 4, [-62, 82], [-50, 24]), line(COLOR.maroon, 4, [-60, 50], [70, 38]), fill(COLOR.ink, [-98, 42], [-78, 44], [-86, 24], [-100, 24]), fill(COLOR.ink, [186, 30], [220, 28], [216, 14], [188, 14]), line(COLOR.ink, 3, [-50, 72], [-38, 72])],
			head: [172, 66], tail: [-211, 82],
		},
		aventador: {
			paint: COLOR.lime, dark: COLOR.green, rim: COLOR.steel, spokes: 5, exhaust: [-224, 42],
			body: [[-216, 20], [-227, 44], [-224, 78], [-202, 90], [-150, 98], [-95, 107], [-50, 113], [-15, 113], [25, 102], [88, 77], [132, 74], [180, 56], [222, 36], [233, 24], [226, 9]],
			glass: [[[-34, 80], [-30, 105], [-10, 107], [22, 97], [62, 78]]],
			behind: [line(COLOR.ink, 6, [-232, 96], [-196, 94])],
			front: [fill(COLOR.ink, [-100, 92], [-46, 98], [-60, 74], [-98, 66]), fill(COLOR.ink, [-94, 54], [-44, 60], [-70, 24], [-98, 24]), line(COLOR.green, 4, [-190, 92], [-110, 104]), line(COLOR.green, 4, [-40, 76], [70, 72]), line(COLOR.green, 4, [-36, 74], [-20, 26]), line(COLOR.ink, 6, [-90, 13], [90, 13]), fill(COLOR.ink, [188, 30], [230, 22], [222, 12], [190, 12])],
			head: [178, 54], tail: [-222, 70],
		},
		diesel: { // VW Golf
			paint: COLOR.teal, dark: COLOR.deepTeal, rim: COLOR.silver, spokes: 5, exhaust: [-200, 24],
			body: [[-194, 26], [-206, 50], [-207, 88], [-197, 112], [-178, 134], [-150, 144], [-90, 147], [-35, 146], [5, 137], [54, 107], [70, 101], [120, 97], [165, 88], [196, 75], [207, 52], [206, 18]],
			glass: [[[-34, 106], [-36, 138], [-2, 131], [38, 106]], [[-108, 106], [-106, 139], [-43, 139], [-42, 106]], [[-162, 110], [-152, 134], [-136, 138], [-136, 108]]],
			front: [line(COLOR.deepTeal, 4, [-38, 102], [-36, 32]), line(COLOR.deepTeal, 4, [-196, 84], [180, 76]), fill(COLOR.ink, [188, 46], [208, 46], [206, 24], [190, 24]), line(COLOR.ink, 3, [-30, 94], [-16, 94]), line(COLOR.ink, 3, [-104, 94], [-90, 94])],
			head: [188, 76], tail: [-203, 94],
		},

		// --- Japan ---
		supra: {
			paint: COLOR.pale, dark: COLOR.silver, rim: COLOR.silver, spokes: 5, exhaust: [-220, 28],
			body: [[-212, 22], [-222, 45], [-225, 76], [-215, 93], [-180, 101], [-130, 112], [-85, 123], [-45, 128], [-10, 127], [20, 117], [62, 97], [82, 91], [130, 88], [175, 76], [208, 58], [221, 38], [216, 14]],
			glass: [[[-52, 97], [-46, 120], [-12, 119], [14, 111], [46, 96]], [[-118, 103], [-90, 114], [-54, 120], [-60, 98]]],
			behind: [line(COLOR.silver, 8, [-206, 90], [-200, 128]), line(COLOR.pale, 9, [-234, 134], [-182, 129], [-172, 102])],
			front: [line(COLOR.silver, 4, [-56, 92], [-50, 30]), line(COLOR.silver, 4, [-205, 74], [180, 64]), fill(COLOR.ink, [190, 40], [220, 38], [216, 20], [192, 20]), line(COLOR.ink, 3, [-44, 82], [-30, 82])],
			head: [184, 66], tail: [-220, 80],
		},
		gtr: {
			paint: COLOR.blue, dark: COLOR.navy, rim: COLOR.silver, spokes: 6, exhaust: [-222, 28],
			body: [[-214, 22], [-224, 45], [-227, 82], [-223, 101], [-180, 107], [-150, 109], [-112, 128], [-75, 136], [-30, 136], [0, 133], [48, 106], [66, 101], [130, 98], [190, 88], [215, 76], [225, 54], [225, 12]],
			glass: [[[-58, 107], [-56, 129], [-28, 129], [-4, 126], [34, 105]], [[-124, 110], [-100, 124], [-76, 129], [-64, 129], [-66, 107]]],
			behind: wing(COLOR.blue, -188, 104, 134, 50),
			front: [line(COLOR.navy, 4, [-62, 102], [-56, 32]), line(COLOR.navy, 4, [-212, 84], [200, 78]), fill(COLOR.ink, [200, 54], [226, 52], [224, 22], [202, 22]), line(COLOR.navy, 7, [-86, 20], [86, 20]), line(COLOR.ink, 3, [-50, 94], [-36, 94])],
			head: [206, 76], tail: [-223, 90],
		},
		rx7: { // Mazda RX-7 FD
			paint: COLOR.yellow, dark: COLOR.amber, rim: COLOR.steel, spokes: 5, exhaust: [-206, 26],
			body: [[-196, 20], [-207, 42], [-208, 72], [-196, 88], [-160, 96], [-116, 108], [-74, 119], [-38, 123], [-8, 121], [20, 110], [58, 90], [78, 84], [124, 80], [168, 68], [202, 50], [217, 34], [212, 12]],
			glass: [[[-48, 91], [-42, 115], [-12, 114], [14, 104], [42, 89]], [[-108, 97], [-82, 109], [-50, 115], [-56, 92]]],
			behind: [line(COLOR.yellow, 7, [-214, 104], [-172, 100]), line(COLOR.amber, 6, [-192, 88], [-196, 100])],
			front: [line(COLOR.amber, 4, [-52, 86], [-46, 26]), line(COLOR.amber, 4, [-194, 66], [176, 56]), fill(COLOR.ink, [64, 56], [82, 58], [78, 44], [64, 44]), fill(COLOR.ink, [184, 36], [216, 32], [211, 16], [186, 16]), line(COLOR.ink, 5, [-80, 17], [80, 17]), line(COLOR.ink, 3, [-40, 76], [-28, 76])],
			head: [180, 58], tail: [-204, 76],
		},
		v10: { // Lexus LFA
			paint: COLOR.cream, dark: COLOR.sand, rim: COLOR.steel, spokes: 10, exhaust: [-212, 44],
			body: [[-206, 20], [-215, 50], [-215, 82], [-205, 96], [-165, 103], [-115, 114], [-70, 122], [-30, 122], [5, 113], [54, 93], [72, 88], [125, 85], [175, 72], [208, 55], [223, 34], [216, 12]],
			glass: [[[-60, 94], [-48, 114], [-28, 115], [2, 106], [36, 93]], [[-106, 102], [-84, 112], [-60, 115], [-68, 96]]],
			behind: [line(COLOR.ink, 5, [-198, 94], [-202, 110]), line(COLOR.night, 7, [-222, 112], [-180, 110])],
			front: [fill(COLOR.ink, [-102, 84], [-74, 88], [-84, 68], [-100, 66]), fill(COLOR.ink, [72, 50], [90, 54], [84, 28], [72, 26]), line(COLOR.sand, 4, [-62, 90], [-52, 28]), line(COLOR.ink, 5, [-86, 15], [86, 15]), fill(COLOR.ink, [192, 38], [221, 34], [216, 18], [194, 18]), line(COLOR.ink, 3, [-50, 78], [-38, 78])],
			head: [184, 66], tail: [-212, 86],
		},
		screamer: { // Honda S2000, roof down
			paint: COLOR.silver, dark: COLOR.steel, rim: COLOR.pale, spokes: 5, exhaust: [-198, 26],
			body: [[-190, 22], [-200, 46], [-201, 78], [-188, 93], [-140, 97], [-98, 96], [-90, 86], [-4, 86], [12, 94], [66, 92], [125, 86], [170, 74], [200, 58], [212, 36], [208, 14]],
			glass: [],
			behind: [...driver(-46, 110, COLOR.yellow), line(COLOR.ink, 7, [-96, 92], [-88, 114], [-76, 114])],
			front: [line(COLOR.ink, 5, [14, 93], [-14, 124]), line(COLOR.sky, 3, [8, 94], [-14, 119]), line(COLOR.steel, 4, [-86, 84], [-78, 28]), line(COLOR.steel, 4, [6, 84], [14, 28]), line(COLOR.steel, 4, [-188, 74], [180, 64]), fill(COLOR.ink, [184, 40], [211, 36], [208, 20], [186, 20])],
			head: [184, 66], tail: [-198, 82],
		},
		roadster: { // Mazda MX-5, roof down
			paint: COLOR.red, dark: COLOR.maroon, rim: COLOR.slate, spokes: 8, exhaust: [-186, 24],
			body: [[-178, 22], [-188, 46], [-188, 76], [-174, 89], [-130, 93], [-92, 92], [-84, 82], [-4, 82], [12, 91], [60, 89], [115, 83], [158, 70], [184, 52], [194, 34], [188, 13]],
			glass: [],
			behind: [...driver(-44, 106, COLOR.cream), line(COLOR.ink, 7, [-88, 88], [-82, 108], [-70, 108])],
			front: [line(COLOR.ink, 5, [14, 90], [-14, 120]), line(COLOR.sky, 3, [8, 91], [-14, 115]), line(COLOR.maroon, 4, [-80, 80], [-72, 28]), line(COLOR.maroon, 4, [6, 80], [14, 28]), line(COLOR.maroon, 4, [-176, 66], [80, 50]), fill(COLOR.ink, [166, 38], [193, 34], [188, 18], [168, 18])],
			head: [170, 62], tail: [-184, 76],
		},
		rotary: { // Mazda RX-8
			paint: COLOR.maroon, dark: COLOR.night, rim: COLOR.silver, spokes: 5, exhaust: [-206, 26],
			body: [[-196, 22], [-207, 46], [-209, 82], [-202, 100], [-165, 106], [-128, 116], [-90, 129], [-50, 134], [-15, 132], [18, 121], [62, 101], [78, 95], [132, 93], [180, 78], [208, 60], [220, 40], [216, 14]],
			glass: [[[-42, 104], [-42, 127], [-16, 125], [14, 114], [44, 100]], [[-112, 109], [-90, 121], [-50, 127], [-50, 104]]],
			front: [line(COLOR.night, 4, [-46, 100], [-42, 30]), fill(COLOR.ink, [70, 72], [90, 74], [84, 60], [70, 58]), line(COLOR.red, 3, [-196, 84], [60, 82], [190, 70]), fill(COLOR.ink, [188, 44], [219, 40], [216, 20], [190, 20]), line(COLOR.ink, 3, [-34, 90], [-20, 90])],
			head: [190, 68], tail: [-205, 86],
		},
		rally: { // Subaru WRX STI
			paint: COLOR.blue, dark: COLOR.navy, rim: COLOR.amber, spokes: 10, exhaust: [-218, 28],
			body: [[-210, 24], [-220, 48], [-222, 84], [-216, 105], [-180, 110], [-158, 112], [-122, 132], [-88, 143], [-40, 147], [-2, 144], [30, 134], [70, 110], [86, 105], [140, 100], [188, 90], [212, 78], [222, 54], [220, 16]],
			glass: [[[-26, 110], [-26, 139], [-4, 137], [24, 128], [54, 109]], [[-102, 111], [-86, 135], [-34, 139], [-34, 110]], [[-144, 113], [-120, 126], [-96, 134], [-110, 111]]],
			behind: wing(COLOR.blue, -184, 108, 142, 54),
			front: [fill(COLOR.ink, [96, 103], [104, 114], [134, 110], [138, 99]), line(COLOR.navy, 4, [-30, 106], [-28, 32]), line(COLOR.navy, 4, [-210, 86], [196, 80]), fill(COLOR.ink, [200, 56], [223, 52], [220, 22], [202, 22]), line(COLOR.magenta, 5, [-84, 24], [84, 24]), line(COLOR.ink, 3, [-20, 98], [-6, 98])],
			head: [202, 78], tail: [-218, 94],
		},

		// --- Two wheels ---
		cruiser: { // Harley-Davidson Softail
			rim: COLOR.silver, spokes: 12, exhaust: [-104, 28], head: [64, 98], tail: [-112, 68],
			front: [
				line(COLOR.silver, 7, [81, 33], [48, 100]), line(COLOR.pale, 6, [48, 100], [26, 118], [14, 112]),
				fill(COLOR.ink, [-112, 62], [-100, 74], [-72, 76], [-56, 68], [-66, 60]),
				fill(COLOR.maroon, [-14, 78], [-4, 94], [24, 96], [46, 86], [34, 76]), line(COLOR.red, 4, [0, 88], [32, 90]),
				fill(COLOR.ink, [-58, 72], [-50, 80], [-14, 78], [-14, 70]), fill(COLOR.ink, [-106, 70], [-100, 78], [-64, 78], [-60, 72]),
				line(COLOR.slate, 6, [-81, 33], [-30, 40], [40, 42]),
				line(COLOR.silver, 15, [2, 40], [-14, 70]), line(COLOR.silver, 15, [6, 40], [24, 70]), dot(COLOR.steel, 4, 38, 15), dot(COLOR.pale, 4, 38, 7),
				line(COLOR.pale, 7, [20, 50], [10, 26], [-104, 28]),
				fill(COLOR.navy, [-48, 78], [-34, 82], [14, 74], [34, 44], [42, 46], [26, 86], [-20, 94], [-48, 92]),
				fill(COLOR.ink, [-50, 84], [-44, 126], [-24, 130], [-12, 92]), line(COLOR.ink, 9, [-28, 122], [18, 112]), dot(COLOR.ink, -28, 142, 13), line(COLOR.sky, 6, [-26, 142], [-15, 142]),
			],
		},
		thumper: { // a 500 cc dirt bike
			rim: COLOR.pale, spokes: 12, exhaust: [-92, 62], head: [44, 98], tail: [-98, 84],
			front: [
				line(COLOR.silver, 6, [72, 34], [40, 104]), line(COLOR.ink, 5, [40, 104], [28, 114]),
				fill(COLOR.lime, [56, 76], [102, 78], [84, 84], [54, 84]), fill(COLOR.lime, [-104, 88], [-70, 92], [-40, 88], [-60, 80]),
				fill(COLOR.ink, [-72, 92], [-70, 98], [4, 96], [10, 88]), fill(COLOR.lime, [-6, 84], [6, 100], [38, 96], [40, 70], [22, 60]),
				line(COLOR.slate, 6, [-72, 34], [-20, 46]), line(COLOR.steel, 5, [-20, 46], [-34, 84]),
				line(COLOR.silver, 17, [6, 44], [12, 76]), dot(COLOR.steel, 0, 42, 15), dot(COLOR.slate, -2, 42, 6),
				line(COLOR.pale, 6, [22, 66], [28, 48], [0, 32]), line(COLOR.pale, 9, [-40, 58], [-92, 64]),
				fill(COLOR.cream, [-44, 96], [-34, 104], [8, 92], [14, 46], [-2, 44], [-8, 80]),
				fill(COLOR.green, [-46, 102], [-24, 146], [-6, 142], [-18, 98]), line(COLOR.green, 9, [-14, 138], [14, 122], [30, 114]), dot(COLOR.cream, -8, 158, 14), line(COLOR.navy, 7, [-2, 158], [6, 157]), line(COLOR.lime, 5, [-4, 168], [12, 166]),
			],
		},

		// --- Invented ---
		grandv12: {
			paint: COLOR.forest, dark: COLOR.deepTeal, rim: COLOR.pale, spokes: 10, exhaust: [-226, 28],
			body: [[-216, 22], [-228, 46], [-230, 78], [-220, 95], [-180, 104], [-138, 118], [-98, 130], [-60, 134], [-26, 131], [6, 120], [48, 100], [66, 95], [130, 94], [190, 82], [220, 64], [236, 42], [230, 16]],
			glass: [[[-56, 102], [-52, 126], [-28, 124], [0, 113], [30, 99]], [[-120, 110], [-96, 122], [-62, 127], [-66, 103]]],
			front: [line(COLOR.deepTeal, 4, [-60, 98], [-54, 30]), line(COLOR.green, 3, [-214, 80], [60, 80], [204, 68]), fill(COLOR.pale, [70, 64], [92, 68], [88, 56], [70, 54]), fill(COLOR.ink, [212, 52], [235, 46], [230, 24], [212, 24]), line(COLOR.pale, 3, [-48, 88], [-34, 88]), line(COLOR.pale, 4, [-84, 22], [84, 22])],
			head: [206, 68], tail: [-225, 78],
		},
		radial: { // a hot rod with an aircraft engine on its nose
			paint: COLOR.clay, dark: COLOR.brown, rim: COLOR.amber, spokes: 12, exhaust: [60, 92],
			body: [[-196, 40], [-204, 66], [-196, 98], [-176, 110], [-140, 112], [-134, 142], [-122, 150], [-60, 150], [-44, 142], [-28, 106], [66, 100], [74, 40]],
			glass: [[[-56, 110], [-60, 138], [-50, 138], [-38, 110]], [[-122, 110], [-122, 140], [-70, 140], [-68, 110]]],
			front: [
				line(COLOR.slate, 9, [-190, 38], [190, 34]), line(COLOR.brown, 4, [-62, 106], [-60, 44]), line(COLOR.brown, 4, [-20, 84], [66, 80]),
				...[0, 40, 80, 120, 160, 200, 240, 280, 320].map(a => line(a % 80 ? COLOR.steel : COLOR.silver, 15, [104, 104], [104 + 26 * Math.cos((a * Math.PI) / 180), 104 + 48 * Math.sin((a * Math.PI) / 180)])),
				dot(COLOR.amber, 106, 104, 18), dot(COLOR.ink, 108, 104, 7),
			],
			head: [152, 62], tail: [-202, 78],
		},
		blown: { // a drag car with a supercharger through the bonnet
			paint: COLOR.magenta, dark: COLOR.purple, rim: COLOR.pale, spokes: 5, exhaust: [30, 46],
			body: [[-212, 30], [-226, 54], [-228, 92], [-214, 108], [-170, 112], [-132, 120], [-104, 138], [-62, 143], [-28, 138], [6, 110], [30, 100], [130, 90], [190, 78], [222, 58], [228, 34], [220, 16]],
			glass: [[[-60, 110], [-58, 134], [-32, 131], [-6, 109]], [[-118, 114], [-98, 130], [-68, 134], [-70, 110]]],
			behind: [line(COLOR.ink, 6, [-206, 104], [-222, 150]), line(COLOR.magenta, 9, [-256, 156], [-194, 148]), line(COLOR.slate, 6, [-212, 30], [-268, 22]), dot(COLOR.ink, -268, 12, 11)],
			front: [
				fill(COLOR.amber, [-10, 62], [70, 78], [56, 60], [130, 66], [60, 44], [72, 58], [10, 46]), fill(COLOR.yellow, [0, 58], [58, 70], [44, 56], [10, 50]),
				fill(COLOR.silver, [40, 96], [44, 122], [96, 120], [98, 92]), line(COLOR.steel, 4, [46, 110], [94, 108]), fill(COLOR.pale, [38, 122], [42, 140], [90, 138], [98, 120]), fill(COLOR.red, [84, 136], [102, 134], [104, 122], [90, 122]),
				...[18, 34, 50, 66].map(x => line(COLOR.pale, 7, [x + 14, 54], [x, 38])),
				line(COLOR.purple, 4, [-64, 106], [-58, 38]),
			],
			head: [204, 66], tail: [-224, 90],
		},
	};

	for (const id in CARS) {
		CARS[id].shine = SHINE[CARS[id].paint];
	}
	window.CARS = CARS;
})();
