// Sample drops for the Loot filter tab: what drops at four points of the game, plus one drop per rule of Augury's filter,
// each run through the real filter file (Augury's blocks + the base filter) by evaluateFilter.
import { HIDE_COMMENT, LOOK_COMMENT, type CatalogItem } from "./filterLooks.js";
import { evaluateFilter, type FilterBlock, type FilterItem, type FilterStyle } from "./filterEval.js";
import { lootFilterRules, type FilterRule, type LootFilterData, type LootFilterRules, type LootFilterStage } from "./lootFilter.js";

export interface PreviewStop {
  id: string;
  label: string;
  area: number;
  /** Tier of the waystones that drop here (maps only). */
  waystone?: number;
}
// Area levels: a mid act-1 zone, the last campaign acts, a tier 5 and a tier 15 map (waystone tier = area - 64).
export const PREVIEW_STOPS: PreviewStop[] = [
  { id: "early", label: "Early campaign", area: 12 },
  { id: "late", label: "Late campaign", area: 52 },
  { id: "maps", label: "Endgame", area: 69, waystone: 5 },
  { id: "lateMaps", label: "Late endgame", area: 79, waystone: 15 },
];

export type DropKind = FilterRule["example"]["kind"];

export interface PreviewBase {
  type: string;
  subType?: string;
  level?: number;
  implicit?: string;
  d?: readonly number[];
}
export interface PreviewData extends LootFilterData {
  base: (baseType: string) => PreviewBase | undefined;
  size: (baseType: string, itemClass: string) => { w: number; h: number };
}

export interface PreviewDrop {
  name: string;
  kind: DropKind;
  item: FilterItem;
  /** The Augury rule this drop was picked to show. */
  rule?: keyof LootFilterRules;
}

export interface PreviewResult {
  name: string;
  kind: DropKind;
  rule?: keyof LootFilterRules;
  itemLevel?: number;
  shown: boolean;
  style: FilterStyle;
  /** Who decided the look: Augury's block, the base filter's, or nobody (the game's default). */
  by: "you" | "augury" | "base" | "none";
  block: string;
  line: number;
}

// PoE2 filter class of a base, from PoB's base type (and subtype for staves and shields).
const SIMPLE_CLASS: Record<string, string> = {
  Amulet: "Amulets", Ring: "Rings", Belt: "Belts", Helmet: "Helmets", "Body Armour": "Body Armours", Gloves: "Gloves", Boots: "Boots",
  Bow: "Bows", Crossbow: "Crossbows", Dagger: "Daggers", Spear: "Spears", Talisman: "Talismans", Wand: "Wands", Sceptre: "Sceptres",
  "One Hand Mace": "One Hand Maces", "Two Hand Mace": "Two Hand Maces", "One Hand Sword": "One Hand Swords", "Two Hand Sword": "Two Hand Swords",
  "One Hand Axe": "One Hand Axes", "Two Hand Axe": "Two Hand Axes", Claw: "Claws", Flail: "Flails", Quiver: "Quivers", Focus: "Foci",
  Trap: "Traps", Jewel: "Jewels", Charm: "Charms",
};
const SHIELD_CLASS: Record<string, string> = { Armour: "Tower Shields", Evasion: "Bucklers", "Armour/Evasion": "Targes", "Armour/Energy Shield": "Crest Shields" };

export function filterClass(b: PreviewBase | undefined): string | undefined {
  if (!b) return undefined;
  if (b.type === "Staff") return b.subType === "Warstaff" ? "Quarterstaves" : "Staves";
  if (b.type === "Shield") return SHIELD_CLASS[b.subType ?? ""];
  if (b.type === "Flask") return b.subType === "Mana" ? "Mana Flasks" : "Life Flasks";
  return SIMPLE_CLASS[b.type];
}

function gear(data: PreviewData, baseType: string, rarity: FilterItem["rarity"], stop: PreviewStop, extra: Partial<FilterItem> = {}): PreviewDrop | undefined {
  const b = data.base(baseType);
  const cls = filterClass(b);
  if (!b || !cls) return undefined;
  const size = data.size(baseType, cls);
  const kind = rarity;
  return {
    name: baseType,
    kind,
    item: { class: cls, baseType, rarity, itemLevel: stop.area, areaLevel: stop.area, defences: b.d ? [...b.d] : undefined, width: size.w, height: size.h, ...extra },
  };
}

