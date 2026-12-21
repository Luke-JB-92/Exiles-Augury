// Crafting tab: the item's prefix/suffix slots with tiers, the mods the guide still wants placed in open slots,
// and the currency steps that get there. Rules from docs/research/crafting-1.0.md (PoE2 1.0), mod data from
// Path of Building (packages/data/generated/crafting.json). Pure: the app passes the data in.
import type { Item, Mod } from "./types.js";
import { makeMod, modContributions, modLabel, STAT_LABEL, type StatKey } from "./mods.js";
import { craftKind } from "./craft.js";

/** [affix P/S, affix name, mod level, group, stat lines with "(lo-hi)" ranges, base tags it rolls on] */
export type CraftModRow = [string, string, number, string, string[], string[]];
/** [name, item level it needs, guaranteed mod lines per item class] */
export type CraftEssenceRow = [string, number, Record<string, string[]>];
export interface CraftData {
  mods: CraftModRow[];
  essences: CraftEssenceRow[];
  /** Runes and soul cores: name, slot key ("weapon", "caster", "armour" or a class like "bow"), level requirement, mod lines. */
  runes?: [string, string, number, string[]][];
}
/** The base being crafted: PoB type ("Helmet"), subType and tags ("dex_armour", "helmet", ...). */
export interface CraftBase {
  type?: string;
  subType?: string;
  tags: string[];
}
export interface CraftWant {
  template?: string;
  stat?: StatKey;
  required: boolean;
  /** The value it takes to count as done. Below it (or missing) it is a gap: a mod that is there but too low has to be rolled again. */
  min?: number;
}
export type CraftBudget = "cheap" | "safe" | "best";

export interface CraftSlot {
  affix: "prefix" | "suffix";
  state: "have" | "planned" | "open";
  text: string;
  /** Affix name ("Hale") and tier, 1 = best like the game; tiers = how many exist; best = best tier the item level allows. */
  name?: string;
  tier?: number;
  tiers?: number;
  best?: number;
  /** Step that fills a planned slot, or that changes this mod (marks, removes or upgrades it). */
  step?: number;
  /** Where the value sits in its tier's range: 0 = lowest roll, 1 = highest. */
  roll?: number;
  /** Fractured (locked), desecrated or crafted mods. */
  kind?: "fractured" | "desecrated" | "crafted";
  /** The guide wants this mod (only set on mods the item has). */
  wanted?: boolean;
  /** Wanted, but its value is too low for the guide. */
  low?: boolean;
}
export interface CraftStep {
  currency: string;
  count: number;
  text: string;
  risk: "safe" | "gamble" | "risky";
  /** Rough odds that it brings the mod it aims for: "1 in N", every mod that can roll counted once (the game hides the weights). */
  oneIn?: number;
}
export interface CraftPlan {
  maxPrefix: number;
  maxSuffix: number;
  prefixes: CraftSlot[];
  suffixes: CraftSlot[];
  steps: CraftStep[];
  /** Set when the item can't be crafted (corrupted, unique, ...). */
  blocked?: string;
  notes: string[];
  /** What the item still lacks (wants under their min) and the step that brings it; without a step the plan can't. */
  aims: { text: string; step?: number }[];
}

interface Row {
  affix: "prefix" | "suffix";
  name: string;
  level: number;
  group: string;
  lines: { template: string; lo?: number; hi?: number }[];
  text: string;
  tags: Set<string>;
  stats: Set<StatKey>;
}

const RANGE = /\((-?[\d.]+)-(-?[\d.]+)\)/;
/** "(15-26)% increased X" -> "15–26% increased X" for display. */
const show = (t: string) => t.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, "$1–$2");
const lowText = (t: string) => t.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, "$1");
const line = (t: string) => {
  const m = RANGE.exec(t);
  const mod = makeMod(lowText(t), "explicit");
  const fixed = m ? undefined : mod.values[0];
  return { template: mod.template, lo: m ? Number(m[1]) : fixed, hi: m ? Number(m[2]) : fixed };
};
const cache = new WeakMap<CraftData, Row[]>();
function rows(data: CraftData): Row[] {
  let r = cache.get(data);
  if (!r) {
    r = data.mods.map(([a, name, level, group, texts, tags]) => ({
      affix: a === "P" ? "prefix" : "suffix",
      name,
      level,
      group,
      lines: texts.map(line),
      text: show(texts.join(", ")),
      tags: new Set(tags),
      stats: new Set(texts.flatMap((t) => Object.keys(modContributions(makeMod(lowText(t), "explicit"))) as StatKey[])),
    }));
    cache.set(data, r);
  }
  return r;
}
/** Like the game: the row's first tag the base has decides; "!bow" = weight 0 (two-hander mods that bows can't roll). */
export const rowFits = (rowTags: Iterable<string>, baseTags: readonly string[]) => {
  for (const k of rowTags) if (baseTags.includes(k.replace(/^!/, ""))) return k[0] !== "!";
  return false;
};
const fits = (r: Row, base: CraftBase) => rowFits(r.tags, base.tags);
/** All tiers of one mod family on this base, weakest first. */
function ladder(data: CraftData, base: CraftBase, r: Row): Row[] {
  return rows(data)
    .filter((x) => x.group === r.group && x.affix === r.affix && x.lines.length === r.lines.length && fits(x, base))
    .sort((a, b) => a.level - b.level);
}
/** How many mod families can still roll: one per group and side, of at least this mod level. */
function families(data: CraftData, base: CraftBase, ilvl: number, taken: ReadonlySet<string>, sides: ReadonlySet<string>, min = 0): number {
  // Genesis Tree mods only roll on rings and amulets from that Breach tree, not on dropped ones.
  const drop = { ...base, tags: base.tags.filter((t) => !t.startsWith("genesis_tree")) };
  return new Set(rows(data).filter((r) => r.level <= ilvl && r.level >= min && sides.has(r.affix) && !taken.has(r.group) && fits(r, drop)).map((r) => r.affix + r.group)).size;
}
/** Greater / Perfect orbs only roll mods of this level or higher. */
const orbMin = (name: string) => (/^Greater/.test(name) ? 35 : /^Perfect/.test(name) ? 50 : 0);

