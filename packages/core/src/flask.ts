import type { Build, Item } from "./types.js";

/** Base numbers from PoB: [life or mana recovered (0 for charms), seconds, charges per use, max charges]; `name`: the plain base ("Stone Charm of the Doctor" -> "Stone Charm"). */
export type FlaskBase = { name?: string; subType?: string; f: readonly number[] };

/** A flask or charm compared with what you wear: the slot it goes in, how much better it is, and why. */
export interface FlaskJudgement {
  slot: string;
  gain: number;
  reasons: string[];
  /** Not for now, but worth keeping: the headline that says what for. */
  keep?: string;
}
export interface FlaskContext {
  base: (baseType: string) => FlaskBase | undefined;
  /** The build has minions (a flask can heal them). */
  minions?: boolean;
}

/**
 * Charms by general use when the guide has none: ailment and stun immunities first, then resistances while active,
 * then rarity. shortcut: a fixed order, not build-aware; a guide that lists charms overrides it.
 */
const CHARM_ORDER = ["Thawing Charm", "Stone Charm", "Staunching Charm", "Antidote Charm", "Dousing Charm", "Grounding Charm", "Amethyst Charm", "Ruby Charm", "Sapphire Charm", "Topaz Charm", "Silver Charm", "Cleansing Charm", "Golden Charm"];
const CHARM_WHAT: Record<string, string> = {
  "Thawing Charm": "freeze",
  "Stone Charm": "stun",
  "Staunching Charm": "bleeding",
  "Antidote Charm": "poison",
  "Dousing Charm": "ignite",
  "Grounding Charm": "shock",
  "Amethyst Charm": "chaos res",
  "Ruby Charm": "fire res",
  "Sapphire Charm": "cold res",
  "Topaz Charm": "lightning res",
  "Silver Charm": "slows",
  "Cleansing Charm": "curses",
  "Golden Charm": "rarity",
};