const currency = (baseType: string, stop: PreviewStop, stackSize = 1, cls = "Stackable Currency"): PreviewDrop => ({
  name: stackSize > 1 ? `${stackSize}x ${baseType}` : baseType,
  kind: "Currency",
  item: { class: cls, baseType, rarity: "Normal", stackSize, areaLevel: stop.area, width: 1, height: 1 },
});
const gold = (stackSize: number, stop: PreviewStop): PreviewDrop => ({
  name: `${stackSize} Gold`,
  kind: "Currency",
  item: { class: "Gold", baseType: "Gold", rarity: "Normal", stackSize, areaLevel: stop.area, width: 1, height: 1 },
});
const gem = (baseType: string, level: number, stop: PreviewStop): PreviewDrop => ({
  name: `${baseType} (Level ${level})`,
  kind: "Gem",
  item: { class: baseType.includes("Support") ? "Uncut Support Gems" : "Uncut Skill Gems", baseType, rarity: "Normal", gemLevel: level, areaLevel: stop.area, width: 1, height: 1 },
});

/** The usual gold pile and uncut gem levels at an area level. */
const goldPile = (a: number) => (a < 30 ? 38 : a < 65 ? 412 : a < 75 ? 1630 : 5180);
const skillGemLevel = (a: number) => Math.max(1, Math.min(20, Math.round(a / 4)));
const supportGemLevel = (a: number) => Math.max(1, Math.min(5, Math.ceil(a / 18)));

/** An item of the looks list as it drops at the stop: gear in the given rarity, gold in the usual pile, uncut gems at the
 *  usual level, a waystone with its tier. */
export function catalogDrop(data: PreviewData, c: CatalogItem, rarity: FilterItem["rarity"], stop: PreviewStop): FilterItem {
  const a = stop.area;
  const g = c.group === "Gear bases" ? gear(data, c.name, rarity, stop) : undefined;
  if (g) return g.item;
  if (c.name === "Gold") return gold(goldPile(a), stop).item;
  const tier = /^Waystone \(Tier (\d+)\)$/.exec(c.name)?.[1];
  const gemLevel = c.cls.startsWith("Uncut") ? (c.cls === "Uncut Support Gems" ? supportGemLevel(a) : skillGemLevel(a)) : undefined;
  return { class: c.cls, baseType: c.name, rarity: "Normal", stackSize: 1, gemLevel, waystoneTier: tier ? Number(tier) : undefined, itemLevel: a, areaLevel: a, width: 1, height: 1 };
}

/** The highest-level base of a type that drops by this area level and passes ok. Bases without a drop level
 *  (starter and special ones) and Runeforged ones are left out: the stops start past the starter zone. */
function droppable(data: PreviewData, type: string, area: number, ok: (b: PreviewBase, name: string) => boolean = () => true): string | undefined {
  return (data.basesOfType?.(type) ?? [])
    .filter((n) => {
      const b = data.base(n);
      return b?.level !== undefined && b.level <= area && !n.startsWith("Runeforged ") && ok(b, n);
    })
    .sort((a, b) => (data.base(b)?.level ?? 1) - (data.base(a)?.level ?? 1))[0];
}

