// Maxroll in-game Build Planner export (".build" file, JSON): one file per guide stage.
// The user saves and imports these files himself; nothing is fetched from maxroll.gg.
import type { Build, Item, Mod, SkillGroup, SlotGuide } from "./types.js";
import { makeMod } from "./mods.js";

type Interval = [number, number];
interface Entry {
  level_interval: Interval;
  additional_text?: string;
}
export interface MaxrollBuildFile {
  name: string;
  author?: string;
  link?: string;
  ascendancy?: string;
  passives: (Entry & { id: string })[];
  skills: (Entry & { id: string; support_skills?: (Entry & { id: string })[] })[];
  inventory_slots: (Entry & { inventory_id: string; slot_x: number; slot_y: number; unique_name?: string })[];
}

export function looksLikeMaxrollBuild(text: string): boolean {
  const t = text.replace(/^﻿/, "").trimStart();
  return t.startsWith("{") && t.includes('"inventory_slots"') && t.includes('"passives"');
}

const isInterval = (v: unknown): v is Interval => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number");
const valid = <T extends { level_interval: unknown }>(list: unknown, key: string): T[] =>
  (Array.isArray(list) ? list : []).filter((e) => e && typeof e[key] === "string" && isInterval(e.level_interval));

/** Parses and validates a .build file. Throws on anything that is not one; drops malformed entries. */
export function parseMaxrollBuild(text: string): MaxrollBuildFile {
  let raw: any;
  try {
    raw = JSON.parse(text.replace(/^﻿/, ""));
  } catch {
    throw new Error("not a JSON file");
  }
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.passives) || !Array.isArray(raw.inventory_slots)) {
    throw new Error("not a Maxroll .build file");
  }
  return {
    name: typeof raw.name === "string" ? raw.name : "Maxroll build",
    author: typeof raw.author === "string" ? raw.author : undefined,
    link: typeof raw.link === "string" ? raw.link : undefined,
    ascendancy: typeof raw.ascendancy === "string" ? raw.ascendancy : undefined,
    passives: valid(raw.passives, "id"),
    skills: valid<MaxrollBuildFile["skills"][number]>(raw.skills, "id").map((s) => ({ ...s, support_skills: valid(s.support_skills, "id") })),
    inventory_slots: valid<MaxrollBuildFile["inventory_slots"][number]>(raw.inventory_slots, "inventory_id"),
  };
}

/** Level the stage starts at: the lowest level any entry applies from. */
export function maxrollStageLevel(b: MaxrollBuildFile): number {
  const froms = [...b.passives, ...b.skills, ...b.inventory_slots].map((e) => e.level_interval[0]);
  return froms.length ? Math.max(1, Math.min(...froms)) : 1;
}

/** Removes Maxroll markup: <b>{..}, <m>{..}, <s>{..}, <i>{..}, <rgb(r, g, b)>{..}. Literal braces ("{0}") stay. */
export function stripMaxrollMarkup(text: string): string {
  let out = "";
  const stack: boolean[] = []; // true = markup group
  for (let i = 0; i < text.length; i++) {
    const tag = text[i] === "<" ? /^<[a-z]+(?:\([\d,\s]*\))?>\{/i.exec(text.slice(i, i + 40)) : null;
    if (tag) {
      stack.push(true);
      i += tag[0].length - 1;
    } else if (text[i] === "{") {
      stack.push(false);
      out += "{";
    } else if (text[i] === "}" && stack.length) {
      if (!stack.pop()) out += "}";
    } else out += text[i];
  }
  return out.replace(/\r\n?/g, "\n");
}

/** Splits a slot's text into base type, Required / Optional stat lines and notes. An unlabelled list counts as Required. */
export function parseSlotText(text: string): SlotGuide {
  const lines = stripMaxrollMarkup(text).split("\n").map((l) => l.trim());
  const first = lines.find(Boolean) ?? "";
  const base = /^(.*?)\s*\(([^)]*Base)\)$/.exec(first);
  const g: SlotGuide = { baseType: base ? base[1] : first, baseNote: base?.[2], required: [], optional: [] };
  let section: "stats" | "notes" | undefined;
  let list = g.required;
  const notes: string[] = [];
  for (const l of lines.slice(lines.indexOf(first) + 1)) {
    if (!l || /^-{3,}$/.test(l)) continue;
    if (/^Stat Priority$/i.test(l)) section = "stats";
    else if (/^Notes$/i.test(l)) section = "notes";
    else if (section === "stats" && /^Required:$/i.test(l)) list = g.required;
    else if (section === "stats" && /^Optional:$/i.test(l)) list = g.optional;
    else if (section === "stats" && /^\d+\.\s*/.test(l)) list.push(l.replace(/^\d+\.\s*/, ""));
    else if (section === "notes") notes.push(l);
  }
  if (notes.length) g.notes = notes.join("\n");
  return g;
}