const sum = (it: Item, re: RegExp) => it.mods.filter((m) => re.test(m.template)).reduce((s, m) => s + (m.values[0] ?? 0), 0);
const has = (it: Item, re: RegExp) => it.mods.some((m) => re.test(m.template));
const r = (n: number) => Math.round(n);
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Every flask and charm affix the scoring reads (PoB's ModFlask.lua and ModCharm.lua); anything else is named as not scored. */
const KNOWN = [
  /^#% increased (Charges gained|maximum Charges|Charges per use|Duration|Recovery rate|(Amount|Life|Mana) Recovered)$/i,
  /^#% Chance to gain a charge when you kill an enemy$/i,
  /^Gains # Charges per Second$/i,
  /^Recover # (Life|Mana) when Used$/i,
  /^Also grants # Guard$/i,
  /^#% more Recovery if used while on Low (Life|Mana)$/i,
  /^Removes #% of (Life|Mana) Recovered from (Life|Mana) when used$/i,
  /^#% of Recovery applied Instantly$|^Instant Recovery$/i,
  /^Grants #% of Life Recovery to Minions$/i,
];
const unknown = (it: Item | undefined) => (it?.mods ?? []).filter((m) => m.kind !== "implicit" && m.kind !== "rune" && !KNOWN.some((k) => k.test(m.template))).map((m) => m.text);

/** Uses a full flask or charm holds, and how fast it refills. Fractions count: 2.6 uses come back sooner than 2. */
function charges(it: Item, b: FlaskBase) {
  const [, , used, max] = b.f;
  const perUse = Math.max(1, used * (1 + sum(it, /^#% increased Charges per use$/i) / 100));
  // shortcut: a charge chance per kill counts like as much "charges gained", and 0.25 charges per second like 25%; the game doesn't show charges per kill.
  const refill = sum(it, /^#% increased Charges gained$/i) + sum(it, /^#% Chance to gain a charge when you kill an enemy$/i) + 100 * sum(it, /^Gains # Charges per Second$/i);
  return { uses: (max * (1 + sum(it, /^#% increased maximum Charges$/i) / 100)) / perUse, refill };
}

function flaskStats(it: Item, b: FlaskBase) {
  const [amt, secs] = b.f;
  return {
    ...charges(it, b),
    amount: amt * (1 + sum(it, /^#% increased (Amount|Life|Mana) Recovered$/i) / 100) * (1 + (it.quality ?? 0) / 100),
    seconds: secs / (1 + sum(it, /^#% increased Recovery rate$/i) / 100),
    instant: has(it, /^Instant Recovery$/i) ? 100 : sum(it, /^#% of Recovery applied Instantly$/i),
    low: sum(it, /^#% more Recovery if used while on Low (Life|Mana)$/i),
    cost: sum(it, /^Removes #% of (Life|Mana) Recovered from (Life|Mana) when used$/i),
    minions: sum(it, /^Grants #% of Life Recovery to Minions$/i),
  };
}

function charmStats(it: Item, b: FlaskBase) {
  return {
    ...charges(it, b),
    duration: b.f[1] * (1 + sum(it, /^#% increased Duration$/i) / 100) * (1 + (it.quality ?? 0) / 100),
    life: sum(it, /^Recover # Life when Used$/i),
    mana: sum(it, /^Recover # Mana when Used$/i),
    guard: sum(it, /^Also grants # Guard$/i),
  };
}

/** Collects the gain and the reason line of each number that differs. */
function tally() {
  const reasons: string[] = [];
  let gain = 0;
  return {
    reasons,
    get gain() {
      return gain;
    },
    add(points: number, text: string) {
      if (Math.abs(points) < 0.05) return;
      gain += points;
      reasons.push(`${points > 0 ? "+" : "-"} ${text}`);
    },
  };
}
type Tally = ReturnType<typeof tally>;
const ratio = (n: number, o: number, weight: number) => weight * Math.log(n / o);

function chargeLines(t: Tally, n: { uses: number; refill: number }, o: { uses: number; refill: number }) {
  t.add(ratio(n.uses, o.uses, 10), `charges for ${r1(n.uses)} uses (yours ${r1(o.uses)})`);
  t.add(0.05 * (n.refill - o.refill), `refills ${n.refill > o.refill ? "faster" : "slower"}: about +${r(n.refill)}% charges (yours +${r(o.refill)}%)`);
}
/** Mods the guide's item names and yours lacks, effects nobody can score, and the guide's own unique. */
function extraLines(t: Tally, item: Item, old: Item, guide: Item | undefined) {
  if (item.rarity === "Unique" && item.name && item.name === guide?.name && old.name !== item.name) t.add(10, `your guide uses ${item.name}`);
  const want = new Set(guide?.mods.filter((m) => m.kind !== "implicit").map((m) => m.template));
  for (const m of item.mods) if (want.has(m.template) && !old.mods.some((o) => o.template === m.template)) t.add(3, `your guide's has this mod too: ${m.text}`);
  const mine = unknown(item);
  const worn = unknown(old).filter((x) => !mine.includes(x));
  const extra = mine.filter((x) => !unknown(old).includes(x));
  if (extra.length) t.reasons.push(`Can't be scored, so decide yourself: ${extra.slice(0, 2).join("; ")}`);
  if (worn.length) t.reasons.push(`- loses an effect that can't be scored, so decide yourself: ${worn.slice(0, 2).join("; ")}`);
}

/** Flasks: life to Flask 1, mana to Flask 2; scored by recovery, speed, uses, instant part and refill, plus mods the guide's flask has. */
export function judgeFlask(item: Item, ch: Build | undefined, gd: Build | undefined, ctx: FlaskContext): FlaskJudgement | undefined {
  const { base } = ctx;
  const b = base(item.baseType);
  if (!b || b.f[0] === 0) return undefined;
  const sub = b.subType ?? "Life";
  const slot = (["Flask 1", "Flask 2"] as const).find((s) => ch?.items[s] && base(ch.items[s].baseType)?.subType === sub) ?? (sub === "Mana" ? "Flask 2" : "Flask 1");
  const old = ch?.items[slot];
  const n = flaskStats(item, b);
  const ob = old && base(old.baseType);
  const guide = ["Flask 1", "Flask 2"].map((s) => gd?.items[s]).find((g) => g && base(g.baseType)?.subType === sub);
  const what = sub.toLowerCase();
  if (!old || !ob) return { slot, gain: 10, reasons: [`+ fills your empty ${slot} (${what})`, `+ recovers ${r(n.amount)} ${what} per use, ${Math.max(1, Math.floor(n.uses))} uses`] };
  const o = flaskStats(old, ob);
  const t = tally();
  t.add(ratio(n.amount, o.amount, 40), `recovers ${r(n.amount)} ${what} per use (yours ${r(o.amount)})`);
  if (n.instant < 100 && o.instant < 100) t.add(ratio(o.seconds, n.seconds, 15), `recovers over ${r1(n.seconds)}s (yours ${r1(o.seconds)}s)`);
  t.add(0.15 * (n.instant - o.instant), `${r(n.instant)}% of it instant (yours ${r(o.instant)}%)`);
  // "While on Low Life" is a part of all uses: counted half.
  t.add(ratio(1 + n.low / 200, 1 + o.low / 200, 40), `${r(n.low)}% more recovery on low ${what} (yours ${r(o.low)}%)`);
  t.add(0.2 * (o.cost - n.cost), n.cost > o.cost ? `takes ${r(n.cost)}% of the ${what} it recovers from your ${sub === "Life" ? "mana" : "life"}` : `doesn't take ${sub === "Life" ? "mana" : "life"} from you when used`);
  if (ctx.minions) t.add(0.05 * (n.minions - o.minions), `heals your minions for ${r(n.minions)}% of it (yours ${r(o.minions)}%)`);
  chargeLines(t, n, o);
  extraLines(t, item, old, guide);
  return { slot, gain: t.gain, reasons: t.reasons };
}

/**
 * Charms: the guide's charm types first (else CHARM_ORDER); a charm of a type you already wear is compared on its numbers.
 * Slots: as many as you wear charms, at least 1 (belts give the slots; PoB doesn't save the count).
 */
export function judgeCharm(item: Item, ch: Build | undefined, gd: Build | undefined, ctx: FlaskContext): FlaskJudgement | undefined {
  const { base } = ctx;
  const b = base(item.baseType);
  if (!b) return undefined;
  // PoB keeps a magic charm under its full name, so types are compared by their plain base.
  const type = (x: Item) => base(x.baseType)?.name ?? x.baseType;
  const mine = type(item);
  const SLOTS = ["Charm 1", "Charm 2", "Charm 3"];
  const worn = SLOTS.filter((s) => ch?.items[s]).map((s) => ({ slot: s, item: ch!.items[s], type: type(ch!.items[s]) }));
  // A guide unique without its base can't be matched by type.
  const guideItems = SLOTS.flatMap((s) => (gd?.items[s] && base(gd.items[s].baseType) ? [gd.items[s]] : []));
  const guide = new Set(guideItems.map(type));
  const what = CHARM_WHAT[mine] ? ` (${CHARM_WHAT[mine]})` : "";
  const order = (t: string) => (CHARM_ORDER.indexOf(t) < 0 ? CHARM_ORDER.length : CHARM_ORDER.indexOf(t));
  const rank = (t: string) => (guide.size ? (guide.has(t) ? 0 : 1) : order(t));
  if (!worn.length) return { slot: "Charm 1", gain: 10, reasons: [`+ fills your empty charm slot${what}`] };
  const same = worn.find((w) => w.type === mine);
  if (same) {
    const n = charmStats(item, b);
    const o = charmStats(same.item, base(same.item.baseType)!);
    const t = tally();
    t.add(ratio(n.duration, o.duration, 25), `lasts ${n.duration.toFixed(1)}s (yours ${o.duration.toFixed(1)}s)`);
    // Life, mana and Guard count by their share of your life and mana, so a small roll matters early and not at level 90.
    const life = Math.max(ch?.stats.life ?? 0, ch?.stats.energyShield ?? 0) || 100 + 20 * (ch?.level ?? 50);
    const mana = ch?.stats.mana || 50 + 6 * (ch?.level ?? 50);
    t.add((40 * (n.life - o.life)) / life, `recovers ${r(n.life)} life when used (yours ${r(o.life)})`);
    t.add((20 * (n.mana - o.mana)) / mana, `recovers ${r(n.mana)} mana when used (yours ${r(o.mana)})`);
    t.add((40 * (n.guard - o.guard)) / life, `grants ${r(n.guard)} Guard (yours ${r(o.guard)})`);
    chargeLines(t, n, o);
    extraLines(t, item, same.item, guideItems.find((g) => type(g) === mine && (g.rarity !== "Unique" || g.name === item.name)));
    return { slot: same.slot, gain: t.gain, reasons: t.reasons };
  }
  // A different type: it replaces your least useful charm if it ranks higher.
  const worst = worn.reduce((a, w) => (rank(w.type) > rank(a.type) || (rank(w.type) === rank(a.type) && order(w.type) > order(a.type)) ? w : a));
  const better = rank(mine) < rank(worst.type);
  if (guide.has(mine) && !better)
    return { slot: worst.slot, gain: -10, reasons: [`Your guide uses a ${mine}${what} too, next to the ones you wear`], keep: "for your next charm slot" };
  const why = guide.size
    ? better
      ? `+ your guide uses a ${mine}${what}; your ${worst.type} isn't in it`
      : `- your guide uses ${[...guide].join(", ")}, not this`
    : better
      ? `+ ${mine}${what} is generally more useful than your ${worst.type}`
      : `- your charms are generally more useful (${worn.map((w) => w.type).join(", ")})`;
  return { slot: worst.slot, gain: better ? 10 : -10, reasons: [why] };
}
