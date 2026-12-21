// The vendor search string: what the current stage still misses, shortened into the game's search box
// syntax ("a|b|c" in quotes, regular expressions allowed), for spotting upgrades in vendor windows.
// The game matches each line of the item text, headers and properties included ("Rarity: Rare",
// "Item Class: Body Armours", "Energy Shield: 45"), so fragments must only fit mod lines: those have the
// number before the stat, properties after it.
import type { StatKey } from "./mods.js";
import type { DollSlot } from "./doll.js";

/** PoE2's search box takes 250 characters (poe2.re, mobalytics, checked 21 Dec 2026). */
export const VENDOR_SEARCH_MAX = 250;

const STAT_FRAG: Record<StatKey, string> = {
  // ".*" also catches two-element mods ("Fire and Cold Resistances")
  fireRes: "fire.*res|all ele",
  coldRes: "cold.*res|all ele",
  lightningRes: "ligh.*res|all ele",
  chaosRes: "chaos.*res",
  life: "max.*life",
  lifePct: "max.*life",
  energyShield: "\\d.+energy",
  esPct: "\\d.+energy",
  mana: "max.*mana",
  spirit: "\\d.+spirit",
  movementSpeed: "% i.+mov",
  strength: "to str|all attr",
  dexterity: "to dex|all attr",
  intelligence: "to int|all attr",
  skillLevels: "level of",
  lifeRegen: "life reg",
  lifeOnHit: "life per.*hit",
  lifeOnKill: "life per.*kill",
  manaOnKill: "mana per.*kill",
  thorns: "thorns",
  rarityPct: "d rari",
};

const STOP = new Set(["to", "of", "all", "the", "a", "an", "increased", "reduced", "more", "less", "adds", "gain", "gains", "with", "and", "your", "maximum", "total", "per", "on", "level", "skills", "skill"]);

/** One search fragment for a mod template ("+# to Level of all Projectile Skills" -> "proj.*sk"). */
export function searchFragment(template: string): string {
  const t = template;
  const res = /(Fire|Cold|Lightning|Chaos) Resistance/.exec(t);
  if (res && !/,| and /.test(t)) return STAT_FRAG[`${res[1].toLowerCase()}Res` as StatKey];
  if (/Resistance/.test(t)) return "resist";
  if (/maximum Life/.test(t)) return "max.*life";
  if (/maximum Mana/.test(t)) return "max.*mana";
  if (/Energy Shield/.test(t)) return STAT_FRAG.energyShield;
  if (/Movement Speed/.test(t)) return STAT_FRAG.movementSpeed;
  if (/Attributes/.test(t)) return "to str|to dex|to int|all attr";
  if (/Rarity of Items/.test(t)) return STAT_FRAG.rarityPct;
  const def = /(Armour|Evasion|Spirit)/.exec(t);
  if (def) return `\\d.+${def[1].slice(0, 5).toLowerCase()}`;
  const attr = /to (Strength|Dexterity|Intelligence)$/.exec(t);
  if (attr) return `to ${attr[1].slice(0, 3).toLowerCase()}`;
  const lvl = /Level of all (\w+) Skills/.exec(t);
  if (lvl) return `${lvl[1].slice(0, 4).toLowerCase()}.*sk`;
  if (/Level of all Skills/.test(t)) return "all skills";
  // "Adds 3 to 5 Cold Damage"; the weapon's "Cold Damage: 3-5" line has no number in front
  const adds = /^Adds # to # (\w+) Damage/.exec(t);
  if (adds) return `\\d ${adds[1].slice(0, 4).toLowerCase()}`;
  const words = t
    .toLowerCase()
    .replace(/[^a-z ]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w));
  if (!words.length) return "";
  // The number in front keeps out property lines like "Critical Hit Chance: 5%".
  return `\\d.*${words.length === 1 ? words[0] : `${words[0].slice(0, 4)}.*${words[1].slice(0, 3)}`}`;
}

// Boots roll 10, 15, 20, 25, 30 or 35% movement speed.
const MOVE_ROLLS = [10, 15, 20, 25, 30, 35];
/** Movement speed rolls above what you wear ("(20|25|30|35)% i.+mov"); none when you have the best. */
function moveFrag(have: number): string {
  const better = MOVE_ROLLS.filter((v) => v > have);
  // shortcut: unique boots can roll other values and slip through, fine for levelling vendors
  return !better.length ? "" : better.length === MOVE_ROLLS.length ? STAT_FRAG.movementSpeed : `(${better.join("|")})% i.+mov`;
}

const fragOf = (w: NonNullable<DollSlot["wants"]>[number], move: string) => {
  const f = w.stat ? STAT_FRAG[w.stat] : w.template ? searchFragment(w.template) : "";
  return f === STAT_FRAG.movementSpeed ? move : f;
};

/** Joins fragments into one quoted search, whole fragments only, within the length limit. */
function joinSearch(frags: string[], max: number): string {
  const out: string[] = [];
  for (const f of [...new Set(frags.flatMap((x) => (x.includes("(") ? [x] : x.split("|"))).filter(Boolean))]) {
    if (`"${[...out, f].join("|")}"`.length > max) break;
    out.push(f);
  }
  return out.length ? `"${out.join("|")}"` : "";
}

/**
 * Two searches from what the doll's slots still miss. key: survival gaps and the guide's required mods.
 * life: false with Chaos Inoculation, which makes life useless. moveSpeed: what your boots have, so only better
 * rolls light up.
 * levelling: those plus optional mods and the usual levelling stats, resistances merged into "resist".
 */
export function vendorSearch(doll: DollSlot[], max = VENDOR_SEARCH_MAX, life = true, moveSpeed = 0): { key: string; levelling: string } {
  const move = moveFrag(moveSpeed);
  const frag = (w: NonNullable<DollSlot["wants"]>[number]) => fragOf(w, move);
  const wants = doll.flatMap((d) => d.wants ?? []);
  const survival = wants.filter((w) => w.stat && w.required).map(frag);
  const required = wants.filter((w) => !w.stat && w.required).map(frag);
  const optional = wants.filter((w) => !w.required).map(frag);
  const key = joinSearch([...survival, ...required], max);
  const broad = [...survival, move, ...(life ? ["max.*life"] : []), ...required, ...optional]
    .flatMap((f) => (f.includes("(") ? [f] : f.split("|")))
    .map((f) => (/res$|^all ele$/.test(f) ? "resist" : f));
  return { key, levelling: joinSearch(broad, max) };
}