const RAW_STAT: Record<string, string> = { "local_energy_shield_+%": "#% increased Energy Shield", local_energy_shield: "# to maximum Energy Shield" };

/** Turns a stat priority line ("Pseudo +#% total Resistance", "# to maximum Life (local)") into a target mod. */
export function priorityMod(line: string): Mod | undefined {
  let s = line.replace(/\s*\(local\)$/i, "").trim();
  s = RAW_STAT[s] ?? s;
  if (!s || /^Weapon Filters/i.test(s)) return undefined; // a trade-site filter, not a mod
  const pseudo = /^Pseudo\s+(.*)$/i.exec(s);
  if (pseudo) return makeMod(pseudo[1].replace(/total Attributes$/, "total to Attributes"), "pseudo");
  return makeMod(s, "explicit");
}

const SLOT_NAMES: Record<string, string> = {
  Helm1: "Helmet",
  BodyArmour1: "Body Armour",
  Gloves1: "Gloves",
  Boots1: "Boots",
  Belt1: "Belt",
  Amulet1: "Amulet",
  Ring1: "Ring 1",
  Ring2: "Ring 2",
  Ring3: "Ring 3",
  Weapon1: "Weapon 1",
  Offhand1: "Weapon 2",
  Weapon2: "Weapon 1 Swap",
  Offhand2: "Weapon 2 Swap",
};
export function maxrollSlotName(inventoryId: string, slotX: number): string | undefined {
  if (inventoryId === "Flask1") return `Flask ${slotX + 1}`;
  if (inventoryId === "Trinket1") return `Charm ${Math.max(1, slotX - 1)}`;
  return SLOT_NAMES[inventoryId];
}

/** Entries that apply at a level: those whose interval contains it, else the next upcoming ones, else the last ones. */
export function atLevel<T extends Entry>(list: T[], level: number): T[] {
  const inRange = list.filter((e) => e.level_interval[0] <= level && level <= e.level_interval[1]);
  if (inRange.length || !list.length) return inRange;
  const upcoming = list.map((e) => e.level_interval[0]).filter((f) => f > level);
  if (upcoming.length) return list.filter((e) => e.level_interval[0] === Math.min(...upcoming));
  const last = Math.max(...list.map((e) => e.level_interval[1]));
  return list.filter((e) => e.level_interval[1] === last);
}

// shortcut: ascendancy points by character level, from 0.x trial pacing; confirm against 1.0 and Maxroll's own stage notes.
const ASC_POINTS_BY_LEVEL: [number, number][] = [[75, 8], [55, 6], [35, 4], [15, 2]];

export interface MaxrollContext {
  /** Gem metadata id -> name (from game data). */
  gemName?: (id: string) => string | undefined;
  /** Real base type inside a guide's base line ("Runemastered Ironhead Spear" -> "Ironhead Spear"). */
  resolveBase?: (name: string) => string | undefined;
  /** Internal ascendancy id ("Huntress2") -> class and ascendancy names. */
  ascendancy?: (id: string) => { className: string; ascendancy?: string } | undefined;
  /** Passive string id ("companions55") -> PoB node id, so guide passives compare with the character's. */
  passiveNode?: (id: string) => number | undefined;
}

const cleanId = (id: string) =>
  id
    .replace(/\d+_*-?$/, "")
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (c) => c.toUpperCase());

function gemDisplayName(id: string, ctx: MaxrollContext): string {
  const known = ctx.gemName?.(id);
  if (known) return known.replace(/:\s*\{\d+\}$/, ""); // "Companion: {0}": the beast is picked in game
  const seg = id.split("/").pop() ?? id;
  const tier = /(Two|Three|Four)$/.exec(seg)?.[1];
  const base = seg.replace(/^(SkillGem|SupportGem)/, "").replace(/(Two|Three|Four)$/, "");
  return cleanId(base) + (tier ? ` ${{ Two: "II", Three: "III", Four: "IV" }[tier]}` : "");
}

