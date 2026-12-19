import type { Build, Guide, GuideStage } from "./types.js";
import type { JewelBase } from "./jewel.js";
import { evaluateFilter, type FilterBlock, type FilterItem } from "./filterEval.js";

/** Area level where maps start: higher stages can't be told apart by area level (maps stop near 80). */
export const ENDGAME_AREA = 65;

export interface FilterBand {
  stage: GuideStage;
  /** Area levels the stage's rules apply in; no max = and above. */
  min: number;
  max?: number;
}

/**
 * Area-level band per guide stage, with the same meaning of a stage's level as pickStage. Campaign
 * stages get their own band, so one filter file covers the whole campaign without a reload. From area 65
 * on, one stage only: the current one, else the first that reaches maps.
 */
export function filterBands(guide: Guide, current?: GuideStage): FilterBand[] {
  const s = [...guide.stages].sort((a, b) => a.level - b.level);
  const starts = s.some((x) => x.source === "maxroll");
  const bands: FilterBand[] = s.map((stage, i) =>
    starts
      ? { stage, min: i ? stage.level : 1, max: s[i + 1] ? s[i + 1].level - 1 : undefined }
      : { stage, min: i ? s[i - 1].level + 1 : 1, max: i < s.length - 1 ? stage.level : undefined },
  );
  const camp = bands.filter((b) => b.min < ENDGAME_AREA && (b.max ?? b.min) >= b.min).map((b) => ({ ...b, max: Math.min(b.max ?? ENDGAME_AREA - 1, ENDGAME_AREA - 1) }));
  const end = bands.filter((b) => b.max === undefined || b.max >= ENDGAME_AREA);
  const pick = end.find((b) => b.stage.id === current?.id) ?? end[0];
  return pick ? [...camp, { stage: pick.stage, min: ENDGAME_AREA }] : camp;
}

export interface LootFilterRules {
  guideBases: boolean;
  craftBases: boolean;
  weapons: boolean;
  jewels: boolean;
  /** Bases of the uniques the guide uses (another unique on the same base matches too: filters can't match unique names). */
  uniques: boolean;
  flasks: boolean;
  /** Uncut skill gems at the guide's main skill gem level or higher. */
  gems: boolean;
  /** The rune the rune advisor picks for each guide item (LootFilterStage.runes). */
  runes: boolean;
}
export const DEFAULT_FILTER_RULES: LootFilterRules = { guideBases: true, craftBases: true, weapons: true, jewels: true, uniques: true, flasks: true, gems: true, runes: true };

export interface LootFilterStage {
  label: string;
  min: number;
  max?: number;
  build: Build;
  jewel?: JewelBase;
  runes?: string[];
}

export interface LootFilterData {
  /** Base defences: [armour, evasion, energy shield]. */
  defenceBase: (baseType: string) => readonly number[] | undefined;
  /** Weapon types (PoB names) the skill needs, undefined for spells. */
  skillWeapons: (skill: string) => readonly string[] | undefined;
  /** PoB base type of a base ("Crude Bow" -> "Bow"). */
  classOf: (baseType: string) => string | undefined;
  /** Every base of a PoB base type, for preview examples. */
  basesOfType?: (type: string) => readonly string[];
}

const ARMOUR_CLASS: Record<string, string> = { Helmet: "Helmets", "Body Armour": "Body Armours", Gloves: "Gloves", Boots: "Boots" };
const DEF_COND = ["BaseArmour", "BaseEvasion", "BaseEnergyShield"];
// PoE2 filter class names (as in NeverSink's filter); weapon types without a known class are skipped, an unknown class can break the filter.
const WEAPON_CLASS: Record<string, string[]> = {
  Bow: ["Bows"], Crossbow: ["Crossbows"], Dagger: ["Daggers"], Spear: ["Spears"], Talisman: ["Talismans"], Trap: ["Traps"],
  Wand: ["Wands"], Sceptre: ["Sceptres"], "One Hand Mace": ["One Hand Maces"], "Two Hand Mace": ["Two Hand Maces"], "One Hand Sword": ["One Hand Swords"], "Two Hand Sword": ["Two Hand Swords"],
};
const GUIDE_STYLE = ["SetFontSize 42", "SetBorderColor 224 184 102 255", "SetBackgroundColor 20 22 26 240", "PlayEffect Yellow", "MinimapIcon 1 Yellow Star"];
const FIT_STYLE = ["SetFontSize 38", "SetBorderColor 124 207 128 255", "SetBackgroundColor 20 22 26 240", "MinimapIcon 2 Green Circle"];