/** Drops the base filter decides on: currency, gold, waystones, gems and gear the guide doesn't ask for. */
export function commonDrops(stop: PreviewStop, data: PreviewData, guideBases: ReadonlySet<string>): PreviewDrop[] {
  const a = stop.area;
  const offType = (wanted: string) => (b: PreviewBase, n: string) => b.subType === wanted && !guideBases.has(n);
  // a resistance ring: the plainest jewellery there is
  const ring = droppable(data, "Ring", a, (b, n) => !guideBases.has(n) && /to (Fire|Cold|Lightning|Chaos) Resistance$/.test(b.implicit ?? ""));
  const out: (PreviewDrop | undefined)[] = [
    gold(goldPile(a), stop),
    currency("Orb of Transmutation", stop),
    currency("Orb of Augmentation", stop),
    a >= 30 ? currency("Regal Orb", stop) : currency("Transmutation Shard", stop, 4),
    a >= 30 ? currency("Exalted Orb", stop) : undefined,
    a >= 65 ? currency("Chaos Orb", stop) : undefined,
    a >= 75 ? currency("Divine Orb", stop) : undefined,
    stop.waystone ? { name: `Waystone (Tier ${stop.waystone})`, kind: "Normal", item: { class: "Waystones", baseType: `Waystone (Tier ${stop.waystone})`, rarity: "Normal", waystoneTier: stop.waystone, itemLevel: a, areaLevel: a, width: 1, height: 1 } } : undefined,
    gem("Uncut Skill Gem", skillGemLevel(a), stop),
    gem("Uncut Support Gem", supportGemLevel(a), stop),
    // gear of the wrong defence type and plain jewellery: what the base filter shows or hides on its own
    gear(data, droppable(data, "Body Armour", a, offType("Armour")) ?? "", "Normal", stop),
    gear(data, droppable(data, "Boots", a, offType("Energy Shield")) ?? "", "Magic", stop),
    ring ? gear(data, ring, "Rare", stop) : undefined,
    gear(data, droppable(data, "Two Hand Mace", a, (_, n) => !guideBases.has(n)) ?? "", "Rare", stop),
    gear(data, droppable(data, "Flask", a, (b) => b.subType === "Life") ?? "", "Normal", stop),
    // most of what drops is plain white and blue gear: the stricter the filter, the more of it goes
    gear(data, droppable(data, "Gloves", a, offType("Armour")) ?? "", "Magic", stop),
    gear(data, droppable(data, "Helmet", a, offType("Energy Shield")) ?? "", "Normal", stop),
    gear(data, droppable(data, "One Hand Mace", a, (_, n) => !guideBases.has(n)) ?? "", "Magic", stop),
    gear(data, droppable(data, "Shield", a, (_, n) => !guideBases.has(n)) ?? "", "Normal", stop),
    gear(data, droppable(data, "Belt", a, (_, n) => !guideBases.has(n)) ?? "", "Magic", stop),
  ];
  return out.filter((d): d is PreviewDrop => !!d);
}

/** One drop per Augury rule of this stage, as it would drop at the stop's area level. */
export function ruleDrops(stop: PreviewStop, st: LootFilterStage, rules: LootFilterRules, data: PreviewData, base?: FilterBlock[]): PreviewDrop[] {
  // a rule split by the base filter's alerts (gem levels, rune groups) shows its first part only; other tiers one per guide base
  const seen = new Set<string>();
  const here = lootFilterRules(st, rules, data, base).filter((r) => !r.area || (stop.area >= r.area[0] && stop.area <= r.area[1]));
  const list = here.filter((r) => r.rule === "craftBases" || (!seen.has(r.rule) && seen.add(r.rule)));
  return list.flatMap((r): PreviewDrop[] => {
    const { name, kind } = r.example;
    if (kind === "Gem") {
      const level = Number(/Level (\d+)/.exec(name)?.[1] ?? 1);
      return [{ ...gem("Uncut Skill Gem", level, stop), rule: r.rule }];
    }
    if (kind === "Currency") return [{ ...currency(name, stop, 1, "Augment"), rule: r.rule }];
    const rarity = kind as FilterItem["rarity"];
    // a base this rule names that drops here, if any does
    const pick = r.example.names?.find((n) => (data.base(n)?.level ?? 1) <= stop.area);
    const d = gear(data, pick ?? name, rarity, stop);
    return d ? [{ ...d, rule: r.rule }] : [];
  });
}

/** Runs drops through a parsed filter (a name shows once). Augury's blocks are the ones whose comment starts with "Exile's Augury". */
export function previewDropsThrough(blocks: FilterBlock[], drops: PreviewDrop[]): PreviewResult[] {
  const names = new Set<string>();
  return drops.filter((d) => !names.has(d.name) && names.add(d.name)).map((d) => {
    const v = evaluateFilter(blocks, d.item);
    return {
      name: d.name,
      kind: d.kind,
      rule: d.rule,
      itemLevel: d.item.itemLevel,
      shown: v.shown,
      style: v.style,
      by: !v.line ? "none" : v.block.startsWith(LOOK_COMMENT) || v.block.startsWith(HIDE_COMMENT) ? "you" : v.block.startsWith("Exile's Augury") ? "augury" : "base",
      block: v.block,
      line: v.line,
    };
  });
}
