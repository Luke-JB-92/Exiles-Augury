import type { Build, Item, PriceIndex, Thresholds } from "./types.js";
import { judgeCharm, judgeFlask, type FlaskBase, type FlaskJudgement } from "./flask.js";
import { DEFAULT_THRESHOLDS } from "./types.js";
import { DEF_PROPS, FLAT_DEF, LOCAL_DEF, STAT_LABEL, isSceptre, itemContributions, makeMod, modContributions, sameStat, type StatKey } from "./mods.js";
import { hasPassive, hasThirdRing, type PassiveName } from "./passives.js";
import { modWeight, formatEx } from "./rank.js";
import { slotsForItem } from "./trade.js";
import { explicitMods } from "./itemText.js";
import { jewelHits, jewelScore, type JewelTarget } from "./jewel.js";
import { buildKeywords, hasModRule, modRuleWeight } from "./modRules.js";
import { mapDangers, mapProfile } from "./waystone.js";
import { valueHint } from "./value.js";
import type { CraftBase, CraftData } from "./craftPlan.js";
import type { Mod } from "./types.js";

export type VerdictKind = "Equip" | "Sell" | "Craft base" | "Salvage" | "Disenchant" | "Vendor" | "Keep" | "Equipped" | "Danger";

/**
 * What to do with an item nobody needs. PoE2 has three vendor actions: the salvage bench turns quality
 * into quality currency and sockets into Artificer's Shards (gear only, not jewellery, flasks, charms or
 * jewels); disenchanting turns a magic, rare or unique item into a shard; anything else sells for gold.
 */
export function disposal(item: Item): { verdict: "Salvage" | "Disenchant" | "Vendor"; note: string } {
  const salvageable = !/Ring|Amulet|Belt|Flask|Charm|Jewel|Relic|Gem/i.test(item.itemClass ?? "");
  const quality = (item.quality ?? 0) > 0;
  const explicit = item.mods.filter((m) => m.kind === "explicit").length;
  const shard =
    item.rarity === "Magic" ? "a Transmutation Shard" : item.rarity === "Rare" ? (explicit >= 6 ? "2 Regal Shards" : "a Regal Shard") : item.rarity === "Unique" ? "a Chance Shard" : undefined;
  // Sockets first: Artificer's Shards are worth more than a shard or quality currency.
  if (salvageable && item.sockets) return { verdict: "Salvage", note: `Salvage it for Artificer's Shards${quality ? " and quality currency" : ""}` };
  if (shard) return { verdict: "Disenchant", note: `Disenchant it at a vendor for ${shard}` };
  if (salvageable && quality) return { verdict: "Salvage", note: "Salvage it for quality currency" };
  return { verdict: "Vendor", note: "Sell it to a vendor for gold" };
}

export interface Verdict {
  verdict: VerdictKind;
  /** Slot compared against, if the item is equippable. */
  slot?: string;
  /** Short headline, for example "UPGRADE: Ring 2". */
  headline: string;
  /** Reason lines; "+" for gains, "-" for losses, plain for notes. */
  reasons: string[];
  priceEx?: number;
  /** Crafting assistant: next currency steps (set by the app for Equip and Craft base verdicts). */
  craft?: string[];
}

export interface VerdictContext {
  character?: Build;
  /** Mod tiers (PoB data) and the base's tags, for the value hint of items nobody needs. */
  craftData?: CraftData;
  craftBase?: (baseType: string) => CraftBase;
  stageBuild?: Build;
  stageLabel?: string;
  prices?: PriceIndex;
  thresholds?: Partial<Thresholds>;
  /** Item class of a base type, from game data, when the item text lacks "Item Class". */
  baseClass?: string;
  /** Base damage of an attack weapon base: [phys min, phys max, ele+chaos min, max, attacks per second, crit chance %]. */
  weaponBase?: (baseType: string) => readonly number[] | undefined;
  /** Base defences of an armour piece: [armour, evasion, energy shield]. */
  defenceBase?: (baseType: string) => readonly number[] | undefined;
  /** Shields and body armours: [block chance %, movement speed penalty %] of the base. */
  armourExtra?: (baseType: string) => readonly number[] | undefined;
  /** Weapon types an attack skill needs (PoB names like "Bow"), undefined for spells. */
  skillWeapons?: (skill: string) => readonly string[] | undefined;
  /** Tags of an active skill ("Ice Shot" -> attack, cold, projectile), for the damage mods that reach it. */
  skillTags?: (skill: string) => readonly string[] | undefined;
  /** Relative damage of a skill at a gem level, to weigh "+# to Level" mods; undefined when unknown (minions, buffs). */
  skillDamage?: (skill: string, level: number) => number | undefined;
  /** Percent of physical damage a skill converts to another type (that part isn't leeched as physical). */
  skillConvert?: (skill: string) => number;
  /** Relative damage of a skill that hits with the shield, for the shield's armour and evasion; undefined for all other skills. */
  shieldHit?: (skill: string, level: number, armour: number, evasion: number) => number | undefined;
  /** What the skill deals with two equal weapons against one. */
  dualWield?: (skill: string) => number;
  /** Highest value a mod template rolls (PoB data), to weigh a roll against a full one (see modMaxima). */
  modMax?: (template: string) => number | undefined;
  /** PoB base type of any base ("Crude Bow" -> "Bow"), to know what the main hand holds. */
  classOf?: (baseType: string) => string | undefined;
  /** Add to PoB's resistances for the real values (campaign act penalty); null when unknown. See campaignResShift. */
  resShift?: number | null;
  /** Flask and charm bases: subType and [recovered, seconds, charges per use, max charges]. */
  flaskBase?: (baseType: string) => FlaskBase | undefined;
  /** The jewel the build wants and the character's jewel sockets (see jewelTarget). */
  jewel?: JewelTarget;
}

