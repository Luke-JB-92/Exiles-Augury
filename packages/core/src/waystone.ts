import type { Build, Mod } from "./types.js";
import { hasPassive } from "./passives.js";

/** What a waystone mod does to a build: deadly (skip or reroll the map) or hard (run it with care). */
export interface MapDanger {
  level: "deadly" | "hard";
  mod: string;
  why: string;
}

/** The parts of a build that decide which map mods hurt it. Works for any build; what's unknown stays undefined. */
export interface MapProfile {
  /** buildKeywords(): attack, spell, physical, fire..., minion, armour, evasion, energy shield. */
  keywords: Set<string>;
  /** Real resistances in maps (undefined when PoB didn't save them). */
  res: Partial<Record<Element | "chaos", number>>;
  /** Resistance above the cap, when PoB saved it. */
  overCap: Partial<Record<Element, number>>;
  ci: boolean;
  bloodMagic: boolean;
  /** The gear has two or more critical hit mods. */
  crit: boolean;
}

type Element = "fire" | "cold" | "lightning";
const ELEMENTS: Element[] = ["fire", "cold", "lightning"];

export function mapProfile(character: Build | undefined, keywords: Iterable<string>, resShift: number | null | undefined): MapProfile {
  const s = character?.statsFromPob && resShift !== null ? character.stats : undefined;
  const shift = resShift ?? 0;
  const res: MapProfile["res"] = {};
  const overCap: MapProfile["overCap"] = {};
  if (s) {
    for (const e of ELEMENTS) {
      if (s[`${e}Res`] !== undefined) res[e] = s[`${e}Res`]! + shift;
      if (s[`${e}ResOverCap`] !== undefined) overCap[e] = s[`${e}ResOverCap`]!;
    }
    if (s.chaosRes !== undefined) res.chaos = s.chaosRes + shift;
  }
  const critMods = Object.values(character?.items ?? {}).flatMap((i) => i.mods).filter((m) => /Critical (Hit Chance|Damage Bonus)/.test(m.template)).length;
  return { keywords: new Set(keywords), res, overCap, ci: hasPassive(character, "Chaos Inoculation"), bloodMagic: hasPassive(character, "Blood Magic"), crit: critMods >= 2 };
}