function tierInfo(lad: Row[], hit: Row, ilvl: number) {
  const allowed = lad.filter((x) => x.level <= ilvl).length;
  return { tiers: lad.length, tier: lad.length - lad.indexOf(hit), best: allowed ? lad.length - allowed + 1 : undefined };
}

/**
 * Finds the mod family and tier of an item mod (one line of it is enough). siblings: templates of the other lines
 * that may belong to the same mod (its Ctrl+Alt+C header, or the whole item): a hybrid row whose other lines are
 * all there wins over a one-line row, so "+10 to maximum Life" next to "7% increased Evasion Rating" is Flea's.
 */
export function identifyMod(data: CraftData, base: CraftBase, mod: Mod, ilvl: number, siblings: ReadonlySet<string> = new Set()): (CraftSlot & { row?: string; exact?: boolean }) | undefined {
  const v = mod.values[0];
  const whole = (r: Row) => (r.lines.every((l) => l.template === mod.template || siblings.has(l.template)) ? r.lines.length : 0);
  const cands = rows(data)
    .filter((r) => fits(r, base) && r.lines.some((l) => l.template === mod.template))
    .sort((a, b) => whole(b) - whole(a));
  if (!cands.length) return undefined;
  const inRange = cands.find((r) => !mod.affix || r.affix === mod.affix ? r.lines.some((l) => l.template === mod.template && v !== undefined && l.lo !== undefined && v >= Math.min(l.lo, l.hi!) && v <= Math.max(l.lo, l.hi!)) : false);
  const hit = inRange ?? cands.find((r) => !mod.affix || r.affix === mod.affix) ?? cands[0];
  const lad = ladder(data, base, hit);
  const t = tierInfo(lad, hit, ilvl);
  const l = hit.lines.find((x) => x.template === mod.template);
  const roll = l && v !== undefined && l.lo !== undefined && l.hi !== undefined && l.hi !== l.lo ? Math.max(0, Math.min(1, (v - l.lo) / (l.hi - l.lo))) : undefined;
  // The game's own tier (Ctrl+Alt+C) wins over the value lookup.
  return { affix: mod.affix ?? hit.affix, state: "have", text: mod.text, name: hit.name, ...t, tier: mod.tier ?? t.tier, roll, row: hit.group, exact: !!inRange || mod.tier !== undefined };
}

/** Best roll of a wanted mod this base can get at its item level. */
function wantedRow(data: CraftData, base: CraftBase, w: CraftWant, ilvl: number): Row | undefined {
  const c = rows(data).filter(
    (r) => fits(r, base) && r.level <= ilvl && (w.template ? r.lines.some((l) => l.template === w.template) : w.stat ? r.stats.has(w.stat) : false),
  );
  // Prefer a plain one-line mod (not a hybrid), then the highest level.
  return c.sort((a, b) => a.lines.length - b.lines.length || b.level - a.level)[0];
}

function essenceKeys(base: CraftBase): string[] {
  const t = base.tags;
  return [
    base.type ?? "",
    base.subType ?? "",
    t.includes("buckler") ? "Buckler" : "",
    t.includes("targe") ? "Targe" : "",
    t.includes("crest") ? "CrestShield" : "",
    t.includes("str_shield") ? "TowerShield" : "",
    base.type === "Trap" ? "TrapTool" : "",
  ].filter(Boolean);
}
/** Best Lesser / normal / Greater essence (magic items) that guarantees this mod family. */
function essenceFor(data: CraftData, base: CraftBase, r: Row, ilvl: number, budget: CraftBudget) {
  const keys = essenceKeys(base);
  return data.essences
    .filter(([name, lvl]) => !/^(Perfect|Essence of (Hysteria|Delirium|Horror|Insanity|the Abyss|the Breach))/.test(name) && lvl <= ilvl)
    .filter(([name]) => budget !== "cheap" || !/^Greater/.test(name))
    .map(([name, lvl, per]) => ({ name, lvl, lines: keys.map((k) => per[k]).find(Boolean) }))
    .filter((e) => e.lines?.some((t) => r.lines.some((l) => l.template === line(t).template)))
    .sort((a, b) => b.lvl - a.lvl)[0];
}

/** Perfect Essence (rares, item level 72+) whose own mod is a wanted one: these mods don't roll naturally. */
/**
 * Alloys (research 4.4): like a Perfect Essence, they remove a random mod and add their own crafted mod (rare only).
 * Only outcomes a guide is likely to ask for; wording follows the usual mod text (unconfirmed for 1.0).
 */