const TWO_HAND = new Set(["Bow", "Crossbow", "Staff", "Talisman", "Trap", "Two Hand Axe", "Two Hand Mace", "Two Hand Sword"]);
const GIANTS_BLOOD_WEAPONS = new Set(["Two Hand Axe", "Two Hand Mace", "Two Hand Sword"]);
const giantsBlood = (b: Build | undefined) => hasPassive(b, "Giant's Blood");
/** Passives that let an off-hand item go with a two-handed weapon. The first two halve what it gives. */
const PAIRS: [PassiveName, string, string][] = [["Arcane Archery", "Bow", "Wand"], ["Instruments of Power", "Staff", "Focus"], ["Lord of the Wilds", "Talisman", "Sceptre"]];
const pairing = (two: string | undefined, off: string | undefined, ...builds: (Build | undefined)[]) => PAIRS.find(([name, t, o]) => t === two && o === off && builds.some((b) => hasPassive(b, name)));
/** Mods a keystone makes useless for the character (not those of minions and allies, or that turn the stat into another). */
const OTHERS = /Minion|Companion|Allies|Totem|Offering|Shades/;
const SPIRIT = (t: string) => /^(# to|#% increased) Spirit$/.test(t);
const RECHARGE = (t: string) => /Energy Shield Recharge/.test(t);
const DEAD_MODS: [PassiveName, (t: string) => boolean][] = [
  ["Chaos Inoculation", (t) => (/\bLife\b/.test(t) && !/Energy Shield|\bMana\b/.test(t)) || t === "#% to Chaos Resistance"],
  ["Blood Magic", (t) => /\bMana\b/.test(t) && !/\bLife\b|Energy Shield/.test(t)],
  ["Resolute Technique", (t) => /\bCritical (Hit Chance|Damage Bonus)\b/.test(t) && !/against you/i.test(t)],
  ["Vaal Pact", (t) => /^# Life Regeneration|^(Gain|Grants) # Life per|^#% increased Life Regeneration|^Recover #% of maximum Life|Recouped as Life$/.test(t)],
  ["Zealot's Oath", RECHARGE],
  ["Scarred Faith", RECHARGE],
  ["Eternal Youth", RECHARGE],
  ["Embrace the Night", SPIRIT],
  ["Lead me through Grace...", SPIRIT],
];
/** What a passive does to a slot that no number here covers. */
const SLOT_NOTES: [PassiveName, RegExp, string][] = [
  ["Necromantic Talisman", /^Amulet/, "Necromantic Talisman: your minions get this amulet's mods, not you, so decide yourself"],
  ["Way of the Stonefist", /^Gloves/, "Way of the Stonefist turns glove mods into stronger ones, so this is only a rough comparison"],
];

/** How the build's main skill deals damage: attacks use the weapon's damage, spells their own, minions and buffs neither. Undefined when unknown. */
function dealsBy(ctx: VerdictContext): "attack" | "spell" | "other" | undefined {
  const skill = ctx.stageBuild?.mainSkill ?? ctx.character?.mainSkill;
  if (!skill) return undefined;
  const tags = ctx.skillTags?.(skill);
  if (tags?.includes("attack")) return "attack";
  if (ctx.skillWeapons?.(skill)?.length && !tags?.includes("minion")) return "attack";
  return !tags ? undefined : tags.includes("minion") ? "other" : tags.includes("spell") ? "spell" : undefined;
}

const mainSkillOf = (ctx: VerdictContext) => ctx.stageBuild?.mainSkill ?? ctx.character?.mainSkill;
/** The main skill, when it hits with the shield (Shield Wall, Shield Charge...): the weapon's damage does nothing for it. */
function shieldSkill(ctx: VerdictContext): string | undefined {
  const skill = mainSkillOf(ctx);
  return skill && ctx.shieldHit?.(skill, 1, 0, 0) !== undefined ? skill : undefined;
}
const isShield = (x: Item | undefined, ctx: VerdictContext) => !!x && !!ctx.armourExtra?.(x.baseType)?.[0];
/** The main skill's gem level in the character's build, 0 when it isn't there. */
function gemLevel(ctx: VerdictContext): number {
  const skill = mainSkillOf(ctx);
  return Math.max(0, ...(ctx.character?.skills ?? []).flatMap((g) => g.gems.filter((x) => x.name === skill && x.enabled).map((x) => x.level)));
}
/** Damage of a shield skill with one shield against another. Level 10 stands in for a gem the character doesn't have yet. */
function shieldDamage(item: Item, old: Item | undefined, ctx: VerdictContext): { r: number; skill: string } | undefined {
  const skill = shieldSkill(ctx);
  if (!skill || !isShield(item, ctx) || !isShield(old, ctx)) return undefined;
  const hit = (x: Item) => {
    const d = defencesOf(x, ctx);
    return ctx.shieldHit!(skill, gemLevel(ctx) || 10, d.armour, d.evasion)!;
  };
  return { r: hit(item) / hit(old!), skill };
}

/** Is this a unique the guide stage wears in a slot? */
const guideUnique = (item: Item, ctx: VerdictContext) => item.rarity === "Unique" && !!item.name && Object.values(ctx.stageBuild?.items ?? {}).some((i) => i.rarity === "Unique" && i.name === item.name);

/** Other active skills of the build (guide stage, else character) that can't use this weapon. Warning only: the main skill decides. */
export function otherSkillsCant(item: Item, ctx: VerdictContext): string[] {
  const type = ctx.baseClass;
  const b = ctx.stageBuild ?? ctx.character;
  if (!type || !WEAPON_TYPES.has(type) || !b || !ctx.skillWeapons) return [];
  // The guide's own choice: its other skills run from another weapon set, or its unique is worn for the mods.
  if (guideUnique(item, ctx) || (ctx.stageBuild?.items["Weapon 1"] && ctx.classOf?.(ctx.stageBuild.items["Weapon 1"].baseType) === type)) return [];
  const main = b.mainSkill;
  const names = new Set(b.skills.filter((g) => g.enabled).flatMap((g) => g.gems.filter((x) => x.enabled && !x.support).map((x) => x.name)));
  return [...names]
    .filter((n) => n !== main && ctx.skillWeapons!(n)?.length && !ctx.skillWeapons!(n)!.includes("None") && !ctx.skillWeapons!(n)!.includes(type))
    .map((n) => `- ${n} (also in your build) can't use a ${type.toLowerCase()}`);
}
const WEAPON_TYPES = new Set(["Bow", "Claw", "Crossbow", "Dagger", "Flail", "One Hand Axe", "One Hand Mace", "One Hand Sword", "Spear", "Staff", "Talisman", "Trap", "Two Hand Axe", "Two Hand Mace", "Two Hand Sword", "Wand", "Sceptre"]);

/**
 * Why the guide's main skill can't use this weapon, or undefined when it can (or nothing is known).
 * shortcut: checks the main skill only; check every attack skill if builds swap weapons.
 */
export function wrongWeapon(item: Item, ctx: VerdictContext): string | undefined {
  const skill = ctx.stageBuild?.mainSkill ?? ctx.character?.mainSkill;
  const both = [ctx.character, ctx.stageBuild];
  const type = ctx.baseClass;
  const gated = skill ? ctx.skillWeapons?.(skill) : undefined;
  const anyWeapon = !!skill && !!ctx.weaponBase?.(item.baseType) && !!ctx.skillTags?.(skill)?.includes("grenade") && both.some((b) => hasPassive(b, "Trarthan Ingenuity"));
  const needs = gated?.length && !gated.includes("None") && !anyWeapon ? gated : undefined;
  if (!type) return undefined;
  // The guide's own unique for a slot: worn for its mods, not to attack with (a sceptre next to a spear).
  if (guideUnique(item, ctx)) return undefined;
  if (type === "Body Armour" && item.rarity !== "Normal" && hasPassive(ctx.character, "Smith's Masterwork")) return "Smith's Masterwork: you can only wear a Normal body armour";
  const hand = WEAPON_TYPES.has(type) || /^(Quiver|Shield|Focus)$/.test(type);
  const worn = ctx.character?.items;
  if (hand && worn && !worn["Weapon 1"] && !worn["Weapon 2"] && hasPassive(ctx.character, "Hollow Palm Technique")) return "Hollow Palm Technique needs both hands empty";
  if (WEAPON_TYPES.has(type) && gated?.length === 1 && gated[0] === "None") return `${skill} needs an empty main hand: a ${type.toLowerCase()} would stop it`;
  if (shieldSkill(ctx)) {
    if (type === "Focus" || type === "Quiver") return `${skill} needs a shield: it can't use this ${type.toLowerCase()}`;
    if (TWO_HAND.has(type) && !(GIANTS_BLOOD_WEAPONS.has(type) && [ctx.character, ctx.stageBuild].some(giantsBlood))) return `${skill} needs a shield: this ${type.toLowerCase()} leaves no hand for it`;
  }
  // PoB calls caster staves and quarterstaves both "Staff"; only a quarterstaff has weapon damage.
  if (type === "Staff" && needs?.includes("Staff") && ctx.weaponBase && !ctx.weaponBase(item.baseType)) return `${skill} needs a quarterstaff: it can't use this caster staff`;
  const held = ctx.character?.items["Weapon 1"] ?? ctx.stageBuild?.items["Weapon 1"];
  const holds = held && ctx.classOf?.(held.baseType);
  if (!(type === "Sceptre" && item.rarity === "Unique") && pairing(holds, type, ...both)) return undefined;
  if (WEAPON_TYPES.has(type)) return skill && needs && !needs.includes(type) ? `${skill} needs a ${needs.map((n) => n.toLowerCase()).join(" or ")}: it can't use this ${type.toLowerCase()}` : undefined;
  if (type !== "Quiver" && type !== "Shield" && type !== "Focus") return undefined;
  // Off-hand: what the main hand holds is what the main skill needs, else the equipped (or guide's) main-hand weapon.
  const main = needs ?? (holds ? [holds] : undefined);
  if (!main) return undefined;
  const what = needs && skill ? skill : `your ${main[0].toLowerCase()}`;
  // Giant's Blood (keystone or unique mod): two-handed axes, maces and swords go in one hand, so a shield fits.
  if (type !== "Quiver" && main.every((t) => GIANTS_BLOOD_WEAPONS.has(t)) && [ctx.character, ctx.stageBuild].some(giantsBlood)) return undefined;
  if (type === "Quiver") return main.includes("Bow") ? undefined : `A quiver only works with a bow; ${what} ${needs ? "uses" : "is"} ${needs ? `a ${main.map((n) => n.toLowerCase()).join(" or ")}` : "not one"}`;
  return main.some((t) => !TWO_HAND.has(t)) ? undefined : `A ${type.toLowerCase()} needs a free hand; ${what} ${needs ? `uses a two-handed ${main.map((n) => n.toLowerCase()).join(" or ")}` : "is two-handed"}`;
}

const lc = (m: { template: string }) => m.template.toLowerCase();

/**
 * Weapon damage per second from its base, quality and local mods (as the game's tooltip computes it:
 * quality and "% increased Physical Damage" scale the physical part, attack speed scales everything).
 */
export function weaponDps(item: Item | undefined, base: readonly number[] | undefined): number | undefined {
  if (!item || !base) return undefined;
  let [pMin, pMax, eMin, eMax, aps] = base;
  let incPhys = item.quality ?? 0;
  let ias = 0;
  let crit = base[5] ?? 0;
  let incCrit = 0;
  let critBonus = 0;
  for (const m of item.mods) {
    const t = lc(m);
    if (t === "adds # to # physical damage") [pMin, pMax] = [pMin + m.values[0], pMax + m.values[1]];
    else if (/^adds # to # (fire|cold|lightning|chaos) damage$/.test(t)) [eMin, eMax] = [eMin + m.values[0], eMax + m.values[1]];
    else if (t === "#% increased physical damage") incPhys += m.values[0];
    else if (t === "#% increased attack speed") ias += m.values[0];
    else if (t === "#% to critical hit chance") crit += m.values[0];
    else if (t === "#% increased critical hit chance") incCrit += m.values[0];
    else if (t === "#% to critical damage bonus") critBonus += m.values[0];
  }
  const critMult = 1 + ((crit * (1 + incCrit / 100)) / 100) * ((100 + critBonus) / 100); // a crit adds +100% damage (PoE2 base bonus) plus local bonus
  const q = 1 + incPhys / 100; // the tooltip rounds each scaled number: Crude Bow 6-9 at 9% quality shows 7-10
  return ((Math.round(pMin * q) + Math.round(pMax * q)) / 2 + (eMin + eMax) / 2) * aps * (1 + ias / 100) * critMult;
}

/** Spell power of a caster weapon or focus, relative: spell damage (on top of the rest of the build's, see buildInc) and cast speed (skill levels count elsewhere). */
export function spellPower(item: Item | undefined, inc: number): number {
  let dmg = 0;
  let cast = 0;
  let more = 1;
  for (const m of item?.mods ?? []) {
    const t = lc(m);
    if (t === "#% increased spell damage") dmg += m.values[0];
    else if (t === "#% increased cast speed") cast += m.values[0];
    else if (t === "#% more spell damage") more *= 1 + m.values[0] / 100;
  }
  return (1 + (inc + dmg) / 100) * (1 + cast / 100) * more;
}
const CASTER = /^(Wand|Staff|Sceptre|Focus)$/;
/** Does this item's spell power count: a caster weapon or focus, unless the main skill is known not to be a spell. */
const spellItem = (item: Item, ctx: VerdictContext, cls?: string) => !!cls && CASTER.test(cls) && !ctx.weaponBase?.(item.baseType) && [undefined, "spell"].includes(dealsBy(ctx));
/** Does weapon damage count: not for spells, buffs and minions, except minions that fight with your weapon (Manifest Weapon). */
const weaponCounts = (ctx: VerdictContext) => ([undefined, "attack"].includes(dealsBy(ctx)) || !!ctx.skillWeapons?.(mainSkillOf(ctx) ?? "")?.length) && !shieldSkill(ctx);

export interface Defences {
  armour: number;
  evasion: number;
  energyShield: number;
  /** Runic ward (runeforged bases). */
  ward: number;
}
/**
 * An armour piece's defences. Copied items show the final numbers (with quality) as properties; PoB
 * items don't, so those are computed as the tooltip does: (base + local flat) x (1 + quality + local %).
 */
export function itemDefences(item: Item, base: readonly number[]): Defences {
  const prop = (k: string) => {
    const n = parseInt((item.properties[k] ?? "").replace(/\D/g, ""), 10);
    return Number.isNaN(n) ? undefined : n;
  };
  const shown = { armour: prop("Armour"), evasion: prop("Evasion Rating"), energyShield: prop("Energy Shield"), ward: prop("Runic Ward") };
  if (Object.values(shown).some((v) => v !== undefined))
    return { armour: shown.armour ?? 0, evasion: shown.evasion ?? 0, energyShield: shown.energyShield ?? 0, ward: shown.ward ?? 0 };
  const flat = [base[0] ?? 0, base[1] ?? 0, base[2] ?? 0, base[3] ?? 0];
  const inc = [0, 0, 0, 0];
  const names = ["armour", "evasion", "energy shield", "runic ward"];
  for (const m of item.mods) {
    const t = lc(m);
    const f = /^# to (armour|evasion rating|maximum energy shield|maximum runic ward)$/.exec(t);
    if (f) flat[names.findIndex((n) => f[1].includes(n))] += m.values[0];
    const p = /^#% increased (.+)$/.exec(t);
    if (p) names.forEach((n, i) => (p[1].includes(n) && !p[1].includes("maximum") ? (inc[i] += m.values[0]) : 0));
  }
  const [a, e, es, w] = flat.map((x, i) => Math.round(x * (1 + ((item.quality ?? 0) + inc[i]) / 100)));
  return { armour: a, evasion: e, energyShield: es, ward: w };
}
/** An armour piece's defences as this character gets them: some keystones and ascendancies convert or multiply them. */
function defencesOf(item: Item, ctx: VerdictContext): Defences {
  const d = itemDefences(item, ctx.defenceBase?.(item.baseType) ?? []);
  const has = (n: PassiveName) => hasPassive(ctx.character, n);
  const cls = ctx.classOf?.(item.baseType) ?? "";
  if (cls === "Body Armour" && has("Stone Skin")) d.armour = Math.round(d.armour * 1.5);
  if (has("Stalking Panther")) d.evasion = Math.round(d.evasion * (cls === "Body Armour" ? 0.5 : /^(Helmet|Gloves|Boots)$/.test(cls) ? 2 : 1));
  return has("Iron Reflexes") ? { ...d, armour: d.armour + d.evasion, evasion: 0 } : d;
}
const NO_DEF: Defences = { armour: 0, evasion: 0, energyShield: 0, ward: 0 };
/** What a base is named after; any of them can be runeforged (ward on top). */
const DEF_KEYS: (keyof Defences)[] = ["armour", "evasion", "energyShield"];
const ALL_DEF: (keyof Defences)[] = [...DEF_KEYS, "ward"];

const DEF_LABEL: Record<keyof Defences, string> = { armour: "armour", evasion: "evasion", energyShield: "energy shield", ward: "runic ward" };
const ARMOUR_SLOTS = ["Helmet", "Body Armour", "Gloves", "Boots", "Weapon 2"];
/** Off-type defences still mitigate hits: half of what the guide's own type is worth. */
const OFF_TYPE = 0.5;
/** Bonus for the guide's exact base (about one good mod); same defence type as the guide gets half. */
const GUIDE_BASE = 6;

function defTypes(baseType: string, ctx: VerdictContext): (keyof Defences)[] | undefined {
  const b = ctx.defenceBase?.(baseType);
  return b ? DEF_KEYS.filter((_, i) => (b[i] ?? 0) > 0) : undefined;
}
/** Defence types the guide uses in a slot: its base there, else what its armour pieces use. */
function guideDefTypes(slot: string | undefined, ctx: VerdictContext): Set<keyof Defences> | undefined {
  const gd = ctx.stageBuild;
  if (!gd || !slot) return undefined;
  const own = gd.items[slot] && defTypes(gd.items[slot].baseType, ctx);
  if (own?.length) return new Set(own);
  const all = ARMOUR_SLOTS.flatMap((s) => (gd.items[s] && defTypes(gd.items[s].baseType, ctx)) || []);
  return all.length ? new Set(all) : undefined;
}
/**
 * A good starting point to craft on, even if it isn't the guide's exact base: normal or magic (open slots), item level
 * high enough for good tiers (your level + 3 in the campaign, else the craft-base threshold), the defence type your guide
 * (else your item) uses, and a base at least as strong as yours. Weapons: the class your main skill uses.
 */
function craftStart(item: Item, slot: string | undefined, ctx: VerdictContext, t: Thresholds): { slot: string; reasons: string[] } | undefined {
  const ch = ctx.character;
  if (!slot || !ch || item.corrupted || item.unidentified || (item.rarity !== "Normal" && item.rarity !== "Magic")) return undefined;
  if (/^(Flask|Charm)/.test(slot) || wrongWeapon(item, ctx)) return undefined;
  const ilvl = item.itemLevel ?? 0;
  // Campaign drops come from zones near your level, often a few levels below it: those still roll useful mods.
  const need = ch.level < 65 ? ch.level - 5 : t.craftBaseMinItemLevel;
  if (ilvl < need) return undefined;
  const old = ch.items[slot];
  const why: string[] = [];
  const mine = defTypes(item.baseType, ctx);
  if (mine?.length) {
    const want = guideDefTypes(slot, ctx) ?? (old ? new Set(defTypes(old.baseType, ctx)) : undefined);
    if (!want?.size || !mine.every((k) => want.has(k))) return undefined;
    const total = (b: string) => (ctx.defenceBase?.(b) ?? []).reduce((s, v) => s + v, 0);
    if (old && total(item.baseType) < total(old.baseType)) return undefined;
    const label = mine.map((k) => DEF_LABEL[k]).join("/");
    why.push(`Good base to craft your ${slot} on: ${label}${ctx.stageBuild ? " like your guide" : " like yours"}${old ? `, ${Math.round(total(item.baseType))} base vs your ${Math.round(total(old.baseType))}` : ""}`);
  } else if (ctx.weaponBase?.(item.baseType) && weaponCounts(ctx)) {
    const w = (b: string) => {
      const x = ctx.weaponBase?.(b);
      return x ? ((x[0] + x[1] + x[2] + x[3]) / 2) * x[4] : 0;
    };
    const held = old && ctx.classOf?.(old.baseType);
    if (held && held !== ctx.baseClass) return undefined;
    if (old && w(item.baseType) < w(old.baseType)) return undefined;
    why.push(`Good base to craft your ${slot} on: ${item.baseType}${old ? `, ${w(item.baseType).toFixed(1)} base damage per second vs your ${w(old.baseType).toFixed(1)}` : ""}`);
  } else return undefined; // jewellery and belts: only the guide's exact base (see guideBaseSlot)
  why.push(`Item level ${ilvl}: ${item.rarity === "Normal" ? "all 6 slots open" : "magic, a Regal or Essence makes it rare"}. The Crafting tab has the steps.`);
  return { slot, reasons: why };
}

function guideBaseBonus(item: Item | undefined, slot: string | undefined, ctx: VerdictContext): number {
  const target = slot ? ctx.stageBuild?.items[slot] : undefined;
  if (!item) return 0;
  if (target && target.rarity !== "Unique" && target.baseType === item.baseType) return GUIDE_BASE;
  const g = guideDefTypes(slot, ctx);
  const t = defTypes(item.baseType, ctx);
  return g && t?.length && t.length === g.size && t.every((k) => g.has(k)) ? GUIDE_BASE / 2 : 0;
}

/** An item, or main hand and off-hand compared as one (see withOffHand). */
type Worn = Item & { off?: Item };
/** Block chance and movement speed penalty, in %: the base's, with "% increased Block chance" on the shield itself. */
function extras(item: Worn | undefined, ctx: VerdictContext): { block: number; slow: number } {
  const out = { block: 0, slow: 0 };
  for (const x of [item, item?.off]) {
    const e = x && ctx.armourExtra?.(x.baseType);
    if (!e) continue;
    out.block += (e[0] && hasPassive(ctx.character, "Renly's Training") ? 35 : e[0]) * (1 + x.mods.reduce((s, m) => s + (INC_BLOCK.test(lc(m)) ? (m.values[0] ?? 0) : 0), 0) / 100);
    out.slow += e[1];
  }
  return out;
}
const INC_BLOCK = /^#% increased block chance$/;
/** Points for a change in block: 60 x ln of the hits that get through, so +10% effective HP weighs like +10% damage (as in modRules). */
const blockScore = (n: number, o: number) => 60 * Math.log((100 - Math.min(o, 75)) / (100 - Math.min(n, 75)));
/**
 * Weapon DPS new and old, with the weapon that stays in the other hand. A skill uses both hands equally, unless it can't use
 * the second weapon; spears only go in the main hand, so their skills always use one.
 */
function handsDps(item: Item, old: Worn | undefined, slot: string | undefined, ctx: VerdictContext): { n?: number; o?: number; both: boolean } {
  const skill = mainSkillOf(ctx);
  const needs = skill ? ctx.skillWeapons?.(skill) : undefined;
  const dps = (x: Item | undefined) => weaponDps(x, x && ctx.weaponBase?.(x.baseType));
  const second = (x: Item | undefined) => (x && (!needs?.length || needs.includes("None") || needs.includes(ctx.classOf?.(x.baseType) ?? "")) ? dps(x) : undefined);
  const pair = (a: number, b: number) => (((skill && ctx.dualWield?.(skill)) || 1) * (a + b)) / 2;
  const n = dps(item);
  const o = dps(old);
  const gone = second(old?.off);
  if (gone) return { n, o: o ? pair(o, gone) : gone, both: true };
  const other = slot === "Weapon 1" ? "Weapon 2" : slot === "Weapon 2" ? "Weapon 1" : undefined;
  const stays = other && !lostOffHand(slot!, ctx) ? second(ctx.character?.items[other]) : undefined;
  return stays && n && o ? { n: pair(n, stays), o: pair(o, stays), both: true } : { n, o, both: false };
}

/** Extra score beyond the mods: weapon damage, spell power, armour defences (weighted by the guide's defence type). Same scale as itemValue. */
function baseScore(item: Item, old: Item | undefined, ctx: VerdictContext, cls?: string, slot?: string): number {
  const wb = ctx.weaponBase;
  let s = 0;
  if (wb && weaponCounts(ctx)) {
    const d = handsDps(item, old, slot, ctx);
    s += dpsScore(d.n, d.o);
  }
  s += blockScore(extras(item, ctx).block, extras(old, ctx).block);
  const shield = shieldDamage(item, old, ctx);
  if (shield) s += 60 * Math.log(shield.r);
  if (spellItem(item, ctx, cls)) s += 60 * Math.log(spellPower(item, buildInc(ctx)) / spellPower(old, buildInc(ctx)));
  {
    const nb = ctx.defenceBase?.(item.baseType);
    const ob = old && ctx.defenceBase?.(old.baseType);
    const n = nb ? defencesOf(item, ctx) : looseDefences(item, ctx);
    const o = ob && old ? defencesOf(old, ctx) : looseDefences(old, ctx);
    const g = guideDefTypes(slot, ctx);
    const tot = charDefences(ctx);
    for (const k of ALL_DEF) if (n[k] || o[k]) s += (g && k !== "ward" && !g.has(k) ? OFF_TYPE : 1) * defScore(k, n[k], o[k], tot?.[k], ctx);
    if (slot === "Body Armour" && hasPassive(ctx.character, "Crimson Power")) s += (n.energyShield - o.energyShield) * VALUE_WEIGHT.life!; // it gives that much life too
  }
  s -= spiritLoss(item, old, ctx);
  const atk = attackChange(item, old, ctx);
  if (atk) s += 60 * Math.log(atk.r);
  const dmg = damageChange(item, old, ctx);
  if (dmg) s += 60 * Math.log(dmg.r);
  s += ruleMods(item, ctx, cls).reduce((a, x) => a + x.v, 0) - ruleMods(old, ctx, cls).reduce((a, x) => a + x.v, 0);
  return s + guideBaseBonus(item, slot, ctx) - guideBaseBonus(old, slot, ctx);
}

/**
 * How much better `item` is than `old` in `slot`, on the verdict's own scale (weapon DPS, defences, weighted stats,
 * resistances up to the cap). `without` is what the slot holds now, so resistances count as if it were swapped out.
 */
export function slotGain(item: Item, old: Item, slot: string, ctx: VerdictContext, without: Item | undefined = ctx.character?.items[slot]): number {
  const cap = { ...DEFAULT_THRESHOLDS, ...ctx.thresholds }.resCap;
  const target = ctx.stageBuild?.items[slot];
  return itemValue(item, ctx.character, target, cap, without, ctx) - itemValue(old, ctx.character, target, cap, without, ctx) + baseScore(item, old, ctx, ctx.baseClass, slot);
}

/** The character's total defences: PoB's totals, else the sum over its equipped armour pieces. */
function charDefences(ctx: VerdictContext): Defences | undefined {
  const ch = ctx.character;
  if (!ch) return undefined;
  const sum = { ...NO_DEF };
  for (const it of Object.values(ch.items)) {
    if (!ctx.defenceBase?.(it.baseType)) continue;
    const d = defencesOf(it, ctx);
    for (const k of ALL_DEF) sum[k] += d[k];
  }
  return { ward: sum.ward, armour: ch.stats.armour ?? sum.armour, evasion: ch.stats.evasion ?? sum.evasion, energyShield: ch.stats.energyShield ?? sum.energyShield };
}
/** How much more energy shield the character has than its gear shows: "% increased" from the passive tree scales every point. */
function esFactor(ctx: VerdictContext): number {
  const ch = ctx.character;
  if (!ch?.statsFromPob || !ch.stats.energyShield) return 1;
  let gear = 0;
  for (const i of Object.values(ch.items)) gear += ctx.defenceBase?.(i.baseType) ? itemDefences(i, ctx.defenceBase(i.baseType)!).energyShield : (itemContributions(i).energyShield ?? 0);
  return gear < 50 ? 1 : Math.max(1, Math.min(3, ch.stats.energyShield / gear));
}
/** Points per point of a stat for this character. */
function statWeight(k: StatKey, ctx: VerdictContext): number {
  const has = (n: PassiveName) => hasPassive(ctx.character, n);
  if (k === "energyShield") return esFactor(ctx) * (has("Eldritch Battery") ? statWeight("mana", ctx) : VALUE_WEIGHT[has("Chaos Inoculation") ? "life" : k]!);
  return VALUE_WEIGHT[k === "mana" && has("Mind Over Matter") ? "life" : k] ?? 0.5; // resistances: 0.5
}
/**
 * Swapping o for n of one defence. Energy shield and ward are a pool like life, so every point counts. Armour and evasion are relative to the character's total, so 19 evasion stays small next to 138 life.
 * The floor (15 per level) keeps low totals from turning a few points into a big change.
 */
function defScore(k: keyof Defences, n: number, o: number, total: number | undefined, ctx: VerdictContext): number {
  if (k === "energyShield") return (n - o) * statWeight(k, ctx);
  if (k === "ward") return (n - o) * VALUE_WEIGHT.energyShield!;
  const t = Math.max(total ?? o, o);
  const c = 15 * Math.max(1, ctx.character?.level ?? 1);
  return 25 * Math.log((t - o + n + c) / (t + c));
}

/** Flat armour and evasion on jewellery and belts (no base defences; energy shield counts as a stat). */
function looseDefences(item: Item | undefined, ctx: VerdictContext): Defences {
  const d = { ...NO_DEF };
  for (const m of item?.mods ?? []) {
    const f = /^# to (armour|evasion rating)$/.exec(lc(m));
    if (f) d[f[1] === "armour" || hasPassive(ctx.character, "Iron Reflexes") ? "armour" : "evasion"] += m.values[0];
  }
  return d;
}

/** "% increased <kind> Damage" mods and the build keyword (skill tag or weapon) they need to reach the main skill. */
const ELEMENTAL = ["fire", "cold", "lightning"];
const SKILL_DAMAGE: [RegExp, (k: Set<string>, m: RegExpExecArray) => boolean][] = [
  [/^#% increased damage$/, () => true],
  [/^#% increased damage with (bows|crossbows|daggers|maces|quarterstaves|spears|swords)$/, (k, m) => k.has(m[1])],
  [/^#% increased damage with bow skills$/, (k) => k.has("bows")],
  [/^#% increased projectile damage$/, (k) => k.has("projectile")],
  [/^#% increased (fire|cold|lightning|chaos) damage$/, (k, m) => k.has(m[1])],
  [/^#% increased global physical damage$/, (k) => k.has("physical")],
  [/^#% increased elemental damage$/, (k) => ELEMENTAL.some((e) => k.has(e))],
  [/^#% increased elemental damage with attacks$/, (k) => k.has("attack") && ELEMENTAL.some((e) => k.has(e))],
  [/^#% increased attack damage$/, (k) => k.has("attack")],
  [/^#% increased melee damage$/, (k) => k.has("melee")],
];
const EXTRA_DAMAGE = /^gain #% of damage as extra (physical|fire|cold|lightning|chaos) damage$/;
/**
 * "% increased damage" the rest of the build gives, so one more item's share isn't overrated: about 5% per level up to 350%.
 * Measured in Path of Building (18 Dec 2026): a real level 46 bow build has 245-285%; trees grown for damage give 200% at
 * 30-35 points and 300-420% at 60, for spells and attacks alike.
 * shortcut: PoB codes don't save the build's own total, which would make this exact.
 */
const buildInc = (ctx: VerdictContext) => Math.min(350, 5 * (ctx.character?.level ?? 60));

/**
 * Damage of the main skill with the new item against the old, as a ratio: "% increased <its kind> Damage" mods
 * (cold for Ice Shot, projectile, bow, attack, elemental...) and "Gain % of Damage as Extra". Not for minion skills.
 */
function damageChange(item: Item, old: Item | undefined, ctx: VerdictContext): { r: number; parts: string[] } | undefined {
  const b = ctx.stageBuild?.mainSkill ? ctx.stageBuild : ctx.character;
  if (!b?.mainSkill || !ctx.skillTags) return undefined;
  const k = new Set(buildKeywords(b, ctx));
  if (k.has("minion")) return undefined;
  const sum = (x: Item | undefined) => {
    let inc = 0;
    let extra = 0;
    const lines: string[] = [];
    for (const m of x?.mods ?? []) {
      const t = lc(m);
      if (SKILL_DAMAGE.some(([re, ok]) => { const r = re.exec(t); return !!r && ok(k, r); })) inc += m.values[0] ?? 0;
      else if (EXTRA_DAMAGE.test(t)) extra += m.values[0] ?? 0;
      else continue;
      lines.push(m.text);
    }
    return { inc, extra, lines };
  };
  const n = sum(item);
  const o = sum(old);
  if (!n.lines.length && !o.lines.length) return undefined;
  const inc = 100 + buildInc(ctx);
  const r = ((inc + n.inc) / (inc + o.inc)) * ((100 + n.extra) / (100 + o.extra));
  const gone = o.lines.filter((l) => !n.lines.includes(l));
  const parts = [...n.lines.filter((l) => !o.lines.includes(l)), ...gone.map((l) => `loses ${l}`)];
  return { r, parts: parts.length ? [`for ${b.mainSkill}: ${parts.join(", ")}`] : [] };
}

const LEVEL_MOD = /^# to Level of all (?:(.*) )?Skills$/;
/** Does a "+# to Level of all ... Skills" mod reach this skill: by name, by its tags, or because it says all skills? */
function reachesSkill(m: Mod, skill: string, ctx: VerdictContext): boolean {
  const kind = LEVEL_MOD.exec(m.template)?.[1];
  if (!kind || kind === skill) return true;
  const tags = ctx.skillTags?.(skill) ?? [];
  return kind.toLowerCase().split(" ").every((w) => (w === "elemental" ? ELEMENTAL.some((e) => tags.includes(e)) : tags.includes(w)));
}
/** Skill levels an item adds to the build's main skill (all of them while the skill or its tags are unknown). */
function mainLevels(item: Item | undefined, ctx: VerdictContext): number {
  const skill = ctx.stageBuild?.mainSkill ?? ctx.character?.mainSkill;
  return (item?.mods ?? []).reduce((s, m) => s + (LEVEL_MOD.test(m.template) && (!skill || !ctx.skillTags?.(skill) || reachesSkill(m, skill, ctx)) ? (m.values[0] ?? 0) : 0), 0);
}
/** Does the guide's item want skill levels too: the same line, or another one that reaches the main skill ("all Spell Skills" for "all Fire Spell Skills")? */
function wantsLevels(item: Item, target: Item | undefined, ctx: VerdictContext): boolean {
  const skill = ctx.stageBuild?.mainSkill ?? ctx.character?.mainSkill;
  const known = !!skill && !!ctx.skillTags?.(skill);
  return !!target?.mods.some((t) => LEVEL_MOD.test(t.template) && ((known && reachesSkill(t, skill, ctx)) || item.mods.some((m) => LEVEL_MOD.test(m.template) && sameStat(t, m))));
}
/** Points per skill level when the skill's own numbers are unknown: about what one level gives a spell. */
const LEVEL_POINTS = 8;
/**
 * Damage the main skill gains from n more levels, as a ratio, from its gem level in the character's build.
 * shortcut: levels from the other gear aren't added to the gem level; each level is worth about the same there.
 */
function levelDamage(n: number, ctx: VerdictContext): { r: number; skill: string } | undefined {
  const skill = mainSkillOf(ctx);
  const have = gemLevel(ctx);
  if (!skill || !have) return undefined;
  const worn = ctx.character?.items["Weapon 2"];
  const d = worn && isShield(worn, ctx) ? defencesOf(worn, ctx) : NO_DEF;
  const hit = (lv: number) => ctx.shieldHit?.(skill, lv, d.armour, d.evasion) ?? ctx.skillDamage?.(skill, lv);
  const now = hit(have);
  return now ? { r: hit(have + n)! / now, skill } : undefined;
}

/** A full roll of a weight-1 rule mod, on itemValue's scale (a top life roll is worth about 18). */
const RULE_UNIT = 6;
const WEAPON_LOCAL = [/^adds # to # (physical|fire|cold|lightning|chaos) damage$/, /^#% increased physical damage$/, /^#% increased attack speed$/, /^#% to critical hit chance$/, /^#% increased critical hit chance$/, /^#% to critical damage bonus$/];
const ATTACK_GEAR = [/^adds # to # (physical|fire|cold|lightning|chaos) damage to attacks$/, /^#% increased attack speed$/, /^#% increased critical hit chance( for attacks)?$/, /^#% increased critical damage bonus( for attack damage)?$/];
const SPELL_POWER = /^#% (increased spell damage|increased cast speed|more spell damage)$/;

/**
 * Every mod the specific models above don't count (stats, weapon DPS, defences, attack gear, spell power, skill
 * damage), valued by the shared rule table (modRules.ts) for this build, scaled by how high it rolled.
 */
function ruleMods(item: Item | undefined, ctx: VerdictContext, cls?: string): { m: Mod; v: number }[] {
  const b = ctx.stageBuild?.mainSkill ? ctx.stageBuild : ctx.character;
  if (!item || !b) return [];
  const k = new Set(buildKeywords(b, ctx));
  const weapon = !!ctx.weaponBase?.(item.baseType);
  const armour = !!ctx.defenceBase?.(item.baseType);
  const caster = spellItem(item, ctx, cls);
  const atk = !weapon && !!attackHit(ctx);
  const dmg = !!b.mainSkill && !!ctx.skillTags && !k.has("minion");
  const out: { m: Mod; v: number }[] = [];
  for (const m of item.mods) {
    if (Object.keys(modContributions(m)).length) continue;
    const t = lc(m);
    if (t === "#% increased spirit" && isSceptre(item)) continue; // in itemContributions
    if (INC_BLOCK.test(t) && ctx.armourExtra?.(item.baseType)?.[0]) continue; // in extras
    if ((weapon && WEAPON_LOCAL.some((r) => r.test(t))) || FLAT_DEF.test(t) || (armour && LOCAL_DEF.test(t))) continue;
    if ((atk && ATTACK_GEAR.some((r) => r.test(t))) || (caster && SPELL_POWER.test(t))) continue;
    if (dmg && (SKILL_DAMAGE.some(([r]) => r.test(t)) || EXTRA_DAMAGE.test(t))) continue;
    const w = modRuleWeight(m.template, k);
    if (!w) continue;
    const max = ctx.modMax?.(m.template);
    const val = m.values[0];
    // A roll against the mod's best roll; "reduced" lines have negative values, so they flip the weight's sign.
    const frac = val === undefined ? 1 : max ? Math.max(-1.5, Math.min(1.5, val / max)) : Math.sign(val) || 1;
    // Physical damage the skill turns into another type isn't leeched as physical.
    const left = /^leech(es)? #% of physical/.test(t) && b.mainSkill ? 1 - (ctx.skillConvert?.(b.mainSkill) ?? 0) / 100 : 1;
    out.push({ m, v: RULE_UNIT * w * frac * left });
  }
  return out;
}

const ADDED_ATTACK = /^adds # to # (physical|fire|cold|lightning|chaos) damage to attacks$/;
/** What gear other than the weapon adds to attacks (gloves, rings, amulets, quivers): flat damage per element, attack speed, crit. */
function attackMods(item: Item | undefined, ctx: VerdictContext) {
  const out = { flat: {} as Record<string, [number, number]>, speed: 0, critChance: 0, critBonus: 0 };
  if (!item || ctx.weaponBase?.(item.baseType)) return out; // a weapon's own speed and crit are local: weaponDps counts them
  for (const m of item.mods) {
    const t = lc(m);
    const a = ADDED_ATTACK.exec(t);
    const [lo = 0, hi = lo] = m.values;
    if (a) out.flat[a[1]] = [(out.flat[a[1]]?.[0] ?? 0) + lo, (out.flat[a[1]]?.[1] ?? 0) + hi];
    else if (t === "#% increased attack speed") out.speed += lo;
    else if (/^#% increased critical hit chance( for attacks)?$/.test(t)) out.critChance += lo;
    else if (/^#% increased critical damage bonus( for attack damage)?$/.test(t)) out.critBonus += lo;
  }
  return out;
}

/**
 * Attack damage of the new item against the old, as a ratio, with the changes in words ("cold 5–10 vs 4–8", "attack speed 0% vs 7%").
 * Attack builds only. shortcut: crit uses the weapon's base crit and PoE2's +100% base bonus, no other crit sources; accuracy isn't counted.
 */
function attackChange(item: Item, old: Item | undefined, ctx: VerdictContext): { r: number; parts: string[] } | undefined {
  const hit = attackHit(ctx);
  if (!hit) return undefined;
  const w = ctx.character?.items["Weapon 1"];
  const baseCrit = ((w && ctx.weaponBase?.(w.baseType)?.[5]) || 5) / 100;
  const n = attackMods(item, ctx);
  const o = attackMods(old, ctx);
  const avg = (f: Record<string, [number, number]>) => Object.values(f).reduce((s, [lo, hi]) => s + (lo + hi) / 2, 0);
  const mult = (x: typeof n) => (1 + avg(x.flat) / hit) * (1 + x.speed / 100) * (1 + baseCrit * (1 + x.critChance / 100) * (1 + x.critBonus / 100));
  const parts: string[] = [];
  const range = (v?: [number, number]) => (v ? `${v[0]}–${v[1]}` : "none");
  for (const el of new Set([...Object.keys(n.flat), ...Object.keys(o.flat)]))
    if (range(n.flat[el]) !== range(o.flat[el])) parts.push(`${el} ${range(n.flat[el])} vs ${range(o.flat[el])}`);
  if (n.speed !== o.speed) parts.push(`attack speed ${n.speed}% vs ${o.speed}%`);
  if (n.critChance !== o.critChance) parts.push(`crit chance +${n.critChance}% vs +${o.critChance}%`);
  if (n.critBonus !== o.critBonus) parts.push(`crit damage +${n.critBonus}% vs +${o.critBonus}%`);
  return { r: mult(n) / mult(o), parts };
}
/** Average hit of the character's weapon, for attack builds only (undefined for spells or without a known weapon). */
function attackHit(ctx: VerdictContext): number | undefined {
  const ch = ctx.character;
  const skill = ctx.stageBuild?.mainSkill ?? ch?.mainSkill;
  if (ctx.skillWeapons && (!skill || dealsBy(ctx) !== "attack")) return undefined;
  const w = ch?.items["Weapon 1"];
  const b = w && ctx.weaponBase?.(w.baseType);
  const dps = b ? weaponDps(w, b) : undefined;
  // shortcut: DPS / base attack speed still includes crit and attack speed mods, so the % is a little low; fine for ranking.
  if (dps && b?.[4]) return dps / b[4];
  // shortcut: unarmed (concoctions, Hollow Palm) hits are taken as about a plain one-handed weapon of that level.
  const unarmed = !w && (ctx.skillWeapons?.(skill ?? "")?.includes("None") || hasPassive(ch, "Hollow Palm Technique"));
  return unarmed ? Math.max(5, ch?.level ?? 1) : undefined;
}

function baseReasons(item: Item, old: Item | undefined, ctx: VerdictContext, cls?: string, slot?: string): { w: number; line: string }[] {
  const out: { w: number; line: string }[] = [];
  const wb = ctx.weaponBase;
  if (wb && weaponCounts(ctx)) {
    const d = handsDps(item, old, slot, ctx);
    const dps = dpsReason(d.n, d.o, d.both ? " with both hands" : "");
    if (dps) out.push(dps);
  }
  const [nb0, ob0] = [extras(item, ctx).block, extras(old, ctx).block];
  if (Math.abs(nb0 - ob0) >= 1) out.push({ w: Math.abs(blockScore(nb0, ob0)) * 3, line: `${nb0 > ob0 ? "+" : "-"} block chance ${Math.round(nb0)}% vs your ${Math.round(ob0)}%` });
  const shield = shieldDamage(item, old, ctx);
  const more = shield ? Math.round((shield.r - 1) * 100) : 0;
  if (more) out.push({ w: Math.abs(60 * Math.log(shield!.r)) * 3, line: `${more > 0 ? "+" : "-"} ${Math.abs(more)}% ${more > 0 ? "more" : "less"} ${shield!.skill} damage: it hits with the shield` });
  if (spellItem(item, ctx, cls)) {
    const pct = Math.round((spellPower(item, buildInc(ctx)) / spellPower(old, buildInc(ctx)) - 1) * 100);
    if (pct) out.push({ w: Math.abs(pct) * 3, line: `${pct > 0 ? "+" : "-"} ${Math.abs(pct)}% ${pct > 0 ? "more" : "less"} spell damage and cast speed` });
  }
  const db = ctx.defenceBase;
  const nb = db?.(item.baseType);
  const ob = old && db?.(old.baseType);
  {
    const n = nb ? defencesOf(item, ctx) : looseDefences(item, ctx);
    const o = ob && old ? defencesOf(old, ctx) : looseDefences(old, ctx);
    const tot = charDefences(ctx);
    for (const k of ALL_DEF) {
      const d = n[k] - o[k];
      if (Math.abs(d) < 1) continue;
      out.push({ w: Math.abs(defScore(k, n[k], o[k], tot?.[k], ctx)) * 3, line: d > 0 ? `+ adds ${d} ${DEF_LABEL[k]}` : `- loses ${-d} ${DEF_LABEL[k]}` });
    }
  }
  const atk = attackChange(item, old, ctx);
  if (atk?.parts.length) {
    const pct = Math.round((atk.r - 1) * 100);
    const sum = pct ? `~${Math.abs(pct)}% ${pct > 0 ? "more" : "less"} attack damage` : "about the same attack damage";
    out.push({ w: Math.abs(60 * Math.log(atk.r)) * 3, line: `${atk.r >= 1 ? "+" : "-"} ${sum}: ${atk.parts.join(", ")}` });
  }
  const was = new Set((old?.mods ?? []).map((m) => m.text));
  const now = new Set(item.mods.map((m) => m.text));
  for (const { m, v } of ruleMods(item, ctx, cls)) if (!was.has(m.text) && Math.abs(v) >= 1) out.push({ w: Math.abs(v) * 2, line: `${v > 0 ? "+" : "-"} ${m.text}` });
  for (const { m, v } of ruleMods(old, ctx, cls)) if (!now.has(m.text) && Math.abs(v) >= 1) out.push({ w: Math.abs(v) * 2, line: `${v > 0 ? "- loses" : "+ drops"} ${m.text}` });
  const dmg = damageChange(item, old, ctx);
  if (dmg?.parts.length) {
    const pct = Math.round((dmg.r - 1) * 100);
    const sum = pct ? `~${Math.abs(pct)}% ${pct > 0 ? "more" : "less"} damage` : "about the same damage";
    out.push({ w: Math.abs(60 * Math.log(dmg.r)) * 3, line: `${dmg.r >= 1 ? "+" : "-"} ${sum} ${dmg.parts.join(", ")}` });
  }
  return out;
}

/** An item's stats as this character gets them: some passives share, double or block a stat. */
function statsOf(item: Item | undefined, ctx: VerdictContext) {
  const c = itemContributions(item);
  const has = (n: PassiveName) => hasPassive(ctx.character, n);
  if (!item) return c;
  if (c.fireRes && has("Coal Stoker")) for (const k of ["coldRes", "lightningRes"] as const) c[k] = (c[k] ?? 0) + c.fireRes / 2;
  if (c.chaosRes && has("Chayula's Gift")) c.chaosRes *= 2;
  const grace = has("Lead me through Grace...");
  if (grace || has("Embrace the Night")) delete c.spirit;
  if (grace && ctx.classOf?.(item.baseType) === "Body Armour") {
    const d = defencesOf(item, ctx);
    c.spirit = Math.floor(d.energyShield / 8) + Math.floor(d.evasion / 20);
  }
  return c;
}
/** Mod stats, without the energy shield of armour pieces (counted with their defences) and levels of skills the build's main skill isn't. */
function contributions(item: Item | undefined, ctx: VerdictContext) {
  const c = statsOf(item, ctx);
  if (item && ctx.defenceBase?.(item.baseType)) delete c.energyShield;
  if (c.skillLevels !== undefined) c.skillLevels = mainLevels(item, ctx);
  const { slow } = extras(item, ctx);
  if (slow) c.movementSpeed = (c.movementSpeed ?? 0) - slow;
  return c;
}

/** Score for a weapon DPS change, on the same scale as itemValue: +10% DPS is about +45 life. */
function dpsScore(newDps: number | undefined, oldDps: number | undefined): number {
  if (!newDps) return 0;
  if (!oldDps) return 20; // a weapon where there was none (or a caster weapon)
  return 60 * Math.log(newDps / oldDps);
}

function dpsReason(newDps: number | undefined, oldDps: number | undefined, hands = ""): { w: number; line: string } | undefined {
  if (!newDps || !oldDps) return newDps ? { w: 99, line: `+ weapon DPS ${newDps.toFixed(1)}` } : undefined;
  const pct = Math.round((newDps / oldDps - 1) * 100);
  if (pct === 0) return undefined;
  const line = `${pct > 0 ? "+" : "-"} ${Math.abs(pct)}% ${pct > 0 ? "more" : "less"} weapon DPS${hands} (${newDps.toFixed(1)} vs ${oldDps.toFixed(1)})`;
  return { w: Math.abs(pct) * 3, line };
}

const RES_KEYS: StatKey[] = ["fireRes", "coldRes", "lightningRes"];
/** Extra weight for a stat the guide's item in that slot also has. */
const GUIDE_STAT = 1.5;

/** "- takes fire res under the cap (75% → 68%)" for each resistance the swap drops below its target (cap, or the guide stage's own value). */
function resDrops(item: Item, old: Item | undefined, ch: Build, gd: Build | undefined, cap: number, ctx: VerdictContext): string[] {
  const a = statsOf(item, ctx);
  const b = statsOf(old, ctx);
  const out: string[] = [];
  for (const k of RES_KEYS) {
    const now = uncapped(ch, k, ctx);
    if (now === undefined) continue;
    const after = now - (b[k] ?? 0) + (a[k] ?? 0);
    const guide = gd?.stats[k as "fireRes"];
    const target = guide !== undefined ? Math.min(cap, guide) : cap;
    if (now >= target && after < target) out.push(`- takes ${STAT_LABEL[k]} under ${target === cap ? "the cap" : "the guide's"} (${Math.min(now, cap)}% → ${after}%): make it up on another item`);
  }
  return out;
}

/** Uncapped resistance when PoB saved the overcap, else the capped value. */
/** The character's resistance including overcap, with the campaign penalty applied; undefined when unknown. */
function uncapped(ch: Build, k: StatKey, ctx: VerdictContext): number | undefined {
  const v = ch.stats[k as "fireRes"];
  if (v === undefined || ctx.resShift === null) return undefined;
  return v + (ch.stats[`${k}OverCap` as "fireResOverCap"] ?? 0) + (ctx.resShift ?? 0);
}

/** Score per point of each stat; life is 0.12, so 1% resistance (0.5) is worth about 4 life. */
const VALUE_WEIGHT: Partial<Record<StatKey, number>> = {
  life: 0.12, energyShield: 0.08, mana: 0.03, spirit: 0.3, movementSpeed: 1.5, lifePct: 1, esPct: 1,
  strength: 0.1, dexterity: 0.1, intelligence: 0.1,
  lifeRegen: 0.6, lifeOnHit: 0.4, lifeOnKill: 0.2, manaOnKill: 0.1, thorns: 0.05, rarityPct: 0.1,
};

/**
 * Points per point of spirit that buffs use, on top of its normal value: a 30-spirit buff is then worth about 125 life.
 * Measured in Path of Building on a level 46 bow build: 2 points (Wind Dancer) to 20 (War Banner, fully stacked) per 30.
 */
const SPIRIT_IN_USE = 0.2;
/** Spirit the swap takes away from buffs or minions that use it; 0 when PoB's free spirit is unknown. */
function spiritInUse(item: Item, old: Item | undefined, ctx: VerdictContext): number {
  const free = ctx.character?.stats.spiritFree;
  const lost = (statsOf(old, ctx).spirit ?? 0) - (statsOf(item, ctx).spirit ?? 0);
  return free === undefined ? 0 : Math.max(0, lost - Math.max(0, free));
}

/** Extra points lost with spirit in use. Minion builds lose that share of their army, so of their damage. */
function spiritLoss(item: Item, old: Item | undefined, ctx: VerdictContext): number {
  const lost = spiritInUse(item, old, ctx);
  const all = ctx.character?.stats.spirit ?? 0;
  if (!lost || dealsBy(ctx) !== "other" || all <= 0) return lost * SPIRIT_IN_USE;
  return Math.max(lost * SPIRIT_IN_USE, 60 * Math.log(all / Math.max(all - lost, all * 0.1)) - lost * VALUE_WEIGHT.spirit!);
}

/** Value of an item for this character: weighted stats, resistances only count up to the cap. */
function itemValue(item: Item | undefined, ch: Build | undefined, target: Item | undefined, cap: number, without: Item | undefined, ctx: VerdictContext): number {
  if (!item) return 0;
  const c = contributions(item, ctx);
  const base = statsOf(without, ctx);
  const guideStats = itemContributions(target);
  let v = 0;
  for (const [k, val] of Object.entries(c) as [StatKey, number][]) {
    let useful = val;
    if (RES_KEYS.includes(k) && ch && uncapped(ch, k, ctx) !== undefined) {
      // Resist the character would have without the currently equipped item.
      const others = (uncapped(ch, k, ctx) ?? 0) - (base[k] ?? 0);
      useful = Math.max(0, Math.min(val, cap - others));
      v += (val - useful) * 0.1; // overcap is worth a little
    }
    // Stats the guide's item for this slot has count half again as much: the guide built around them. A .build guide names
    // them without a number (0 here).
    const guide = k === "skillLevels" ? wantsLevels(item, target, ctx) : k in guideStats;
    const lv = k === "skillLevels" ? levelDamage(val, ctx) : undefined;
    const points = k === "skillLevels" ? (lv ? 60 * Math.log(lv.r) : val * LEVEL_POINTS) : useful * statWeight(k, ctx);
    v += points * (guide ? GUIDE_STAT : 1);
  }
  // Mods the guide target wants that have no stat mapping: flat bonus per match, once (a rune and a mod can be the same line).
  const seen = new Set<string>();
  for (const t of target?.mods ?? []) {
    if (seen.has(t.template) || Object.keys(modContributions(t)).length) continue;
    seen.add(t.template);
    const m = item.mods.find((x) => !Object.keys(modContributions(x)).length && sameStat(t, x));
    if (m) v += 6 * modWeight(m);
  }
  if (target?.rarity === "Unique" && item.name === target.name) v += 50;
  return v;
}

function diffReasons(newItem: Item, old: Item | undefined, ch: Build | undefined, target: Item | undefined, cap: number, ctx: VerdictContext, slot: string, max = 4): string[] {
  const a = contributions(newItem, ctx);
  const b = contributions(old, ctx);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as StatKey[]);
  const out: { w: number; line: string }[] = [];
  for (const k of keys) {
    const d = (a[k] ?? 0) - (b[k] ?? 0);
    if (Math.abs(d) < (k === "lifeRegen" ? 0.1 : 1)) continue;
    const num = (x: number) => (k === "lifeRegen" ? x.toFixed(1) : String(Math.round(x)));
    const pct = k.endsWith("Res") || k.endsWith("Pct") || k === "movementSpeed" ? "%" : "";
    let note = "";
    if (RES_KEYS.includes(k) && ch && uncapped(ch, k, ctx) !== undefined) {
      const after = (uncapped(ch, k, ctx) ?? 0) + d;
      if (d > 0 && (uncapped(ch, k, ctx) ?? 0) < cap) note = after >= cap ? ", cap reached" : `, still ${Math.round(cap - after)}% under cap`;
      if (d < 0) note = after >= cap ? " (still capped)" : ` (${Math.round(cap - after)}% under cap after)`;
      if (d > 0 && !note) note = " (already capped)";
    }
    if (k === "life" && target) {
      const tl = itemContributions(target).life;
      if (tl) note = ` (guide target ${tl}+)`;
    }
    if (k === "skillLevels") {
      const lv = levelDamage(a[k] ?? 0, ctx);
      const pct = lv && Math.round((lv.r / levelDamage(b[k] ?? 0, ctx)!.r - 1) * 100);
      if (lv && pct) note = ` (~${Math.abs(pct)}% ${pct > 0 ? "more" : "less"} ${lv.skill} damage)`;
    }
    const inUse = k === "spirit" ? spiritInUse(newItem, old, ctx) : 0;
    if (inUse) note = " (your buffs or minions use it: something switches off)";
    const label = k === "skillLevels" && Math.abs(d) === 1 ? "skill level" : STAT_LABEL[k];
    // Both items have the stat (e.g. all-res vs a cold ring): show both totals, so a net "-26% cold" is traceable.
    const vs = a[k] && b[k] ? `${num(a[k]!)}${pct} vs your ${num(b[k]!)}${pct}` : "";
    const both = !vs ? note : note.startsWith(" (") ? ` (${vs}, ${note.slice(2)}` : ` (${vs})${note}`;
    if (d > 0) {
      const verb = RES_KEYS.includes(k) && note.includes("cap") && !note.includes("already") ? `fills ${label} gap (+${num(d)}${pct}${note})` : `adds ${num(d)}${pct} ${label}${both}`;
      out.push({ w: Math.abs(d) * (STAT_WEIGHT_REASON[k] ?? 0.5), line: `+ ${verb}` });
    } else {
      out.push({ w: Math.abs(d) * (STAT_WEIGHT_REASON[k] ?? 0.5) + inUse * 2, line: `- loses ${num(-d)}${pct} ${label}${both}` });
    }
  }
  out.push(...baseReasons(newItem, old, ctx, ctx.baseClass, slot));
  out.sort((x, y) => y.w - x.w);
  return out.slice(0, max).map((o) => o.line);
}

const STAT_WEIGHT_REASON: Partial<Record<StatKey, number>> = {
  life: 0.3, energyShield: 0.2, fireRes: 1, coldRes: 1, lightningRes: 1, chaosRes: 0.5, movementSpeed: 3, skillLevels: 10, spirit: 0.5,
  lifeRegen: 2, lifeOnHit: 1, lifeOnKill: 0.5, manaOnKill: 0.3, thorns: 0.2, rarityPct: 0.3,
};

/** Gives an Equip / Sell / Craft base / Keep verdict, or Salvage / Disenchant / Vendor for an item nobody needs. */
/** "Needs 40 strength, you have 22" when the character can't wear the item yet (the old item's attributes are lost on swap). */
function attrShort(item: Item, old: Item | undefined, ch: Build | undefined): string | undefined {
  if (!ch || !item.requires) return undefined;
  const lost = itemContributions(old);
  for (const a of ["strength", "dexterity", "intelligence"] as const) {
    const need = item.requires[a];
    const now = ch.stats[a];
    if (need === undefined || now === undefined) continue;
    const have = now - (lost[a] ?? 0);
    if (have < need) return `- needs ${need} ${a}, you'd have ${have}: get ${need - have} more first`;
  }
  return undefined;
}

/** "- leaves you 60 dexterity, your gear or gems need 74" when the swap drops an attribute below what's in use. */
function attrDrop(item: Item, old: Item | undefined, slot: string, ch: Build): string | undefined {
  // shortcut: jewellery and belts only. PoB doesn't say which item has the highest requirement, and other slots may be that item.
  if (!/^(Ring|Amulet|Belt)/.test(slot)) return undefined;
  const a = itemContributions(item);
  const b = itemContributions(old);
  for (const [k, req] of [["strength", "reqStrength"], ["dexterity", "reqDexterity"], ["intelligence", "reqIntelligence"]] as const) {
    const now = ch.stats[k];
    const need = ch.stats[req];
    const after = (now ?? 0) + (a[k] ?? 0) - (b[k] ?? 0);
    if (now !== undefined && need !== undefined && now >= need && after < need) return `- leaves you ${Math.round(after)} ${k}, your gear or gems need ${need}: make it up first`;
  }
  return undefined;
}

const isRune = (m: Mod) => m.kind === "rune";
/**
 * The item as it is compared: without its runes (you can put the same ones in either) and without mods a keystone makes
 * useless, at the given quality. Copied armour shows its final defences; they are computed anew when that changes them.
 */
function fairItem(item: Item, ctx: VerdictContext, quality = item.quality): Item {
  const dead = DEAD_MODS.filter(([k]) => hasPassive(ctx.character, k));
  const main = ctx.character?.items["Weapon 1"];
  const pair = pairing(main && ctx.classOf?.(main.baseType), ctx.classOf?.(item.baseType), ctx.character);
  const half = !!pair && pair[0] !== "Lord of the Wilds";
  const base = ctx.defenceBase?.(item.baseType);
  const again = base && ((quality ?? 0) !== (item.quality ?? 0) || item.mods.some((m) => isRune(m) && (LOCAL_DEF.test(lc(m)) || FLAT_DEF.test(lc(m)))));
  return {
    ...item,
    quality,
    mods: item.mods.filter((m) => !isRune(m) && !dead.some(([, test]) => !OTHERS.test(m.template) && test(m.template))).map((m) => (half ? { ...m, values: m.values.map((v) => v / 2) } : m)),
    properties: again ? Object.fromEntries(Object.entries(item.properties).filter(([k]) => !DEF_PROPS.test(k))) : item.properties,
  };
}
/** Both items as compared (see fairItem), a line that says so, and what the new one still needs to catch up. */
function fairPair(item: Item, old: Item | undefined, ctx: VerdictContext): { item: Item; old: Item | undefined; note: string; needs: string[] } {
  // Quality is cheap to add, so a rare or unique is raised to the worn item's. More quality than yours is a real gain.
  const gear = (x: Item) => !!(ctx.weaponBase?.(x.baseType) ?? ctx.defenceBase?.(x.baseType));
  const raise = old && !item.corrupted && /Rare|Unique/.test(item.rarity) && gear(item) && gear(old) && (old.quality ?? 0) > (item.quality ?? 0) ? old.quality : undefined;
  const runes = item.mods.some(isRune);
  const oldRunes = !!old?.mods.some(isRune);
  const stuck = item.corrupted && !item.sockets;
  const missing = oldRunes && !runes && !stuck ? [...(item.sockets ? [] : ["a socket (Artificer's Orb)"]), "the same runes"] : [];
  const how = [...(runes || oldRunes ? ["without runes"] : []), ...(raise ? [`with ${raise}% quality on both (this one has ${item.quality ?? 0}%)`] : [])];
  const fair = fairItem(item, ctx, raise ?? item.quality);
  const dead = item.mods.filter((m) => !isRune(m) && m.kind !== "implicit" && !fair.mods.some((f) => f.text === m.text));
  const note = [
    ...(how.length ? [`Compared ${how.join(" and ")}`] : []),
    ...(missing.length ? [`This one still needs ${missing.join(" and ")}`] : []),
    ...(oldRunes && !runes && stuck ? ["This one is corrupted and has no socket, so it can't take any"] : []),
    ...(dead.length ? [`Useless with ${DEAD_MODS.filter(([k, test]) => hasPassive(ctx.character, k) && dead.some((m) => test(m.template))).map(([k]) => k).join(" and ")}: ${dead.map((m) => m.text).join(", ")}`] : []),
  ].join(". ");
  const needs = [...missing, ...(raise ? [`${raise}% quality`] : [])];
  return { item: fair, old: old && fairItem(old, ctx), note, needs };
}

/** The off-hand item a new two-handed weapon pushes out (a bow keeps its quiver, Giant's Blood keeps the shield). */
function lostOffHand(slot: string, ctx: VerdictContext): Item | undefined {
  const off = ctx.character?.items["Weapon 2"];
  const type = ctx.baseClass ?? "";
  if (slot !== "Weapon 1" || !off || !ctx.classOf || !TWO_HAND.has(type)) return undefined;
  if ((type === "Bow" && ctx.classOf(off.baseType) === "Quiver") || pairing(type, ctx.classOf(off.baseType), ctx.character)) return undefined;
  return GIANTS_BLOOD_WEAPONS.has(type) && giantsBlood(ctx.character) ? undefined : off;
}
/**
 * Main hand and off-hand as one item, to compare a two-handed weapon with both. The off-hand's defences become flat mods;
 * its weapon damage, block and movement penalty come from `off`.
 */
function withOffHand(main: Item | undefined, off: Item, ctx: VerdictContext): Worn {
  const base = ctx.defenceBase?.(off.baseType);
  const weapon = !!ctx.weaponBase?.(off.baseType);
  const d = base && defencesOf(off, ctx);
  const kept = off.mods.filter((m) => !(base && (FLAT_DEF.test(lc(m)) || LOCAL_DEF.test(lc(m)) || INC_BLOCK.test(lc(m)))) && !(weapon && WEAPON_LOCAL.some((r) => r.test(lc(m)))));
  const flat = d ? [`+${d.armour} to Armour`, `+${d.evasion} to Evasion Rating`, `+${d.energyShield} to maximum Energy Shield`].filter((l) => !l.startsWith("+0 ")).map((l) => makeMod(l, "explicit")) : [];
  const name = (x: Item) => x.name ?? x.baseType;
  return { ...(main ?? { ...off, baseType: "", properties: {}, mods: [] }), name: main ? `${name(main)} and ${name(off)}` : name(off), mods: [...(main?.mods ?? []), ...kept, ...flat], off };
}
/** About what a good focus, shield or second weapon gives: how much worse a one-handed weapon may be than a two-handed one and still be worth keeping. */
const FREE_HAND = 20;

/** Slots a weapon is compared in: with a second weapon in the off-hand, that one too (a sceptre against the sceptre, not the wand). */
function compareSlots(item: Item, ctx: VerdictContext): string[] {
  const slots = slotsForItem(item, ctx.baseClass);
  const cls = (s: string) => ctx.classOf?.(ctx.character?.items[s]?.baseType ?? "");
  const type = ctx.baseClass ?? "";
  if (slots[0] === "Ring 1" && hasThirdRing(ctx.character)) return [...slots, "Ring 3"];
  const guided = ["Weapon 1", "Weapon 2"].filter((s) => guideUnique(item, ctx) && ctx.stageBuild!.items[s]?.name === item.name);
  if (guided.length) return guided; // the hand the guide puts its unique in
  if (slots[0] === "Weapon 1" && pairing(cls("Weapon 1"), type, ctx.character)) return ["Weapon 2"];
  if (slots[0] !== "Weapon 1" || TWO_HAND.has(type) || !WEAPON_TYPES.has(cls("Weapon 2") ?? "")) return slots;
  const both = ["Weapon 1", "Weapon 2"];
  const same = both.filter((s) => cls(s) === type);
  return same.length ? same : both;
}

/** Effects of a worn unique that no part of the scoring knows. */
function unscored(item: Item | undefined): string[] {
  if (item?.rarity !== "Unique") return [];
  const known = [...WEAPON_LOCAL, ...ATTACK_GEAR, ...SKILL_DAMAGE.map(([r]) => r), FLAT_DEF, LOCAL_DEF, EXTRA_DAMAGE, SPELL_POWER];
  return item.mods
    .filter((m) => m.kind === "unique" || m.kind === "explicit")
    .filter((m) => !Object.keys(modContributions(m)).length && !LEVEL_MOD.test(m.template) && !hasModRule(m.template) && !known.some((r) => r.test(lc(m))))
    .map((m) => m.text);
}

/**
 * Is this the very item the character wears? Same shown name, quality and rolls. Runes, implicits and catalyst quality don't
 * count: PoB and the game's text write those differently, or the player added them after the last refresh.
 */
function sameItem(a: Item, b: Item | undefined): boolean {
  // PoB keeps a magic item's full name as its base, the game's text splits it.
  if (!b || a.unidentified || a.rarity !== b.rarity || (a.name ?? a.baseType) !== (b.name ?? b.baseType)) return false;
  if (a.itemLevel && b.itemLevel && a.itemLevel !== b.itemLevel) return false;
  if (!/^(Ring|Amulet|Belt)/.test(a.itemClass ?? "") && (a.quality ?? 0) !== (b.quality ?? 0)) return false;
  // The game lists the same stat from two mods twice (+47 and +7 mana), PoB shows the total.
  const rolls = (i: Item) => {
    const sums: Record<string, number[]> = {};
    for (const m of explicitMods(i)) if (!/^Bonded:/.test(m.text)) sums[lc(m)] = m.values.map((v, k) => v + (sums[lc(m)]?.[k] ?? 0));
    return Object.entries(sums).map(([t, v]) => `${t} ${v.map((x) => x.toFixed(2)).join(" ")}`).sort().join("\n");
  };
  const r = rolls(a);
  return r === rolls(b) && !!(r || (a.itemLevel && b.itemLevel)); // a plain item is only known by its item level
}

export function itemVerdict(item: Item, ctx: VerdictContext): Verdict {
  const t: Thresholds = { ...DEFAULT_THRESHOLDS, ...ctx.thresholds };
  const ch = ctx.character;
  const gd = ctx.stageBuild;
  const price =
    item.rarity === "Unique" && item.name
      ? ctx.prices?.uniques[item.name]
      : item.rarity === "Currency"
        ? ctx.prices?.currency[item.baseType]
        : undefined;
  const stack = parseInt((item.properties["Stack Size"] ?? "1").split("/")[0].replace(/\D/g, ""), 10) || 1;
  const totalPrice = price !== undefined ? price * (item.rarity === "Currency" ? stack : 1) : undefined;

  // Currency is crafting material and money: never vendor it. Surplus goes to the Currency Exchange.
  if (item.rarity === "Currency" && !slotsForItem(item, ctx.baseClass).length) {
    const worth = totalPrice !== undefined ? `Worth about ${formatEx(totalPrice, ctx.prices?.exPerDivine)}${stack > 1 ? ` for ${stack}` : ""} (poe.ninja).` : `No price known${ctx.prices ? "" : " (offline)"}.`;
    return {
      verdict: "Keep",
      headline: totalPrice !== undefined ? `KEEP: ~${formatEx(totalPrice, ctx.prices?.exPerDivine)}` : "KEEP",
      reasons: [`Crafting currency: the Crafting tab plans with it. ${worth}`, "Trade surplus at the Currency Exchange; a vendor pays almost nothing for it."],
      priceEx: totalPrice,
    };
  }
  // A skill gem the guide (or your build) uses is worth keeping: as a spare, or to level up while the other is in use.
  if (item.rarity === "Gem") {
    const name = item.name ?? item.baseType;
    const level = (b: Build | undefined) => Math.max(0, ...(b?.skills.flatMap((g) => g.gems.filter((x) => x.name === name).map((x) => x.level)) ?? []));
    const inGuide = level(gd) > 0;
    const yours = level(ch);
    if (inGuide || yours) {
      const lv = Number(item.properties.Level?.match(/\d+/)?.[0]) || undefined;
      const reasons = [`${inGuide ? "Your guide uses" : "Your build uses"} ${name}${lv ? ` (this one is level ${lv})` : ""}`];
      if (lv && yours) reasons.push(lv > yours ? `+ higher than yours (level ${yours}): swap it in` : `Yours is level ${yours}: keep it as a spare or for a second setup`);
      else if (!yours) reasons.push("+ you don't have it yet: socket it when the guide stage adds it");
      return { verdict: "Keep", headline: lv && yours && lv > yours ? "KEEP: higher level" : "KEEP: guide skill", reasons, priceEx: totalPrice };
    }
  }
  if (item.rarity === "Currency" || item.rarity === "Gem" || item.rarity === "Other") {
    const slots0 = slotsForItem(item, ctx.baseClass);
    if (!slots0.length) {
      if (totalPrice !== undefined && totalPrice >= t.sellMinEx)
        return { verdict: "Sell", headline: `SELL: ~${formatEx(totalPrice, ctx.prices?.exPerDivine)}`, reasons: [`${item.baseType}${stack > 1 ? ` x${stack}` : ""} is worth about ${formatEx(totalPrice, ctx.prices?.exPerDivine)} (poe.ninja)`], priceEx: totalPrice };
      if (totalPrice !== undefined)
        return { verdict: "Keep", headline: "KEEP: low value", reasons: [`Worth about ${formatEx(totalPrice, ctx.prices?.exPerDivine)}, under your sell threshold of ${formatEx(t.sellMinEx)}: use it or keep it`], priceEx: totalPrice };
      return { verdict: "Sell", headline: "SELL OR KEEP", reasons: [`Not gear; no price known${ctx.prices ? "" : " (offline)"}. Check its value before vendoring.`] };
    }
  }

  // Gear of a league mechanic or event: worn in slots of its own that the app doesn't see.
  if (/^(Transcendent Limb|Prospero's Coin|Fishing Rod)$/.test(ctx.baseClass ?? ""))
    return { verdict: "Keep", headline: "KEEP: can't be compared", reasons: [`${item.baseType} goes in a slot this app doesn't compare, so decide yourself`], priceEx: totalPrice };

  // Jewels go in passive tree sockets, not gear slots.
  if (/Jewel/i.test(item.itemClass ?? "")) return jewelVerdict(item, ctx, t, totalPrice);

  // Waystones, tablets, logbooks, relics, keys: magic or rare like gear, but no gear slot, so no vendor or shard advice.
  if (item.itemClass && !slotsForItem(item, ctx.baseClass).length) {
    if (totalPrice !== undefined && totalPrice >= t.sellMinEx)
      return { verdict: "Sell", headline: `SELL: ~${formatEx(totalPrice, ctx.prices?.exPerDivine)}`, reasons: [`${item.name ?? item.baseType} is worth about ${formatEx(totalPrice, ctx.prices?.exPerDivine)} (poe.ninja)`], priceEx: totalPrice };
    if (/^Waystones?$/i.test(item.itemClass)) return waystoneVerdict(item, ctx, t.resCap);
    return { verdict: "Keep", headline: "KEEP: not gear", reasons: [`${item.itemClass} aren't gear, so there's nothing to compare: use it or sell it`], priceEx: totalPrice };
  }

  const wornIn = Object.keys(ch?.items ?? {}).find((s) => sameItem(item, ch!.items[s]));
  if (wornIn) return { verdict: "Equipped", slot: wornIn, headline: `EQUIPPED: ${wornIn}`, reasons: ["You're wearing this one", ...(totalPrice !== undefined && totalPrice >= t.sellMinEx ? [`Worth about ${formatEx(totalPrice, ctx.prices?.exPerDivine)} (poe.ninja)`] : [])], priceEx: totalPrice };

  const slots = compareSlots(item, ctx);
  const reqNote = ch && item.requiredLevel && item.requiredLevel > Math.max(ch.level, 0) ? `Requires level ${item.requiredLevel} (you are ${ch.level})` : undefined;

  // Pick the slot to compare: the one where the new item gains the most.
  type Best = { slot: string; gain: number; oldV: number; worn?: Item; fair: ReturnType<typeof fairPair> };
  let best: Best | undefined;
  const gainOf = (a: Item, b: Item | undefined, slot: string) => {
    const target = gd?.items[slot];
    const oldV = itemValue(b, ch, target, t.resCap, b, ctx);
    return { oldV, gain: itemValue(a, ch, target, t.resCap, b, ctx) - oldV + baseScore(a, b, ctx, ctx.baseClass, slot) };
  };
  for (const slot of slots) {
    const off = lostOffHand(slot, ctx);
    const worn = off ? withOffHand(ch?.items[slot], off, ctx) : ch?.items[slot];
    const fair = fairPair(item, worn, ctx);
    const g = gainOf(fair.item, fair.old, slot);
    if (!best || g.gain > best.gain) best = { slot, ...g, worn, fair };
  }
  // Flasks and charms have their own numbers (recovery, uses, which ailment): judged apart from gear stats.
  const kind = ctx.baseClass ?? item.itemClass ?? "";
  const fk = !ctx.flaskBase || item.unidentified || !/Flask|Charm/.test(kind) ? undefined : flaskVerdict(item, ctx, ctx.flaskBase, /Flask/.test(kind));
  if (fk) best = { slot: fk.slot, gain: fk.gain, oldV: 0, worn: ch?.items[fk.slot], fair: { item, old: ch?.items[fk.slot], note: "", needs: [] } };

  const guideBaseSlot = gd ? Object.entries(gd.items).find(([, it]) => it.rarity !== "Unique" && it.baseType === item.baseType)?.[0] : undefined;

  if (item.unidentified) {
    if (guideBaseSlot && (item.itemLevel ?? 0) >= t.craftBaseMinItemLevel)
      return { verdict: "Craft base", slot: guideBaseSlot, headline: `CRAFT BASE: ${guideBaseSlot}`, reasons: [`${item.baseType} is the guide's base for ${guideBaseSlot}`, `Item level ${item.itemLevel}; identify it first, it may already be good`] };
    if (totalPrice !== undefined && totalPrice >= t.sellMinEx)
      return { verdict: "Sell", headline: `SELL: ~${formatEx(totalPrice, ctx.prices?.exPerDivine)}`, reasons: [`${item.name ?? item.baseType} sells for about ${formatEx(totalPrice, ctx.prices?.exPerDivine)} (poe.ninja)`], priceEx: totalPrice };
    const d = disposal(item);
    return { verdict: d.verdict, headline: "IDENTIFY, THEN DECIDE", reasons: ["Unidentified: mods unknown. Identify it and copy it again for a real verdict.", `If you don't want to identify it: ${d.note[0].toLowerCase()}${d.note.slice(1)}`] };
  }

  const wrong = wrongWeapon(item, ctx);
  const worn = best?.worn;
  const fair = best?.fair;
  const runeNote = [...SLOT_NOTES.filter(([name, slot]) => slot.test(best?.slot ?? "") && hasPassive(ch, name)).map(([, , text]) => text), ...(fair?.note ? [fair.note] : [])];
  // How much better an item must be to count as an upgrade; as close the other way, it is worth keeping.
  const margin = Math.max(2, (best?.oldV ?? 0) * 0.05);
  // With nothing worse, a small gain is enough: any useful affix beats a plain flask or charm.
  if (fk && ch && fk.gain > (fk.reasons.some((l) => l.startsWith("-")) ? 2 : 0.5))
    return { verdict: "Equip", slot: fk.slot, headline: `UPGRADE${reqNote ? " LATER" : ""}: ${fk.slot}`, reasons: reqNote ? [reqNote, ...fk.reasons] : fk.reasons, priceEx: totalPrice };
  if (best && ch && !wrong && !fk && best.gain > margin) {
    const old = worn;
    const target = gd?.items[best.slot];
    const reasons = diffReasons(fair!.item, fair!.old, ch, target, t.resCap, ctx, best.slot);
    if (lostOffHand(best.slot, ctx)) reasons.unshift(`Needs both hands: compared with your ${old!.name}`);
    const lost = item.name === old?.name ? [] : unscored(old);
    if (lost.length) reasons.unshift(`- loses an effect that can't be scored, so decide yourself: ${lost.slice(0, 2).join("; ")}`);
    if (target?.rarity === "Unique" && item.name === target.name) reasons.unshift(`+ guide target unique for ${best.slot}`);
    if (!old) reasons.unshift(`+ fills an empty ${best.slot} slot`);
    reasons.unshift(...resDrops(item, old, ch, gd, t.resCap, ctx));
    const g = guideDefTypes(best.slot, ctx);
    const types = defTypes(item.baseType, ctx);
    const names = (ks: Iterable<keyof Defences>) => [...ks].map((k) => DEF_LABEL[k]).join("/");
    if (g && types?.length && !types.some((k) => g.has(k))) reasons.unshift(`Not the guide's base (${names(types)} instead of ${names(g)}), but its mods outweigh that`);
    else if (target && target.rarity !== "Unique" && target.baseType === item.baseType) reasons.unshift(`+ guide base (${item.baseType})`);
    reasons.push(...runeNote);
    reasons.unshift(...otherSkillsCant(item, ctx));
    // Better only once it has the runes or quality yours has: worth keeping and finishing, not putting on now.
    const asIs = fair!.needs.length ? gainOf(item, old, best.slot).gain : 0;
    const short = reqNote ?? attrShort(item, old, ch) ?? attrDrop(item, old, best.slot, ch) ?? (asIs < 0 ? `Better once it has ${fair!.needs.join(" and ")}. As it is now, yours is stronger` : undefined);
    if (short) return { verdict: "Equip", slot: best.slot, headline: `UPGRADE LATER: ${best.slot}`, reasons: [short, ...reasons], priceEx: totalPrice };
    return { verdict: "Equip", slot: best.slot, headline: `UPGRADE: ${best.slot}`, reasons: reasons.length ? reasons : ["+ better for your build overall"], priceEx: totalPrice };
  }

  // Weapon sets you swap to aren't compared, so an item the guide puts there is yours to judge.
  if (gd?.swapItems?.some((s) => (s.rarity === "Unique" ? item.rarity === "Unique" && s.name === item.name : item.rarity !== "Unique" && s.baseType === item.baseType && (!s.mods.length || s.mods.some((m) => item.mods.some((x) => x.template === m.template))))))
    return { verdict: "Keep", headline: "KEEP: for your weapon swap", reasons: [`Your guide uses ${item.rarity === "Unique" ? item.name : `a ${item.baseType} like this`} in another weapon set`, "The app doesn't compare weapon swaps, so check it against the one you have there"], priceEx: totalPrice };

  const reasons: string[] = wrong ? [wrong] : [];
  if (wrong) {
    // A weapon your skill can't use is never an upgrade, whatever its DPS.
  } else if (fk && ch) {
    const old = ch.items[fk.slot];
    const of = (sign: string) => fk.reasons.filter((l) => l.startsWith(sign)).slice(0, 2);
    reasons.push(`${fk.reasons.length ? "Not an upgrade over" : "No better than"} your ${fk.slot}${old ? ` (${old.name ?? old.baseType})` : ""}`, ...of("-"), ...of("+"), ...fk.reasons.filter((l) => !/^[-+]/.test(l)));
  } else if (best && ch) {
    const old = worn;
    // The two biggest losses, then the two biggest gains, so it shows what was weighed against them.
    const all = diffReasons(fair!.item, fair!.old, ch, gd?.items[best.slot], t.resCap, ctx, best.slot, 99);
    const diff = [...all.filter((l) => l.startsWith("-")).slice(0, 2), ...all.filter((l) => l.startsWith("+")).slice(0, 2)];
    reasons.push(`Not an upgrade over your ${best.slot}${old ? ` (${old.name ?? old.baseType})` : ""}`);
    reasons.push(...diff, ...runeNote);
  } else if (!ch) {
    reasons.push("No character loaded: copy your PoB code to compare");
  }

  if (totalPrice !== undefined && totalPrice >= t.sellMinEx) {
    return { verdict: "Sell", slot: best?.slot, headline: `SELL: ~${formatEx(totalPrice, ctx.prices?.exPerDivine)}`, reasons: [...reasons, `${item.name} sells for about ${formatEx(totalPrice, ctx.prices?.exPerDivine)} (poe.ninja)`], priceEx: totalPrice };
  }

  if (fk?.keep && ch) return { verdict: "Keep", slot: fk.slot, headline: `KEEP: ${fk.keep}`, reasons: fk.reasons, priceEx: totalPrice };

  const hint = ctx.craftData && ctx.craftBase && valueHint(item, ctx.craftBase(item.baseType), ctx.craftData);
  if (hint?.worth) {
    return { verdict: "Sell", slot: best?.slot, headline: "SELL: price-check it", reasons: [`Worth a price check: ${hint.highlights.slice(0, 3).join(", ") || "several good mods"}`, ...reasons] };
  }
  const valuable = item.mods.filter((m) => m.kind !== "implicit" && m.kind !== "rune" && modWeight(m) >= 1);
  if (!hint && item.rarity === "Rare" && valuable.length >= 3) {
    return { verdict: "Sell", slot: best?.slot, headline: "SELL: price-check it", reasons: [...reasons, `${valuable.length} sought-after mods (life, res, speed, skill levels); may sell on trade`] };
  }

  if (guideBaseSlot && (item.itemLevel ?? 0) >= t.craftBaseMinItemLevel && (item.rarity === "Normal" || item.rarity === "Magic" || !item.corrupted)) {
    if (!item.corrupted)
      return { verdict: "Craft base", slot: guideBaseSlot, headline: `CRAFT BASE: ${guideBaseSlot}`, reasons: [`${item.baseType} is the guide's base for ${guideBaseSlot}`, `Item level ${item.itemLevel} (min ${t.craftBaseMinItemLevel})`, ...reasons.slice(0, 1)] };
  }

  const start = craftStart(item, best?.slot, ctx, t);
  if (start) return { verdict: "Craft base", slot: start.slot, headline: `CRAFT BASE: ${start.slot}`, reasons: [...start.reasons, ...reasons.slice(0, 1)] };

  // A one-handed weapon against your two-handed one leaves room for an off-hand, which isn't in the numbers.
  const freeHand = !!best && best.slot === "Weapon 1" && !!worn && !ch?.items["Weapon 2"] && TWO_HAND.has(ctx.classOf?.(worn.baseType) ?? "") && WEAPON_TYPES.has(ctx.baseClass ?? "") && !TWO_HAND.has(ctx.baseClass ?? "");
  if (best && worn && !wrong && !fk && best.gain > -margin - (freeHand ? FREE_HAND : 0) && item.rarity !== "Normal") {
    if (freeHand && best.gain <= -margin)
      return { verdict: "Keep", slot: best.slot, headline: "KEEP: needs an off-hand", reasons: ["Weaker on its own, but it leaves a hand free for a focus or shield: compare again with one", ...reasons.slice(1), ...(reqNote ? [reqNote] : [])], priceEx: totalPrice };
    return { verdict: "Keep", slot: best.slot, headline: `KEEP: close to your ${best.slot}`, reasons: [`About as good as your ${best.slot} (${worn.name ?? worn.baseType})`, ...reasons.slice(1), ...(reqNote ? [reqNote] : [])], priceEx: totalPrice };
  }

  if (totalPrice !== undefined) reasons.push(`Worth about ${formatEx(totalPrice, ctx.prices?.exPerDivine)} (under your sell threshold)`);
  const d = disposal(item);
  return { verdict: d.verdict, slot: best?.slot, headline: d.verdict.toUpperCase(), reasons: [...reasons, d.note] };
}

/** A flask or charm against yours, without mods a keystone makes useless; with the keystone that stops the whole flask. */
function flaskVerdict(item: Item, ctx: VerdictContext, base: NonNullable<VerdictContext["flaskBase"]>, flask: boolean): FlaskJudgement | undefined {
  const ch = ctx.character;
  const clean = (b: Build | undefined) => b && { ...b, items: Object.fromEntries(Object.entries(b.items).map(([s, i]) => [s, /^(Flask|Charm)/.test(s) ? fairItem(i, ctx) : i])) };
  const minions = [ctx.stageBuild, ch].some((b) => b?.skills.some((g) => g.enabled && g.gems.some((x) => x.enabled && ctx.skillTags?.(x.name)?.includes("minion"))));
  const j = (flask ? judgeFlask : judgeCharm)(fairItem(item, ctx), clean(ch), ctx.stageBuild, { base, minions });
  const sub = flask && base(item.baseType)?.subType;
  const stops: [PassiveName, boolean, string][] = [
    ["Chaos Inoculation", sub === "Life", "your life is always 1, so it does nothing"],
    ["Vaal Pact", sub === "Life", "only leech recovers your life, so it does nothing"],
    ["Blood Magic", sub === "Mana", "you have no mana, so it does nothing"],
    ["Oasis", !flask, "you can't use charms"],
    ["Sacred Flow", !flask && !ch?.items[j?.slot ?? ""], "an empty charm slot gives you 40 spirit"],
  ];
  const stop = stops.find(([name, on]) => on && hasPassive(ch, name));
  if (j && stop) return { slot: j.slot, gain: -10, reasons: [`- ${stop[0]}: ${stop[2]}`] };
  return j;
}

/** A copied jewel against the build's jewel target and the jewels the character has socketed. */
function jewelVerdict(item: Item, ctx: VerdictContext, t: Thresholds, price: number | undefined): Verdict {
  const j = ctx.jewel;
  const name = item.name ?? item.baseType;
  if (j?.socketed.some((s) => sameItem(item, s.item))) return { verdict: "Equipped", headline: "EQUIPPED: jewel", reasons: ["It sits in your passive tree"], priceEx: price };
  if (item.rarity === "Unique" && item.name && j?.uniques.includes(item.name))
    return { verdict: "Equip", headline: "EQUIP: your guide's jewel", reasons: [`Your guide socketed ${item.name} in its passive tree`], priceEx: price };
  if (price !== undefined && price >= t.sellMinEx)
    return { verdict: "Sell", headline: `SELL: ~${formatEx(price, ctx.prices?.exPerDivine)}`, reasons: [`${name} sells for about ${formatEx(price, ctx.prices?.exPerDivine)} (poe.ninja)`], priceEx: price };
  if (item.rarity === "Unique")
    return price !== undefined
      ? { verdict: "Disenchant", headline: "DISENCHANT", reasons: [`Worth about ${formatEx(price, ctx.prices?.exPerDivine)} (under your sell threshold) and your guide doesn't use it`, disposal(item).note], priceEx: price }
      : { verdict: "Keep", headline: "KEEP: price-check it", reasons: ["Unique jewel with no known price: check it on trade before you vendor it"] };
  // shortcut: Time-Lost jewels add mods to the passives around their socket; judging that needs the socket's surroundings. Later: tree map radius.
  if (/^Time-Lost/.test(item.baseType))
    return { verdict: "Keep", headline: "KEEP: Time-Lost jewel", reasons: ["It changes the passives around its socket: compare it in Path of Building before you socket or sell it"] };
  if (!j) return { verdict: "Keep", headline: "KEEP: jewel", reasons: ["Load a character and guide to judge it: jewels go into jewel sockets on your passive tree"] };

  const score = jewelScore(item, j.weights);
  const hits = jewelHits(item, j.weights).map((h) => `+ ${h}`);
  const free = j.sockets - j.socketed.length;
  const plural = (n: number) => `${n} jewel socket${n === 1 ? "" : "s"}`;
  if (score > 0 && free > 0)
    return { verdict: "Equip", headline: "EQUIP: free jewel socket", reasons: [`You have ${plural(free)} with no jewel in ${free === 1 ? "it" : "them"}`, ...hits] };
  const worst = [...j.socketed].sort((a, b) => a.score - b.score)[0];
  // Points are modRules weights (PoB scale: 1 is about 10% more damage at a top roll).
  const pts = (n: number) => (Math.round(n * 10) / 10).toString();
  if (worst && score > worst.score + 0.1)
    return { verdict: "Equip", headline: "EQUIP: better jewel", reasons: [`Better for your build than ${worst.item.name ?? worst.item.baseType} (${pts(worst.score)} vs ${pts(score)} points)`, ...hits] };
  // shortcut: the stash is unknown, so every useful jewel is kept until the guide's sockets are allocated.
  if (score > 0 && (j.sockets === 0 || j.sockets < j.guideSockets))
    return { verdict: "Keep", headline: `KEEP: for your ${j.sockets ? "next" : "first"} jewel socket`, reasons: [j.guideSockets ? `Your guide's tree for this stage has ${plural(j.guideSockets)}, you have ${j.sockets || "none yet"}` : "Jewel sockets come later on the passive tree", ...hits] };

  const wanted = item.mods.filter((m) => m.kind === "explicit" && j.wants.some((w) => w.template === m.template)).length;
  const explicit = item.mods.filter((m) => m.kind === "explicit").length;
  if (!item.corrupted && item.baseType === j.base && (item.rarity === "Normal" || (item.rarity === "Magic" && wanted >= explicit - 1 && wanted > 0)))
    return { verdict: "Craft base", headline: `CRAFT BASE: ${j.base}`, reasons: [`${j.base} is the jewel colour with the most mods for your build`, ...hits] };
  if (item.rarity === "Rare" && explicit >= 3)
    return { verdict: "Sell", headline: "SELL: price-check it", reasons: [`Rare jewel with ${explicit} mods, ${hits.length ? "not better than yours" : "none for your build"}: it may sell on trade`, ...hits] };
  const d = disposal(item);
  return {
    verdict: d.verdict,
    headline: d.verdict.toUpperCase(),
    reasons: [hits.length ? "Not better than the jewels you have" : "None of its mods help your build", `Your build wants ${j.base === "Emerald" ? "an" : "a"} ${j.base} with ${j.wants.slice(0, 2).map((w) => w.text).join(" or ")}`, d.note],
  };
}

/** A waystone: run it, with a warning for each mod that is dangerous for the build (any build: what's unknown is said so). */
function waystoneVerdict(item: Item, ctx: VerdictContext, cap: number): Verdict {
  const tier = /Tier (\d+)/.exec(`${item.name ?? ""} ${item.baseType}`)?.[1] ?? item.properties?.["Waystone Tier"];
  const what = tier ? `Tier ${tier} waystone` : "Waystone";
  if (item.unidentified) return { verdict: "Keep", headline: "IDENTIFY, THEN DECIDE", reasons: [`${what}: its mods are hidden. Identify it and copy it again to see which ones are dangerous for your build.`] };
  const b = ctx.character?.mainSkill ? ctx.character : ctx.stageBuild ?? ctx.character;
  const profile = mapProfile(ctx.character, b ? buildKeywords(b, ctx) : [], ctx.resShift);
  const dangers = mapDangers(explicitMods(item), profile, cap);
  const deadly = dangers.filter((d) => d.level === "deadly").length;
  const lines = dangers.map((d) => `- ${d.mod}: ${d.why}`);
  const note = `${what}: run it from your Atlas. Spare ones of a high tier sell, so check the trade site before you vendor them.`;
  if (deadly) return { verdict: "Danger", headline: `DANGER: ${deadly} deadly mod${deadly > 1 ? "s" : ""} for your build`, reasons: [...lines, "Reroll it or run another one", note] };
  if (dangers.length) return { verdict: "Keep", headline: `KEEP: run it with care (${dangers.length} hard mod${dangers.length > 1 ? "s" : ""})`, reasons: [...lines, note] };
  return { verdict: "Keep", headline: "KEEP: run it", reasons: [note, b ? "None of its mods is dangerous for your build" : "No build loaded, so its mods weren't checked against one"] };
}
