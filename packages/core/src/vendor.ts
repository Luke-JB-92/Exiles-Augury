// The vendor search string: what the current stage still misses, shortened into the game's search box
// syntax ("a|b|c" in quotes, regular expressions allowed), for spotting upgrades in vendor windows.
import type { StatKey } from "./mods.js";
import type { DollSlot } from "./doll.js";

/** PoE2 search box limit is not documented; 250 is PoE1's (BUILD_NOTES Assumptions). */
export const VENDOR_SEARCH_MAX = 250;

const STAT_FRAG: Record<StatKey, string> = {
  fireRes: "fire res",
  coldRes: "cold res",
  lightningRes: "lightning res",
  chaosRes: "chaos res",
  life: "max.*life",
  lifePct: "max.*life",
  energyShield: "energy sh",
  esPct: "energy sh",
  mana: "max.*mana",
  spirit: "spirit",
  movementSpeed: "move.*sp",
  strength: "to str",
  dexterity: "to dex",
  intelligence: "to int",
  skillLevels: "level of",
  lifeRegen: "life reg",
  lifeOnHit: "life per.*hit",
  lifeOnKill: "life per.*kill",
  manaOnKill: "mana per.*kill",
  thorns: "thorns",
  rarityPct: "rarity",
};

const STOP = new Set(["to", "of", "all", "the", "a", "an", "increased", "reduced", "more", "less", "adds", "gain", "gains", "with", "and", "your", "maximum", "total", "per", "on", "level", "skills", "skill"]);

/** One search fragment for a mod template ("+# to Level of all Projectile Skills" -> "proj.*sk"). */
export function searchFragment(template: string): string {
  const t = template;
  const res = /(Fire|Cold|Lightning|Chaos) Resistance/.exec(t);
  if (res && !/,| and /.test(t)) return `${res[1].toLowerCase()} res`;
  if (/Resistance/.test(t)) return "resist";
  if (/maximum Life/.test(t)) return "max.*life";
  if (/maximum Mana/.test(t)) return "max.*mana";
  if (/Energy Shield/.test(t)) return "energy sh";
  if (/Movement Speed/.test(t)) return "move.*sp";
  if (/Attributes/.test(t)) return "to str|to dex|to int";
  const attr = /to (Strength|Dexterity|Intelligence)$/.exec(t);
  if (attr) return `to ${attr[1].slice(0, 3).toLowerCase()}`;
  const lvl = /Level of all (\w+) Skills/.exec(t);
  if (lvl) return `${lvl[1].slice(0, 4).toLowerCase()}.*sk`;
  if (/Level of all Skills/.test(t)) return "all skills";
  const adds = /^Adds # to # (\w+) Damage/.exec(t);
  if (adds) return `${adds[1].toLowerCase()} d`;
  const words = t
    .toLowerCase()
    .replace(/[^a-z ]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w));
  if (!words.length) return "";
  return words.length === 1 ? words[0] : `${words[0].slice(0, 4)}.*${words[1].slice(0, 3)}`;
}

const fragOf = (w: NonNullable<DollSlot["wants"]>[number]) => (w.stat ? STAT_FRAG[w.stat] : w.template ? searchFragment(w.template) : "");

/** Joins fragments into one quoted search, whole fragments only, within the length limit. */
function joinSearch(frags: string[], max: number): string {
  const out: string[] = [];
  for (const f of [...new Set(frags.flatMap((x) => x.split("|")).filter(Boolean))]) {
    if (`"${[...out, f].join("|")}"`.length > max) break;
    out.push(f);
  }
  return out.length ? `"${out.join("|")}"` : "";
}

/**
 * Two searches from what the doll's slots still miss. key: survival gaps and the guide's required mods.
 * life: false with Chaos Inoculation, which makes life useless.
 * levelling: those plus optional mods and the usual levelling stats, resistances merged into "resist".
 */
export function vendorSearch(doll: DollSlot[], max = VENDOR_SEARCH_MAX, life = true): { key: string; levelling: string } {
  const wants = doll.flatMap((d) => d.wants ?? []);
  const survival = wants.filter((w) => w.stat && w.required).map(fragOf);
  const required = wants.filter((w) => !w.stat && w.required).map(fragOf);
  const optional = wants.filter((w) => !w.required).map(fragOf);
  const key = joinSearch([...survival, ...required], max);
  const broad = [...survival, "move.*sp", ...(life ? ["max.*life"] : []), ...required, ...optional].map((f) => (/ res$/.test(f) ? "resist" : f));
  return { key, levelling: joinSearch(broad, max) };
}