const ALLOYS: [string, RegExp, string][] = [
  ["Swift Alloy", /^Ring$/, "(7-9)% increased Attack Speed"],
  ["Swift Alloy", /^Gloves$/, "(9-12)% increased Cast Speed"],
  ["Mystic Alloy", /^Boots$/, "+(10-15) to Spirit"],
  ["Prismatic Alloy", /^Gloves$/, "Damage Penetrates (9-15)% Elemental Resistances"],
  ["Celestial Alloy", /^(Bow|Crossbow|Claw|Dagger|Flail|Spear|Talisman|Trap|One Hand|Two Hand)/, "(5-8)% increased Critical Hit Chance"],
];
function perfectFor(data: CraftData, base: CraftBase, w: CraftWant, ilvl: number) {
  const keys = essenceKeys(base);
  const hit = (t: string) => (w.template ? line(t).template === w.template : w.stat ? Object.keys(modContributions(makeMod(lowText(t), "explicit"))).includes(w.stat) : false);
  const ess = data.essences
    .filter(([name, lvl]) => /^Perfect/.test(name) && lvl <= ilvl)
    .map(([name, , per]) => ({ name, lines: keys.map((k) => per[k]).find(Boolean) }))
    .find((e) => e.lines?.some(hit));
  if (ess) return ess;
  const a = ALLOYS.find(([, type, t]) => type.test(base.type ?? "") && hit(t));
  return a && { name: a[0], lines: [a[2]] };
}

const AFFIX_KINDS = new Set(["explicit", "crafted", "fractured", "desecrated"]);
const WEAPONS = /^(Bow|Claw|Crossbow|Dagger|Flail|One Hand|Two Hand|Spear|Staff|Talisman|Trap|Wand|Sceptre|Quiver)/;
type Group = "weapon" | "armour" | "jewellery" | "belt" | "jewel";
function group(type: string | undefined): Group | undefined {
  if (!type) return undefined;
  if (WEAPONS.test(type)) return "weapon";
  if (/^(Helmet|Body Armour|Gloves|Boots|Shield|Focus)$/.test(type)) return "armour";
  if (type === "Belt") return "belt";
  if (/^(Amulet|Ring)$/.test(type)) return "jewellery";
  if (/Jewel/.test(type)) return "jewel";
  return undefined;
}
/**
 * Greater / Perfect orbs only roll mods of a minimum level (Transmute/Augment 44/70, Regal/Exalted/Chaos 35/50),
 * so they pay off on high item levels. Greater: best from item level 65, safe from 78; Perfect: best from 78.
 */
function orb(name: string, ilvl: number, budget: CraftBudget): { name: string; note: string } {
  const ta = /Transmutation|Augmentation/.test(name);
  const [g, pf] = ta ? [44, 70] : [35, 50];
  if (budget === "best" && ilvl >= 78) return { name: `Perfect ${name}`, note: ` Perfect: only mods of level ${pf}+.` };
  if ((budget === "best" && ilvl >= (ta ? 55 : 65)) || (budget === "safe" && ilvl >= 78)) return { name: `Greater ${name}`, note: ` Greater: only mods of level ${g}+.` };
  return { name, note: "" };
}
/** Bone for a desecrated mod: Gnawed up to item level 64, Preserved above, Ancient (mod level 40+) on best endgame bases. */
function bone(g: Group | undefined, ilvl: number, budget: CraftBudget): string | undefined {
  const part = g === "weapon" ? "Jawbone" : g === "armour" ? "Rib" : g === "jewellery" || g === "belt" ? "Collarbone" : g === "jewel" ? "Cranium" : undefined;
  if (!part) return undefined;
  if (part === "Cranium") return "Preserved Cranium";
  return `${ilvl <= 64 ? "Gnawed" : budget === "best" && ilvl >= 78 ? "Ancient" : "Preserved"} ${part}`;
}
/** 1.0 league Forgemark for the item class: basic up to item level 64 (limit unconfirmed), Greater above, Perfect on best endgame bases. */
function forgemark(g: Group | undefined, ilvl: number, budget: CraftBudget): string | undefined {
  const names: Partial<Record<Group, string[]>> = {
    weapon: ["Crimson Iron", "Sanguine Iron", "Sovereign Iron"],
    armour: ["Scarlet Hide", "Incurable Hide", "Undying Hide"],
    belt: ["Scarlet Hide", "Incurable Hide", "Undying Hide"],
    jewellery: ["Vermilion Gold", "Auric Gold", "Eternal Gold"],
    jewel: ["Raw Bloodstone", "Raw Bloodstone", "Raw Bloodstone"],
  };
  const n = g && names[g];
  return n && n[budget === "best" && ilvl >= 78 ? 2 : ilvl >= 65 ? 1 : 0];
}
/** Flux that turns another elemental resistance mod into this one (1.0: one random matching mod, never a duplicate). */
const FLUX: [StatKey, string, StatKey[]][] = [
  ["fireRes", "Blazing Flux", ["coldRes", "lightningRes"]],
  ["coldRes", "Chilling Flux", ["fireRes", "lightningRes"]],
  ["lightningRes", "Crackling Flux", ["fireRes", "coldRes"]],
  ["chaosRes", "Void Flux", ["fireRes", "coldRes", "lightningRes"]],
];
const RES_NAME: Partial<Record<StatKey, string>> = { fireRes: "fire", coldRes: "cold", lightningRes: "lightning", chaosRes: "chaos" };
/** Catalyst for ring/amulet quality: boosts mods with its tag. First wanted stat that has one wins. */
function catalyst(w: CraftWant): string | undefined {
  const byStat: Partial<Record<StatKey, string>> = {
    life: "Flesh", lifePct: "Flesh", mana: "Neural", energyShield: "Carapace", esPct: "Carapace",
    fireRes: "Xoph's", coldRes: "Tul's", lightningRes: "Esh's", chaosRes: "Chayula's",
    strength: "Adaptive", dexterity: "Adaptive", intelligence: "Adaptive", movementSpeed: "Skittering",
  };
  if (w.stat && byStat[w.stat]) return `${byStat[w.stat]} Catalyst`;
  const t = w.template ?? "";
  const hit = (
    [
      [/Minion/, "Necrotic"], [/Spell|Cast/, "Sibilant"], [/Attack Speed/, "Skittering"], [/Physical/, "Uul-Netol's"], [/Fire/, "Xoph's"],
      [/Cold/, "Tul's"], [/Lightning/, "Esh's"], [/Chaos/, "Chayula's"], [/Attack/, "Reaver"], [/Armour|Evasion|Energy Shield/, "Carapace"],
      [/Life/, "Flesh"], [/Mana/, "Neural"], [/Strength|Dexterity|Intelligence|Attributes/, "Adaptive"],
    ] as [RegExp, string][]
  ).find(([re]) => re.test(t));
  return hit && `${hit[1]} Catalyst`;
}
const UPGRADING: Partial<Record<Group, string>> = { weapon: "Crimson Copper", armour: "Crimson Leather", belt: "Crimson Leather", jewellery: "Crimson Silver" };
const QUALITY = { weapon: "Blacksmith's Whetstone", caster: "Arcanist's Etcher", armour: "Armourer's Scrap" } as const;

