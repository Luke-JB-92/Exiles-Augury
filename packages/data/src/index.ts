import treeJson from "../generated/tree.json";
import treeMapJson from "../generated/tree-map.json";
import basesJson from "../generated/bases.json";
import tradeStatsJson from "../generated/trade-stats.json";
import campaignJson from "../generated/campaign-bonuses.json";
import gemsJson from "../generated/gems.json";
import skillWeaponsJson from "../generated/skill-weapons.json";
import skillLevelsJson from "../generated/skill-levels.json";
import skillHandsJson from "../generated/skill-hands.json";
import iconsJson from "../generated/icons.json";
import craftingJson from "../generated/crafting.json";
import type { CraftBase, CraftData, TreeInfo, TradeStatMap } from "@exile-sherpa/core";

export * from "./ninja.js";

export const ATTRIBUTION = [
  "Passive tree, item base and gem data: Path of Building Community (PoE2), MIT licence, https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2. Game data (c) Grinding Gear Games.",
  "Trade stat ids and item picture links: Exiled Exchange 2, MIT licence, https://github.com/Kvan7/Exiled-Exchange-2. Item pictures (c) Grinding Gear Games, loaded from web.poecdn.com.",
  "Base loot filter: NeverSink's filter for PoE2, MIT licence, https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2.",
  "Prices: poe.ninja, https://poe.ninja.",
];

const icons = iconsJson as Record<string, string>;
/** Usual inventory size by item class, for bases without a picture link (knives had none). */
const CLASS_SIZE: Record<string, [number, number]> = {
  Daggers: [1, 3], Wands: [1, 3], Sceptres: [1, 3], "One Hand Maces": [1, 3], "One Hand Swords": [1, 3], "One Hand Axes": [1, 3],
  Claws: [2, 2], Spears: [1, 4], Flails: [1, 3], Bows: [2, 4], Crossbows: [2, 4], Quarterstaves: [2, 4], Staves: [2, 4],
  "Two Hand Maces": [2, 4], "Two Hand Swords": [2, 4], "Two Hand Axes": [2, 4], Quivers: [2, 3], Foci: [2, 2], Shields: [2, 3], Bucklers: [2, 2],
  "Body Armours": [2, 3], Helmets: [2, 2], Gloves: [2, 2], Boots: [2, 2], Belts: [2, 1], Rings: [1, 1], Amulets: [1, 1],
  "Life Flasks": [1, 2], "Mana Flasks": [1, 2], Charms: [1, 1], Jewels: [1, 1],
};

/** Inventory size (cells) of a unique or base, read from its picture link, else by item class; 1x1 when unknown. */
export function itemSize(name: string | undefined, baseType: string | undefined, itemClass?: string): { w: number; h: number } {
  const path = (name && icons[name]) || (baseType && (icons[baseType] ?? icons[resolveBase(baseType) ?? ""]));
  try {
    // "gen/image/<base64url JSON>/..." -> [25, 14, { f, w, h, ... }]
    const seg = path ? path.split("/")[2] : "";
    const json = JSON.parse(atob(seg.replace(/-/g, "+").replace(/_/g, "/")));
    const o = json[2] ?? {};
    if (Number.isInteger(o.w) && Number.isInteger(o.h)) return { w: o.w, h: o.h };
  } catch {
    /* no picture or another link format */
  }
  const c = itemClass && CLASS_SIZE[itemClass];
  return c ? { w: c[0], h: c[1] } : { w: 1, h: 1 };
}
/** Picture link for an item: the unique's own picture, else its base type's. */
export function itemIcon(name: string | undefined, baseType: string | undefined): string | undefined {
  // PoB stores normal and magic items under their full name ("Hale Shabby Hood of the Seal"): fall back to the base in it
  const path = (name && icons[name]) || (baseType && (icons[baseType] ?? icons[resolveBase(baseType) ?? ""]));
  return path ? `https://web.poecdn.com/${path}` : undefined;
}

interface TreeJson {
  ascendancies: Record<string, { start: number | null; nodes: number[]; notables: number[] }>;
  classes: Record<string, string[]>;
  notables: Record<string, string>;
  classStarts: number[];
  ids: Record<string, number>;
}
const tree = treeJson as unknown as TreeJson;

