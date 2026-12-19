import type { Item, Mod, ModKind } from "./types.js";

const NUM = /[+-]?\d+(?:\.\d+)?/g;

/** Removes advanced-copy range hints: "+15(11-15)% to X" -> "+15% to X". */
export function stripRangeHints(text: string): string {
  return text.replace(/(\d)\((-?[\d.]+)-(-?[\d.]+)\)/g, "$1");
}

/**
 * Resolves PoB range syntax "+(20-30)% to X" with a roll fraction (0..1, default 0.5).
 */
export function resolvePobRanges(text: string, range = 0.5): string {
  return text.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, (_m, a: string, b: string) => {
    const lo = Number(a);
    const hi = Number(b);
    const v = lo + (hi - lo) * range;
    const isInt = !a.includes(".") && !b.includes(".");
    return isInt ? String(Math.round(v)) : String(Math.round(v * 100) / 100);
  });
}

export function makeMod(rawText: string, kind: ModKind): Mod {
  const hint = rawText.match(/(-?[\d.]+)\((-?[\d.]+)-(-?[\d.]+)\)/);
  const [v, lo, hi] = hint ? hint.slice(1).map(Number) : [];
  const roll = hint && hi !== lo ? Math.max(0, Math.min(1, (v - lo) / (hi - lo))) : undefined;
  const text = stripRangeHints(rawText.trim());
  let template = text.replace(NUM, "#").replace(/^\+#/, "#").replace(/\s+/g, " ").trim();
  let values = (text.match(NUM) ?? []).map(Number);
  if (/\breduced\b/.test(template)) {
    template = template.replace(/\breduced\b/, "increased");
    values = values.map((v) => -v);
  } else if (/\bless\b/.test(template)) {
    template = template.replace(/\bless\b/, "more");
    values = values.map((v) => -v);
  }
  return roll === undefined ? { text, kind, template, values } : { text, kind, template, values, roll };
}

/** Lower-case templates an armour piece's own defence numbers already contain. */
/** The lines of a copied item that show its final defences. */
export const DEF_PROPS = /^(Armour|Evasion Rating|Energy Shield|Runic Ward)$/;
export const FLAT_DEF = /^# to (armour|evasion rating|maximum energy shield|maximum runic ward)$/;
export const LOCAL_DEF = /^#% increased (armour|evasion rating|energy shield|maximum energy shield|runic ward|armour and evasion|armour and energy shield|evasion and energy shield|armour, evasion and energy shield)$/;

export type StatKey =
  | "fireRes"
  | "coldRes"
  | "lightningRes"
  | "chaosRes"
  | "life"
  | "lifePct"
  | "energyShield"
  | "esPct"
  | "mana"
  | "spirit"
  | "movementSpeed"
  | "strength"
  | "dexterity"
  | "intelligence"
  | "skillLevels"
  | "lifeRegen"
  | "lifeOnHit"
  | "lifeOnKill"
  | "manaOnKill"
  | "thorns"
  | "rarityPct";

export const STAT_LABEL: Record<StatKey, string> = {
  fireRes: "fire res",
  coldRes: "cold res",
  lightningRes: "lightning res",
  chaosRes: "chaos res",
  life: "life",
  lifePct: "% life",
  energyShield: "energy shield",
  esPct: "% energy shield",
  mana: "mana",
  spirit: "spirit",
  movementSpeed: "movement speed",
  strength: "strength",
  dexterity: "dexterity",
  intelligence: "intelligence",
  skillLevels: "skill levels",
  lifeRegen: "life regen per second",
  lifeOnHit: "life per hit",
  lifeOnKill: "life per kill",
  manaOnKill: "mana per kill",
  thorns: "thorns damage",
  rarityPct: "item rarity",
};

const ELEMENT_KEY: Record<string, StatKey> = {
  fire: "fireRes",
  cold: "coldRes",
  lightning: "lightningRes",
  chaos: "chaosRes",
};

/** Maps a mod to the build stats it adds. Unknown mods return {}. */
export function modContributions(mod: Mod): Partial<Record<StatKey, number>> {
  const t = mod.template;
  const v = mod.values[0] ?? 0;
  const out: Partial<Record<StatKey, number>> = {};
  const res = /^#% to (.+?) Resistances?$/.exec(t);
  if (res) {
    const what = res[1].toLowerCase();
    if (what.includes("all elemental")) {
      out.fireRes = v;
      out.coldRes = v;
      out.lightningRes = v;
    } else {
      for (const part of what.split(/,| and /)) {
        const k = ELEMENT_KEY[part.trim()];
        if (k) out[k] = v;
      }
    }
    return out;
  }
  switch (t) {
    case "# to maximum Life":
      return { life: v };
    case "#% increased maximum Life":
      return { lifePct: v };
    case "# to maximum Energy Shield":
      return { energyShield: v };
    case "#% increased maximum Energy Shield":
      return { esPct: v };
    case "# to maximum Mana":
      return { mana: v };
    case "# to Spirit":
      return { spirit: v };
    case "#% increased Movement Speed":
      return { movementSpeed: v };
    case "# to Strength":
      return { strength: v };
    case "# to Dexterity":
      return { dexterity: v };
    case "# to Intelligence":
      return { intelligence: v };
    case "# to all Attributes":
      return { strength: v, dexterity: v, intelligence: v };
    case "# Life Regeneration per second":
      return { lifeRegen: v };
    case "Gain # Life per Enemy Hit with Attacks":
      return { lifeOnHit: v };
    case "Gain # Life per enemy killed":
      return { lifeOnKill: v };
    case "Gain # Mana per enemy killed":
      return { manaOnKill: v };
    case "# to # Physical Thorns damage":
      return { thorns: (v + (mod.values[1] ?? v)) / 2 };
    case "#% increased Rarity of Items found":
      return { rarityPct: v };
  }
  const attr2 = /^# to (Strength|Dexterity|Intelligence) and (Strength|Dexterity|Intelligence)$/.exec(t);
  if (attr2) {
    for (const a of [attr2[1], attr2[2]]) out[a.toLowerCase() as StatKey] = v;
    return out;
  }
  if (/^# to Level of all .*Skills$/.test(t)) return { skillLevels: v };
  return out;
}

/** Every sceptre base has 100 Spirit (PoB data); the item's mods don't list it. */
const SCEPTRE_SPIRIT = 100;
export const isSceptre = (item: Item) => /Sceptre\b/.test(item.baseType);

/** Sums stat contributions of an item's mods, plus its flat Energy Shield property. */
export function itemContributions(item: Item | undefined): Partial<Record<StatKey, number>> {
  const out: Partial<Record<StatKey, number>> = {};
  if (!item) return out;
  for (const m of item.mods) {
    // Local "to maximum Energy Shield" on armour is already in the ES property.
    for (const [k, val] of Object.entries(modContributions(m)) as [StatKey, number][]) {
      if (k === "energyShield" && item.properties["Energy Shield"] && m.kind !== "implicit") continue;
      out[k] = (out[k] ?? 0) + val;
    }
  }
  if (isSceptre(item)) out.spirit = (out.spirit ?? 0) + SCEPTRE_SPIRIT * (1 + item.mods.reduce((s, m) => s + (m.template === "#% increased Spirit" ? (m.values[0] ?? 0) : 0), 0) / 100);
  const es = parseInt(item.properties["Energy Shield"] ?? "", 10);
  if (!Number.isNaN(es)) out.energyShield = (out.energyShield ?? 0) + es;
  return out;
}

/** Stats a guide "pseudo" target accepts; any one of them satisfies it. Templates as in trade-stats.json. */
const PSEUDO_STATS: Record<string, StatKey[]> = {
  "#% total Resistance": ["fireRes", "coldRes", "lightningRes", "chaosRes"],
  "#% total Elemental Resistance": ["fireRes", "coldRes", "lightningRes"],
  "# total to Attributes": ["strength", "dexterity", "intelligence"],
  "#% total increased maximum Energy Shield": ["esPct"],
  "# total maximum Life": ["life"],
};

/** Is the mod one of the "build-relevant" templates of a target item? */
export function sameStat(a: Mod, b: Mod): boolean {
  if (a.template === b.template) return true;
  const [pseudo, other] = a.kind === "pseudo" ? [a, b] : b.kind === "pseudo" ? [b, a] : [];
  if (pseudo && other) return Object.keys(modContributions(other)).some((k) => PSEUDO_STATS[pseudo.template]?.includes(k as StatKey));
  // "+1 to Level of all Projectile Skills" is not "+1 to Level of all Minion Skills".
  if (/Level of all .*Skills/.test(a.template) && /Level of all .*Skills/.test(b.template)) return false;
  const ca = Object.keys(modContributions(a));
  const cb = Object.keys(modContributions(b));
  return ca.length > 0 && ca.length === cb.length && ca.every((k) => cb.includes(k));
}

/** Short human label for a mod, for one-line reasons. */
export function modLabel(mod: Mod): string {
  const c = Object.keys(modContributions(mod)) as StatKey[];
  if (c.length === 1) return STAT_LABEL[c[0]];
  if (c.length === 3 && c.includes("fireRes") && c.includes("coldRes")) return "all ele res";
  return mod.template.replace(/#/g, "").replace(/\s+/g, " ").replace(/^[\s%]+/, "").trim();
}
