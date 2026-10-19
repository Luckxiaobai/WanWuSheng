import { i as __toESM } from "../_runtime.mjs";
import { K as require_react, b as require_jsx_runtime } from "../_libs/@tanstack/react-router+[...].mjs";
import { a as Earth, i as Eye, o as BookOpen, r as ScrollText, t as UserRound } from "../_libs/lucide-react.mjs";
import { t as create } from "../_libs/zustand.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/routes-kLVi_byP.js
var import_react = /* @__PURE__ */ __toESM(require_react());
var import_jsx_runtime = require_jsx_runtime();
var KNOWLEDGE = {
	edible: {
		name: "可食之物",
		blurb: "某些野生的果实和嫩叶可以吃。"
	},
	planting: {
		name: "播种",
		blurb: "种子埋进合适的土里，会自己长出来。"
	},
	shelter: {
		name: "遮蔽",
		blurb: "用树枝和厚叶搭起能挡风的地方。"
	},
	storage: {
		name: "储藏",
		blurb: "把多余的食物收在一处，留给坏天气。"
	},
	stone_tools: {
		name: "石器",
		blurb: "石片绑在木柄上，采集变得更快。"
	}
};
var KNOWLEDGE_ORDER = [
	"edible",
	"planting",
	"shelter",
	"storage",
	"stone_tools"
];
var SEASONS = [
	{
		id: "spring",
		name: "春"
	},
	{
		id: "summer",
		name: "夏"
	},
	{
		id: "autumn",
		name: "秋"
	},
	{
		id: "winter",
		name: "冬"
	}
];
function dateParts(day) {
	const year = Math.floor(day / 360) + 1;
	const doy = (day % 360 + 360) % 360;
	const season = SEASONS[Math.min(3, Math.floor(doy / 90))];
	return {
		year,
		doy,
		season: season.id,
		seasonName: season.name,
		seasonDay: doy % 90 + 1,
		label: `第 ${year} 年 · ${season.name} · 第 ${doy % 90 + 1} 日`
	};
}
function seasonOf(day) {
	return dateParts(day).season;
}
function ageDays(agent, day) {
	return day - agent.birthDay;
}
function ageYears(agent, day) {
	return ageDays(agent, day) / 360;
}
function ageLabel(agent, day) {
	const days = Math.max(0, ageDays(agent, day));
	if (days < 30) return "未满月";
	if (days < 360) return `${Math.max(1, Math.round(days / 30))} 个月`;
	return `${Math.floor(days / 360)} 岁`;
}
function weatherName(w) {
	switch (w) {
		case "clear": return "晴";
		case "rain": return "雨";
		case "storm": return "风暴";
		case "frost": return "霜";
		case "drought": return "旱";
	}
}
function seasonBlurb(season, weather) {
	const sky = weatherName(weather);
	switch (season) {
		case "spring": return `${sky}。土是湿的，植物长得很快。`;
		case "summer": return `${sky}。白天很长，水和荫凉变得金贵。`;
		case "autumn": return `${sky}。该把吃的和树枝收起来了。`;
		case "winter": return `${sky}。没有遮蔽的人会一直掉体温。`;
	}
}
var TRAIT_LABELS = [
	{
		key: "curiosity",
		label: "好奇"
	},
	{
		key: "caution",
		label: "谨慎"
	},
	{
		key: "warmth",
		label: "亲近"
	},
	{
		key: "diligence",
		label: "勤勉"
	},
	{
		key: "generosity",
		label: "慷慨"
	}
];
function roleOf(agent, day) {
	if (!agent.alive) return "已故";
	const y = ageYears(agent, day);
	if (y < 3) return "婴孩";
	if (y < 12) return "孩子";
	if (agent.bearing) return "孕育中";
	if (agent.harvests >= 2 || agent.knowledge.includes("planting") && agent.experiments >= 2) return "耕作者";
	if (agent.builds >= 2) return "筑居者";
	if (agent.taught >= 3) return "传授者";
	if (agent.steps > 80 && agent.traits.curiosity > .62) return "探路者";
	if (agent.childrenIds.length > 0 && agent.traits.warmth > .55) return "照护者";
	if (y < 18) return "少年";
	return "居民";
}
function stageCopy(agent, day) {
	const y = ageYears(agent, day);
	if (y < 3) return "你还走不稳。世界是声音、温度，和总在旁边的脸。";
	if (y < 6) return "你开始记住谁对你好，也开始伸手去抓地上的东西。";
	if (y < 12) return "你可以跟着家里人学，也可以自己跑远一点。";
	if (y < 18) return "你的选择会留在地上：吃掉的、种下的、搭起来的。";
	if (y < 60) return "你是这里的一个成年人。没有人会替你过完这一生。";
	return "身体慢了。你走过的路还在，认识你的人也还在。";
}
function living(world) {
	return world.agents.filter((a) => a.alive);
}
function findAgent(world, id) {
	if (!id) return void 0;
	return world.agents.find((a) => a.id === id);
}
function tileIndex(world, x, y) {
	return y * world.width + x;
}
function inBounds(world, x, y) {
	return x >= 0 && y >= 0 && x < world.width && y < world.height;
}
function passable(world, x, y) {
	return inBounds(world, x, y) && world.tiles[tileIndex(world, x, y)].biome !== "water";
}
function manhattan(ax, ay, bx, by) {
	return Math.abs(ax - bx) + Math.abs(ay - by);
}
function glance(world) {
	let huts = 0;
	let stores = 0;
	let farms = 0;
	let plants = 0;
	let stored = 0;
	for (const t of world.tiles) {
		if (t.structure === "hut") huts++;
		if (t.structure === "store") stores++;
		if (t.farm > 0) farms++;
		plants += t.plants;
		if (t.structure === "store") stored += t.stored;
	}
	const alive = living(world);
	const known = KNOWLEDGE_ORDER.filter((k) => world.firsts[k]).length;
	return {
		pop: alive.length,
		dead: world.agents.length - alive.length,
		huts,
		stores,
		farms,
		plants: Math.round(plants),
		stored,
		carried: alive.reduce((s, a) => s + a.food, 0),
		known
	};
}
var INTENT_OPTIONS = [
	{
		id: "kin",
		label: "跟着家人",
		detail: "留在亲近的人身边，照应小孩。"
	},
	{
		id: "forage",
		label: "去找吃的",
		detail: "把肚子放在别的事情前面。"
	},
	{
		id: "explore",
		label: "四处看看",
		detail: "往没走过的地方走。"
	},
	{
		id: "work",
		label: "动手做事",
		detail: "捡树枝、种地、搭屋子、把食物存好。"
	},
	{
		id: "social",
		label: "去找人",
		detail: "说话、结伴、把会的东西教出去。"
	},
	{
		id: "study",
		label: "试一点新的",
		detail: "把种子埋进土，或把石头绑到木头上。"
	},
	{
		id: "share",
		label: "分给别人",
		detail: "手里有余的，就分出去或存进仓里。"
	}
];
var KEY = "wanwusheng.v2";
function saveWorld(world) {
	try {
		localStorage.setItem(KEY, JSON.stringify(world));
	} catch {}
}
function loadWorld() {
	try {
		const raw = localStorage.getItem(KEY);
		if (!raw) return null;
		const world = JSON.parse(raw);
		if (world?.v !== 1 || !Array.isArray(world.tiles) || !Array.isArray(world.agents)) return null;
		return world;
	} catch {
		return null;
	}
}
function clamp(n, a, b) {
	return Math.max(a, Math.min(b, n));
}
function makeRng(state) {
	let s = state >>> 0 || 1;
	const rng = () => {
		s = Math.imul(s, 1664525) + 1013904223 >>> 0;
		return s / 4294967296;
	};
	return {
		next: rng,
		state: () => s,
		int: (n) => Math.floor(rng() * n),
		pick: (arr) => arr[Math.floor(rng() * arr.length)],
		chance: (p) => rng() < p
	};
}
function hash2(x, y, seed) {
	let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041);
	n = (n ^ n >>> 13) >>> 0;
	n = Math.imul(n, 1274126177);
	return ((n ^ n >>> 16) >>> 0) / 4294967296;
}
function valueNoise(x, y, seed) {
	const x0 = Math.floor(x);
	const y0 = Math.floor(y);
	const fx = x - x0;
	const fy = y - y0;
	const sx = fx * fx * (3 - 2 * fx);
	const sy = fy * fy * (3 - 2 * fy);
	const n00 = hash2(x0, y0, seed);
	const n10 = hash2(x0 + 1, y0, seed);
	const n01 = hash2(x0, y0 + 1, seed);
	const n11 = hash2(x0 + 1, y0 + 1, seed);
	const nx0 = n00 + (n10 - n00) * sx;
	return nx0 + (n01 + (n11 - n01) * sx - nx0) * sy;
}
var W = 32;
var H = 22;
var GIVEN = [
	"青",
	"拾",
	"安",
	"晚",
	"南",
	"川",
	"木",
	"星",
	"禾",
	"白",
	"穗",
	"望",
	"归",
	"宁",
	"野",
	"朗",
	"秋",
	"溪",
	"小山",
	"听雨",
	"未央",
	"早苗",
	"暮",
	"澄",
	"见山",
	"慢行",
	"石生",
	"江帆"
];
var FOUNDERS = [
	{
		surname: "林",
		given: "青",
		sex: "f",
		traits: {
			curiosity: .88,
			caution: .34,
			warmth: .62,
			diligence: .48,
			generosity: .55
		},
		line: "我总想知道没踩过的那一块地下面是什么。"
	},
	{
		surname: "河",
		given: "拾",
		sex: "m",
		traits: {
			curiosity: .42,
			caution: .86,
			warmth: .4,
			diligence: .7,
			generosity: .38
		},
		line: "先看清楚，再伸手。夜里风大的话，得有地方躲。"
	},
	{
		surname: "柏",
		given: "安",
		sex: "m",
		traits: {
			curiosity: .5,
			caution: .58,
			warmth: .72,
			diligence: .84,
			generosity: .6
		},
		line: "手里有活的时候，心里比较稳。"
	},
	{
		surname: "桑",
		given: "晚",
		sex: "f",
		traits: {
			curiosity: .46,
			caution: .4,
			warmth: .9,
			diligence: .44,
			generosity: .86
		},
		line: "一个人吃饱不算数。旁边的人要是在抖，我会看见。"
	},
	{
		surname: "石",
		given: "南",
		sex: "m",
		traits: {
			curiosity: .36,
			caution: .78,
			warmth: .28,
			diligence: .66,
			generosity: .22
		},
		line: "东西不够的时候，我不一定会让出去。"
	},
	{
		surname: "禾",
		given: "川",
		sex: "f",
		traits: {
			curiosity: .7,
			caution: .52,
			warmth: .58,
			diligence: .63,
			generosity: .5
		},
		line: "我喜欢看同一株植物隔几天变成什么样。"
	},
	{
		surname: "云",
		given: "木",
		sex: "m",
		traits: {
			curiosity: .33,
			caution: .6,
			warmth: .3,
			diligence: .8,
			generosity: .35
		},
		line: "话少一点也没关系。树枝和石头不会骗我。"
	},
	{
		surname: "叶",
		given: "星",
		sex: "f",
		traits: {
			curiosity: .8,
			caution: .3,
			warmth: .74,
			diligence: .4,
			generosity: .66
		},
		line: "我想知道别人脑子里在想什么，也想让他们知道我的。"
	}
];
function fbm(x, y, seed) {
	return valueNoise(x, y, seed) * .55 + valueNoise(x * 2.1, y * 2.1, seed + 19) * .3 + valueNoise(x * 4.2, y * 4.2, seed + 47) * .15;
}
function fullName(surname, given) {
	return `${surname}${given}`;
}
function createWorld(seed) {
	const safeSeed = Math.abs(Math.floor(seed)) % 1e9 || 1;
	const rng = makeRng(safeSeed);
	const tiles = [];
	for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
		const elev = fbm(x / 9, y / 9, safeSeed);
		const moist = fbm(x / 7 + 4, y / 7, safeSeed + 3);
		const river = 10.2 + Math.sin(x * .33) * 2.4 + Math.sin(x * .11) * 1.3;
		const riverDist = Math.abs(y - river);
		let biome;
		if (riverDist < .85 + valueNoise(x * .4, y * .4, safeSeed + 9) * .45) biome = "water";
		else if (elev > .72) biome = "hill";
		else if (moist > .66 && elev < .55 && riverDist < 3.2) biome = "wet";
		else if (moist > .48 && elev < .68) biome = "forest";
		else if (moist < .28 && elev > .4) biome = "sand";
		else biome = "grass";
		const fertility = biome === "water" ? 0 : biome === "hill" ? .22 : biome === "sand" ? .18 : biome === "wet" ? .72 : moist * .55 + .35;
		tiles.push({
			biome,
			fertility: Math.max(0, Math.min(1, fertility)),
			moisture: moist,
			plants: biome === "water" ? 0 : biome === "hill" ? 8 + hash2(x, y, 2) * 18 : biome === "sand" ? 6 + hash2(x, y, 3) * 14 : biome === "forest" ? 28 + hash2(x, y, 4) * 40 : 48 + hash2(x, y, 5) * 42,
			wood: biome === "forest" ? 10 + Math.floor(hash2(x, y, 6) * 14) : biome === "grass" ? Math.floor(hash2(x, y, 7) * 3) : 0,
			stone: biome === "hill" ? 8 + Math.floor(hash2(x, y, 8) * 10) : biome === "sand" ? 2 : 0,
			farm: 0,
			structure: "none",
			stored: 0,
			traffic: 0
		});
	}
	const anchor = findAnchor(tiles);
	const spots = collectSpots(tiles, anchor.x, anchor.y, 8);
	const agents = FOUNDERS.map((f, i) => {
		const spot = spots[i % spots.length] ?? anchor;
		const ageYears = 18 + Math.floor(rng.next() * 14);
		return makeAgent({
			id: `p${i + 1}`,
			surname: f.surname,
			given: f.given,
			sex: f.sex,
			traits: f.traits,
			birthDay: -ageYears * 360 - Math.floor(rng.next() * 40),
			x: spot.x,
			y: spot.y,
			hue: i * 47 % 360,
			hunger: 32 + rng.next() * 22,
			energy: 68 + rng.next() * 24,
			health: 88 + rng.next() * 12,
			line: f.line
		});
	});
	const world = {
		v: 1,
		seed: safeSeed,
		day: 0,
		width: W,
		height: H,
		tiles,
		agents,
		chronicle: [],
		notices: [],
		firsts: {},
		milestones: {},
		nextId: agents.length + 1,
		nextEvent: 1,
		weather: "clear",
		weatherLeft: 5,
		rngState: rng.state(),
		playerPhase: "observer",
		playerIntent: "kin",
		playerOverride: null,
		lifeLog: [],
		pastLives: [],
		lastVignetteBucket: -1,
		nextBirthDay: 120,
		yearMarks: [],
		extinctNoted: false
	};
	pushChronicle(world, {
		title: "睁开眼",
		detail: "没有村庄，没有田，也没有谁规定该怎样活。八个人站在土地上。河里有水，远处有树，脚下的植物还没有名字。",
		kind: "world",
		agentIds: agents.map((a) => a.id)
	});
	return world;
}
function findAnchor(tiles) {
	let best = {
		x: 4,
		y: 4,
		score: -1
	};
	for (let y = 1; y < 21; y++) for (let x = 1; x < 31; x++) {
		const t = tiles[y * W + x];
		if (t.biome !== "grass" && t.biome !== "forest") continue;
		let water = 0;
		for (const [dx, dy] of [
			[1, 0],
			[-1, 0],
			[0, 1],
			[0, -1]
		]) if (tiles[(y + dy) * W + (x + dx)]?.biome === "water") water++;
		const score = water * 3 + t.fertility + t.plants / 80;
		if (water > 0 && score > best.score) best = {
			x,
			y,
			score
		};
	}
	return best;
}
function collectSpots(tiles, x, y, need) {
	const spots = [];
	for (let r = 0; r <= 6 && spots.length < need; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
		if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
		const nx = x + dx;
		const ny = y + dy;
		if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
		if (tiles[ny * W + nx].biome === "water") continue;
		spots.push({
			x: nx,
			y: ny
		});
	}
	return spots;
}
function makeAgent(opts) {
	const name = fullName(opts.surname, opts.given);
	return {
		id: opts.id,
		name,
		surname: opts.surname,
		given: opts.given,
		birthDay: opts.birthDay,
		sex: opts.sex,
		traits: opts.traits,
		hunger: opts.hunger ?? 25,
		energy: opts.energy ?? 75,
		health: opts.health ?? 90,
		x: opts.x,
		y: opts.y,
		food: 0,
		wood: 0,
		stone: 0,
		seeds: 0,
		knowledge: [],
		memories: opts.line ? [{
			day: Math.max(0, opts.birthDay),
			text: opts.line,
			importance: 3,
			kind: "event"
		}] : [],
		relations: {},
		goal: "弄清身边有什么",
		parentIds: opts.parentIds ?? [],
		lastBirth: -9999,
		isPlayer: false,
		alive: true,
		lastText: "站在陌生的土地上，四处看。",
		meals: 0,
		experiments: 0,
		taught: 0,
		builds: 0,
		harvests: 0,
		shares: 0,
		steps: 0,
		childrenIds: [],
		hue: opts.hue,
		seenBiomes: []
	};
}
function pushChronicle(world, ev) {
	world.chronicle.push({
		id: `c${world.nextEvent++}`,
		day: ev.day ?? world.day,
		title: ev.title,
		detail: ev.detail,
		kind: ev.kind,
		agentIds: ev.agentIds
	});
	if (world.chronicle.length > 240) world.chronicle.shift();
}
function pushNotice(world, text) {
	world.notices.push({
		day: world.day,
		text
	});
	if (world.notices.length > 36) world.notices.shift();
}
function unusedGiven(world, roll) {
	const used = new Set(world.agents.filter((a) => a.alive).map((a) => a.given));
	const pool = GIVEN.filter((g) => !used.has(g));
	const src = pool.length ? pool : GIVEN;
	return src[Math.floor(roll() * src.length)] ?? "宁";
}
var CARRY_FOOD = 8;
var DIRS = [
	[1, 0],
	[-1, 0],
	[0, 1],
	[0, -1]
];
var ACT_COPY = {
	eat: {
		label: "吃一点",
		detail: "把身上的食物吃掉。",
		goal: "把肚子填上"
	},
	forage: {
		label: "采集",
		detail: "走向植物多的地方，摘能带得走的。",
		goal: "寻找能吃的东西"
	},
	wood: {
		label: "捡树枝",
		detail: "去林地收集可以搭建的材料。",
		goal: "收集树枝"
	},
	stone: {
		label: "捡石块",
		detail: "到坡地上找能用的石头。",
		goal: "收集石块"
	},
	rest: {
		label: "休息",
		detail: "停下来恢复体力。有屋子会好得多。",
		goal: "休息"
	},
	explore: {
		label: "探索",
		detail: "往人迹少的地方走。",
		goal: "看看远处"
	},
	plant: {
		label: "播种",
		detail: "把一颗种子按进泥土。",
		goal: "试着把种子种下"
	},
	tend: {
		label: "照看田",
		detail: "回到长着苗的那一块地。",
		goal: "照看种下的东西"
	},
	build: {
		label: "搭屋子",
		detail: "用六份树枝搭一处能挡风的地方。",
		goal: "搭一个能挡风的地方"
	},
	store: {
		label: "做储藏",
		detail: "用四份树枝做一处放食物的地方。",
		goal: "做一个能放食物的地方"
	},
	deposit: {
		label: "存食物",
		detail: "把多余的食物放进储藏处。",
		goal: "把多余的食物收好"
	},
	withdraw: {
		label: "取食物",
		detail: "从储藏处取一份食物。",
		goal: "去取存着的食物"
	},
	social: {
		label: "靠近别人",
		detail: "走到另一个人旁边，说话或分享。",
		goal: "去找人"
	},
	care: {
		label: "照看孩子",
		detail: "走到孩子身边，把吃的分给他们。",
		goal: "照看孩子"
	},
	follow: {
		label: "跟上家人",
		detail: "小的时候，跟在父母旁边。",
		goal: "待在家人身边"
	},
	craft: {
		label: "做石器",
		detail: "把石片绑到木柄上。",
		goal: "试着把石头绑到木头上"
	}
};
var SETTLEMENTS = [
	"青野",
	"沿河",
	"木下",
	"石湾",
	"暖岸",
	"双树",
	"谷口",
	"风坪",
	"慢滩",
	"柏荫"
];
function stepDay(world) {
	const rng = makeRng(world.rngState);
	tickWeather(world, rng);
	grow(world, rng);
	const ids = living(world).map((a) => a.id);
	for (let i = ids.length - 1; i > 0; i--) {
		const j = rng.int(i + 1);
		const tmp = ids[i];
		ids[i] = ids[j];
		ids[j] = tmp;
	}
	for (const id of ids) {
		const agent = findAgent(world, id);
		if (!agent?.alive) continue;
		const cause = applyNeeds(world, agent);
		if (cause) {
			die(world, agent, cause);
			continue;
		}
		if (mustFeed(world, agent)) {
			doCare(world, agent);
			continue;
		}
		const years = ageYears(agent, world.day);
		const seasonNow = seasonOf(world.day);
		const exposed = years >= 4 && !isSheltered(world, agent) && (seasonNow === "winter" || world.weather === "frost" || world.weather === "storm");
		if (!agent.isPlayer && agent.food > 0 && agent.hunger > 46) {
			perform(world, agent, "eat", rng);
			continue;
		}
		if (!agent.isPlayer && agent.food === 0 && agent.hunger > 36 && storeWithFood(world, agent)) {
			perform(world, agent, "withdraw", rng);
			continue;
		}
		if (!agent.isPlayer && years >= 3 && agent.energy < 12) {
			perform(world, agent, "rest", rng);
			continue;
		}
		if (!agent.isPlayer && exposed && agent.health < 78 && agent.hunger < 55 && (agent.food > 0 || !storeWithFood(world, agent))) {
			perform(world, agent, "rest", rng);
			continue;
		}
		const scored = scoreActs(world, agent);
		let act = null;
		if (agent.isPlayer && world.playerOverride && scored.some((s) => s.act === world.playerOverride)) {
			act = world.playerOverride;
			world.playerOverride = null;
		} else if (scored.length) act = pickWeighted(scored, rng);
		if (!act) perform(world, agent, "rest", rng);
		else perform(world, agent, act, rng);
	}
	conceive(world, rng);
	deliver(world, rng);
	maybeVignette(world, rng);
	for (const t of world.tiles) t.traffic *= .992;
	const parts = dateParts(world.day);
	if (world.day > 0 && parts.doy === 0) {
		const g = glance(world);
		world.yearMarks.push({
			year: parts.year - 1,
			pop: g.pop,
			huts: g.huts,
			farms: g.farms,
			known: g.known
		});
		if (world.yearMarks.length > 40) world.yearMarks.shift();
	}
	if (living(world).length === 0 && !world.extinctNoted) {
		world.extinctNoted = true;
		pushChronicle(world, {
			title: "土地安静了",
			detail: "最后一个还在走动的人也停下了。风还在，植物还会长，只是暂时没有人记住它们。",
			kind: "crisis",
			agentIds: []
		});
	}
	world.day += 1;
	world.rngState = rng.state();
}
function stepDays(world, n) {
	for (let i = 0; i < n; i++) {
		if (living(world).length === 0) break;
		stepDay(world);
	}
}
function scoreActs(world, agent) {
	const y = ageYears(agent, world.day);
	const season = seasonOf(world.day);
	const intent = agent.isPlayer && y >= 6 ? world.playerIntent : null;
	const boost = (act, base) => {
		if (!intent || base <= 0) return base;
		return {
			kin: [
				"care",
				"follow",
				"rest",
				"social"
			],
			forage: [
				"forage",
				"eat",
				"withdraw"
			],
			explore: ["explore"],
			work: [
				"wood",
				"stone",
				"build",
				"plant",
				"tend",
				"deposit",
				"store",
				"craft"
			],
			social: ["social", "care"],
			study: [
				"plant",
				"explore",
				"craft",
				"stone"
			],
			share: [
				"social",
				"deposit",
				"care"
			]
		}[intent].includes(act) ? base * 2.7 : base * .62;
	};
	const opts = [];
	const add = (act, w) => {
		const weight = boost(act, w);
		if (weight > .8) {
			const copy = ACT_COPY[act];
			opts.push({
				act,
				w: weight,
				label: copy.label,
				detail: copy.detail
			});
		}
	};
	if (y < 6) {
		const parent = agent.parentIds.map((id) => findAgent(world, id)).find((p) => p?.alive && manhattan(agent.x, agent.y, p.x, p.y) <= 6);
		add("follow", parent ? 48 : 8);
		add("rest", 12 + (100 - agent.energy) * .2);
		if (agent.food > 0 && agent.hunger > 24) add("eat", 30 + agent.hunger);
		if (!parent && agent.hunger > 28) add("forage", 18 + agent.hunger * .4);
		return opts;
	}
	if (agent.food > 0 && agent.hunger > 26) add("eat", 8 + agent.hunger * 1.15);
	if (agent.hunger > 22) add("forage", 6 + agent.hunger * (y < 8 ? .55 : 1) + agent.traits.diligence * 5);
	if (agent.energy < 18) add("rest", 70);
	else if (agent.energy < 48 || agent.health < 45) add("rest", (52 - agent.energy) * .85 + agent.traits.caution * 10 + (agent.health < 45 ? 18 : 0));
	const youngChild = hungryChild(world, agent);
	if (youngChild) add("care", 22 + youngChild.hunger * .35 + agent.traits.warmth * 16 + agent.traits.generosity * 10);
	if (agent.hunger < 78 && agent.energy > 18 && y >= 6) {
		if (!((season === "winter" || world.weather === "frost") && !isSheltered(world, agent))) add("explore", agent.traits.curiosity * 26 * (agent.hunger > 62 ? .28 : 1) * (y < 12 ? .7 : 1) * (season === "winter" ? .25 : 1));
	}
	if ((season === "winter" || world.weather === "frost" || world.weather === "storm") && !isSheltered(world, agent) && y >= 3) add("rest", 42 + (100 - agent.health) * .25);
	if (agent.seeds > 0 && y >= 8 && agent.hunger < 62 && season !== "winter" && canPlantTileNear(world, agent)) add("plant", agent.knowledge.includes("planting") ? 6 + agent.traits.diligence * 7 : agent.traits.curiosity * 9);
	if (y >= 8 && ownOrClaimFarm(world, agent)) add("tend", 10 + agent.traits.diligence * 14);
	if (agent.wood < 8 && y >= 8) add("wood", 8 + agent.traits.diligence * 8 + agent.traits.caution * 6 + (season === "autumn" || season === "winter" ? 10 : 0) + (agent.knowledge.includes("shelter") || countStructures(world, "hut") === 0 ? 8 : 0));
	if (agent.traits.curiosity > .45 && agent.stone < 4 && y >= 10) add("stone", agent.traits.curiosity * 12);
	const shelterNear = nearestStructure(world, agent, "hut", 3);
	const huts = countStructures(world, "hut");
	const hutCap = Math.max(2, Math.ceil(living(world).length / 2));
	if (agent.wood >= 6 && y >= 10 && huts === 0) add("build", 32 + agent.traits.caution * 12);
	else if (agent.wood >= 6 && y >= 12 && !shelterNear && huts < hutCap) {
		const known = agent.knowledge.includes("shelter");
		const pressure = season === "winter" ? 34 : season === "autumn" ? 20 : 5;
		add("build", known ? 12 + pressure : agent.traits.caution * pressure + agent.traits.curiosity * 8);
	}
	const storeNear = nearestStructure(world, agent, "store", 7);
	if (agent.wood >= 4 && y >= 14 && agent.knowledge.includes("shelter") && !storeNear) add("store", agent.knowledge.includes("storage") ? 14 + agent.traits.diligence * 8 : agent.traits.diligence * 12);
	if (agent.food >= 5 && agent.hunger < 40 && storeNear && y >= 8) add("deposit", 8 + agent.traits.diligence * 8 + agent.traits.caution * 4);
	if (agent.food === 0 && agent.hunger > 45 && storeWithFood(world, agent)) add("withdraw", 20 + agent.hunger * .4);
	if (y >= 12 && agent.stone >= 2 && agent.wood >= 1 && !agent.knowledge.includes("stone_tools") && (agent.knowledge.includes("shelter") || agent.traits.curiosity > .7)) add("craft", agent.traits.curiosity * 20 + 4);
	if (y >= 4) add("social", agent.traits.warmth * 26 * (agent.hunger > 72 ? .25 : 1) * (y < 8 ? .45 : 1));
	return opts;
}
function pickWeighted(opts, rng) {
	let total = 0;
	for (const o of opts) total += o.w;
	let r = rng.next() * total;
	for (const o of opts) {
		r -= o.w;
		if (r <= 0) return o.act;
	}
	return opts[opts.length - 1].act;
}
function perform(world, agent, act, rng) {
	agent.goal = ACT_COPY[act].goal;
	switch (act) {
		case "eat": return doEat(world, agent);
		case "forage": return doForage(world, agent, rng);
		case "wood": return doGather(world, agent, "wood", rng);
		case "stone": return doGather(world, agent, "stone", rng);
		case "rest": return doRest(world, agent);
		case "explore": return doExplore(world, agent, rng);
		case "plant": return doPlant(world, agent, rng);
		case "tend": return doTend(world, agent);
		case "build": return doBuild(world, agent, rng);
		case "store": return doStore(world, agent);
		case "deposit": return doDeposit(world, agent);
		case "withdraw": return doWithdraw(world, agent);
		case "social": return doSocial(world, agent, rng);
		case "care": return doCare(world, agent);
		case "follow": return doFollow(world, agent);
		case "craft": return doCraft(world, agent);
	}
}
function doEat(world, agent) {
	if (agent.food <= 0) {
		agent.lastText = "想吃东西，可手里什么也没有。";
		return;
	}
	agent.food -= 1;
	agent.hunger = clamp(agent.hunger - 38, 0, 100);
	agent.health = clamp(agent.health + 3, 0, 100);
	agent.meals += 1;
	agent.lastText = "吃掉了一点东西，肚子安稳了一些。";
	maybeLearnEdible(world, agent);
}
function doForage(world, agent, rng) {
	const radius = ageYears(agent, world.day) < 8 ? 6 : 10;
	const here = world.tiles[tileIndex(world, agent.x, agent.y)];
	const hungryNow = agent.hunger > 40;
	const target = here.plants >= (hungryNow ? 4 : 10) ? {
		x: agent.x,
		y: agent.y
	} : searchNear(world, agent, radius, (t, d) => t.plants > 6 ? t.plants - d * 3 : 0);
	if (!target) {
		doExplore(world, agent, rng);
		agent.goal = "寻找能吃的东西";
		agent.lastText = "附近的植物被摘稀了，只好再往外走。";
		return;
	}
	if (agent.x !== target.x || agent.y !== target.y) {
		agent.lastText = stepToward(world, agent, target.x, target.y, rng) ? "走向还有植物的地方。" : "河挡住了近路，只好沿着岸走。";
		return;
	}
	const tile = world.tiles[tileIndex(world, agent.x, agent.y)];
	if (tile.plants < 3) {
		agent.lastText = "这里的植物已经不多了。";
		return;
	}
	const tool = agent.knowledge.includes("stone_tools") ? 1.35 : 1;
	const young = ageYears(agent, world.day) < 12 ? .65 : 1;
	const take = Math.min(tile.plants, (8 + agent.traits.diligence * 7) * tool * young);
	tile.plants = Math.max(0, tile.plants - take);
	addFood(agent, tile, Math.max(1, Math.round(take / 7)));
	if (agent.seeds < 10 && rng.chance(.35 + agent.traits.curiosity * .3)) agent.seeds += 1;
	agent.lastText = "摘到一些野生的果实和叶子。";
	if (agent.hunger > 32 && agent.food > 0) {
		agent.food -= 1;
		agent.hunger = clamp(agent.hunger - 36, 0, 100);
		agent.meals += 1;
		agent.health = clamp(agent.health + 1, 0, 100);
		agent.lastText = "摘下来就吃了一点。味道生，但肚子认它。";
		maybeLearnEdible(world, agent);
	}
}
function doGather(world, agent, kind, rng) {
	const target = kind === "wood" ? searchNear(world, agent, 10, (t, d) => t.wood > 0 ? t.wood + (t.biome === "forest" ? 4 : 0) - d * .8 : 0) : searchNear(world, agent, 10, (t, d) => t.stone > 0 ? t.stone + (t.biome === "hill" ? 3 : 0) - d : 0);
	if (!target) {
		agent.lastText = kind === "wood" ? "附近没有还能折的树枝。" : "附近没有合适的石头。";
		doExplore(world, agent, rng);
		return;
	}
	if (agent.x !== target.x || agent.y !== target.y) {
		stepToward(world, agent, target.x, target.y, rng);
		agent.lastText = kind === "wood" ? "往林地走，想找树枝。" : "往坡上走，想找石头。";
		return;
	}
	const tile = world.tiles[tileIndex(world, agent.x, agent.y)];
	if (kind === "wood") {
		if (tile.wood <= 0) {
			agent.lastText = "这棵树下已经没有能用的枝子。";
			return;
		}
		const n = Math.min(tile.wood, agent.knowledge.includes("stone_tools") ? 2 : 1, 10 - agent.wood);
		if (n <= 0) {
			agent.lastText = "树枝已经扛不动了。";
			return;
		}
		tile.wood -= n;
		agent.wood += n;
		agent.lastText = "折下树枝，扛在肩上。";
	} else {
		if (tile.stone <= 0 || agent.stone >= 6) {
			agent.lastText = agent.stone >= 6 ? "石头已经够用。" : "石头被捡得差不多了。";
			return;
		}
		tile.stone -= 1;
		agent.stone += 1;
		agent.lastText = "捡起一块石头，在手里掂了掂。";
		remember(agent, world.day, "石头也许能做点别的，不只是躺在坡上。", 2, "knowledge");
	}
}
function doRest(world, agent) {
	if ((seasonOf(world.day) === "winter" || world.weather === "storm" || world.weather === "frost") && !isSheltered(world, agent)) {
		const hut = nearestStructure(world, agent, "hut", 40);
		if (hut && (hut.x !== agent.x || hut.y !== agent.y)) {
			stepToward(world, agent, hut.x, hut.y, makeRng(world.rngState ^ agent.hue));
			agent.lastText = "天气不好，往能挡风的地方走。";
			return;
		}
	}
	const sheltered = isSheltered(world, agent);
	agent.energy = clamp(agent.energy + (sheltered ? 34 : 22), 0, 100);
	if (sheltered) agent.health = clamp(agent.health + 3, 0, 100);
	agent.hunger = clamp(agent.hunger + 2, 0, 100);
	agent.lastText = sheltered ? "在挡风的地方歇下来。" : "就地坐下。风还是吹得到。";
}
function doExplore(world, agent, rng) {
	const target = exploreTarget(world, agent, rng);
	if (!target) {
		doRest(world, agent);
		return;
	}
	stepToward(world, agent, target.x, target.y, rng);
	const tile = world.tiles[tileIndex(world, agent.x, agent.y)];
	if (!agent.seenBiomes.includes(tile.biome)) {
		agent.seenBiomes.push(tile.biome);
		const seen = biomeName(tile.biome);
		agent.lastText = `第一次走到这种地方：${seen}。`;
		remember(agent, world.day, `我见过${seen}。以后也许用得上。`, 3, "knowledge");
	} else agent.lastText = "往人比较少去的方向走了走。";
}
function doPlant(world, agent, rng) {
	if (agent.seeds <= 0) {
		agent.lastText = "想种点什么，可没有种子。";
		return;
	}
	const here = world.tiles[tileIndex(world, agent.x, agent.y)];
	if (!plantable(here)) {
		const target = searchNear(world, agent, 7, (t) => plantable(t) ? 6 + t.fertility * 8 : 0);
		if (!target) {
			agent.lastText = "脚下的土不适合把种子埋进去。";
			return;
		}
		stepToward(world, agent, target.x, target.y, rng);
		agent.lastText = "在找一块愿意长东西的土。";
		return;
	}
	if (here.farm > 0 || here.structure !== "none") {
		agent.lastText = "这块地已经有东西了。";
		return;
	}
	agent.seeds -= 1;
	here.farm = 6;
	here.farmOwner = agent.id;
	agent.experiments += 1;
	const known = agent.knowledge.includes("planting");
	agent.lastText = known ? "又把一颗种子按进土里。" : "不知道会不会发芽，还是把种子埋了进去。";
	if (!known) {
		remember(agent, world.day, "我把种子埋进土里了。得等，才能知道这是不是白费。", 3, "event");
		pushNotice(world, `${agent.name}把一颗种子按进了土里。`);
	}
}
function doTend(world, agent) {
	const target = ownOrClaimFarm(world, agent);
	if (!target) {
		agent.lastText = "没有需要照看的苗。";
		return;
	}
	if (agent.x !== target.x || agent.y !== target.y) {
		stepToward(world, agent, target.x, target.y, makeRng(world.rngState + agent.x * 13 + agent.y));
		agent.lastText = "往那块地走。";
		return;
	}
	const tile = world.tiles[tileIndex(world, agent.x, agent.y)];
	if (!tile.farmOwner || !findAgent(world, tile.farmOwner)?.alive) tile.farmOwner = agent.id;
	tile.farm = Math.min(100, tile.farm + 3);
	agent.lastText = "蹲下去看了看苗，把旁边的杂草拨开。";
}
function doBuild(world, agent, rng) {
	if (agent.wood < 6) {
		agent.lastText = "树枝不够，屋子还搭不起来。";
		doGather(world, agent, "wood", rng);
		return;
	}
	const here = world.tiles[tileIndex(world, agent.x, agent.y)];
	if (!buildable(here)) {
		const target = searchNear(world, agent, 6, (t) => buildable(t) ? 4 + t.fertility : 0);
		if (target) {
			stepToward(world, agent, target.x, target.y, rng);
			agent.lastText = "在找一块能把屋子放下的平地。";
		}
		return;
	}
	agent.wood -= 6;
	here.structure = "hut";
	here.structureOwner = agent.id;
	agent.homeX = agent.x;
	agent.homeY = agent.y;
	agent.builds += 1;
	const first = !agent.knowledge.includes("shelter");
	learn(world, agent, "shelter", "discover");
	agent.lastText = "把树枝弯起来，再盖上厚叶子。风小了一点。";
	remember(agent, world.day, "我搭了一个能挡风的地方。以后冷的时候可以回来。", 4, "knowledge");
	if (first && world.firsts.shelter?.agentId === agent.id) pushChronicle(world, {
		title: "第一处遮蔽",
		detail: `${agent.name}用六捆树枝搭起一个低矮的棚。这不是谁教的，是风和夜晚逼出来的。`,
		kind: "discovery",
		agentIds: [agent.id]
	});
	else pushNotice(world, `${agent.name}又搭了一处能住人的地方。`);
	maybeNameSettlement(world, agent);
}
function doStore(world, agent) {
	if (agent.wood < 4) {
		agent.lastText = "想做个放食物的地方，树枝不够。";
		return;
	}
	const here = world.tiles[tileIndex(world, agent.x, agent.y)];
	if (!buildable(here)) {
		agent.lastText = "这里放不下储藏的东西。";
		return;
	}
	agent.wood -= 4;
	here.structure = "store";
	here.structureOwner = agent.id;
	agent.builds += 1;
	const knew = agent.knowledge.includes("storage");
	learn(world, agent, "storage", "discover");
	agent.lastText = "清出一小块地，把能放食物的架子支好。";
	if (!knew && world.firsts.storage?.agentId === agent.id) pushChronicle(world, {
		title: "开始储藏",
		detail: `${agent.name}不再把所有食物都带在身上。多出来的，可以留到更难的日子。`,
		kind: "discovery",
		agentIds: [agent.id]
	});
	else pushNotice(world, `${agent.name}做了一处储藏。`);
}
function doDeposit(world, agent) {
	const target = nearestStructure(world, agent, "store", 8);
	if (!target) {
		agent.lastText = "没有地方可以存放。";
		return;
	}
	if (manhattan(agent.x, agent.y, target.x, target.y) > 1) {
		stepToward(world, agent, target.x, target.y, makeRng(world.rngState ^ 99));
		agent.lastText = "带着多余的食物，往存放的地方走。";
		return;
	}
	if (agent.food < 2) {
		agent.lastText = "自己都不够，先不存了。";
		return;
	}
	agent.food -= 1;
	const tile = world.tiles[tileIndex(world, target.x, target.y)];
	tile.stored += 1;
	agent.lastText = "留下一份食物，以备后面的日子。";
}
function doWithdraw(world, agent) {
	const target = storeWithFood(world, agent);
	if (!target) {
		agent.lastText = "存放处是空的。";
		return;
	}
	if (manhattan(agent.x, agent.y, target.x, target.y) > 0) {
		stepToward(world, agent, target.x, target.y, makeRng(world.rngState ^ 17));
		agent.lastText = "肚子空了，去取以前留下的食物。";
		return;
	}
	const tile = world.tiles[tileIndex(world, target.x, target.y)];
	if (tile.stored <= 0) return;
	tile.stored -= 1;
	agent.food += 1;
	agent.lastText = "从存放处拿了一份吃的。";
}
function doSocial(world, agent, rng) {
	const others = living(world).filter((a) => a.id !== agent.id);
	if (!others.length) {
		agent.lastText = "四周没有别人。";
		return;
	}
	others.sort((a, b) => {
		return manhattan(agent.x, agent.y, a.x, a.y) - (agent.relations[a.id] ?? 0) * .08 - (manhattan(agent.x, agent.y, b.x, b.y) - (agent.relations[b.id] ?? 0) * .08);
	});
	const other = others[0];
	if (manhattan(agent.x, agent.y, other.x, other.y) > 1) {
		stepToward(world, agent, other.x, other.y, rng);
		agent.lastText = `朝${other.name}的方向走。`;
		return;
	}
	const gain = 4 + agent.traits.warmth * 4;
	bump(agent, other, gain);
	bump(other, agent, gain * .8);
	if ((agent.relations[other.id] ?? 0) < gain + 6) {
		remember(agent, world.day, `我认识了${other.name}。`, 3, "person");
		remember(other, world.day, `${agent.name}来跟我说话。`, 2, "person");
	}
	if (agent.hunger > 72 && other.hunger > 72 && agent.traits.generosity < .4 && other.traits.generosity < .45 && rng.chance(.45)) {
		bump(agent, other, -10);
		bump(other, agent, -8);
		agent.lastText = `和${other.name}为了食物争执起来。谁也没让。`;
		other.lastText = `${agent.name}盯着剩下的吃的，话不好听。`;
		pushNotice(world, `${agent.name}和${other.name}为食物起了争执。`);
		remember(agent, world.day, `我和${other.name}吵了一架。肚子空的时候，人会变难。`, 3, "person");
		return;
	}
	if (agent.food >= 2 && other.hunger > agent.hunger + 12 && agent.traits.generosity > .42) {
		agent.food -= 1;
		other.food += 1;
		agent.shares += 1;
		bump(agent, other, 8);
		bump(other, agent, 10);
		agent.lastText = `把一份吃的分给了${other.name}。`;
		other.lastText = `${agent.name}把吃的分给了我。`;
		remember(other, world.day, `${agent.name}在我饿的时候分了食物。`, 4, "person");
		if (world.milestones.share == null) {
			world.milestones.share = world.day;
			pushChronicle(world, {
				title: "第一次分享",
				detail: `${agent.name}没有把食物独留下。${other.name}记住了这件事。`,
				kind: "bond",
				agentIds: [agent.id, other.id]
			});
		} else pushNotice(world, `${agent.name}把食物分给了${other.name}。`);
	} else if (!tryTeach(world, agent, other, rng)) agent.lastText = `和${other.name}说了一会儿话。`;
	if (!agent.partnerId && (agent.relations[other.id] ?? 0) > 36 && agent.traits.warmth > .45) agent.partnerId = other.id;
}
function doCare(world, agent) {
	const child = hungryChild(world, agent) ?? nearestOwnChild(world, agent);
	if (!child) {
		agent.lastText = "想照看孩子，可他们不在身边。";
		return;
	}
	if (manhattan(agent.x, agent.y, child.x, child.y) > 1) {
		stepToward(world, agent, child.x, child.y, makeRng(world.rngState ^ 3));
		agent.lastText = `去找${child.name}。`;
		return;
	}
	bump(agent, child, 3);
	bump(child, agent, 4);
	if (agent.food > 0 && child.hunger > 22) {
		agent.food -= 1;
		child.hunger = clamp(child.hunger - 30, 0, 100);
		child.health = clamp(child.health + 2, 0, 100);
		agent.shares += 1;
		agent.lastText = `喂了${child.name}一点。`;
		child.lastText = `${agent.name}喂了我。`;
		return;
	}
	if (child.hunger > 20 && ageYears(child, world.day) < 5) {
		child.hunger = clamp(child.hunger - 18, 0, 100);
		agent.hunger = clamp(agent.hunger + 4, 0, 100);
		child.health = clamp(child.health + 1, 0, 100);
		agent.lastText = `照看着${child.name}。`;
		child.lastText = `${agent.name}在身边。`;
		return;
	}
	agent.lastText = `在${child.name}旁边待着。`;
}
function doFollow(world, agent) {
	const parent = agent.parentIds.map((id) => findAgent(world, id)).filter((a) => !!a && a.alive).sort((a, b) => manhattan(agent.x, agent.y, a.x, a.y) - manhattan(agent.x, agent.y, b.x, b.y))[0];
	if (!parent) {
		doRest(world, agent);
		agent.lastText = "身边没有熟悉的人，只好待着。";
		return;
	}
	if (manhattan(agent.x, agent.y, parent.x, parent.y) > 1) {
		stepToward(world, agent, parent.x, parent.y, makeRng(world.rngState ^ 11));
		agent.lastText = `跟着${parent.name}。`;
	} else {
		agent.energy = clamp(agent.energy + 8, 0, 100);
		agent.lastText = `待在${parent.name}身边，看他们做事。`;
	}
}
function doCraft(world, agent) {
	if (agent.stone < 2 || agent.wood < 1) {
		agent.lastText = "想做工具，材料还不够。";
		return;
	}
	if (agent.knowledge.includes("stone_tools")) {
		agent.lastText = "已经有一件能用的石器。";
		return;
	}
	agent.stone -= 2;
	agent.wood -= 1;
	agent.experiments += 1;
	learn(world, agent, "stone_tools", "discover");
	agent.lastText = "石片绑上木柄之后，砍和挖都轻了一些。";
	remember(agent, world.day, "石头绑在木头上，就变成了手的延伸。", 4, "knowledge");
	if (world.firsts.stone_tools?.agentId === agent.id) pushChronicle(world, {
		title: "第一件石器",
		detail: `${agent.name}把石片绑到木柄上。采集不再只靠手。`,
		kind: "discovery",
		agentIds: [agent.id]
	});
}
function maybeLearnEdible(world, agent) {
	if (agent.knowledge.includes("edible")) return;
	const p = .18 + agent.traits.curiosity * .55 + Math.min(.3, agent.meals * .08);
	if (!makeRng((world.rngState ^ agent.hue ^ agent.meals) >>> 0).chance(p) && agent.meals < 4) {
		remember(agent, world.day, "我吃了一种野生的东西。还不敢确定下次能不能再吃。", 2, "event");
		return;
	}
	learn(world, agent, "edible", "discover");
	remember(agent, world.day, "这些野生的果实和叶子确实能吃。我可以告诉别人，也可以自己记住。", 4, "knowledge");
	if (world.firsts.edible?.agentId === agent.id) pushChronicle(world, {
		title: "确认能吃",
		detail: `${agent.name}吃下野生的果实，肚子不再继续发空。这件事一旦被记住，就可以传给别人。`,
		kind: "discovery",
		agentIds: [agent.id]
	});
	else pushNotice(world, `${agent.name}确认了哪些植物能吃。`);
}
function learn(world, agent, id, via) {
	if (agent.knowledge.includes(id)) return;
	agent.knowledge.push(id);
	if (via === "discover" && !world.firsts[id]) world.firsts[id] = {
		agentId: agent.id,
		day: world.day
	};
}
function tryTeach(world, teacher, pupil, rng) {
	if ((teacher.relations[pupil.id] ?? 0) < 10 && teacher.traits.warmth < .75) return false;
	const unknown = KNOWLEDGE_ORDER.filter((k) => teacher.knowledge.includes(k) && !pupil.knowledge.includes(k));
	if (!unknown.length) return false;
	const kid = ageYears(pupil, world.day) < 16 ? .18 : 0;
	const chance = .22 + teacher.traits.warmth * .2 + pupil.traits.curiosity * .28 + teacher.traits.diligence * .1 + kid;
	if (!rng.chance(chance)) return false;
	const k = unknown[0];
	learn(world, pupil, k, "teach");
	teacher.taught += 1;
	const label = KNOWLEDGE[k].name;
	teacher.lastText = `把「${label}」讲给了${pupil.name}。`;
	pupil.lastText = `${teacher.name}教了我：${label}。`;
	remember(pupil, world.day, `${teacher.name}教我「${label}」。${KNOWLEDGE[k].blurb}`, 4, "knowledge");
	remember(teacher, world.day, `我把「${label}」教给了${pupil.name}。`, 2, "person");
	pushNotice(world, `${teacher.name}把「${label}」教给了${pupil.name}。`);
	bump(teacher, pupil, 5);
	bump(pupil, teacher, 6);
	return true;
}
function applyNeeds(world, agent) {
	const season = seasonOf(world.day);
	const y = ageYears(agent, world.day);
	let hungerGain = 5.1;
	if (season === "winter") hungerGain += 2.6;
	if (world.weather === "storm") hungerGain += 1;
	if (world.weather === "drought") hungerGain += .8;
	if (y < 3) hungerGain *= .42;
	else if (y < 6) hungerGain *= .68;
	else if (y > 66) hungerGain += 1;
	agent.hunger = clamp(agent.hunger + hungerGain, 0, 100);
	let energyLoss = 4.5;
	if (season === "winter") energyLoss += 2.5;
	if (world.weather === "storm") energyLoss += 2;
	if (y > 62) energyLoss += 1.6;
	agent.energy = clamp(agent.energy - energyLoss, 0, 100);
	let cause = null;
	if (agent.hunger >= 98) {
		agent.health -= 10;
		cause = "饥饿";
	} else if (agent.hunger > 88) {
		agent.health -= 4;
		cause = "饥饿";
	}
	const sheltered = isSheltered(world, agent);
	if (season === "winter" && !sheltered && y >= 4) {
		agent.health -= world.weather === "frost" ? 1.6 : .7;
		agent.energy = clamp(agent.energy - 1.2, 0, 100);
		cause = "寒冬";
	}
	if (world.weather === "storm" && !sheltered && y >= 6) {
		agent.health -= .65;
		cause = cause ?? "风暴";
	}
	if (y > 80) {
		agent.health -= 1.8;
		cause = "年老";
	} else if (y > 70) {
		agent.health -= .45;
		cause = cause ?? "年老";
	}
	if (agent.energy < 8) {
		agent.health -= 2;
		cause = cause ?? "衰竭";
	}
	if (agent.hunger < 40 && agent.energy > 50) agent.health = clamp(agent.health + 2.4, 0, 100);
	agent.health = clamp(agent.health, 0, 100);
	if (agent.health <= 0) return cause ?? "衰竭";
	return null;
}
function die(world, agent, cause) {
	agent.alive = false;
	agent.deathDay = world.day;
	agent.deathCause = cause;
	agent.goal = "已停下";
	agent.lastText = `因为${cause}，停止了呼吸。`;
	agent.bearing = void 0;
	if (world.milestones.death == null) world.milestones.death = world.day;
	pushChronicle(world, {
		title: `${agent.name}去世`,
		detail: `${agent.name}在${dateParts(world.day).label}离开，原因是${cause}。${agent.knowledge.length ? `留下的本事：${agent.knowledge.map((k) => KNOWLEDGE[k].name).join("、")}。` : "还没来得及把什么本事传下去。"}`,
		kind: "life",
		agentIds: [
			agent.id,
			...agent.childrenIds,
			...agent.parentIds
		]
	});
	for (const other of living(world)) {
		const bond = other.relations[agent.id] ?? 0;
		if (bond > 20 || other.parentIds.includes(agent.id) || agent.parentIds.includes(other.id) || other.partnerId === agent.id) {
			remember(other, world.day, `${agent.name}不在了。因为${cause}。`, bond > 40 ? 5 : 3, "person");
			other.health = clamp(other.health - (bond > 40 ? 4 : 1), 1, 100);
		}
	}
	if (agent.isPlayer) endPlayerLife(world, agent, cause);
}
function endPlayerLife(world, agent, cause) {
	const years = Math.max(0, Math.floor(ageYears(agent, world.day)));
	const summary = `${agent.name}活了${years}年，死于${cause}。${agent.knowledge.length ? `学会过${agent.knowledge.map((k) => KNOWLEDGE[k].name).join("、")}。` : "没有留下明确的技艺。"}${agent.childrenIds.length ? `有${agent.childrenIds.length}个孩子。` : "没有孩子。"}`;
	world.pastLives.push({
		name: agent.name,
		birthDay: agent.birthDay,
		deathDay: world.day,
		cause,
		summary
	});
	world.lifeLog.push({
		day: world.day,
		text: `你的这一生结束了。${summary}世界还在。`
	});
	world.playerPhase = "ended";
	pushNotice(world, `你所过的那一生结束了。${agent.name}死于${cause}。`);
}
function conceive(world, rng) {
	if (world.day < world.nextBirthDay) return;
	const pop = living(world).length;
	if (pop >= 12 || pop < 2) return;
	const adults = living(world).filter((a) => {
		const y = ageYears(a, world.day);
		return y >= 18 && y <= 46 && a.health > 48 && a.hunger < 78 && !a.bearing && world.day - a.lastBirth > 220;
	});
	if (glance(world).huts < 1) return;
	for (let i = 0; i < adults.length; i++) for (let j = i + 1; j < adults.length; j++) {
		const a = adults[i];
		const b = adults[j];
		const bond = ((a.relations[b.id] ?? 0) + (b.relations[a.id] ?? 0)) / 2;
		if (bond < 48) continue;
		if (manhattan(a.x, a.y, b.x, b.y) > 2) continue;
		if (a.food + b.food < 2) continue;
		const chance = .012 + (bond - 48) * 4e-4;
		if (!rng.chance(chance)) continue;
		const bearer = rng.chance(.5) ? a : b;
		const mate = bearer === a ? b : a;
		bearer.bearing = {
			withId: mate.id,
			due: world.day + 70
		};
		bearer.partnerId = mate.id;
		mate.partnerId = bearer.id;
		bearer.lastText = "身体里有了变化。一个新的生命在靠近。";
		remember(bearer, world.day, `我和${mate.name}将有一个孩子。`, 5, "event");
		remember(mate, world.day, `${bearer.name}告诉我，孩子要来了。`, 5, "event");
		pushNotice(world, `${bearer.name}与${mate.name}等待一个孩子。`);
		if (world.playerPhase === "waiting") world.lifeLog.push({
			day: world.day,
			text: `你感觉到一次降生正在成形。父母会是${bearer.name}与${mate.name}。你还不能选择他们。`
		});
		return;
	}
}
function deliver(world, rng) {
	for (const bearer of world.agents) {
		if (!bearer.alive || !bearer.bearing) continue;
		if (bearer.health < 18) {
			pushChronicle(world, {
				title: "孩子没能出生",
				detail: `${bearer.name}太虚弱了。那个还没来得及落地的生命停下了。`,
				kind: "life",
				agentIds: [bearer.id, bearer.bearing.withId]
			});
			bearer.bearing = void 0;
			continue;
		}
		if (world.day < bearer.bearing.due) continue;
		const mate = findAgent(world, bearer.bearing.withId);
		const surname = rng.chance(.5) || !mate ? bearer.surname : mate.surname;
		const given = unusedGiven(world, rng.next);
		const traits = mixTraits(bearer, mate, rng);
		const child = makeAgent({
			id: `p${world.nextId++}`,
			surname,
			given,
			sex: rng.chance(.5) ? "f" : "m",
			traits,
			birthDay: world.day,
			x: bearer.x,
			y: bearer.y,
			hue: world.nextId * 47 % 360,
			hunger: 18,
			energy: 70,
			health: 86,
			parentIds: mate ? [bearer.id, mate.id] : [bearer.id],
			line: "世界先是温度，然后才是人脸。"
		});
		child.memories[0].day = world.day;
		world.agents.push(child);
		bearer.childrenIds.push(child.id);
		bearer.lastBirth = world.day;
		bearer.bearing = void 0;
		bearer.hunger = clamp(bearer.hunger + 8, 0, 100);
		if (mate?.alive) {
			mate.childrenIds.push(child.id);
			mate.lastBirth = world.day;
			bump(bearer, mate, 6);
			bump(mate, bearer, 6);
		}
		const parents = mate?.alive ? `${bearer.name}与${mate.name}` : bearer.name;
		if (world.milestones.birth == null) {
			world.milestones.birth = world.day;
			pushChronicle(world, {
				title: "新的生命",
				detail: `${child.name}出生了。父母是${parents}。这个孩子不是任何人的复制，只是从他们的日子里来。`,
				kind: "life",
				agentIds: [
					child.id,
					bearer.id,
					...mate ? [mate.id] : []
				]
			});
		} else pushChronicle(world, {
			title: `${child.name}出生`,
			detail: `${parents}的孩子${child.name}来到世界上。`,
			kind: "life",
			agentIds: [
				child.id,
				bearer.id,
				...mate ? [mate.id] : []
			]
		});
		remember(bearer, world.day, `${child.name}出生了。`, 5, "person");
		if (mate) remember(mate, world.day, `${child.name}出生了。`, 5, "person");
		world.nextBirthDay = world.day + 40;
		if (world.playerPhase === "waiting") incarnate(world, child, true);
	}
}
function mixTraits(a, b, rng) {
	const keys = [
		"curiosity",
		"caution",
		"warmth",
		"diligence",
		"generosity"
	];
	const traits = { ...a.traits };
	for (const k of keys) traits[k] = clamp((b ? (a.traits[k] + b.traits[k]) / 2 : a.traits[k]) + (rng.next() - .5) * .55, .12, .94);
	return traits;
}
function incarnate(world, child, fromWaiting) {
	for (const a of world.agents) a.isPlayer = false;
	child.isPlayer = true;
	world.playerId = child.id;
	world.playerPhase = "living";
	world.playerIntent = "kin";
	world.playerOverride = null;
	const parents = child.parentIds.map((id) => findAgent(world, id)?.name).filter(Boolean);
	const who = parents.length ? parents.join("与") : "这个世界";
	const text = fromWaiting ? `你出生了，成了${child.name}。你没有挑选${who}，是这次降生选中了你。` : `你落入已经出生的${child.name}。父母是${who}。上一世的记忆没有跟着你。`;
	world.lifeLog.push({
		day: world.day,
		text
	});
	pushNotice(world, `有一个意识落入了${child.name}的生命。`);
}
function maybeVignette(world, rng) {
	if (world.playerPhase !== "living" || !world.playerId) return;
	const player = findAgent(world, world.playerId);
	if (!player?.alive) return;
	if (ageYears(player, world.day) >= 7) return;
	const bucket = Math.floor(world.day / 40);
	if (bucket === world.lastVignetteBucket) return;
	world.lastVignetteBucket = bucket;
	const near = living(world).filter((a) => a.id !== player.id && manhattan(a.x, a.y, player.x, player.y) <= 3).slice(0, 2);
	const lines = [
		near[0] ? `你看见${near[0].name}。${near[0].lastText}` : "你听见风穿过草。",
		world.weather === "rain" ? "雨声比人声大。有人把你往干燥的地方挪了挪。" : "",
		world.weather === "frost" ? "冷贴着皮肤。你还不知道这叫冬天。" : "",
		player.hunger > 55 ? "肚子发空。你哭了一会儿，不知道该找谁。" : "你不饿的时候，世界是软的。",
		near[1] ? `${near[1].name}的声音你开始认得。` : ""
	].filter(Boolean);
	world.lifeLog.push({
		day: world.day,
		text: rng.pick(lines.length ? lines : ["你还很小。"])
	});
	if (world.lifeLog.length > 48) world.lifeLog.shift();
}
function grow(world, rng) {
	const season = seasonOf(world.day);
	for (let i = 0; i < world.tiles.length; i++) {
		const t = world.tiles[i];
		if (t.biome === "water") continue;
		let g = season === "spring" ? 1.7 : season === "summer" ? 1.25 : season === "autumn" ? .45 : -.15;
		if (world.weather === "rain") g += .7;
		if (world.weather === "drought") g -= 1.15;
		if (world.weather === "storm") g += .25;
		if (t.biome === "forest") {
			g *= .7;
			if (rng.chance(.35)) t.wood = Math.min(24, t.wood + .15);
		}
		if (t.biome === "hill") g *= .35;
		if (t.biome === "sand") g *= .4;
		t.plants = clamp(t.plants + g * (.45 + t.fertility), 0, 100);
		if (t.farm > 0) {
			const established = t.farm > 28;
			let fg = (season === "winter" ? .15 : 1.45) * (.45 + t.fertility);
			if (world.weather === "rain") fg *= 1.25;
			if (world.weather === "drought") fg *= .45;
			if (!established && (season === "winter" || world.weather === "drought") && rng.chance(.08)) {
				t.farm = 0;
				const owner = findAgent(world, t.farmOwner);
				if (owner?.alive) {
					owner.lastText = "埋下去的种子没有长出来。";
					remember(owner, world.day, "那颗种子没能发芽。土、水或者季节，总有一样不答应。", 3, "event");
					pushNotice(world, `${owner.name}的种子没有发芽。`);
				}
				continue;
			}
			t.farm = Math.min(100, t.farm + fg);
			if (t.farm >= 100) harvest(world, t, i);
		}
	}
}
function harvest(world, tile, _index) {
	const owner = findAgent(world, tile.farmOwner);
	const yieldFood = 3 + Math.round(tile.fertility * 3);
	const seeds = 1 + (tile.fertility > .55 ? 1 : 0);
	if (owner?.alive) {
		addFood(owner, tile, yieldFood);
		owner.seeds = Math.min(12, owner.seeds + seeds);
		owner.harvests += 1;
		const knew = owner.knowledge.includes("planting");
		learn(world, owner, "planting", "discover");
		if (!owner.knowledge.includes("edible")) learn(world, owner, "edible", "discover");
		owner.lastText = "地里的东西成熟了，比乱跑摘到的更齐。";
		remember(owner, world.day, "种子埋下去之后，真的长出来了，而且能吃。", 5, "knowledge");
		if (!knew && world.firsts.planting?.agentId === owner.id) pushChronicle(world, {
			title: "第一次收获",
			detail: `${owner.name}等到了自己埋下的种子长成食物。播种从此不再只是猜想。`,
			kind: "discovery",
			agentIds: [owner.id]
		});
		else pushNotice(world, `${owner.name}收了一块地。`);
	} else tile.plants = clamp(tile.plants + 24, 0, 100);
	tile.farm = 0;
	delete tile.farmOwner;
}
function tickWeather(world, rng) {
	world.weatherLeft -= 1;
	if (world.weatherLeft > 0) return;
	const season = seasonOf(world.day);
	const roll = rng.next();
	if (season === "winter") world.weather = roll < .28 ? "frost" : roll < .55 ? "clear" : roll < .8 ? "storm" : "rain";
	else if (season === "summer") world.weather = roll < .18 ? "drought" : roll < .55 ? "clear" : roll < .85 ? "rain" : "storm";
	else world.weather = roll < .4 ? "clear" : roll < .75 ? "rain" : roll < .92 ? "storm" : "clear";
	world.weatherLeft = 3 + rng.int(5);
	if (world.weather === "storm") pushNotice(world, "风暴经过，没处躲的人几乎做不成事。");
	else if (world.weather === "frost" || world.weather === "drought") {
		const title = world.weather === "frost" ? "霜" : "旱";
		if (!world.chronicle.slice(-8).some((c) => c.title === title && world.day - c.day < 100)) pushChronicle(world, {
			title,
			detail: world.weather === "frost" ? "霜盖住了地面。没有屋子的人会在夜里失去体温。" : "好几天没有像样的雨。新埋下的种子最容易死。",
			kind: "crisis",
			agentIds: []
		});
	}
}
function maybeNameSettlement(world, agent) {
	if (world.settlement) return;
	const huts = [];
	world.tiles.forEach((t, i) => {
		if (t.structure === "hut") huts.push({
			x: i % world.width,
			y: Math.floor(i / world.width)
		});
	});
	if (huts.length < 2) return;
	let clustered = false;
	for (let i = 0; i < huts.length && !clustered; i++) for (let j = i + 1; j < huts.length; j++) if (manhattan(huts[i].x, huts[i].y, huts[j].x, huts[j].y) <= 6) clustered = true;
	if (!clustered) return;
	const name = SETTLEMENTS[world.seed % SETTLEMENTS.length];
	world.settlement = {
		name,
		x: huts[0].x,
		y: huts[0].y
	};
	world.milestones.settlement = world.day;
	pushChronicle(world, {
		title: `人们叫它「${name}」`,
		detail: `两处能挡风的地方靠得够近，${agent.name}和其他人开始用一个名字称呼这里。它还不是城，只是有人打算留下。`,
		kind: "settlement",
		agentIds: [agent.id]
	});
}
function searchNear(world, agent, radius, score) {
	const qx = [agent.x];
	const qy = [agent.y];
	const qd = [0];
	const seen = /* @__PURE__ */ new Set([`${agent.x},${agent.y}`]);
	let best = null;
	let bestS = 0;
	for (let i = 0; i < qx.length; i++) {
		const x = qx[i];
		const y = qy[i];
		const d = qd[i];
		const s = score(world.tiles[tileIndex(world, x, y)], d);
		if (s > bestS) {
			bestS = s;
			best = {
				x,
				y
			};
		}
		if (d >= radius) continue;
		for (const [dx, dy] of DIRS) {
			const nx = x + dx;
			const ny = y + dy;
			const key = `${nx},${ny}`;
			if (seen.has(key) || !passable(world, nx, ny)) continue;
			seen.add(key);
			qx.push(nx);
			qy.push(ny);
			qd.push(d + 1);
		}
	}
	return best;
}
function exploreTarget(world, agent, rng) {
	return searchNear(world, agent, 8, (t, d) => 6 - Math.min(6, t.traffic) + d * .2 + rng.next() * .4);
}
function stepToward(world, agent, tx, ty, rng) {
	if (agent.x === tx && agent.y === ty) return false;
	const start = `${agent.x},${agent.y}`;
	const goal = `${tx},${ty}`;
	const prev = /* @__PURE__ */ new Map();
	const q = [start];
	prev.set(start, "");
	let found = "";
	for (let i = 0; i < q.length && !found; i++) {
		const cur = q[i];
		const [x, y] = cur.split(",").map(Number);
		for (const [dx, dy] of DIRS) {
			const nx = x + dx;
			const ny = y + dy;
			if (!passable(world, nx, ny)) continue;
			const key = `${nx},${ny}`;
			if (prev.has(key)) continue;
			prev.set(key, cur);
			q.push(key);
			if (key === goal) {
				found = key;
				break;
			}
		}
	}
	if (!found) {
		const options = DIRS.map(([dx, dy]) => ({
			x: agent.x + dx,
			y: agent.y + dy
		})).filter((p) => passable(world, p.x, p.y));
		if (!options.length) return false;
		const pick = options[rng.int(options.length)];
		agent.x = pick.x;
		agent.y = pick.y;
	} else {
		let cur = found;
		let parent = prev.get(cur) ?? "";
		while (parent && parent !== start) {
			cur = parent;
			parent = prev.get(cur) ?? "";
		}
		const [nx, ny] = cur.split(",").map(Number);
		agent.x = nx;
		agent.y = ny;
	}
	world.tiles[tileIndex(world, agent.x, agent.y)].traffic += 1;
	agent.steps += 1;
	const biome = world.tiles[tileIndex(world, agent.x, agent.y)].biome;
	if (!agent.seenBiomes.includes(biome)) agent.seenBiomes.push(biome);
	return true;
}
function addFood(agent, tile, amount) {
	const room = Math.max(0, CARRY_FOOD - agent.food);
	const keep = Math.min(room, amount);
	agent.food += keep;
	const left = amount - keep;
	if (left > 0 && tile.structure === "store") tile.stored = Math.min(48, tile.stored + left);
}
function mustFeed(world, agent) {
	const child = [...agent.childrenIds].map((id) => findAgent(world, id)).filter((c) => !!c && c.alive && ageYears(c, world.day) < 8).sort((a, b) => b.hunger - a.hunger)[0];
	if (!child || child.hunger < 46) return false;
	const young = ageYears(child, world.day) < 5;
	if (agent.food <= 0 && !young) return false;
	return child.hunger > 58 || agent.traits.warmth + agent.traits.generosity > .75;
}
function countStructures(world, kind) {
	let n = 0;
	for (const t of world.tiles) if (t.structure === kind) n++;
	return n;
}
function isSheltered(world, agent) {
	for (let y = agent.y - 1; y <= agent.y + 1; y++) for (let x = agent.x - 1; x <= agent.x + 1; x++) {
		if (!inBounds(world, x, y)) continue;
		if (world.tiles[tileIndex(world, x, y)].structure === "hut") return true;
	}
	return false;
}
function nearestStructure(world, agent, kind, radius) {
	let best = null;
	for (let y = agent.y - radius; y <= agent.y + radius; y++) for (let x = agent.x - radius; x <= agent.x + radius; x++) {
		if (!inBounds(world, x, y)) continue;
		if (world.tiles[tileIndex(world, x, y)].structure !== kind) continue;
		const d = manhattan(agent.x, agent.y, x, y);
		if (!best || d < best.d) best = {
			x,
			y,
			d
		};
	}
	return best;
}
function storeWithFood(world, agent) {
	let best = null;
	for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) {
		if (world.tiles[tileIndex(world, x, y)].stored <= 0) continue;
		const d = manhattan(agent.x, agent.y, x, y);
		if (d > 8) continue;
		if (!best || d < best.d) best = {
			x,
			y,
			d
		};
	}
	return best;
}
function plantable(t) {
	return t.structure === "none" && t.farm === 0 && t.fertility >= .38 && (t.biome === "grass" || t.biome === "wet" || t.biome === "forest");
}
function buildable(t) {
	return t.structure === "none" && t.biome !== "water" && t.biome !== "hill";
}
function canPlantTileNear(world, agent) {
	const here = world.tiles[tileIndex(world, agent.x, agent.y)];
	if (plantable(here) || here.farm === 0) {
		if (here.fertility >= .38 && here.biome !== "water" && here.biome !== "hill" && here.structure === "none" && here.farm === 0) return true;
	}
	return !!searchNear(world, agent, 6, (t) => plantable(t) ? t.fertility : 0);
}
function ownOrClaimFarm(world, agent) {
	let best = null;
	for (let y = agent.y - 8; y <= agent.y + 8; y++) for (let x = agent.x - 8; x <= agent.x + 8; x++) {
		if (!inBounds(world, x, y)) continue;
		const t = world.tiles[tileIndex(world, x, y)];
		if (t.farm <= 0) continue;
		const owner = findAgent(world, t.farmOwner);
		if (!(t.farmOwner === agent.id || !owner?.alive)) continue;
		const d = manhattan(agent.x, agent.y, x, y);
		if (!best || d < best.d) best = {
			x,
			y,
			d
		};
	}
	return best;
}
function hungryChild(world, agent) {
	let best = null;
	for (const id of agent.childrenIds) {
		const c = findAgent(world, id);
		if (!c?.alive) continue;
		if (ageYears(c, world.day) > 6) continue;
		if (c.hunger < 30 && manhattan(agent.x, agent.y, c.x, c.y) > 4) continue;
		if (!best || c.hunger > best.hunger) best = c;
	}
	return best;
}
function nearestOwnChild(world, agent) {
	let best = null;
	let d = Infinity;
	for (const id of agent.childrenIds) {
		const c = findAgent(world, id);
		if (!c?.alive || ageYears(c, world.day) > 6) continue;
		const dist = manhattan(agent.x, agent.y, c.x, c.y);
		if (dist < d) {
			d = dist;
			best = c;
		}
	}
	return best;
}
function remember(agent, day, text, importance, kind) {
	if (agent.memories.some((m) => m.text === text)) return;
	agent.memories.push({
		day,
		text,
		importance,
		kind
	});
	if (agent.memories.length > 16) {
		let idx = 0;
		for (let i = 1; i < agent.memories.length; i++) {
			const m = agent.memories[i];
			const b = agent.memories[idx];
			if (m.importance < b.importance || m.importance === b.importance && m.day < b.day) idx = i;
		}
		agent.memories.splice(idx, 1);
	}
}
function bump(a, b, n) {
	a.relations[b.id] = clamp((a.relations[b.id] ?? 0) + n, -40, 100);
}
function biomeName(b) {
	switch (b) {
		case "grass": return "开阔的草地";
		case "forest": return "林地";
		case "water": return "河";
		case "hill": return "坡地";
		case "wet": return "水边的湿地";
		case "sand": return "干而硬的地";
	}
}
function topBonds(world, agent) {
	const rows = [];
	const people = agent ? [agent] : living(world);
	for (const a of people) for (const [id, n] of Object.entries(a.relations)) {
		if (n < 8) continue;
		const b = findAgent(world, id);
		if (!b) continue;
		if (!agent && a.id > b.id) continue;
		rows.push({
			a,
			b,
			n
		});
	}
	rows.sort((p, q) => q.n - p.n);
	return rows.slice(0, 12);
}
function commit(world) {
	return {
		...world,
		tiles: world.tiles,
		agents: world.agents.slice()
	};
}
var useGame = create((set, get) => ({
	world: null,
	booted: false,
	speed: 1,
	tab: "scene",
	selectedId: null,
	focusTick: 0,
	choosing: false,
	boot: () => {
		if (get().booted) return;
		const world = loadWorld() ?? createWorld(Date.now() % 99991 + 3);
		set({
			world,
			booted: true,
			selectedId: world.playerId ?? living(world)[0]?.id ?? null
		});
	},
	step: (n) => {
		const world = get().world;
		if (!world || n <= 0) return;
		stepDays(world, n);
		const extinct = living(world).length === 0;
		set({
			world: commit(world),
			speed: extinct ? 0 : get().speed
		});
	},
	setSpeed: (speed) => set({ speed }),
	select: (id, focus) => {
		set({
			selectedId: id,
			tab: typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches && id ? "person" : get().tab,
			focusTick: focus ? get().focusTick + 1 : get().focusTick
		});
	},
	setTab: (tab) => set({ tab }),
	setIntent: (intent) => {
		const world = get().world;
		if (!world) return;
		world.playerIntent = intent;
		set({ world: commit(world) });
	},
	queueAct: (act) => {
		const world = get().world;
		if (!world) return;
		world.playerOverride = act;
		if (get().speed === 0) stepDays(world, 1);
		set({
			world: commit(world),
			choosing: false
		});
	},
	waitBirth: () => {
		const world = get().world;
		if (!world) return;
		if (world.playerPhase === "living") {
			if (findAgent(world, world.playerId)?.alive) return;
		}
		world.playerPhase = "waiting";
		world.lifeLog.push({
			day: world.day,
			text: "你在世界边缘等待。下一次出生，会是你。你不能挑选父母。"
		});
		set({
			world: commit(world),
			tab: "life"
		});
	},
	cancelWait: () => {
		const world = get().world;
		if (!world || world.playerPhase !== "waiting") return;
		world.playerPhase = world.pastLives.length ? "ended" : "observer";
		set({ world: commit(world) });
	},
	enterInfant: (id) => {
		const world = get().world;
		if (!world) return;
		const child = findAgent(world, id);
		if (!child?.alive || child.isPlayer) return;
		if (ageYears(child, world.day) >= 1) return;
		if (findAgent(world, world.playerId)?.alive && world.playerPhase === "living") return;
		incarnate(world, child, false);
		set({
			world: commit(world),
			selectedId: child.id,
			tab: "life"
		});
	},
	backToWatching: () => {
		const world = get().world;
		if (!world || world.playerPhase === "living") return;
		world.playerPhase = "observer";
		set({
			world: commit(world),
			tab: "scene"
		});
	},
	newWorld: (seed) => {
		const world = createWorld(seed);
		saveWorld(world);
		set({
			world,
			selectedId: living(world)[0]?.id ?? null,
			speed: 1,
			tab: "scene",
			choosing: false,
			focusTick: get().focusTick + 1
		});
	},
	setChoosing: (choosing) => set({ choosing })
}));
var GRASS = [
	"#6d8c4c",
	"#7c9a56",
	"#628445",
	"#88a25f"
];
var FOREST = [
	"#2f4c30",
	"#29462c",
	"#385838"
];
var HILL = [
	"#a58b66",
	"#967d5b",
	"#b39974"
];
var WET = [
	"#4d7660",
	"#3e6754",
	"#5b8670"
];
var SAND = ["#c6b48a", "#b5a278"];
function fitCamera(viewW, viewH, world) {
	const zx = (viewW - 40) / (world.width * 36);
	const zy = (viewH - 40) / (world.height * 36);
	const zoom = Math.max(.42, Math.min(zx, zy, 2.4));
	const mapW = world.width * 36 * zoom;
	const mapH = world.height * 36 * zoom;
	return {
		zoom,
		x: (viewW - mapW) / 2,
		y: (viewH - mapH) / 2
	};
}
function drawWorld(ctx, world, cam, viewW, viewH, selectedId, time, names) {
	ctx.clearRect(0, 0, viewW, viewH);
	const size = 36 * cam.zoom;
	const season = seasonOf(world.day);
	for (let y = 0; y < world.height; y++) for (let x = 0; x < world.width; x++) {
		const px = cam.x + x * size;
		const py = cam.y + y * size;
		if (px > viewW || py > viewH || px + size < 0 || py + size < 0) continue;
		const t = world.tiles[y * world.width + x];
		const n = hash2(x, y, world.seed);
		ctx.fillStyle = biomeFill(t.biome, n);
		ctx.fillRect(px, py, size + .5, size + .5);
		if (t.biome === "water") drawWater(ctx, px, py, size, time, x, y);
		else if (t.biome === "forest") drawTrees(ctx, px, py, size, n);
		else if (t.biome === "grass" || t.biome === "wet") drawTufts(ctx, px, py, size, n, t.plants);
		else if (t.biome === "hill") drawHill(ctx, px, py, size, n, t.stone);
		if (t.traffic > 2.2 && t.biome !== "water") {
			ctx.fillStyle = `rgba(92, 68, 40, ${Math.min(.38, t.traffic / 28)})`;
			ctx.fillRect(px + size * .28, py + size * .42, size * .44, size * .16);
		}
		if (t.farm > 0) drawFarm(ctx, px, py, size, t.farm);
		if (t.structure === "hut") drawHut(ctx, px, py, size);
		if (t.structure === "store") drawStore(ctx, px, py, size, t.stored);
	}
	if (season === "winter") {
		ctx.fillStyle = "rgba(150, 176, 196, 0.16)";
		ctx.fillRect(cam.x, cam.y, world.width * size, world.height * size);
	} else if (season === "autumn") {
		ctx.fillStyle = "rgba(176, 112, 48, 0.08)";
		ctx.fillRect(cam.x, cam.y, world.width * size, world.height * size);
	}
	for (const agent of world.agents) {
		if (agent.alive) continue;
		const p = agentPoint(agent, cam, size);
		drawGrave(ctx, p.x, p.y);
	}
	const living = world.agents.filter((a) => a.alive);
	for (const agent of living) {
		const p = agentPoint(agent, cam, size);
		drawPerson(ctx, agent, p.x, p.y, world.day, agent.id === selectedId, time);
	}
	if (names && size >= 20) {
		ctx.font = `${Math.max(10, Math.min(13, size * .34))}px "Noto Sans SC", sans-serif`;
		ctx.textAlign = "center";
		ctx.textBaseline = "top";
		for (const agent of living) {
			if (!selectedId && size < 26 && living.length > 8) continue;
			if (selectedId && agent.id !== selectedId && size < 30) continue;
			const p = agentPoint(agent, cam, size);
			const label = agent.name;
			ctx.lineWidth = 3;
			ctx.strokeStyle = "rgba(20, 17, 14, 0.75)";
			ctx.strokeText(label, p.x, p.y + size * .22);
			ctx.fillStyle = agent.id === selectedId ? "#f3ecdf" : "#e7dcc8";
			ctx.fillText(label, p.x, p.y + size * .22);
		}
	}
	if (world.weather === "rain" || world.weather === "storm") {
		ctx.strokeStyle = world.weather === "storm" ? "rgba(214, 226, 234, 0.35)" : "rgba(214, 226, 234, 0.22)";
		ctx.lineWidth = 1;
		const drops = world.weather === "storm" ? 70 : 36;
		for (let i = 0; i < drops; i++) {
			const rx = (i * 127 + time * .35) % viewW;
			const ry = (i * 89 + time * .55) % viewH;
			ctx.beginPath();
			ctx.moveTo(rx, ry);
			ctx.lineTo(rx - 3, ry + 10);
			ctx.stroke();
		}
	} else if (world.weather === "frost") {
		ctx.fillStyle = "rgba(240, 246, 250, 0.45)";
		for (let i = 0; i < 40; i++) {
			const rx = (hash2(i, 1, 9) * viewW + time * .02) % viewW;
			const ry = hash2(i, 2, 9) * viewH % viewH;
			ctx.fillRect(rx, ry, 1.5, 1.5);
		}
	}
	ctx.strokeStyle = "rgba(243, 236, 223, 0.18)";
	ctx.lineWidth = 1;
	ctx.strokeRect(cam.x + .5, cam.y + .5, world.width * size - 1, world.height * size - 1);
}
function biomeFill(biome, n) {
	if (biome === "grass") return GRASS[Math.floor(n * GRASS.length) % GRASS.length];
	if (biome === "forest") return FOREST[Math.floor(n * FOREST.length) % FOREST.length];
	if (biome === "hill") return HILL[Math.floor(n * HILL.length) % HILL.length];
	if (biome === "wet") return WET[Math.floor(n * WET.length) % WET.length];
	if (biome === "sand") return SAND[Math.floor(n * 2) % 2];
	return "#2a6e78";
}
function drawWater(ctx, x, y, size, time, tx, ty) {
	ctx.fillStyle = "#246872";
	ctx.fillRect(x, y, size + .5, size + .5);
	ctx.strokeStyle = "rgba(198, 230, 226, 0.28)";
	ctx.lineWidth = 1;
	for (let i = 0; i < 3; i++) {
		const yy = y + (time * .03 + i * size * .28 + tx * 5 + ty) % size;
		ctx.beginPath();
		ctx.moveTo(x + 2, yy);
		ctx.lineTo(x + size - 2, yy);
		ctx.stroke();
	}
}
function drawTrees(ctx, x, y, size, n) {
	const count = 2 + Math.floor(n * 2);
	for (let i = 0; i < count; i++) {
		const ox = x + size * (.28 + (n * 10 + i * 3.1) % .5);
		const oy = y + size * (.34 + (n * 7 + i * 2.3) % .36);
		ctx.fillStyle = "#6a4a32";
		ctx.fillRect(ox - size * .03, oy, size * .06, size * .16);
		ctx.fillStyle = i % 2 ? "#1e3a24" : "#24462c";
		ctx.beginPath();
		ctx.arc(ox, oy, size * .16, 0, Math.PI * 2);
		ctx.fill();
	}
}
function drawTufts(ctx, x, y, size, n, plants) {
	const count = plants > 55 ? 4 : plants > 25 ? 2 : plants > 8 ? 1 : 0;
	ctx.strokeStyle = plants > 40 ? "rgba(34, 58, 24, 0.55)" : "rgba(34, 58, 24, 0.35)";
	ctx.lineWidth = Math.max(1, size * .04);
	for (let i = 0; i < count; i++) {
		const ox = x + size * (.2 + (n * 13 + i * 5) % .6);
		const oy = y + size * (.35 + (n * 9 + i) % .4);
		ctx.beginPath();
		ctx.moveTo(ox, oy + size * .12);
		ctx.lineTo(ox + size * .05, oy);
		ctx.moveTo(ox + size * .06, oy + size * .12);
		ctx.lineTo(ox + size * .1, oy + size * .02);
		ctx.stroke();
	}
}
function drawHill(ctx, x, y, size, n, stone) {
	ctx.strokeStyle = "rgba(80, 58, 36, 0.35)";
	ctx.beginPath();
	ctx.arc(x + size * .5, y + size * .72, size * .38, Math.PI, 0);
	ctx.stroke();
	if (stone > 2) {
		ctx.fillStyle = "rgba(88, 78, 68, 0.8)";
		ctx.beginPath();
		ctx.arc(x + size * (.35 + n * .2), y + size * .48, size * .06, 0, Math.PI * 2);
		ctx.fill();
	}
}
function drawFarm(ctx, x, y, size, growth) {
	ctx.fillStyle = "rgba(120, 78, 40, 0.35)";
	ctx.fillRect(x + size * .16, y + size * .2, size * .68, size * .6);
	ctx.strokeStyle = "rgba(90, 58, 30, 0.45)";
	for (let i = 0; i < 3; i++) {
		const yy = y + size * (.32 + i * .16);
		ctx.beginPath();
		ctx.moveTo(x + size * .2, yy);
		ctx.lineTo(x + size * .8, yy);
		ctx.stroke();
	}
	const sprouts = Math.max(1, Math.round(growth / 100 * 5));
	ctx.fillStyle = growth > 70 ? "#d8c56a" : "#3f6b34";
	for (let i = 0; i < sprouts; i++) ctx.fillRect(x + size * (.26 + i * .1), y + size * .36, size * .04, size * .14);
}
function drawHut(ctx, x, y, size) {
	ctx.fillStyle = "#6e3a32";
	ctx.beginPath();
	ctx.moveTo(x + size * .5, y + size * .16);
	ctx.lineTo(x + size * .82, y + size * .48);
	ctx.lineTo(x + size * .18, y + size * .48);
	ctx.closePath();
	ctx.fill();
	ctx.fillStyle = "#c4a574";
	ctx.fillRect(x + size * .28, y + size * .46, size * .44, size * .28);
	ctx.fillStyle = "#3d2a22";
	ctx.fillRect(x + size * .44, y + size * .56, size * .12, size * .18);
}
function drawStore(ctx, x, y, size, stored) {
	ctx.fillStyle = "#8a7048";
	ctx.fillRect(x + size * .22, y + size * .4, size * .56, size * .32);
	ctx.strokeStyle = "#4e3b28";
	ctx.strokeRect(x + size * .22, y + size * .4, size * .56, size * .32);
	if (stored > 0) {
		ctx.fillStyle = "#d8c56a";
		ctx.fillRect(x + size * .4, y + size * .48, size * .18, size * .1);
	}
}
function drawGrave(ctx, x, y) {
	ctx.fillStyle = "#8d8478";
	ctx.beginPath();
	ctx.ellipse(x, y + 4, 4, 3, 0, 0, Math.PI * 2);
	ctx.fill();
	ctx.fillRect(x - 1, y - 6, 2, 8);
}
function drawPerson(ctx, agent, x, y, day, selected, time) {
	const years = (day - agent.birthDay) / 360;
	const s = years < 3 ? .58 : years < 12 ? .78 : 1;
	ctx.fillStyle = "rgba(0,0,0,0.28)";
	ctx.beginPath();
	ctx.ellipse(x, y + 7 * s, 5.5 * s, 2.2 * s, 0, 0, Math.PI * 2);
	ctx.fill();
	ctx.fillStyle = `hsl(${agent.hue} 38% 38%)`;
	ctx.beginPath();
	ctx.arc(x, y + 1 * s, 5.4 * s, 0, Math.PI * 2);
	ctx.fill();
	ctx.fillStyle = "#f0d2b4";
	ctx.beginPath();
	ctx.arc(x, y - 6 * s, 3.3 * s, 0, Math.PI * 2);
	ctx.fill();
	ctx.fillStyle = `hsl(${agent.hue} 25% 18%)`;
	ctx.beginPath();
	ctx.arc(x, y - 7 * s, 3.3 * s, Math.PI, 0);
	ctx.fill();
	if (agent.isPlayer) {
		ctx.strokeStyle = "#d4654a";
		ctx.lineWidth = 1.5;
		ctx.beginPath();
		ctx.arc(x, y - 1 * s, 10 * s, 0, Math.PI * 2);
		ctx.stroke();
	}
	if (selected) {
		ctx.strokeStyle = "#f3ecdf";
		ctx.lineWidth = 1.25;
		ctx.beginPath();
		ctx.arc(x, y - 1 * s, 12 + Math.sin(time / 280) * .6, time / 500, time / 500 + 4.6);
		ctx.stroke();
	}
}
function agentPoint(agent, cam, size) {
	const ox = (hash2(agent.hue, agent.birthDay, 4) - .5) * size * .28;
	const oy = (hash2(agent.hue, 3, 8) - .5) * size * .2;
	return {
		x: cam.x + (agent.x + .5) * size + ox,
		y: cam.y + (agent.y + .42) * size + oy
	};
}
function screenToTile(cam, px, py) {
	const size = 36 * cam.zoom;
	return {
		x: Math.floor((px - cam.x) / size),
		y: Math.floor((py - cam.y) / size)
	};
}
var BIOME_LABEL = {
	grass: "草地",
	forest: "林地",
	water: "河流",
	hill: "坡地",
	wet: "湿地",
	sand: "干地"
};
function MapCanvas() {
	const canvasRef = (0, import_react.useRef)(null);
	const wrapRef = (0, import_react.useRef)(null);
	const camRef = (0, import_react.useRef)({
		x: 0,
		y: 0,
		zoom: 1
	});
	const [hover, setHover] = (0, import_react.useState)("");
	const [names, setNames] = (0, import_react.useState)(true);
	const fitted = (0, import_react.useRef)(null);
	const world = useGame((s) => s.world);
	const selectedId = useGame((s) => s.selectedId);
	const focusTick = useGame((s) => s.focusTick);
	const worldRef = (0, import_react.useRef)(world);
	const selectedRef = (0, import_react.useRef)(selectedId);
	const namesRef = (0, import_react.useRef)(names);
	worldRef.current = world;
	selectedRef.current = selectedId;
	namesRef.current = names;
	(0, import_react.useEffect)(() => {
		const canvas = canvasRef.current;
		const wrap = wrapRef.current;
		if (!canvas || !wrap) return;
		const ctx = canvas.getContext("2d");
		if (!ctx) return;
		let raf = 0;
		const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
		const paint = (time) => {
			const current = worldRef.current;
			const rect = wrap.getBoundingClientRect();
			const dpr = Math.min(window.devicePixelRatio || 1, 2);
			const w = Math.max(1, rect.width);
			const h = Math.max(1, rect.height);
			if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
				canvas.width = Math.floor(w * dpr);
				canvas.height = Math.floor(h * dpr);
			}
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			if (current) {
				if (fitted.current !== current.seed) {
					camRef.current = fitCamera(w, h, current);
					fitted.current = current.seed;
				}
				drawWorld(ctx, current, camRef.current, w, h, selectedRef.current, reduce ? 0 : time, namesRef.current);
			}
			raf = requestAnimationFrame(paint);
		};
		raf = requestAnimationFrame(paint);
		return () => cancelAnimationFrame(raf);
	}, []);
	(0, import_react.useEffect)(() => {
		if (!focusTick) return;
		const current = worldRef.current;
		const wrap = wrapRef.current;
		if (!current || !wrap || !selectedId) return;
		const agent = current.agents.find((a) => a.id === selectedId);
		if (!agent) return;
		const rect = wrap.getBoundingClientRect();
		const size = 36 * camRef.current.zoom;
		camRef.current = {
			...camRef.current,
			x: rect.width / 2 - (agent.x + .5) * size,
			y: rect.height / 2 - (agent.y + .5) * size
		};
	}, [focusTick, selectedId]);
	(0, import_react.useEffect)(() => {
		const wrap = wrapRef.current;
		if (!wrap) return;
		const onWheel = (e) => {
			e.preventDefault();
			const rect = wrap.getBoundingClientRect();
			const mx = e.clientX - rect.left;
			const my = e.clientY - rect.top;
			const cam = camRef.current;
			const next = Math.max(.42, Math.min(2.8, cam.zoom * (e.deltaY > 0 ? .92 : 1.08)));
			const k = next / cam.zoom;
			camRef.current = {
				zoom: next,
				x: mx - (mx - cam.x) * k,
				y: my - (my - cam.y) * k
			};
		};
		wrap.addEventListener("wheel", onWheel, { passive: false });
		return () => wrap.removeEventListener("wheel", onWheel);
	}, []);
	const drag = (0, import_react.useRef)(null);
	function localPoint(e) {
		const rect = wrapRef.current.getBoundingClientRect();
		return {
			x: e.clientX - rect.left,
			y: e.clientY - rect.top
		};
	}
	function pick(px, py) {
		const current = worldRef.current;
		if (!current) return;
		const tile = screenToTile(camRef.current, px, py);
		if (tile.x < 0 || tile.y < 0 || tile.x >= current.width || tile.y >= current.height) {
			setHover("");
			return;
		}
		const cell = current.tiles[tile.y * current.width + tile.x];
		const who = living(current).filter((a) => a.x === tile.x && a.y === tile.y);
		const struct = cell.structure === "hut" ? " · 屋子" : cell.structure === "store" ? " · 储藏" : "";
		const farm = cell.farm > 0 ? " · 田" : "";
		setHover(`${BIOME_LABEL[cell.biome]}${struct}${farm}${who.length ? " · " + who.map((a) => a.name).join("、") : ""}`);
		return who;
	}
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		ref: wrapRef,
		className: "relative min-h-0 min-w-0 flex-1 touch-none bg-bg",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("canvas", {
				ref: canvasRef,
				className: "h-full w-full",
				onPointerDown: (e) => {
					const p = localPoint(e);
					drag.current = {
						x: p.x,
						y: p.y,
						cx: camRef.current.x,
						cy: camRef.current.y,
						moved: false
					};
					e.currentTarget.setPointerCapture(e.pointerId);
				},
				onPointerMove: (e) => {
					const p = localPoint(e);
					if (drag.current) {
						const dx = p.x - drag.current.x;
						const dy = p.y - drag.current.y;
						if (Math.hypot(dx, dy) > 4) drag.current.moved = true;
						camRef.current = {
							...camRef.current,
							x: drag.current.cx + dx,
							y: drag.current.cy + dy
						};
					} else pick(p.x, p.y);
				},
				onPointerUp: (e) => {
					const p = localPoint(e);
					const moved = drag.current?.moved;
					drag.current = null;
					if (moved) return;
					const who = pick(p.x, p.y);
					if (who && who.length) {
						const current = useGame.getState().selectedId;
						const next = who[(who.findIndex((a) => a.id === current) + 1) % who.length];
						useGame.getState().select(next.id);
					}
				}
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3",
				children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "max-w-[16rem] rounded-lg bg-bg/80 px-2 py-1 text-xs text-muted",
					children: hover || "拖动看土地，点一个人。"
				})
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 p-3",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "pointer-events-none text-xs text-muted",
					children: "草地、河、林、坡。屋子和田出现之后，才算他们的。"
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
					type: "button",
					className: "pointer-events-auto min-h-11 rounded-lg border border-line bg-surface px-3 text-sm text-fg",
					onClick: () => setNames((v) => !v),
					children: names ? "隐藏名字" : "显示名字"
				})]
			})
		]
	});
}
var HISTORY_FILTERS = [
	{
		id: "all",
		label: "全部"
	},
	{
		id: "discovery",
		label: "发现"
	},
	{
		id: "life",
		label: "生命"
	},
	{
		id: "settlement",
		label: "聚落"
	},
	{
		id: "bond",
		label: "关系"
	},
	{
		id: "crisis",
		label: "天时"
	},
	{
		id: "world",
		label: "开端"
	}
];
function SidePanel() {
	const tab = useGame((s) => s.tab);
	const setTab = useGame((s) => s.setTab);
	const desktopTab = tab === "map" ? "scene" : tab;
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex min-h-0 min-w-0 flex-1 flex-col bg-surface md:w-[22rem] md:flex-none md:border-l md:border-line xl:w-96",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
			className: "hidden gap-1 overflow-x-auto border-b border-line p-2 md:flex",
			children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TabButton, {
					id: "scene",
					current: desktopTab,
					onClick: setTab,
					children: "此刻"
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TabButton, {
					id: "person",
					current: desktopTab,
					onClick: setTab,
					children: "人物"
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TabButton, {
					id: "history",
					current: desktopTab,
					onClick: setTab,
					children: "史记"
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TabButton, {
					id: "world",
					current: desktopTab,
					onClick: setTab,
					children: "世界"
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(TabButton, {
					id: "life",
					current: desktopTab,
					onClick: setTab,
					children: "一生"
				})
			]
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
			className: "min-h-0 flex-1 overflow-y-auto p-3",
			children: [
				desktopTab === "scene" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Scene, {}),
				desktopTab === "person" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Person, {}),
				desktopTab === "history" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(History, {}),
				desktopTab === "world" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(WorldPane, {}),
				desktopTab === "life" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Life, {})
			]
		})]
	});
}
function TabButton({ id, current, onClick, children }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
		type: "button",
		onClick: () => onClick(id),
		className: `min-h-11 shrink-0 rounded-lg px-3 text-sm ${id === current ? "bg-fg text-ink" : "text-muted"}`,
		children
	});
}
function Scene() {
	const world = useGame((s) => s.world);
	const selectedId = useGame((s) => s.selectedId);
	const select = useGame((s) => s.select);
	const setTab = useGame((s) => s.setTab);
	if (!world) return null;
	const people = living(world);
	const notes = [...world.notices].reverse().slice(0, 8);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex flex-col gap-4",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "font-display text-lg",
					children: world.settlement ? world.settlement.name : "还没有名字的土地"
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "mt-1 text-sm text-muted",
					children: seasonBlurb(dateParts(world.day).season, world.weather)
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
					type: "button",
					className: "mt-2 min-h-11 text-sm text-accent",
					onClick: () => setTab("world"),
					children: "看整片土地"
				})
			] }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
				className: "flex flex-col gap-2",
				children: people.map((agent) => {
					const on = agent.id === selectedId;
					return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
						type: "button",
						onClick: () => select(agent.id, true),
						className: `w-full rounded-lg border px-3 py-2 text-left ${on ? "border-accent bg-raised" : "border-line bg-bg"}`,
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
							className: "flex items-baseline justify-between gap-2",
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
								className: "font-medium",
								children: [agent.name, agent.isPlayer ? " · 你" : ""]
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
								className: "text-xs text-muted",
								children: [
									roleOf(agent, world.day),
									" · ",
									ageLabel(agent, world.day)
								]
							})]
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
							className: "mt-1 block text-sm text-muted",
							children: agent.lastText
						})]
					}) }, agent.id);
				})
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
				className: "text-xs tracking-wide text-muted",
				children: "刚发生的事"
			}), notes.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mt-2 text-sm text-muted",
				children: "他们还在试第一天。饥饿会逼出行动。"
			}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
				className: "mt-2 flex flex-col gap-2",
				children: notes.map((n, i) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", {
					className: "text-sm",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
						className: "text-muted",
						children: dateParts(n.day).label
					}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
						className: "mt-0.5 block",
						children: n.text
					})]
				}, `${n.day}-${i}`))
			})] })
		]
	});
}
function Person() {
	const world = useGame((s) => s.world);
	const selectedId = useGame((s) => s.selectedId);
	if (!world) return null;
	const agent = findAgent(world, selectedId) ?? living(world)[0];
	if (!agent) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
		className: "text-sm text-muted",
		children: "这个世界上暂时没有人。"
	});
	const bonds = topBonds(world, agent).slice(0, 5);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex flex-col gap-4",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
					className: "font-display text-2xl",
					children: agent.name
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
					className: "text-sm text-muted",
					children: [
						roleOf(agent, world.day),
						" · ",
						ageLabel(agent, world.day),
						agent.alive ? "" : ` · 死于${agent.deathCause ?? "未知"}`,
						agent.isPlayer ? " · 这一世是你" : ""
					]
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "mt-2 text-sm",
					children: agent.goal
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "mt-1 text-sm text-muted",
					children: agent.lastText
				})
			] }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "grid grid-cols-3 gap-2",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Meter, {
						label: "饥饿",
						value: agent.hunger,
						warn: true
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Meter, {
						label: "体力",
						value: agent.energy
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Meter, {
						label: "健康",
						value: agent.health
					})
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "grid grid-cols-4 gap-2 text-center text-xs",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Pocket, {
						label: "食物",
						value: agent.food
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Pocket, {
						label: "种子",
						value: agent.seeds
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Pocket, {
						label: "树枝",
						value: agent.wood
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Pocket, {
						label: "石块",
						value: agent.stone
					})
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", {
				className: "text-xs text-muted",
				children: "性格不是剧本，只是倾向"
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "mt-2 flex flex-col gap-2",
				children: TRAIT_LABELS.map((t) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Meter, {
					label: t.label,
					value: Math.round(agent.traits[t.key] * 100)
				}, t.key))
			})] }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", {
				className: "text-xs text-muted",
				children: "会的事"
			}), agent.knowledge.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mt-1 text-sm",
				children: "还没有可以传给别人的知识。"
			}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
				className: "mt-2 flex flex-wrap gap-2",
				children: agent.knowledge.map((k) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", {
					className: "rounded-full bg-raised px-2 py-1 text-xs",
					children: KNOWLEDGE[k].name
				}, k))
			})] }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", {
				className: "text-xs text-muted",
				children: "记得的人"
			}), bonds.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mt-1 text-sm text-muted",
				children: "还没有谁被记住。"
			}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
				className: "mt-2 flex flex-col gap-1 text-sm",
				children: bonds.map((b) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", { children: [b.b.name, /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
					className: "text-muted",
					children: [" · ", bondWord(b.n)]
				})] }, b.b.id))
			})] }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", {
				className: "text-xs text-muted",
				children: "记忆"
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
				className: "mt-2 flex flex-col gap-2",
				children: [...agent.memories].reverse().map((m, i) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", {
					className: "rounded-lg bg-fg px-3 py-2 text-sm text-ink",
					children: m.text
				}, `${m.day}-${i}`))
			})] })
		]
	});
}
function History() {
	const world = useGame((s) => s.world);
	const [filter, setFilter] = (0, import_react.useState)("all");
	const [sub, setSub] = (0, import_react.useState)("years");
	if (!world) return null;
	const events = [...world.chronicle].reverse().filter((e) => filter === "all" || e.kind === filter);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex flex-col gap-3",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "flex gap-2",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Mini, {
						on: sub === "years",
						onClick: () => setSub("years"),
						children: "年表"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Mini, {
						on: sub === "craft",
						onClick: () => setSub("craft"),
						children: "技艺"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Mini, {
						on: sub === "bonds",
						onClick: () => setSub("bonds"),
						children: "关系"
					})
				]
			}),
			sub === "craft" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Craft, {}),
			sub === "bonds" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Bonds, {}),
			sub === "years" && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "flex flex-wrap gap-1",
				children: HISTORY_FILTERS.map((f) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
					type: "button",
					onClick: () => setFilter(f.id),
					className: `min-h-11 rounded-full px-3 text-xs ${filter === f.id ? "bg-accent text-ink" : "bg-raised text-muted"}`,
					children: f.label
				}, f.id))
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
				className: "flex flex-col gap-3",
				children: events.map((e) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", {
					className: "border-t border-line pt-3",
					children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
							className: "text-xs text-muted",
							children: dateParts(e.day).label
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
							className: "font-display text-lg",
							children: e.title
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
							className: "text-sm text-muted",
							children: e.detail
						})
					]
				}, e.id))
			})] })
		]
	});
}
function Craft() {
	const world = useGame((s) => s.world);
	if (!world) return null;
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
		className: "flex flex-col gap-3",
		children: KNOWLEDGE_ORDER.map((id) => {
			const first = world.firsts[id];
			const who = first ? findAgent(world, first.agentId) : void 0;
			const holders = world.agents.filter((a) => a.alive && a.knowledge.includes(id));
			return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", {
				className: "rounded-lg border border-line px-3 py-2",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "font-medium",
						children: KNOWLEDGE[id].name
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-sm text-muted",
						children: KNOWLEDGE[id].blurb
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "mt-1 text-xs text-muted",
						children: first && who ? `${who.name}在${dateParts(first.day).label}首先确认。现有 ${holders.length} 人会。` : "还没有人真正确认。"
					})
				]
			}, id);
		})
	});
}
function Bonds() {
	const world = useGame((s) => s.world);
	const select = useGame((s) => s.select);
	if (!world) return null;
	const rows = topBonds(world);
	if (!rows.length) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
		className: "text-sm text-muted",
		children: "人还没来得及彼此记住。"
	});
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
		className: "flex flex-col gap-2",
		children: rows.map((r) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
			type: "button",
			className: "w-full rounded-lg bg-bg px-3 py-2 text-left text-sm",
			onClick: () => select(r.a.id, true),
			children: [
				r.a.name,
				" 与 ",
				r.b.name,
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
					className: "mt-0.5 block text-muted",
					children: bondWord(r.n)
				})
			]
		}) }, `${r.a.id}-${r.b.id}`))
	});
}
function WorldPane() {
	const world = useGame((s) => s.world);
	const step = useGame((s) => s.step);
	const setTab = useGame((s) => s.setTab);
	const newWorld = useGame((s) => s.newWorld);
	const [seedText, setSeedText] = (0, import_react.useState)("");
	const [ask, setAsk] = (0, import_react.useState)(false);
	if (!world) return null;
	const g = glance(world);
	const date = dateParts(world.day);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex flex-col gap-4",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "font-display text-xl",
					children: world.settlement?.name ?? "尚无聚落"
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
					className: "text-sm text-muted",
					children: [
						date.label,
						" · ",
						weatherName(world.weather)
					]
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "mt-2 text-sm",
					children: seasonBlurb(date.season, world.weather)
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
					type: "button",
					className: "min-h-11 self-start text-sm text-muted md:hidden",
					onClick: () => setTab("scene"),
					children: "回到此刻"
				})
			] }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("dl", {
				className: "grid grid-cols-2 gap-2 text-sm",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Stat, {
						k: "在世",
						v: `${g.pop}`
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Stat, {
						k: "已故",
						v: `${g.dead}`
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Stat, {
						k: "屋子",
						v: `${g.huts}`
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Stat, {
						k: "田",
						v: `${g.farms}`
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Stat, {
						k: "储藏处",
						v: `${g.stores}`
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Stat, {
						k: "存粮",
						v: `${g.stored + g.carried}`
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Stat, {
						k: "野植",
						v: `${g.plants}`
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Stat, {
						k: "已确认技艺",
						v: `${g.known} / 5`
					})
				]
			}),
			world.yearMarks.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", {
				className: "text-xs text-muted",
				children: "走过的年"
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
				className: "mt-2 flex flex-col gap-1 text-sm",
				children: world.yearMarks.slice(-8).map((m) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", {
					className: "flex justify-between gap-2 text-muted",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
						"第 ",
						m.year,
						" 年终"
					] }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
						m.pop,
						" 人 · 屋 ",
						m.huts,
						" · 田 ",
						m.farms
					] })]
				}, m.year))
			})] }),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "flex flex-wrap gap-2",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
					type: "button",
					className: "min-h-11 rounded-lg bg-raised px-3 text-sm",
					onClick: () => step(90),
					children: "过一季"
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
					type: "button",
					className: "min-h-11 rounded-lg bg-raised px-3 text-sm",
					onClick: () => step(360),
					children: "过一年"
				})]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "rounded-lg border border-line p-3",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-sm",
						children: "新的世界会换一块土地和八个新的人。这一份记忆只留在这台设备上，重开会覆盖它。"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", {
						className: "mt-3 block text-xs text-muted",
						htmlFor: "seed",
						children: "世界种子，可留空"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
						id: "seed",
						inputMode: "numeric",
						value: seedText,
						onChange: (e) => setSeedText(e.target.value.replace(/[^\d]/g, "").slice(0, 9)),
						className: "mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg",
						placeholder: "例如 328"
					}),
					ask ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "mt-3 flex gap-2",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
							type: "button",
							className: "min-h-11 flex-1 rounded-lg bg-accent px-3 text-sm text-ink",
							onClick: () => {
								const seed = seedText ? Number(seedText) : Math.floor(Math.random() * 9e5) + 1;
								newWorld(seed);
								setAsk(false);
							},
							children: "确认重开"
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
							type: "button",
							className: "min-h-11 rounded-lg px-3 text-sm text-muted",
							onClick: () => setAsk(false),
							children: "留下"
						})]
					}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
						type: "button",
						className: "mt-3 min-h-11 rounded-lg border border-line px-3 text-sm",
						onClick: () => setAsk(true),
						children: "重开世界"
					})
				]
			})
		]
	});
}
function Life() {
	const world = useGame((s) => s.world);
	const waitBirth = useGame((s) => s.waitBirth);
	const cancelWait = useGame((s) => s.cancelWait);
	const enterInfant = useGame((s) => s.enterInfant);
	const backToWatching = useGame((s) => s.backToWatching);
	const setIntent = useGame((s) => s.setIntent);
	const queueAct = useGame((s) => s.queueAct);
	const choosing = useGame((s) => s.choosing);
	const setChoosing = useGame((s) => s.setChoosing);
	const step = useGame((s) => s.step);
	if (!world) return null;
	const player = findAgent(world, world.playerId);
	const infants = living(world).filter((a) => !a.isPlayer && ageYears(a, world.day) < 1);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex flex-col gap-4",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
				className: "font-display text-xl",
				children: "降临"
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mt-1 text-sm text-muted",
				children: "你不是这里的神。你只能从一次出生开始，用这个身体能做的事，过完一生。上一世不会自动变成这一世的记忆。"
			})] }),
			world.playerPhase === "waiting" && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "rounded-lg bg-fg px-3 py-3 text-sm text-ink",
				children: ["你在等待降生。关系稳定、有屋子、吃的还够的时候，孩子才会来。", /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
					type: "button",
					className: "mt-3 min-h-11 w-full rounded-lg bg-ink text-sm text-fg",
					onClick: cancelWait,
					children: "先继续注视"
				})]
			}),
			world.playerPhase === "living" && player && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "flex flex-col gap-3",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
						className: "font-display text-lg",
						children: [
							player.name,
							" · ",
							ageLabel(player, world.day)
						]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-sm",
						children: player.alive ? stageCopy(player, world.day) : `这一世已经结束。${player.deathCause ?? ""}`
					}),
					player.alive && ageYears(player, world.day) < 6 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-sm text-muted",
						children: "现在你几乎只能感受。把时间往前推，周围的人会继续活，你也会长大。"
					}),
					player.alive && ageYears(player, world.day) >= 6 && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", {
							className: "text-xs text-muted",
							children: "这一程你更想"
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
							className: "flex flex-col gap-2",
							children: INTENT_OPTIONS.map((opt) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
								type: "button",
								onClick: () => setIntent(opt.id),
								className: `rounded-lg border px-3 py-2 text-left ${world.playerIntent === opt.id ? "border-accent bg-raised" : "border-line"}`,
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "block text-sm",
									children: opt.label
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "block text-xs text-muted",
									children: opt.detail
								})]
							}, opt.id))
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
							type: "button",
							className: "min-h-11 rounded-lg bg-accent text-sm text-ink",
							onClick: () => setChoosing(!choosing),
							children: choosing ? "收起" : "下一步由我来选"
						}),
						choosing && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
							className: "flex flex-col gap-2",
							children: scoreActs(world, player).map((s) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
								type: "button",
								className: "w-full rounded-lg bg-bg px-3 py-2 text-left",
								onClick: () => queueAct(s.act),
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "block text-sm",
									children: s.label
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "block text-xs text-muted",
									children: s.detail
								})]
							}) }, s.act))
						})
					] }),
					player.alive && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "flex gap-2",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
							type: "button",
							className: "min-h-11 flex-1 rounded-lg bg-raised text-sm",
							onClick: () => step(90),
							children: "过一季"
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
							type: "button",
							className: "min-h-11 flex-1 rounded-lg bg-raised text-sm",
							onClick: () => step(360),
							children: "过一年"
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
						className: "flex flex-col gap-2",
						children: [...world.lifeLog].reverse().slice(0, 8).map((line, i) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", {
							className: "rounded-lg bg-fg px-3 py-2 text-sm text-ink",
							children: line.text
						}, `${line.day}-${i}`))
					})
				]
			}),
			world.playerPhase !== "living" && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
					type: "button",
					className: "min-h-11 rounded-lg bg-accent text-sm text-ink",
					onClick: waitBirth,
					children: "等待下一次出生"
				}),
				infants.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", {
					className: "text-xs text-muted",
					children: "已经落地、未满一岁的孩子"
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
					className: "mt-2 flex flex-col gap-2",
					children: infants.map((baby) => {
						const parents = baby.parentIds.map((id) => findAgent(world, id)?.name).filter(Boolean);
						return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
							type: "button",
							className: "w-full rounded-lg border border-line px-3 py-2 text-left",
							onClick: () => enterInfant(baby.id),
							children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
								className: "block text-sm",
								children: ["成为", baby.name]
							}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
								className: "block text-xs text-muted",
								children: [
									parents.length ? `父母是${parents.join("与")}` : "身世未明",
									" · ",
									ageLabel(baby, world.day)
								]
							})]
						}) }, baby.id);
					})
				})] }),
				world.playerPhase === "ended" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
					type: "button",
					className: "min-h-11 text-sm text-muted",
					onClick: backToWatching,
					children: "先做回注视者"
				})
			] }),
			world.pastLives.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", {
				className: "text-xs text-muted",
				children: "你过完的一生"
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("ul", {
				className: "mt-2 flex flex-col gap-2",
				children: world.pastLives.map((life) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", {
					className: "text-sm text-muted",
					children: life.summary
				}, `${life.name}-${life.deathDay}`))
			})] })
		]
	});
}
function Meter({ label, value, warn }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex justify-between text-xs text-muted",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: label }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: Math.round(value) })]
	}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
		className: "mt-1 h-1.5 overflow-hidden rounded-full bg-bg",
		children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
			className: `h-full ${warn && value > 70 ? "bg-accent" : "bg-fg"}`,
			style: { width: `${Math.max(0, Math.min(100, value))}%` }
		})
	})] });
}
function Pocket({ label, value }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "rounded-lg bg-bg px-2 py-2",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
			className: "text-muted",
			children: label
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
			className: "text-sm text-fg",
			children: Math.floor(value)
		})]
	});
}
function Stat({ k, v }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "rounded-lg bg-bg px-3 py-2",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("dt", {
			className: "text-xs text-muted",
			children: k
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("dd", {
			className: "text-lg",
			children: v
		})]
	});
}
function Mini({ on, onClick, children }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
		type: "button",
		onClick,
		className: `min-h-11 flex-1 rounded-lg text-sm ${on ? "bg-fg text-ink" : "bg-raised text-muted"}`,
		children
	});
}
function bondWord(n) {
	if (n >= 70) return "彼此很深地信任";
	if (n >= 45) return "常常记着对方";
	if (n >= 20) return "认识，也还算亲近";
	if (n >= 8) return "打过照面";
	if (n < 0) return "之间有嫌隙";
	return "印象很淡";
}
var SPEEDS = [
	{
		id: 0,
		label: "暂停"
	},
	{
		id: 1,
		label: "度日"
	},
	{
		id: 2,
		label: "流转"
	},
	{
		id: 3,
		label: "推演"
	}
];
var MOBILE = [
	{
		id: "map",
		label: "地图",
		icon: Earth
	},
	{
		id: "scene",
		label: "此刻",
		icon: Eye
	},
	{
		id: "person",
		label: "人物",
		icon: UserRound
	},
	{
		id: "history",
		label: "史记",
		icon: ScrollText
	},
	{
		id: "life",
		label: "一生",
		icon: BookOpen
	}
];
function WorldApp() {
	const boot = useGame((s) => s.boot);
	const booted = useGame((s) => s.booted);
	const world = useGame((s) => s.world);
	const speed = useGame((s) => s.speed);
	const tab = useGame((s) => s.tab);
	const setSpeed = useGame((s) => s.setSpeed);
	const setTab = useGame((s) => s.setTab);
	(0, import_react.useEffect)(() => {
		boot();
	}, [boot]);
	(0, import_react.useEffect)(() => {
		let raf = 0;
		let acc = 0;
		let sinceSave = 0;
		let last = performance.now();
		const loop = (now) => {
			const dt = Math.min(.1, (now - last) / 1e3);
			last = now;
			const state = useGame.getState();
			if (state.booted && state.world) {
				const rate = state.speed === 0 ? 0 : state.speed === 1 ? 1.7 : state.speed === 2 ? 8 : 32;
				if (rate > 0) {
					acc += dt * rate;
					let n = Math.floor(acc);
					if (n > 24) {
						n = 24;
						acc = 0;
					} else acc -= n;
					if (n > 0) state.step(n);
					sinceSave += dt;
					if (sinceSave > 2.5) {
						sinceSave = 0;
						const latest = useGame.getState().world;
						if (latest) saveWorld(latest);
					}
				}
			}
			raf = requestAnimationFrame(loop);
		};
		raf = requestAnimationFrame(loop);
		return () => cancelAnimationFrame(raf);
	}, []);
	(0, import_react.useEffect)(() => {
		const onKey = (e) => {
			const tag = e.target?.tagName;
			if (tag === "INPUT" || tag === "TEXTAREA") return;
			if (e.code !== "Space") return;
			e.preventDefault();
			const current = useGame.getState().speed;
			useGame.getState().setSpeed(current === 0 ? 1 : 0);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);
	if (!booted || !world) return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("main", {
		className: "flex h-dvh flex-col items-center justify-center bg-bg px-6 text-center text-fg",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
			className: "font-display text-4xl",
			children: "万物生"
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
			className: "mt-3 text-sm text-muted",
			children: "土地正在醒来。"
		})]
	});
	const date = dateParts(world.day);
	const g = glance(world);
	const mapHidden = tab !== "map";
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("main", {
		className: "flex h-dvh flex-col overflow-hidden bg-bg text-fg",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("header", {
				className: "flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-3 py-2",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "min-w-0",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
							className: "font-display text-xl leading-none",
							children: "万物生"
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
							className: "mt-1 text-xs text-muted",
							children: date.label
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
						className: "min-w-0 text-sm text-muted",
						children: [
							weatherName(world.weather),
							" · ",
							world.settlement?.name ?? "无聚落",
							" · ",
							g.pop,
							" 人",
							speed > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "ml-2 inline-block h-1.5 w-1.5 rounded-full bg-accent align-middle" }) : null
						]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
						className: "flex w-full gap-1 sm:ml-auto sm:w-auto",
						children: SPEEDS.map((s) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
							type: "button",
							onClick: () => setSpeed(s.id),
							className: `min-h-11 flex-1 rounded-lg px-3 text-sm sm:flex-none ${speed === s.id ? "bg-fg text-ink" : "bg-surface text-muted"}`,
							children: s.label
						}, s.id))
					})
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "flex min-h-0 flex-1",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
					className: mapHidden ? "hidden min-w-0 md:flex md:flex-1" : "flex min-w-0 flex-1",
					children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(MapCanvas, {})
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
					className: mapHidden ? "flex min-w-0 flex-1 md:flex-none" : "hidden md:flex",
					children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(SidePanel, {})
				})]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("nav", {
				className: "grid grid-cols-5 border-t border-line bg-surface md:hidden",
				children: MOBILE.map((item) => {
					const Icon = item.icon;
					const on = tab === item.id || item.id === "scene" && tab === "world";
					return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
						type: "button",
						onClick: () => setTab(item.id),
						className: `flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs ${on ? "text-fg" : "text-muted"}`,
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Icon, {
							className: "size-5",
							strokeWidth: 1.75
						}), item.label]
					}, item.id);
				})
			})
		]
	});
}
function Home() {
	const [ready, setReady] = (0, import_react.useState)(false);
	(0, import_react.useEffect)(() => setReady(true), []);
	if (!ready) return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("main", {
		className: "flex h-dvh flex-col items-center justify-center bg-bg px-6 text-center text-fg",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
			className: "font-display text-4xl font-semibold tracking-wide",
			children: "万物生"
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
			className: "mt-3 max-w-xs text-sm text-muted",
			children: "土地、水，和几个刚刚醒来的人。"
		})]
	});
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(WorldApp, {});
}
//#endregion
export { Home as component };
