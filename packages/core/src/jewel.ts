// Jewels: which jewel mods a build wants, and how good a jewel is for it. Guides (Maxroll .build) only mark the
// sockets, never the jewel, so Augury works out the target from the main skill's tags, its weapon and the gear's
// defence type. Mod pool: Path of Building's ModJewel.lua (crafting.json rows with jewel base tags).
import type { Build, Item } from "./types.js";
import { makeMod } from "./mods.js";
import type { CraftData } from "./craftPlan.js";
import { buildKeywords, modMaxima, modRuleWeight, type KeywordContext } from "./modRules.js";

const maxCache = new WeakMap<CraftData, Record<string, number>>();
const maxima = (data: CraftData) => maxCache.get(data) ?? (maxCache.set(data, modMaxima(data)), maxCache.get(data)!);

export type JewelBase = "Ruby" | "Emerald" | "Sapphire";
export interface JewelWant {
  template: string;
  /** Mod text with its range, "8–12% increased Cold Damage". */
  text: string;
  affix: "prefix" | "suffix";
  weight: number;
}
export interface JewelTarget {
  /** Colour whose mod pool fits the build best. */
  base: JewelBase;
  /** Best 2 prefixes and 2 suffixes on that base (a rare jewel has room for 2 + 2). */
  wants: JewelWant[];
  /** Every jewel mod that helps the build, by template, any colour. */
  weights: Record<string, number>;
  /** What the build is about, for the reasons ("cold", "projectile", "bows"). */
  keywords: string[];
  /** Jewel sockets the character has allocated, and the guide's sockets at this stage. */
  sockets: number;
  guideSockets: number;
  /** Jewels the character has socketed (PoB), with their score. */
  socketed: { node: number; item: Item; score: number }[];
  /** Unique jewels the guide socketed (PoB guides only: .build files can't name jewels). */
  uniques: string[];
}
/** What a jewel's roll is worth against a full gear roll, for mods only jewels have and PoB can't measure (shared ones run from 0.15 to 0.45: 12% of 40% projectile damage). */
const JEWEL_ROLL = 0.3;
/** Jewel-only mods whose rule weight was measured in PoB at the jewel's own roll, so they need no scaling. */
const MEASURED = /Accuracy Rating|increased (Attack|Melee|Elemental|Global Physical) Damage$|Damage with (Bows|Crossbows|Daggers|Maces|Quarterstaves|Spears|Swords)$|Rare and Unique Enemies$|^Damage Penetrates|from Equipped (Shield|Focus)$/i;
export interface JewelContext extends KeywordContext {
  /** Passive node kind (3 = jewel socket). */
  nodeKind?: (node: number) => number | undefined;
}

const COLOURS: [JewelBase, string][] = [["Ruby", "strjewel"], ["Emerald", "dexjewel"], ["Sapphire", "intjewel"]];
const show = (t: string) => t.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, "$1–$2");
const low = (t: string) => t.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, "$1");

/** Weight of each jewel mod template for these keywords (0 = no use). Shared rules: modRules.ts. */
export function jewelWeight(template: string, keywords: Iterable<string>): number {
  return Math.max(0, modRuleWeight(template, keywords));
}
const AFFIXES = new Set(["explicit", "crafted", "fractured", "desecrated", "implicit"]);
/** How much a jewel's mods help the build: sum of the weights of the mods it has. */
export function jewelScore(item: Item, weights: Record<string, number>): number {
  return item.mods.filter((m) => AFFIXES.has(m.kind)).reduce((s, m) => s + (weights[m.template] ?? 0), 0);
}
/** The jewel's mods that help, as text. */
export function jewelHits(item: Item, weights: Record<string, number>): string[] {
  return item.mods.filter((m) => AFFIXES.has(m.kind) && (weights[m.template] ?? 0) > 0).map((m) => m.text);
}

/** The jewel the build wants (guide stage first, else the character) and where the character's sockets stand. */
export function jewelTarget(character: Build | undefined, guide: Build | undefined, data: CraftData, ctx: JewelContext): JewelTarget | undefined {
  const b = guide ?? character;
  if (!b) return undefined;
  const keywords = buildKeywords(guide?.mainSkill ? guide : character?.mainSkill ? character : b, ctx);
  const max = maxima(data);
  const rows = data.mods
    .filter(([, , , , , tags]) => tags.some((t) => /^(str|dex|int)jewel$/.test(t)))
    .map(([a, , , group, texts, tags]) => {
      const template = makeMod(low(texts[0]), "explicit").template;
      // A rule's weight is for the mod's best roll on any item; a jewel rolls smaller (+1% max res vs +5% on a shield).
      const top = Math.abs(+(/-?[\d.]+/.exec(texts[0].replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, "$2"))?.[0] ?? 0));
      const scale = top && max[template] > top ? top / max[template] : MEASURED.test(template) ? 1 : JEWEL_ROLL;
      return { affix: (a === "P" ? "prefix" : "suffix") as JewelWant["affix"], group, tags, template, text: show(texts.join(", ")), weight: texts.length === 1 ? jewelWeight(template, keywords) * scale : 0 };
    });
  const weights: Record<string, number> = {};
  for (const r of rows) if (r.weight > 0) weights[r.template] = r.weight;
  let best: { base: JewelBase; wants: JewelWant[]; sum: number } | undefined;
  for (const [base, tag] of COLOURS) {
    const pool = rows.filter((r) => r.weight > 0 && r.tags.includes(tag)).sort((x, y) => y.weight - x.weight);
    const pick = (side: JewelWant["affix"]) => pool.filter((r) => r.affix === side).slice(0, 2);
    const wants = [...pick("prefix"), ...pick("suffix")].map(({ template, text, affix, weight }) => ({ template, text, affix, weight }));
    const sum = wants.reduce((s, w) => s + w.weight, 0);
    if (!best || sum > best.sum) best = { base, wants, sum };
  }
  const sockets = (x: Build | undefined) => (x?.passives ?? []).filter((n) => ctx.nodeKind?.(n) === 3).length;
  return {
    base: best!.base,
    wants: best!.wants,
    weights,
    keywords,
    sockets: sockets(character),
    guideSockets: sockets(guide),
    socketed: (character?.jewels ?? []).map((j) => ({ ...j, score: jewelScore(j.item, weights) })),
    uniques: (guide?.jewels ?? []).filter((j) => j.item.rarity === "Unique" && j.item.name).map((j) => j.item.name!),
  };
}