/** Uniques: no mod can be added or removed. Quality, then a Divine Orb when Ctrl+Alt+C shows low rolls. */
function uniquePlan(item: Item, base: CraftBase, plan: CraftPlan, budget: CraftBudget): CraftPlan {
  plan.maxPrefix = plan.maxSuffix = 0;
  const q = craftKind(item.itemClass ?? base.type, item.baseType);
  if (q && q !== "jewellery" && (item.quality ?? 0) < 20)
    plan.steps.push({ currency: QUALITY[q], count: Math.ceil((20 - (item.quality ?? 0)) / 5), text: `Quality to 20% (now ${item.quality ?? 0}%): more of the base's stats.`, risk: "safe" });
  const rolled = item.mods.filter((m) => m.kind === "unique" && m.roll !== undefined);
  const low = rolled.filter((m) => m.roll! < 0.5);
  if (!rolled.length) plan.notes.push("Copy it with Ctrl+Alt+C to see its rolls: a Divine Orb rerolls every number on it.");
  else if (low.length && budget !== "cheap")
    plan.steps.push({ currency: "Divine Orb", count: 1, text: `Rerolls every number on it. ${low.length} of ${rolled.length} rolled in the lower half (${low.map((m) => m.text).slice(0, 2).join(", ")}${low.length > 2 ? ", ..." : ""}); the good ones can drop too.`, risk: "gamble" });
  else if (!low.length) plan.notes.push("Every number rolled in the upper half: a Divine Orb is more likely to make it worse.");
  const vaal = "Corrupts it: no change, every number ×0.78–1.22, a Vaal enchantment, or an extra socket. Nothing can change it afterwards.";
  if (budget === "best") plan.steps.push({ currency: "Vaal Orb", count: 1, text: `Last step, only if you accept the outcome. ${vaal}`, risk: "risky" });
  else plan.notes.push(`Its mods can't be changed. A Vaal Orb as the very last step: ${vaal.charAt(0).toLowerCase()}${vaal.slice(1)}`);
  return plan;
}