export const treeInfo: TreeInfo = {
  ascendancyNodes: Object.fromEntries(Object.entries(tree.ascendancies).map(([k, v]) => [k, v.nodes])),
  classStarts: tree.classStarts,
};
export const classes: Record<string, string[]> = tree.classes;

/** PoB node id for a passive's string id ("auras1"), as Client.txt and Maxroll .build files name them. */
export function passiveNode(stringId: string): number | undefined {
  return tree.ids[stringId];
}

const treeMap = treeMapJson as unknown as { nodes: Record<string, [number, number, number, string]>; edges: [number, number][] };
/** A main-tree node's position, kind and name, for the passive map (ascendancy nodes are not in it). */
export function treeNode(id: number): { x: number; y: number; kind: number; name: string } | undefined {
  const n = treeMap.nodes[id];
  return n && { x: n[0], y: n[1], kind: n[2], name: n[3] };
}
export const treeEdges: [number, number][] = treeMap.edges;

export interface BaseInfo {
  type: string;
  subType?: string;
  level?: number;
  implicit?: string;
  /** Attack weapons: [physical min, max, elemental + chaos min, max, attacks per second]. */
  w?: [number, number, number, number, number, number];
  /** Armour pieces: base [armour, evasion, energy shield]. */
  d?: [number, number, number];
  /** Shields and body armours: [block chance %, movement speed penalty %]. */
  x?: [number, number];
  /** Flasks and charms: [life or mana recovered (0 for charms), seconds, charges per use, max charges]. */
  f?: [number, number, number, number];
}
export const bases: Record<string, BaseInfo> = (basesJson as unknown as { bases: Record<string, BaseInfo> }).bases;
export const tradeStats: TradeStatMap = tradeStatsJson as TradeStatMap;

const baseNamesByLength = Object.keys(bases).sort((a, b) => b.length - a.length);

/** Finds the base type inside a magic/normal item name ("Crackling Temple Maul of the Brute" -> "Temple Maul"). */
export function resolveBase(nameLine: string): string | undefined {
  const n = nameLine.replace(/^Superior\s+/, "");
  if (bases[n]) return n;
  for (const b of baseNamesByLength) {
    const i = n.indexOf(b);
    if (i >= 0 && (i === 0 || n[i - 1] === " ") && (i + b.length === n.length || n[i + b.length] === " ")) return b;
  }
  return undefined;
}

/** Base damage of an attack weapon, or undefined (not a weapon, or a caster staff/wand/sceptre). */
export function weaponBase(baseType: string): BaseInfo["w"] {
  // PoB stores normal and magic items under their full name ("Superior Crude Bow", "Heavy Crude Bow of Skill")
  return bases[baseType]?.w ?? bases[resolveBase(baseType) ?? ""]?.w;
}

/** Every base of a PoB base type ("Helmet", "Bow"), in PoB's order. */
export function basesOfType(type: string): string[] {
  return Object.keys(bases).filter((k) => bases[k].type === type);
}

/** The line a base belongs to: same type, and the same implicit (any numbers), else the same defences (armour) or the same
 *  speed, critical hit chance and damage kind (weapons). undefined: nothing to tell its line by. */
function baseLine(b: BaseInfo | undefined): string | undefined {
  const by = b?.implicit?.replace(/\([^)]*\)|[\d.]+/g, "#") ?? (b?.w && [b.w[4], b.w[5], b.w[2] > 0].join());
  return b && (by || b.d) ? [b.type, b.subType, by, b.d?.map((x) => x > 0)].join("|") : undefined;
}

/** Every tier of a base's line that drops, with the item level it drops from: the base itself, and all others but those
 *  without a level (starter and special ones). Runeforged bases have none: an ordinary base never stands in for one. */
export function baseTiers(baseType: string): { name: string; level: number }[] {
  const line = baseLine(bases[baseType]);
  if (!line || baseType.startsWith("Runeforged ")) return [];
  return Object.entries(bases).flatMap(([name, b]) => (name === baseType || (b.level !== undefined && !name.startsWith("Runeforged ") && baseLine(b) === line) ? [{ name, level: b.level ?? 1 }] : []));
}