/** Groups values by key (lines), in order; runs: only neighbours with the same key share a group. */
function groupBy<T>(xs: T[], key: (x: T) => string[], runs = false): { key: string[]; xs: T[] }[] {
  const out: { key: string[]; xs: T[] }[] = [];
  for (const x of xs) {
    const k = key(x);
    const g = runs ? out[out.length - 1] : out.find((o) => o.key.join("\n") === k.join("\n"));
    if (g && g.key.join("\n") === k.join("\n")) g.xs.push(x);
    else out.push({ key: k, xs: [x] });
  }
  return out;
}

const q = (xs: Iterable<string>) => [...xs].map((x) => `"${x.replace(/"/g, "")}"`).join(" ");
const DEF_NAME: Record<string, string> = { BaseArmour: "armour", BaseEvasion: "evasion", BaseEnergyShield: "energy shield" };

export interface FilterRule {
  rule: keyof LootFilterRules;
  /** Block comment and preview note. */
  why: string;
  conds: string[];
  /** Gold (the guide names it) or green. */
  guide: boolean;
  /** The base filter's beam and sound for these drops, kept on top of Augury's look. */
  actions?: string[];
  /** A drop this rule shows, for the preview: its label text and how the game colours it. */
  example: {
    name: string;
    kind: "Normal" | "Magic" | "Rare" | "Unique" | "Gem" | "Currency";
    /** Any base of these PoB types matches (with exactly these defences when set): lets a preview pick one that drops at its area level. */
    types?: string[];
    defences?: string[];
  };
}