export function craftPlan(item: Item, base: CraftBase, wants: CraftWant[], data: CraftData, budget: CraftBudget = "safe"): CraftPlan {
  const plan: CraftPlan = { maxPrefix: 3, maxSuffix: 3, prefixes: [], suffixes: [], steps: [], notes: [], aims: [] };
  if (item.corrupted) return { ...plan, blocked: "Corrupted: no orb can change its mods any more. Only empty sockets can still take runes." };
  if (item.mirrored) return { ...plan, blocked: "Mirrored: it can't be changed." };
  if (item.rarity === "Unique") return uniquePlan(item, base, plan, budget);
  const flask = /Flask|Charm/.test(item.itemClass ?? base.type ?? "");
  if (flask) plan.notes.push("Flasks and charms stay magic: Transmutation and Augmentation only.");
  const ilvl = item.itemLevel ?? 1;
  const g = group(base.type);
  // Rares have room for 3 + 3 mods, rare jewels for 2 + 2; flasks and charms stay magic with 1 + 1.
  const cap = flask ? 1 : g === "jewel" ? 2 : 3;
  const step = (currency: string, text: string, risk: CraftStep["risk"], count = 1, oneIn?: number) => {
    plan.steps.push({ currency, count, text, risk, ...(oneIn ? { oneIn } : {}) });
    return plan.steps.length;
  };
  if (item.unidentified) {
    step("Scroll of Wisdom", "Identify it first: the plan needs its mods.", "safe");
    return plan;
  }

  // Slots the item has now. Hybrid lines (same header, or two lines of one family) take one slot.
  const wantedMod = (m: Mod) => wants.some((w) => (w.template ? m.template === w.template : w.stat ? (modContributions(m)[w.stat] ?? 0) > 0 : false));
  const seen = new Map<string, CraftSlot>();
  const used = new Map<string, Set<string>>(); // stat lines already in each slot
  const taken = new Set<string>(); // mod families on the item: they can't roll a second time
  const groupOf = new Map<CraftSlot, string>();
  const valueOf = (w: CraftWant) =>
    Math.max(-1, ...item.mods.map((m) => (w.template ? (m.template === w.template ? (m.values[0] ?? 0) : -1) : w.stat ? (modContributions(m)[w.stat] ?? -1) : -1)));
  const gaps = wants.filter((w) => w.min !== undefined && valueOf(w) < w.min);
  const lowMod = (m: Mod) => gaps.some((w) => w.template === m.template);
  const affixMods = item.mods.filter((m) => AFFIX_KINDS.has(m.kind));
  for (const m of affixMods) {
    // Lines of one Ctrl+Alt+C header belong together; with plain Ctrl+C any line on the item may be its hybrid partner.
    const sib = new Set(affixMods.filter((o) => o !== m && (m.header ? o.header === m.header : !o.header)).map((o) => o.template));
    let id = identifyMod(data, base, m, ilvl, sib);
    let key = m.header ? `h${m.header}` : id?.row ? `r${id.row}` : m.text;
    // A hybrid slot that already has this stat line: it's a separate mod (e.g. a second "increased Physical Damage"), so match it alone.
    if (!m.header && used.get(key)?.has(m.template)) {
      id = identifyMod(data, base, m, ilvl);
      key = id?.row && !used.has(`r${id.row}`) ? `r${id.row}` : m.text;
    }
    const prev = seen.get(key);
    used.set(key, (used.get(key) ?? new Set()).add(m.template));
    if (prev) {
      prev.text += `, ${m.text}`; // second line of a hybrid mod: same slot
      prev.wanted ||= wantedMod(m);
      prev.low ||= lowMod(m) || undefined;
      continue;
    }
    const s: CraftSlot = { ...(id ?? { affix: m.affix ?? "prefix", state: "have", text: m.text }), wanted: wantedMod(m) };
    if (lowMod(m)) s.low = true;
    if (id?.row) {
      taken.add(id.row);
      groupOf.set(s, id.row);
    }
    if (m.kind !== "explicit") s.kind = m.kind as CraftSlot["kind"];
    delete (s as { row?: string }).row;
    seen.set(key, s);
    (s.affix === "prefix" ? plan.prefixes : plan.suffixes).push(s);
  }
  const haves = [...plan.prefixes, ...plan.suffixes];
  const has = (w: CraftWant) =>
    item.mods.some((m) => AFFIX_KINDS.has(m.kind) && (w.template ? m.template === w.template : w.stat ? (modContributions(m)[w.stat] ?? 0) > 0 : false));
  const crafted = haves.some((h) => h.kind === "crafted");
  const desecrated = haves.some((h) => h.kind === "desecrated");
  const fractured = haves.some((h) => h.kind === "fractured");

  // Wanted mods the item misses, as planned slots; the ones with no room on their side are "unplaced".
  const planned: { row: Row; slot: CraftSlot; want: CraftWant }[] = [];
  const unplaced: Row[] = [];
  const wantOf = new Map<string, CraftWant>(); // what a mod family is there for, for the step texts
  let perfectWant: { name: string; lines: string[] } | undefined;
  for (const w of wants.filter((w) => !has(w))) {
    const r = wantedRow(data, base, w, ilvl);
    if (!r && !perfectWant && !crafted && budget !== "cheap" && !flask) {
      const pe = perfectFor(data, base, w, ilvl);
      if (pe?.lines) perfectWant = { name: pe.name, lines: pe.lines };
    }
    if (!r || planned.some((p) => p.row.group === r.group) || unplaced.some((u) => u.group === r.group)) continue;
    wantOf.set(r.group, w);
    const side = r.affix === "prefix" ? plan.prefixes : plan.suffixes;
    if (side.length >= cap) {
      unplaced.push(r);
      continue;
    }
    const t = tierInfo(ladder(data, base, r), r, ilvl);
    const slot: CraftSlot = { affix: r.affix, state: "planned", text: r.text, name: r.name, tiers: t.tiers, tier: t.tier, best: t.tier };
    side.push(slot);
    planned.push({ row: r, slot, want: w });
  }

  // Odds: how full each side is while the steps run, and which step brings which mod family.
  const now = { prefix: plan.prefixes.filter((s) => s.state === "have").length, suffix: plan.suffixes.filter((s) => s.state === "have").length };
  const brought = new Map<string, number>();
  const open2 = (only?: "prefix" | "suffix") => new Set((["prefix", "suffix"] as const).filter((x) => now[x] < cap && (!only || only === x)));
  const put = (r: Row) => {
    taken.add(r.group);
    now[r.affix]++;
  };
  /** One random mod that should be r: 1 in the families that can roll now; then it is on the item. */
  const roll = (r: Row, orbName: string, only?: "prefix" | "suffix") => {
    const n = families(data, base, ilvl, taken, open2(only), orbMin(orbName));
    put(r);
    return n || undefined;
  };
  /** "27 can still roll, cold resistance is one of them." */
  const odds = (r: Row, n?: number) => `${n ? `${n} can still roll, ` : "With luck "}${wantOf.has(r.group) ? wantName(wantOf.get(r.group)!) : r.text}${n ? " is one of them" : ""}.`;

  // Currency steps, from the rarity it has now.
  let rarity = item.rarity;
  const count = (side: "prefix" | "suffix") => (side === "prefix" ? plan.prefixes : plan.suffixes).filter((s) => s.state !== "open").length;
  if (rarity === "Normal") {
    const t = orb("Orb of Transmutation", ilvl, budget);
    const a = orb("Orb of Augmentation", ilvl, budget);
    step(t.name, `Makes it magic with 1 random mod.${t.note}`, "gamble");
    step(a.name, `Adds a 2nd random mod.${a.note}`, "gamble");
    rarity = "Magic";
  } else if (rarity === "Magic" && haves.length < 2) {
    const a = orb("Orb of Augmentation", ilvl, budget);
    step(a.name, `Adds a 2nd random mod. Do this before the Regal or Essence: they only add one.${a.note}`, "gamble");
  }
  let queue = [...planned];
  if (rarity === "Magic" && !flask) {
    // A planned Perfect Essence needs the one crafted-mod slot: Regal now, not an essence.
    const ess = crafted || perfectWant ? undefined : queue.map((p) => ({ p, e: essenceFor(data, base, p.row, ilvl, budget) })).find((x) => x.e);
    if (ess?.e) {
      const lines = show(ess.e.lines!.join(", "));
      const n = step(ess.e.name, `Makes it rare and adds ${lines} for sure. Keeps its mods.`, "safe");
      ess.p.slot.step = n;
      ess.p.slot.text = lines;
      put(ess.p.row);
      queue = queue.filter((p) => p !== ess.p);
    } else {
      const first = queue.shift();
      const r = orb("Regal Orb", ilvl, budget);
      const why = perfectWant ? ` A Regal, not an essence: the ${perfectWant.name} later needs the item's one crafted-mod slot.` : "";
      const n = step(r.name, `Makes it rare, keeps its mods and adds 1 random mod${first ? `: with luck ${first.row.name} (${first.slot.text})` : ""}.${r.note}${why}`, "gamble", 1, first && roll(first.row, r.name));
      if (first) first.slot.step = n;
    }
    rarity = "Rare";
  }
  if (rarity === "Rare") {
    const ex = orb("Exalted Orb", ilvl, budget);
    // A wanted mod that rolled too low: only a new roll helps, and the Chaos Orb picks what it removes at random.
    if (budget !== "cheap")
      for (const h of haves.filter((h) => h.low && groupOf.has(h) && (!h.kind || h.kind === "crafted"))) {
        const g0 = groupOf.get(h)!;
        const c = orb("Chaos Orb", ilvl, budget);
        const removable = haves.filter((x) => x.kind !== "fractured").length;
        const sides = open2();
        sides.add(h.affix);
        const n = families(data, base, ilvl, new Set([...taken].filter((x) => x !== g0)), sides, orbMin(c.name));
        const w = gaps.find((w) => item.mods.some((m) => m.template === w.template && h.text.includes(m.text)));
        const what = w ? wantName(w) : h.text;
        h.step = step(c.name, `Has to remove the ${what} roll (1 of ${removable} mods), then roll ${what} again (1 of ${n}).${c.note}`, "risky", 1, removable * n);
        brought.set(g0, h.step);
      }
    // A useless resistance mod of another element can be turned into the wanted one with a Flux: cheaper and surer than an Exalted Orb.
    if (budget !== "cheap") {
      const resOf = (h: CraftSlot) => Object.keys(modContributions(makeMod(h.text, "explicit"))) as StatKey[];
      for (const [target, flux, from] of FLUX) {
        const pending = [...queue.map((p) => ({ row: p.row, p })), ...unplaced.map((row) => ({ row, p: undefined }))].find(
          (x) => x.row.lines.length === 1 && x.row.stats.has(target) && x.row.stats.size === 1,
        );
        if (!pending) continue;
        const matching = haves.filter((h) => h.state === "have" && resOf(h).length === 1 && from.includes(resOf(h)[0]));
        const src = matching[0];
        if (!src || matching.some((h) => h.wanted || h.kind === "fractured")) continue;
        const n = step(flux, `Turns ${src.text} (not needed) into ${RES_NAME[target]} resistance of the same tier.`, "safe");
        src.state = "planned";
        src.text = `${src.text} → ${RES_NAME[target]} resistance`;
        src.step = n;
        brought.set(pending.row.group, n);
        taken.add(pending.row.group);
        if (pending.p) {
          queue = queue.filter((q) => q !== pending.p);
          const side = pending.p.slot.affix === "prefix" ? plan.prefixes : plan.suffixes;
          side.splice(side.indexOf(pending.p.slot), 1);
        } else unplaced.splice(unplaced.indexOf(pending.row), 1);
      }
    }
    // Endgame: with exactly 4 mods and at least 2 wanted, a Fracturing Orb locks one for good (1.0: desecrated mods don't count).
    const fracturable = haves.filter((h) => h.kind !== "desecrated");
    const keep = fracturable.filter((h) => h.wanted).length;
    if (budget === "best" && ilvl >= 75 && item.rarity === "Rare" && !fractured && fracturable.length === 4 && haves.length === 4 && keep >= 2)
      step("Fracturing Orb", `Now, while it has 4 mods: locks 1 of them for good, ${keep} in 4 it's one you want. A locked useless mod stays forever.`, "risky");
    // Perfect Essence for a mod only it gives: removes a random mod first. Best: an omen limits that to the side with no wanted mod.
    if (perfectWant) {
      const pj = haves.filter((h) => h.affix === "prefix");
      const sj = haves.filter((h) => h.affix === "suffix");
      const clean = (hs: CraftSlot[]) => hs.length > 0 && hs.every((h) => !h.wanted && h.kind !== "fractured");
      const side = clean(pj) ? "prefix" : clean(sj) ? "suffix" : undefined;
      const lines = show(perfectWant.lines.join(", "));
      const perfectStep = () => brought.set("perfect", plan.steps.length);
      if (budget === "best" && side && haves.some((h) => h.wanted)) {
        step(`Omen of ${side === "prefix" ? "Sinistral" : "Dextral"} Crystallisation`, `Right-click it first: the Perfect Essence then removes only a ${side}, none of which you need.`, "safe");
        step(perfectWant.name, `Removes a ${side}, then adds ${lines} for sure. Only this ${/Alloy/.test(perfectWant.name) ? "alloy" : "essence"} gives that mod.`, "safe");
        perfectStep();
      } else {
        const keep = haves.filter((h) => h.wanted);
        step(perfectWant.name, `Removes a random mod${keep.length ? ` (it may hit ${names2(keep)})` : ""}, then adds ${lines} for sure. Only this ${/Alloy/.test(perfectWant.name) ? "alloy" : "essence"} gives that mod.`, keep.length ? "risky" : "safe");
        perfectStep();
      }
    }
    const jewel = /^(Ring|Amulet)$/.test(base.type ?? "");
    const qualityNow = item.quality ?? 0;
    let catalysed = false;
    for (const p of queue) {
      const other = p.row.affix === "prefix" ? "suffix" : "prefix";
      // Best, rings and amulets: catalyst quality + Omen of Catalysing Exaltation steer the first Exalted Orb towards the wanted mod's tag.
      const cat = jewel && budget === "best" && !catalysed ? catalyst(p.want) : undefined;
      if (cat) {
        if (qualityNow < 20) step(cat, `Quality to 20% (now ${qualityNow}%) first: the omen turns it into better odds.`, "safe", Math.ceil((20 - qualityNow) / 5));
        step("Omen of Catalysing Exaltation", `Right-click it: the next Exalted Orb uses up all ${cat.split(" ")[0]} quality to favour mods with that tag, like ${p.row.name}.`, "safe");
        catalysed = true;
      }
      // Best: an omen makes the Exalted Orb add only the side the wanted mod is on (pointless when the other side is full).
      const omen = budget === "best" && count(other) < cap;
      if (omen)
        step(
          p.row.affix === "prefix" ? "Omen of Sinistral Exaltation" : "Omen of Dextral Exaltation",
          `Right-click it in your inventory first: the next Exalted Orb adds only a ${p.row.affix}.`,
          "safe",
        );
      const n = roll(p.row, ex.name, omen ? p.row.affix : undefined);
      p.slot.step = step(ex.name, `Adds one mod. ${odds(p.row, n)}${ex.note}`, "gamble", 1, n);
    }

    let open = 2 * cap - count("prefix") - count("suffix");
    // One open slot can take a desecrated mod instead: you pick 1 of 3 at the Well of Souls.
    const b = bone(g, ilvl, budget);
    if (open > 0 && budget !== "cheap" && !desecrated && b) {
      step(b, `Adds a hidden desecrated mod in an open slot. Reveal it at the Well of Souls and pick the best of 3${budget === "best" ? " (Omen of Abyssal Echoes first lets you reroll the 3 once)" : ""}.`, "gamble");
      open--;
    }
    if (open > 0 && budget === "cheap") plan.notes.push(`${open} slot${open > 1 ? "s stay" : " stays"} open: a random mod isn't worth an Exalted Orb in the campaign. Keep those for trades or later.`);
    else if (open >= 2 && budget === "best") {
      const pairs = Math.floor(open / 2);
      step("Omen of Greater Exaltation", `Right-click it before an Exalted Orb: that orb adds two random mods.`, "safe", pairs);
      step(ex.name, `Fills the ${open} open slots${pairs > 1 ? `, two at a time` : ""}${open % 2 ? ", the last one alone" : ""}.${ex.note}`, "gamble", pairs + (open % 2));
    } else if (open > 0) step(ex.name, `Fills the ${open} open slot${open > 1 ? "s" : ""} with random mods.${ex.note}`, "gamble", open);

    // A wanted mod whose side is full: swap a mod out. Safest route first.
    const u = unplaced[0];
    if (u) {
      const side = u.affix === "prefix" ? plan.prefixes : plan.suffixes;
      const junk = side.filter((h) => h.state === "have" && !h.wanted && h.kind !== "fractured");
      const allJunk = side.every((h) => h.state === "have" && !h.wanted && h.kind !== "fractured");
      const sideOmen = u.affix === "prefix" ? "Sinistral" : "Dextral";
      const desJunk = junk.find((h) => h.kind === "desecrated");
      const fm = forgemark(g, ilvl, budget);
      // Mod text, not the affix name: plain Ctrl+C in game doesn't show names.
      const names = (hs: CraftSlot[]) => hs.map((h) => h.text).join(", ");
      if (budget === "cheap") plan.notes.push(`It still misses ${u.name} (${u.text}), but its ${u.affix}es are full. Swapping one out takes Chaos Orbs or better, which are rare in the campaign.`);
      else if (budget === "best" && desJunk) {
        step("Omen of Light", "Right-click it first: the next Orb of Annulment removes only the desecrated mod.", "safe");
        desJunk.step = step("Orb of Annulment", `Removes ${desJunk.text} (desecrated), freeing a ${u.affix}.`, "safe");
        step(`Omen of ${sideOmen} Exaltation`, `The next Exalted Orb adds only a ${u.affix}.`, "safe");
        now[u.affix]--;
        const n = roll(u, ex.name, u.affix);
        brought.set(u.group, step(ex.name, `Adds a ${u.affix}. ${odds(u, n)}${ex.note}`, "gamble", 1, n));
      } else if (fm && junk.length && !fractured) {
        const n = step(fm, `1.0 league: mark ${names(junk)} with it, then reforge at Varric's Reforging Bench. Each marked mod becomes a new random mod and is locked (fractured) for good. You pick what goes, not what comes.`, "gamble", junk.length);
        for (const h of junk) h.step = n;
        brought.set(u.group, n);
      } else if (budget === "best" && allJunk) {
        step(`Omen of ${sideOmen} Erasure`, `Right-click it first: the next Chaos Orb removes only a ${u.affix} and adds a ${u.affix} back.`, "safe");
        const c = orb("Chaos Orb", ilvl, budget).name;
        now[u.affix]--;
        const n = roll(u, c, u.affix);
        brought.set(u.group, step(c, `Swaps a ${u.affix}. ${odds(u, n)}`, "gamble", 1, n));
      } else {
        if (budget === "best") step("Omen of Whittling", "Right-click it first: the next Chaos Orb removes the lowest-level mod instead of a random one.", "safe");
        const c = orb("Chaos Orb", ilvl, budget).name;
        const removable = [...haves].filter((h) => h.kind !== "fractured").length;
        now[u.affix]--;
        // 1 in (mods it can remove / useless ones on the full side) x (families that can roll then); Whittling picks by level, so no odds.
        const n = budget !== "best" && junk.length ? Math.round((removable / junk.length) * (roll(u, c) ?? 0)) : undefined;
        brought.set(u.group, step(c, "Full: removes a mod and adds a random one. Only if a mod is useless.", "risky", 1, n));
      }
    }

    // Campaign: an Upgrading Forgemark raises a wanted mod one tier (item level 35 and below).
    const up = UPGRADING[g ?? "jewel"];
    const low = haves.filter((h) => h.wanted && h.tier && h.tier > 1 && h.kind !== "fractured").sort((a, b) => (b.tier ?? 0) - (a.tier ?? 0))[0];
    if (up && low && ilvl <= 35 && !fractured && !plan.steps.some((s) => s.text.startsWith("1.0 league")))
      low.step = step(up, `1.0 league: mark ${low.text} (T${low.tier}) with it and reforge at Varric's Reforging Bench: it goes up one tier.`, "safe");

    // Endgame, last: a Divine Orb rerolls every value within its tier, worth it when a wanted mod rolled low.
    const lowRoll = haves.filter((h) => h.wanted && h.roll !== undefined && h.roll < 0.5);
    if (budget === "best" && ilvl >= 65 && lowRoll.length)
      step("Divine Orb", `Last, once the mods are final: rerolls every value within its tier. ${names2(lowRoll)} rolled low.`, "gamble");
  }
  const q = craftKind(item.itemClass ?? base.type, item.baseType);
  const qn = Math.ceil((20 - (item.quality ?? 0)) / 5); // shortcut: 5% per use is the campaign amount; higher item levels add less (unconfirmed for 1.0)
  if (q && q !== "jewellery" && (item.quality ?? 0) < 20) step(QUALITY[q], `Quality to 20% (now ${item.quality ?? 0}%): more of the base's stats.`, "safe", qn);
  // Rings and amulets take quality from a Catalyst, which boosts mods with its tag.
  const catalysed = plan.steps.some((s) => s.currency === "Omen of Catalysing Exaltation");
  const qNow = catalysed ? 0 : (item.quality ?? 0);
  const cat = /^(Ring|Amulet)$/.test(base.type ?? "") && budget !== "cheap" && qNow < 20 ? wants.map(catalyst).find(Boolean) : undefined;
  if (cat) step(cat, `Quality to 20% (now ${qNow}%${catalysed ? " after the omen" : ""}): your guide's ${cat.split(" ")[0]} mods get up to 20% stronger. Another catalyst would replace this quality.`, "safe", Math.ceil((20 - qNow) / 5));

  for (const p of planned) if (p.slot.step) brought.set(p.row.group, p.slot.step);
  const named = new Set<string>();
  for (const w of gaps) {
    const have = haves.find((h) => h.low && groupOf.has(h) && w.template && item.mods.some((m) => m.template === w.template && h.text.includes(m.text)));
    const r = have ? undefined : wantedRow(data, base, w, ilvl);
    const own = !have && !r && perfectFor(data, base, w, ilvl);
    const key = (have && groupOf.get(have)) ?? r?.group ?? (own && perfectWant?.name === own.name ? "perfect" : (w.template ?? w.stat ?? ""));
    if (named.has(key)) continue;
    named.add(key);
    plan.aims.push({ text: wantName(w), step: brought.get(key) });
  }

  plan.maxPrefix = plan.maxSuffix = cap;
  for (const side of [plan.prefixes, plan.suffixes] as const)
    while (side.length < cap) side.push({ affix: side === plan.prefixes ? "prefix" : "suffix", state: "open", text: "open" });
  if (g === "jewel" && base.subType !== "Radius") plan.notes.push("No essence works on jewels: orbs, omens and bones only.");
  if (g === "jewel" && budget === "best")
    plan.notes.push("Endgame: Delirium liquids can trade a random mod for \"+1 Prefix (or Suffix) Modifier allowed\", room for a 5th mod. Check the liquid's text first: which one does it is unconfirmed here.");
  if (crafted) plan.notes.push("It already has a crafted mod: no essence can be used on it.");
  if (desecrated) plan.notes.push("It has a desecrated mod: no bone can be used on it. If it's still hidden, reveal it at the Well of Souls.");
  if (fractured) plan.notes.push("It has a fractured mod: that one can't be changed, and no Forgemark works on it.");
  return plan;
}

const names2 = (hs: CraftSlot[]) => hs.map((h) => h.text).join(", ");
/** A want in a few plain words: "# to maximum Life" -> "life", "#% to Cold Resistance" -> "cold resistance", "# to Evasion Rating" -> "evasion". */
export const wantName = (w: Pick<CraftWant, "stat" | "template">) =>
  (w.stat ? STAT_LABEL[w.stat] : modLabel(makeMod((w.template ?? "").replace(/#/g, "1"), "explicit")))
    .replace(/\b(ele )?res\b/, (_, e) => `${e ? "elemental " : ""}resistance`)
    .replace(/^(adds to|to|increased) /i, "")
    .replace(/ Rating$/, "")
    .toLowerCase();