/** Base defences of an armour piece, or undefined. */

export function defenceBase(baseType: string): BaseInfo["d"] {
  return bases[baseType]?.d ?? bases[resolveBase(baseType) ?? ""]?.d;
}

/** Block chance and movement speed penalty (both in %) of a shield or body armour, or undefined. */
export function armourExtra(baseType: string): BaseInfo["x"] {
  return bases[baseType]?.x ?? bases[resolveBase(baseType) ?? ""]?.x;
}

/** Flask or charm base: its plain name, subType (Life / Mana) and PoB's numbers, or undefined. */
export function flaskBase(baseType: string): { name: string; subType?: string; f: number[] } | undefined {
  const name = bases[baseType] ? baseType : resolveBase(baseType) ?? "";
  const b = bases[name];
  return b?.f && { name, subType: b.subType, f: b.f };
}

/** Mods with prefix/suffix and tiers, and the essences, for the crafting tab (PoB data). */
export const craftData = craftingJson as unknown as CraftData;
/** Type, subType and roll tags of a base, for the crafting planner. */
export function craftBase(baseType: string): CraftBase {
  const n = bases[baseType] ? baseType : resolveBase(baseType) ?? baseType;
  return { type: bases[n]?.type, subType: bases[n]?.subType, tags: (craftingJson.baseTags as Record<string, string[]>)[n] ?? [] };
}

const TRADE_WEAPONS = ["Bow", "Crossbow", "Spear", "Talisman", "Dagger", "Wand", "Claw", "Flail", "Sceptre", "Staff", "One Hand Mace", "One Hand Sword", "One Hand Axe", "Two Hand Mace", "Two Hand Sword", "Two Hand Axe"];
/** Trade site category of a weapon or off-hand base ("weapon.bow", "armour.quiver"); undefined for everything else. */
export function tradeCategory(baseType: string): string | undefined {
  const { type = "", subType } = craftBase(baseType);
  if (subType === "Warstaff") return "weapon.warstaff";
  if (TRADE_WEAPONS.includes(type)) return `weapon.${type.toLowerCase().replace(/^(one|two) hand /, "$1")}`;
  if (type === "Shield") return subType === "Evasion" ? "armour.buckler" : "armour.shield";
  return type === "Quiver" || type === "Focus" ? `armour.${type.toLowerCase()}` : undefined;
}

/** PoB base "type" ("Ring", "Body Armour", ...) for an item base, used when item text has no Item Class. */
export function baseClass(baseType: string): string | undefined {
  return bases[baseType]?.type;
}

export interface CampaignAct {
  act: number;
  label: string;
  bonuses: string[];
}
export const campaignActs: CampaignAct[] = (campaignJson as { acts: CampaignAct[] }).acts;

/** Tattoos are items, not logged as "received": they can't be checked, so they aren't counted. */
const logged = (b: string) => !/^Tattoo/.test(b);
/** Kind of reward, to match a log line ("+10% to Cold Resistance") to the quest list ("+10% Cold Resistance (Beira…)"). */
function bonusKind(text: string): string {
  if (/weapon set/i.test(text)) return "weapon";
  const res = /\+10% (?:to )?(Cold|Fire|Lightning|Chaos) Resistance/i.exec(text);
  if (res) return res[1].toLowerCase();
  if (/charm\]? slot/i.test(text)) return "charm";
  if (/\bSpirit\b/.test(text)) return "spirit";
  if (/maximum Life/i.test(text)) return "life";
  if (/maximum Mana/i.test(text)) return "mana";
  return "choice"; // Venom Draught, Karui Lesson, flask recovery: one of several rewards
}

/**
 * Permanent bonuses for acts fully passed (act < highestAct): how many, how many the log shows or the player
 * ticked off (`ticked`, as "Act 1: …" labels), and the quests not confirmed yet. Undefined when no act is complete.
 * The 1.0 log still records skill books but no longer the stat rewards (Lukas's log, Dec 2026), hence `ticked`.
 */