/** One stage's rules (without the area-level conditions), in filter order. */
export function lootFilterRules(st: LootFilterStage, rules: LootFilterRules, data: LootFilterData, craftMinItemLevel = 75, base?: FilterBlock[]): FilterRule[] {
  const out: FilterRule[] = [];
  // Gems, runes and uniques have value tiers in the base filter (beams, sounds). Augury's block takes the drop over, so it
  // carries the base filter's alert for that drop (from the louder end of the band) next to Augury's border and icon.
  const alert = (item: Omit<FilterItem, "areaLevel">, withBeam: boolean): string[] => {
    if (!base) return [];
    const styles = [st.min, st.max ?? 82].map((areaLevel) => evaluateFilter(base, { ...item, areaLevel }).style);
    const s = styles.find((x) => x.sound) ?? styles.find((x) => x.beam) ?? styles[0];
    const sound = s.sound && `${s.sound.via} ${s.sound.via.startsWith("Custom") ? `"${s.sound.id}"` : s.sound.id} ${s.sound.volume}`;
    return [...(withBeam && s.beam ? [`PlayEffect ${s.beam.colour}${s.beam.temp ? " Temp" : ""}`] : []), ...(sound ? [sound] : [])];
  };
  // Campaign drops come from zones near your level; in maps a base needs the item level for top mods.
  const ilvl = `ItemLevel >= ${st.min >= ENDGAME_AREA ? craftMinItemLevel : Math.max(1, st.min - 5)}`;
  // Guides sometimes give a unique's own name as its base; the game rejects the whole filter for an unknown BaseType.
  const items = Object.entries(st.build.items).filter(([slot, i]) => !/^(Flask|Charm|Jewel)/.test(slot) && data.classOf(i.baseType));
  // Preview examples avoid the guide's own bases: those match the gold rule first.
  const named = new Set(items.map(([, i]) => i.baseType));
  const other = (type: string, ok: (b: string) => boolean = () => true) => data.basesOfType?.(type).find((b) => !named.has(b) && ok(b));
  if (rules.guideBases) {
    const bases = [...new Set(items.filter(([, i]) => i.rarity !== "Unique").map(([, i]) => i.baseType))];
    if (bases.length) out.push({ rule: "guideBases", why: "guide base", conds: ["Rarity Normal Magic Rare", `BaseType == ${q(bases)}`], guide: true, example: { name: bases[0], kind: "Rare" } });
  }
  if (rules.craftBases) {
    const types = (slot: string) => {
      const d = st.build.items[slot] && data.defenceBase(st.build.items[slot].baseType);
      return d ? DEF_COND.filter((_, i) => (d[i] ?? 0) > 0) : [];
    };
    const all = [...new Set(Object.keys(ARMOUR_CLASS).flatMap(types))];
    for (const [slot, cls] of Object.entries(ARMOUR_CLASS)) {
      const want = types(slot).length ? types(slot) : all;
      if (!want.length) continue;
      const def = DEF_COND.map((k) => (want.includes(k) ? `${k} > 0` : `${k} 0`));
      const name = other(slot, (b) => {
        const d = data.defenceBase(b);
        return !!d && DEF_COND.every((k, i) => want.includes(k) === (d[i] ?? 0) > 0);
      });
      out.push({
        rule: "craftBases",
        why: `${slot.toLowerCase()} base to craft on, ${want.map((k) => DEF_NAME[k]).join("/")}`,
        conds: [`Class == "${cls}"`, "Rarity Normal Magic", ilvl, ...def],
        guide: false,
        example: { name: name || slot, kind: "Normal", types: [slot], defences: want },
      });
    }
  }
  if (rules.weapons) {
    const gated = st.build.mainSkill ? data.skillWeapons(st.build.mainSkill) : undefined;
    const held = st.build.items["Weapon 1"];
    const heldType = held && data.classOf(held.baseType);
    const types = gated?.length && !gated.includes("None") ? gated : heldType ? [heldType] : [];
    // PoB calls caster staves and quarterstaves both "Staff": attack skills need a quarterstaff, else it's the kind the guide holds.
    const quarter = types === gated || /Quarterstaff/.test(held?.baseType ?? "");
    const classes = [...new Set(types.flatMap((t) => (t === "Staff" ? [quarter ? "Quarterstaves" : "Staves"] : (WEAPON_CLASS[t] ?? []))))];
    const name = types.map((t) => other(t, (b) => t !== "Staff" || /Quarterstaff/.test(b) === quarter)).find(Boolean) ?? classes[0]?.replace(/(ves|s)$/, (m) => (m === "ves" ? "ff" : ""));
    if (classes.length)
      out.push({ rule: "weapons", why: `weapon for ${st.build.mainSkill ?? "your build"}`, conds: [`Class == ${q(classes)}`, "Rarity Normal Magic Rare", ilvl], guide: false, example: { name: name ?? classes[0], kind: "Rare", types: [...types] } });
  }
  if (rules.uniques) {
    const bases = [...new Set(items.filter(([, i]) => i.rarity === "Unique").map(([, i]) => i.baseType))];
    for (const g of groupBy(bases, (b) => alert({ class: data.classOf(b) ?? "", baseType: b, rarity: "Unique" }, false)))
      out.push({ rule: "uniques", why: "base of a unique your guide uses", conds: ["Rarity Unique", `BaseType == ${q(g.xs)}`], actions: g.key, guide: true, example: { name: g.xs[0], kind: "Unique" } });
  }
  if (rules.flasks) {
    const bases = [...new Set(Object.entries(st.build.items).filter(([slot, i]) => /^(Flask|Charm)/.test(slot) && i.rarity !== "Unique" && data.classOf(i.baseType)).map(([, i]) => i.baseType))];
    if (bases.length) out.push({ rule: "flasks", why: "your guide's flask or charm", conds: ["Rarity Normal Magic", `BaseType == ${q(bases)}`], guide: true, example: { name: bases[0], kind: "Magic" } });
  }
  if (rules.gems) {
    const active = st.build.skills.flatMap((g) => (g.enabled ? g.gems.filter((x) => x.enabled && !x.support) : []));
    const level = (active.find((x) => x.name === st.build.mainSkill) ?? [...active].sort((a, b) => b.level - a.level)[0])?.level ?? 0;
    if (level >= 2) {
      // one block per run of levels the base filter alerts the same way (it gets louder towards 20)
      const levels = Array.from({ length: Math.max(0, 21 - level) }, (_, i) => level + i);
      const runs = groupBy(levels, (gemLevel) => alert({ class: "Uncut Skill Gems", baseType: "Uncut Skill Gem", rarity: "Normal", gemLevel }, true), true);
      for (const g of runs) {
        const [lo, hi] = [g.xs[0], g.xs[g.xs.length - 1]];
        out.push({
          rule: "gems",
          why: `uncut skill gem for ${st.build.mainSkill ?? "your main skill"}, level ${hi === 20 ? `${lo}+` : lo === hi ? lo : `${lo}-${hi}`}`,
          conds: ['BaseType == "Uncut Skill Gem"', `GemLevel >= ${lo}`, ...(hi < 20 ? [`GemLevel <= ${hi}`] : [])],
          actions: g.key,
          guide: false,
          example: { name: `Uncut Skill Gem (Level ${lo})`, kind: "Gem" },
        });
      }
    }
  }
  if (rules.runes && st.runes?.length) {
    for (const g of groupBy([...new Set(st.runes)], (r) => alert({ class: "Augment", baseType: r, rarity: "Normal", stackSize: 1 }, true)))
      out.push({ rule: "runes", why: "rune for your guide's gear", conds: ['Class == "Augment"', `BaseType == ${q(g.xs)}`], actions: g.key, guide: false, example: { name: g.xs[0], kind: "Currency" } });
  }
  if (rules.jewels && st.jewel) out.push({ rule: "jewels", why: `${st.jewel} jewel, your colour`, conds: ["Rarity Magic Rare", `BaseType == "${st.jewel}"`], guide: false, example: { name: st.jewel, kind: "Magic" } });
  return out;
}

