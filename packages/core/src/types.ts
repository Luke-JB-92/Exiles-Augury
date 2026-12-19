export type Rarity = "Normal" | "Magic" | "Rare" | "Unique" | "Currency" | "Gem" | "Other";

export type ModKind =
  | "implicit"
  | "explicit"
  | "rune"
  | "enchant"
  | "crafted"
  | "fractured"
  | "desecrated"
  | "unique"
  /** Guide target for a trade pseudo total ("#% total Resistance"): matches any mod adding one of its stats. */
  | "pseudo";

export interface Mod {
  /** Mod text as shown in game, with range annotations removed. */
  text: string;
  kind: ModKind;
  /** Text with every number replaced by "#", "reduced" normalised to "increased". */
  template: string;
  /** Numbers in order of appearance (negated when the mod said "reduced"). */
  values: number[];
  /** From Ctrl+Alt+C headers: prefix or suffix, the game's tier (1 = best) and which header it sat under (hybrid lines share one). */
  affix?: "prefix" | "suffix";
  tier?: number;
  header?: number;
  /** From Ctrl+Alt+C range hints "+25(20-30)": where the first value sits in its range, 0 = lowest, 1 = highest. */
  roll?: number;
}

export interface Item {
  rarity: Rarity;
  /** Unique or rare name; undefined for normal/magic. */
  name?: string;
  baseType: string;
  itemClass?: string;
  itemLevel?: number;
  quality?: number;
  sockets?: string;
  requiredLevel?: number;
  /** Attribute requirements from "Requires: Level 30, 40 Str, 20 Dex". */
  requires?: { strength?: number; dexterity?: number; intelligence?: number };
  /** Raw "Key: value" properties (Armour, Energy Shield, Stack Size, ...). */
  properties: Record<string, string>;
  mods: Mod[];
  corrupted: boolean;
  unidentified: boolean;
  mirrored?: boolean;
  /** Lines the parser could not place. Kept so nothing is lost silently. */
  unknownLines?: string[];
}

export interface Gem {
  name: string;
  level: number;
  quality: number;
  support: boolean;
  enabled: boolean;
  skillId?: string;
}

export interface SkillGroup {
  label?: string;
  slot?: string;
  enabled: boolean;
  gems: Gem[];
}

export interface StatTotals {
  life?: number;
  energyShield?: number;
  mana?: number;
  spirit?: number;
  /** Spirit not reserved by buffs or minions; negative when more is reserved than there is. */
  spiritFree?: number;
  /** Highest attribute requirement of the gear and gems in use. */
  reqStrength?: number;
  reqDexterity?: number;
  reqIntelligence?: number;
  fireRes?: number;
  coldRes?: number;
  lightningRes?: number;
  chaosRes?: number;
  /** Resistance above the cap, when PoB saved it (uncapped = res + overCap). */
  fireResOverCap?: number;
  coldResOverCap?: number;
  lightningResOverCap?: number;
  strength?: number;
  dexterity?: number;
  intelligence?: number;
  armour?: number;
  evasion?: number;
}

export interface Build {
  className: string;
  ascendancy?: string;
  level: number;
  /** Allocated passive node ids. */
  passives: number[];
  skills: SkillGroup[];
  /** Equipped items by PoB slot name ("Helmet", "Ring 1", ...). */
  items: Record<string, Item>;
  /** Jewels in passive tree sockets (PoB), by socket node id. */
  jewels?: { node: number; item: Item }[];
  stats: StatTotals;
  /** Name of the main active skill, if PoB marked one. */
  mainSkill?: string;
  /** Whether stat totals came from PoB's saved PlayerStat entries. */
  statsFromPob: boolean;
  /** PoB's resistance penalty setting when the user set one; absent means PoB's default (endgame). */
  resPenalty?: number;
  /** Guide builds from Maxroll .build files: ascendancy points the guide expects (passive ids are not PoB's). */
  ascendancyPoints?: number;
  /** Guide builds from Maxroll .build files: tree passives in allocation order, with display names. */
  passiveSteps?: { id: string; name: string; node?: number; set?: number }[];
  /** Guide builds from Maxroll .build files: weapons and off-hands of the other weapon sets, which aren't compared. */
  swapItems?: Item[];
  /** Guide builds from Maxroll .build files: stat priorities and notes per slot. */
  slotGuides?: Record<string, SlotGuide>;
}

export interface SlotGuide {
  baseType: string;
  /** For example "Int Base". */
  baseNote?: string;
  unique?: string;
  required: string[];
  optional: string[];
  notes?: string;
}

export interface GuideStage {
  id: string;
  label: string;
  /** Level used for stage picking. Defaults to the stage build's level. */
  level: number;
  code: string;
  /** Optional note on the content tier the stage expects (for example "Tier 5 maps"). */
  content?: string;
  /** "maxroll": code holds a Maxroll .build file (JSON) and level is the level the stage starts at. Default: PoB code. */
  source?: "pob" | "maxroll";
}

export interface Guide {
  name: string;
  stages: GuideStage[];
}

/** Passive tree facts the ranker needs; supplied by @exile-sherpa/data. */
export interface TreeInfo {
  /** Ascendancy name -> ascendancy node ids (start nodes excluded). */
  ascendancyNodes: Record<string, number[]>;
  /** Node ids that are class start nodes (not counted as spent points). */
  classStarts: number[];
}

/** Price lookup; values in exalted orbs. */
export interface PriceIndex {
  uniques: Record<string, number>;
  currency: Record<string, number>;
  /** Exalted orbs per divine orb, when known. */
  exPerDivine?: number;
  fetchedAt?: number;
  stale?: boolean;
}

export interface Thresholds {
  /** Resistance cap for fire/cold/lightning. */
  resCap: number;
  /** Life or ES more than this fraction below the guide triggers a tier 1 gap. */
  lifeEsGapFraction: number;
  /** Gem level gap that counts as a tier 3 gap. */
  gemLevelGap: number;
  /** Exalted orbs you have on hand; null when unknown. */
  currencyOnHandEx: number | null;
  /** Rough cost of a rare upgrade, used for the "farm about N ex" activity; null to skip. */
  rareUpgradeEstimateEx: number | null;
  /** Minimum value in ex for a "Sell" verdict on priced items. */
  sellMinEx: number;
  /** Minimum item level for a "Craft base" verdict. */
  craftBaseMinItemLevel: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  resCap: 75,
  lifeEsGapFraction: 0.15,
  gemLevelGap: 2,
  currencyOnHandEx: null,
  rareUpgradeEstimateEx: null,
  sellMinEx: 1,
  craftBaseMinItemLevel: 75,
};