export function campaignProgress(
  highestAct: number,
  received: readonly string[] = [],
  ticked: readonly string[] = [],
): { expected: number; received: number; throughAct: string; missing: string[] } | undefined {
  const done = campaignActs.filter((a) => a.act < Math.floor(highestAct));
  if (!done.length) return undefined;
  const have = new Map<string, number>();
  for (const r of received) have.set(bonusKind(r), (have.get(bonusKind(r)) ?? 0) + 1);
  const missing: string[] = [];
  let expected = 0;
  for (const b of done.flatMap((a) => a.bonuses.filter(logged).map((t) => `${a.label}: ${t}`))) {
    expected++;
    if (ticked.includes(b)) continue;
    const k = bonusKind(b);
    if ((have.get(k) ?? 0) > 0) have.set(k, have.get(k)! - 1);
    else missing.push(b);
  }
  return { expected, received: expected - missing.length, throughAct: done[done.length - 1].label, missing };
}

const gems: Record<string, string> = (gemsJson as { gems: Record<string, string> }).gems;
const skillWeaponTypes: Record<string, string[]> = (skillWeaponsJson as { skills: Record<string, string[]> }).skills;
/** Weapon types an attack skill needs ("Lightning Arrow" -> ["Bow"]), from PoB; undefined for spells and unknown skills. */
export function skillWeapons(skill: string): readonly string[] | undefined {
  return skillWeaponTypes[skill];
}

const gemTags: Record<string, string[]> = (gemsJson as { tags: Record<string, string[]> }).tags;
const skillLevels = skillLevelsJson as unknown as { levels: Record<string, number[]>; convert: Record<string, number>; shield: Record<string, { base: number[]; per: [number, number] }> };
/** Relative damage of a skill at a gem level (Ice Shot: 1.99 at 11, 2.23 at 13), from PoB; undefined for minions, buffs and unknown skills. */
export function skillDamage(skill: string, level: number): number | undefined {
  const l = skillLevels.levels[skill];
  return l?.[Math.max(1, Math.min(l.length, Math.round(level))) - 1];
}
/** Relative damage of a skill that hits with the shield (Shield Wall), at a gem level and for the shield's armour and evasion; undefined for other skills. */
export function shieldHit(skill: string, level: number, armour: number, evasion: number): number | undefined {
  const s = skillLevels.shield[skill];
  const mult = skillDamage(skill, level);
  if (!s || !mult) return undefined;
  return mult * (s.base[Math.max(1, Math.min(s.base.length, Math.round(level))) - 1] + s.per[0] * armour + s.per[1] * evasion);
}
/** What an attack skill deals with two equal weapons against one (Earthquake: 1.38), measured in PoB; 1 for most skills. */
export function dualWield(skill: string): number {
  return (skillHandsJson as { dualWield: Record<string, number> }).dualWield[skill] ?? 1;
}
/** Percent of physical damage the skill itself converts to another type (Ice Shot: 80), from PoB. */
export function skillConvert(skill: string): number {
  return skillLevels.convert[skill] ?? 0;
}

/** Tags of an active skill ("Ice Shot" -> ["attack", "cold", "projectile"]), from PoB. */
export function skillTags(skill: string): readonly string[] | undefined {
  return gemTags[skill] ?? gemTags[`${skill}: {0}`]; // "Spectre: {0}": the monster is picked in game
}

/** Gem name for a metadata id ("Metadata/Items/Gem/SupportGemRageThree" -> "Rage III"). */
export function gemName(id: string): string | undefined {
  const seg = id.split("/").pop() ?? id;
  const sup = /^SupportGem(.+?)(Two|Three|Four)?$/.exec(seg); // PoB keys some supports as SkillGem<X>Support<Tier>
  return gems[seg] ?? (sup ? gems[`SkillGem${sup[1]}Support${sup[2] ?? ""}`] : undefined);
}

/** Internal ascendancy id from Maxroll ("Huntress2") -> class and ascendancy name (PoB's class order). */
export function ascendancyById(id: string): { className: string; ascendancy?: string } | undefined {
  const m = /^([A-Za-z]+?)(\d+)?$/.exec(id);
  const cls = m && Object.keys(classes).find((c) => c.toLowerCase() === m[1].toLowerCase());
  if (!cls) return undefined;
  return { className: cls, ascendancy: m![2] ? classes[cls][Number(m![2]) - 1] : undefined };
}