/** Show blocks for every stage, to go above a base filter (the first matching block wins). Never hides anything. */
export function lootFilterBlocks(stages: LootFilterStage[], rules: LootFilterRules, data: LootFilterData, craftMinItemLevel = 75, base?: FilterBlock[]): string {
  return stages
    .flatMap((st) => {
      const area = [`AreaLevel >= ${st.min}`, ...(st.max !== undefined ? [`AreaLevel <= ${st.max}`] : [])];
      const tag = `${st.label} (area ${st.min}${st.max !== undefined ? `-${st.max}` : "+"})`;
      return lootFilterRules(st, rules, data, craftMinItemLevel, base).map((r) =>
        [`Show # Exile's Augury: ${r.why}, ${tag}`, ...[...area, ...r.conds, ...(r.guide ? GUIDE_STYLE : FIT_STYLE), ...(r.actions ?? [])].map((l) => `\t${l}`)].join("\n"),
      );
    })
    .join("\n\n");
}

/** The whole filter file: a header, Augury's blocks, then the base filter unchanged. */
export function lootFilterFile(blocks: string, base: string, about: string): string {
  const head = ["#", `# Exile's Augury loot filter: ${about}`, "# Written by Exile's Augury. Edits here are overwritten: change the base filter or the app's settings.", "#"];
  return `${head.join("\n")}\n\n${blocks}\n\n${base}`;
}