type Rule = [RegExp, (p: MapProfile, v: number, m: RegExpExecArray, cap: number) => [MapDanger["level"], string] | undefined];
const lc = (s: string) => s.toLowerCase() as Element | "chaos";
const pct = (n: number) => `${Math.round(n)}%`;
const and = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(", ")} and ${l.at(-1)}` : l[0]);

/** First matching rule decides. Templates are normalised: "reduced" and "less" read as "increased" and "more" with a negative value. */
const RULES: Rule[] = [
  [/^Monsters deal #% of Damage as Extra (Fire|Cold|Lightning|Chaos)$/, (p, _v, m, cap) => {
    const e = lc(m[1]);
    const r = p.res[e];
    if (e === "chaos") {
      if (p.ci) return undefined;
      if (r === undefined) return ["hard", "check your chaos resistance"];
      return r < 0 ? ["deadly", `your chaos resistance is ${pct(r)}`] : r < 30 ? ["hard", `your chaos resistance is only ${pct(r)}`] : undefined;
    }
    if (r === undefined) return ["hard", `make sure your ${e} resistance is capped`];
    return r < cap - 10 ? ["deadly", `your ${e} resistance is ${pct(r)}, the cap is ${cap}%`] : r < cap ? ["hard", `your ${e} resistance is ${pct(r)}, under the cap`] : undefined;
  }],
  [/^Monster Damage Penetrates #% Elemental Resistances$/, (p, v, _m, cap) => {
    const low = ELEMENTS.filter((e) => (p.res[e] ?? cap) < cap);
    return low.length ? ["deadly", `your ${and(low)} resistance is already under the cap`] : ["hard", `your resistances count ${pct(v)} lower`];
  }],
  [/^Monster Damage penetrates #% of (Fire|Cold|Lightning) Resistance$/, (p, v, m, cap) => {
    const e = lc(m[1]);
    return (p.res[e] ?? cap) < cap ? ["deadly", `your ${e} resistance is already under the cap`] : ["hard", `your ${e} resistance counts ${pct(v)} lower`];
  }],
  [/^#% maximum Player Resistances$/, (_p, v, _m, cap) => (v < 0 ? ["hard", `your resistances cap at ${cap + v}%`] : undefined)],
  [/^Players are (?:periodically )?Cursed with Elemental Weakness$/, (p) => {
    // shortcut: assumes the curse takes about 30% resistance; check the in-game value if GGG changes it.
    const thin = ELEMENTS.filter((e) => (p.overCap[e] ?? 0) < 30);
    if (!thin.length) return undefined;
    const known = ELEMENTS.every((e) => p.overCap[e] !== undefined);
    return ["hard", known ? `your ${and(thin)} resistance drops under the cap (less than 30% over it)` : "your resistances drop under the cap unless you have about 30% over it"];
  }],
  [/^Players are (?:periodically )?Cursed with Temporal Chains$/, () => ["hard", "you and your skills are slower"]],
  [/^Players have #% more Recovery Rate of Life(?:, Mana)? and Energy Shield$/, (_p, v) => (v < 0 ? ["hard", `${pct(-v)} less life and energy shield recovery`] : undefined)],
  [/^Players have #% more maximum Life and Energy Shield$/, (_p, v) => (v < 0 ? ["hard", `${pct(-v)} less life and energy shield`] : undefined)],
  [/^Players have #% more Armour, Evasion and Energy Shield$/, (_p, v) => (v < 0 ? ["hard", `${pct(-v)} less of your defences`] : undefined)],
  [/^Players gain #% increased Flask Charges$/, (_p, v) => (v < 0 ? ["hard", `${pct(-v)} fewer flask charges`] : undefined)],
  [/^Monsters fire # additional Projectiles$/, () => ["hard", "much more damage from ranged monsters"]],
  [/^Monsters have #% increased Accuracy Rating$/, (p) => (p.keywords.has("evasion") ? ["hard", "monsters hit you more often through your evasion"] : undefined)],
  [/^Monsters Break Armour equal to #% of Physical Damage dealt$/, (p) => (p.keywords.has("armour") ? ["hard", "monsters break your armour"] : undefined)],
  [/^Monsters are Evasive$/, (p) => (p.keywords.has("attack") && !p.keywords.has("minion") ? ["hard", "your attacks miss more often"] : undefined)],
  [/^Monsters are Armoured$/, (p) => (p.keywords.has("physical") && !p.keywords.has("minion") ? ["hard", "your physical hits deal less damage"] : undefined)],
  [/^#% Monster Elemental Resistances$/, (p, v) => {
    const mine = ELEMENTS.filter((e) => p.keywords.has(e));
    return v > 0 && mine.length && !p.keywords.has("minion") ? ["hard", `monsters resist your ${and(mine)} damage`] : undefined;
  }],
  [/^Monsters take #% increased Extra Damage from Critical Hits$/, (p, v) => (v < 0 && p.crit ? ["hard", "your critical hits deal less"] : undefined)],
  [/^Area has patches of Mana Siphoning Ground$/, (p) => (p.keywords.has("spell") && !p.bloodMagic ? ["hard", "the ground drains the mana your spells need"] : undefined)],
  [/^Monsters have #% chance to Poison on Hit$/, (p) => (!p.ci && (p.res.chaos ?? 0) < 0 ? ["hard", `poison hurts with your chaos resistance at ${pct(p.res.chaos!)}`] : undefined)],
  [/^Players have #% more Cooldown Recovery Rate$/, (p, v) => (v < 0 && p.keywords.has("warcry") ? ["hard", "your warcries and other cooldown skills come back slower"] : undefined)],
];

/** Dangerous mods of a waystone for this build, deadly ones first. */
export function mapDangers(mods: Mod[], p: MapProfile, cap = 75): MapDanger[] {
  const out: MapDanger[] = [];
  for (const mod of mods) {
    for (const [re, judge] of RULES) {
      const m = re.exec(mod.template);
      if (!m) continue;
      const r = judge(p, mod.values[0] ?? 0, m, cap);
      if (r) out.push({ level: r[0], mod: mod.text, why: r[1] });
      break;
    }
  }
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "deadly" ? -1 : 1));
}