/**
 * Builds the guide target for a character level from one .build stage, in the same shape as a
 * PoB build so the ranker and verdicts work unchanged. Items carry the Required stat lines as
 * target mods without values (presence counts), or the unique name.
 */
export function maxrollStageBuild(file: MaxrollBuildFile, level: number, ctx: MaxrollContext = {}): Build {
  const asc = file.ascendancy ? ctx.ascendancy?.(file.ascendancy) : undefined;

  // Passives: allocation order. A step's "Next node: X" text names the node of the following step.
  const passives = atLevel(file.passives, level);
  const treeSteps = passives.filter((p) => !/^Ascendancy/i.test(p.id));
  const passiveSteps = treeSteps.map((p, i) => {
    const prev = treeSteps[i - 1]?.additional_text;
    const named = prev ? /Next node:\s*([^}\r\n]+)/.exec(stripMaxrollMarkup(prev))?.[1].trim() : undefined;
    return { id: p.id, name: named || cleanId(p.id), node: ctx.passiveNode?.(p.id) };
  });
  const ascInGuide = passives.length - treeSteps.length;
  const ascByLevel = ASC_POINTS_BY_LEVEL.find(([l]) => level >= l)?.[1] ?? 0;

  // Skills: drop the weapon's built-in default attack, which is not a gem.
  const skills: SkillGroup[] = atLevel(file.skills, level)
    .filter((s) => !/PlayerDefault/.test(s.id))
    .map((s) => ({
      enabled: true,
      gems: [
        { name: gemDisplayName(s.id, ctx), level: 1, quality: 0, support: false, enabled: true, skillId: s.id },
        ...atLevel(s.support_skills ?? [], level).map((x) => ({ name: gemDisplayName(x.id, ctx), level: 1, quality: 0, support: true, enabled: true, skillId: x.id })),
      ],
    }));

  // Gear: one entry per slot, picked by level.
  const items: Record<string, Item> = {};
  const slotGuides: Record<string, SlotGuide> = {};
  const bySlot = new Map<string, MaxrollBuildFile["inventory_slots"]>();
  for (const e of file.inventory_slots) {
    const slot = maxrollSlotName(e.inventory_id, e.slot_x);
    if (slot) bySlot.set(slot, [...(bySlot.get(slot) ?? []), e]);
  }
  for (const [slot, entries] of bySlot) {
    const e = atLevel(entries, level)[0];
    if (!e || (!e.additional_text && !e.unique_name)) continue;
    const g = { ...parseSlotText(e.additional_text ?? ""), unique: e.unique_name || undefined };
    slotGuides[slot] = g;
    if (/Swap$/.test(slot)) continue; // weapon swap is not compared, as with PoB guides
    items[slot] = {
      rarity: g.unique ? "Unique" : "Rare",
      name: g.unique,
      baseType: ctx.resolveBase?.(g.baseType) ?? g.baseType,
      properties: {},
      mods: g.unique ? [] : (g.required.map(priorityMod).filter(Boolean) as Mod[]),
      corrupted: false,
      unidentified: false,
    };
  }

  return {
    className: asc?.className ?? "Unknown",
    ascendancy: asc?.ascendancy,
    level: maxrollStageLevel(file),
    passives: passives.map((p) => ctx.passiveNode?.(p.id)).filter((n): n is number => n !== undefined),
    skills,
    items,
    stats: {},
    mainSkill: skills[0]?.gems[0]?.name,
    statsFromPob: false,
    ascendancyPoints: Math.min(ascInGuide, ascByLevel),
    passiveSteps,
    slotGuides,
  };
}

/** "Minion Army ... - Early Mapping" -> guide "Minion Army ...", stage "Early Mapping". */
export function splitMaxrollName(name: string): { guide: string; stage: string } {
  const i = name.lastIndexOf(" - ");
  return i > 0 ? { guide: name.slice(0, i).trim(), stage: name.slice(i + 3).trim() } : { guide: name, stage: name };
}