export type Strictness = "regular" | "semistrict" | "strict" | "verystrict";
export const STRICTNESS_NAME: Record<Strictness, string> = { regular: "Regular", semistrict: "Semi-Strict", strict: "Strict", verystrict: "Very Strict" };
/** NeverSink's file for each strictness, in his PoE2 repository. */
export const NEVERSINK_FILE: Record<Strictness, string> = {
  regular: "NeverSink's filter 2 - 1-REGULAR.filter",
  semistrict: "NeverSink's filter 2 - 2-SEMI-STRICT.filter",
  strict: "NeverSink's filter 2 - 3-STRICT.filter",
  verystrict: "NeverSink's filter 2 - 4-VERY-STRICT.filter",
};

/** The VERSION line of a NeverSink filter of this strictness; undefined when the text isn't one (wrong file, cut off, a web
 *  error page). Downloaded text is checked with this before the app uses it. */
export function neverSinkVersion(text: string, s: Strictness): string | undefined {
  if (text.length < 100_000 || text.length > 5_000_000 || !text.includes("NeverSink's Indepth Loot Filter")) return undefined;
  const type = /^# TYPE:\s*(\S+)/m.exec(text)?.[1];
  if (!type || !NEVERSINK_FILE[s].endsWith(`${type}.filter`)) return undefined;
  if ((text.match(/^(Show|Hide)\b/gm)?.length ?? 0) < 200) return undefined;
  return /^# VERSION:\s*(\S+)/m.exec(text)?.[1];
}

/** Compares filter versions like 1.0.1a and 1.0.10 (numbers by value). */
export const compareVersions = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

/** Area levels a block can match, from its own AreaLevel lines. */
function blockArea(lines: string[]): [number, number] {
  let [lo, hi] = [1, Infinity];
  for (const l of lines) {
    const m = /^\s*AreaLevel\s*(==|=|>=|<=|>|<)?\s*(\d+)\s*$/.exec(l);
    if (!m) continue;
    const n = Number(m[2]);
    const op = m[1] ?? "=";
    if (op === ">=" || op === "=" || op === "==") lo = Math.max(lo, n);
    if (op === ">") lo = Math.max(lo, n + 1);
    if (op === "<=" || op === "=" || op === "==") hi = Math.min(hi, n);
    if (op === "<") hi = Math.min(hi, n - 1);
  }
  return [lo, hi];
}

/** One base filter from several, each for a range of area levels: every block gets the range as AreaLevel lines, blocks
 *  that can't match inside their range are dropped, comments too. Neighbouring parts with the same text merge; a single
 *  part for every area level comes back unchanged. */
export function composeByArea(parts: { text: string; label: string; min: number; max?: number }[]): string {
  const merged: typeof parts = [];
  for (const p of parts) {
    const last = merged[merged.length - 1];
    if (last && last.text === p.text) merged[merged.length - 1] = { ...last, max: p.max };
    else merged.push({ ...p });
  }
  if (merged.length === 1 && merged[0].min <= 1 && merged[0].max === undefined) return merged[0].text;
  const out: string[] = [];
  for (const p of merged) {
    out.push("#".repeat(60), `# ${p.label}, area ${p.min}${p.max !== undefined ? `-${p.max}` : "+"}`, "#".repeat(60), "");
    const lines = p.text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const head = lines[i];
      if (!/^(Show|Hide|Minimal)\b/.test(head)) continue;
      const body: string[] = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) body.push(lines[++i]);
      const kept = body.filter((l) => !/^\s*#/.test(l));
      const [lo, hi] = blockArea(kept);
      if (Math.max(lo, p.min) > Math.min(hi, p.max ?? Infinity)) continue;
      out.push(
        head,
        ...(p.min > lo ? [`\tAreaLevel >= ${p.min}`] : []),
        ...(p.max !== undefined && p.max < hi ? [`\tAreaLevel <= ${p.max}`] : []),
        ...kept,
        "",
      );
    }
  }
  return out.join("\n");
}
