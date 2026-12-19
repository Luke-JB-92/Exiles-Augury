// The gear "paper doll" of the main window: one entry per slot, built from the ranker's gaps.
import { hasThirdRing } from "./passives.js";
import type { Build, Item, Mod } from "./types.js";
import { DEFAULT_THRESHOLDS } from "./types.js";
import { STAT_LABEL, makeMod, modContributions, modLabel, type StatKey } from "./mods.js";
import { craftKind, craftSteps } from "./craft.js";
import { wantName, type CraftWant } from "./craftPlan.js";
import { buildTradeUrl, filterForMod, needed, resFilter, USEFUL_ROLL, type TradeFilter } from "./trade.js";
import { findStatMod, formatEx, meetsTarget, wearerLevel, type Gap, type RankContext, type Recommendation } from "./rank.js";
import { priorityMod } from "./maxroll.js";

/** Doll order, 3x3: Helmet, Amulet, Weapon / Body, Ring 1, Ring 2 / Gloves, Belt, Boots. */
export const DOLL_SLOTS = ["Helmet", "Amulet", "Weapon 1", "Body Armour", "Ring 1", "Ring 2", "Gloves", "Belt", "Boots", "Weapon 2", "Flask 1", "Flask 2", "Charm 1", "Charm 2", "Charm 3"];
const CHARMS = ["Charm 1", "Charm 2", "Charm 3"];

export interface DollSlot {
  slot: string;
  /** survival: tier 1 gap (red); mods: guide mods or unique missing (amber); ok: nothing missing (green when you wear an item the guide covers). */
  state: "survival" | "mods" | "ok";
  /** One short line for the tile ("cold res, life", "Headhunter", "on target"). */
  short: string;
  item: string;
  target?: string;
  /** Number gaps: totals for survival gaps, target mod values. pct 0..100. */
  bars: { label: string; vals: string; pct: number }[];
  /** Guide stat lines without numbers (Maxroll stat priorities), met or not. */
  checks: { text: string; met: boolean; optional?: boolean }[];
  notes?: string;
  /** Picture link (set by the app): the equipped item's, or the guide target's when the slot is empty. */
  icon?: { url: string; target: boolean };
  /** The equipped item as the game shows it, for the hover tooltip. */
  tooltip?: { name: string; rarity: string; lines: { text: string; kind: string }[] };
  buy?: { label: string; url: string };
  craft?: string;
  /** Crafting assistant: next currency steps on the equipped item, when it falls short and can be crafted. */
  craftSteps?: string[];
  /** What this slot still misses, for the vendor search: survival stats, or guide mod templates. */
  wants?: CraftWant[];
  /** Everything the guide wants on this slot, met or not, for judging another item for it. min: the value that counts as done. */
  targets?: CraftWant[];
  /** What the slot still lacks, one short name each ("life", "cold resistance"). */
  missing?: string[];
  /** The finished item for this slot: what to look for ("Life 56+, cold resistance 27%+") and the trade search for it. */
  finished?: { text: string; url: string };
}

const tooltipOf = (mine: Item | undefined): DollSlot["tooltip"] =>
  mine && { name: mine.name ? `${mine.name}\n${mine.baseType}` : mine.baseType, rarity: mine.rarity, lines: mine.mods.map((m) => ({ text: m.text, kind: m.kind })) };
const itemOf = (mine: Item | undefined) => (mine ? (mine.name ? `${mine.name}, ${mine.baseType}` : mine.baseType) : "Empty");

/**
 * Flasks and charms against the guide's: a charm counts when you wear that charm type in any charm slot (their
 * order doesn't matter), a flask when it has the guide flask's mods. No trade search or crafting for them; the
 * item checker judges copied flasks and charms on their own numbers (flask.ts).
 */
function beltSlot(slot: string, ch: Build, gd: Build): DollSlot {
  const mine = ch.items[slot];
  const target = gd.items[slot];
  const bars: DollSlot["bars"] = [];
  const checks: DollSlot["checks"] = [];
  let short = "on target";
  if (target && slot.startsWith("Charm")) {
    const has = CHARMS.some((c) => ch.items[c]?.baseType === target.baseType);
    checks.push({ text: `Guide charm: ${target.baseType}`, met: has });
    if (!has) short = target.baseType;
  } else if (target) {
    checks.push({ text: `Guide flask: ${target.name || target.baseType}`, met: mine?.baseType === target.baseType, optional: true });
    for (const m of target.mods.filter((x: Mod) => x.kind !== "enchant" && x.kind !== "rune" && x.kind !== "implicit" && (x.values[0] ?? 0) > 0)) {
      const have = findStatMod(mine, m)?.values[0] ?? 0;
      if (have >= m.values[0]) continue;
      bars.push({ label: cap(wantName(m)), vals: `${have} of ${m.values[0]}${m.template.includes("%") ? "%" : ""}`, pct: pct(have, m.values[0]) });
    }
    if (!mine) short = `guide: ${target.baseType}`;
    else if (bars.length) short = bars.map((b) => b.label.toLowerCase()).slice(0, 2).join(", ");
  }
  const missing = slot.startsWith("Flask") ? !mine || bars.length > 0 : checks.some((c) => !c.met);
  const state: DollSlot["state"] = target && missing ? "mods" : "ok";
  return {
    slot,
    state,
    short,
    item: itemOf(mine),
    target: target ? target.name || target.baseType : undefined,
    bars,
    checks,
    tooltip: tooltipOf(mine),
  };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const pct = (have: number, want: number) => (want > 0 ? Math.max(0, Math.min(100, Math.round((have / want) * 100))) : 0);
const shortPart = (t: string) => t.replace(/^(no|low) /, "").replace(/^to /, "").replace(/\s*\(.*\)$/, "");
/** A guide stat line without placeholders: "#% increased Evasion Rating" -> "Increased Evasion Rating". */
const lineText = (l: string) =>
  cap(
    l
      .replace(/^Pseudo\s+/i, "")
      .replace(/\s*\(local\)$/i, "")
      .replace(/^\+?#%?\s+(to\s+)?/, "")
      .replace(/ # to #/, ""),
  );

/** The guide's item for this slot at 80% of its numbers, plus the survival stats it has to carry: text and trade search. */
function finishedItem(ctx: RankContext, slot: string, survival: Gap[]): DollSlot["finished"] {
  const target = ctx.stageBuild.items[slot];
  const league = ctx.league ?? "Standard";
  if (target?.rarity === "Unique") return { text: target.name ?? target.baseType, url: buildTradeUrl({ league, unique: { name: target.name ?? target.baseType, baseType: target.baseType } }) };
  const filters: TradeFilter[] = [];
  const text: string[] = [];
  const add = (name: string, f: TradeFilter | undefined, unit: string) => {
    if (!f || filters.some((x) => x.id === f.id)) return;
    filters.push(f);
    text.push(`${name}${f.min !== undefined ? ` ${f.min}${unit}+` : ""}`);
  };
  for (const m of target?.mods ?? [])
    if (m.kind === "explicit" || m.kind === "crafted" || m.kind === "pseudo") add(wantName(m), filterForMod(m, ctx.tradeStats ?? {}), m.template.includes("%") ? "%" : "");
  // A stat the guide's item for this slot doesn't carry: any useful roll of it.
  for (const k of survival.flatMap((g) => g.stats ?? [])) add(wantName({ stat: k }), resFilter(k, k.endsWith("Res") ? USEFUL_ROLL.res : USEFUL_ROLL.pool), k.endsWith("Res") ? "%" : "");
  if (!filters.length) return undefined;
  const shown = text.slice(0, 6);
  const need = needed(shown.length);
  const url = buildTradeUrl({ league, slot, filters, category: target && ctx.tradeCategory?.(target.baseType), maxLevel: wearerLevel(ctx) });
  return { text: need < shown.length ? `At least ${need} of: ${shown.join(", ")}` : cap(shown.join(", ")), url };
}

export function gearDoll(ctx: RankContext, gaps: Gap[], gear: Recommendation[]): DollSlot[] {
  const t = { ...DEFAULT_THRESHOLDS, ...ctx.thresholds };
  const ch = ctx.character;
  const gd = ctx.stageBuild;
  return [...DOLL_SLOTS, ...(hasThirdRing(ch) || hasThirdRing(gd) ? ["Ring 3"] : [])].map((slot) => {
    if (/^(Flask|Charm)/.test(slot)) return beltSlot(slot, ch, gd);
    const mine = ch.items[slot];
    const target = gd.items[slot];
    const guide = gd.slotGuides?.[slot];
    const slotGaps = gaps.filter((g) => g.slot === slot && g.panel === "gear");
    const survival = slotGaps.filter((g) => g.tier === 1);
    const mods = slotGaps.filter((g) => g.tier === 4);
    const state: DollSlot["state"] = survival.length ? "survival" : mods.length ? "mods" : "ok";

    let short = "on target";
    if (survival.length) short = [...new Set(survival.flatMap((g) => g.stats ?? []).map((k) => STAT_LABEL[k]))].join(", ");
    else if (mods.some((g) => g.kind === "unique")) short = target?.name ?? "guide unique";
    else if (mods.length) short = (mods[0].parts ?? []).slice(0, 2).map((p) => shortPart(p.text)).join(", ") || "guide mods";

    const bars: DollSlot["bars"] = [];
    for (const g of survival) {
      for (const k of g.stats ?? []) {
        const key = k as "fireRes" | "coldRes" | "lightningRes" | "life" | "energyShield";
        const have = ch.stats[key] ?? 0;
        const isRes = key.endsWith("Res");
        const want = isRes ? Math.min(t.resCap, gd.stats[key] ?? t.resCap) : (gd.stats[key] ?? 0);
        bars.push({ label: `${cap(wantName({ stat: k as StatKey }))}, total`, vals: `${Math.round(have)} of ${Math.round(want)}${isRes ? "%" : ""}`, pct: pct(have, want) });
      }
    }
    const wants: NonNullable<DollSlot["wants"]> = survival.flatMap((g) => (g.stats ?? []).map((stat) => ({ stat, required: true })));
    const targets: CraftWant[] = wants.map((w) => ({ ...w, min: 1 }));
    const lacks: CraftWant[] = [...wants];
    const missingStats = new Set<StatKey>(survival.flatMap((g) => g.stats ?? []));
    const wantMod = (m: Mod, required = true) => {
      wants.push({ template: m.template, required });
      if (required && !meetsTarget(mine, m)) lacks.push({ template: m.template, required });
      if (required) for (const k of Object.keys(modContributions(m)) as StatKey[]) missingStats.add(k);
    };
    // Same 60% rule as meetsTarget; a guide line without a number only has to be there.
    const aim = (m: Mod, required = true) => m.kind !== "implicit" && targets.push({ template: m.template, required, ...(required ? { min: Math.max(0, 0.6 * (m.values[0] ?? 0)) } : {}) });
    const checks: DollSlot["checks"] = [];
    if (target?.rarity === "Unique") checks.push({ text: `Guide unique: ${target.name}`, met: mine?.name === target.name });
    if (guide && !guide.unique) {
      for (const l of guide.required) {
        const m = priorityMod(l);
        if (m) aim(m);
        if (m) checks.push({ text: lineText(l), met: meetsTarget(mine, m) });
        if (m && !meetsTarget(mine, m)) wantMod(m);
      }
      for (const l of guide.optional) {
        const m = priorityMod(l);
        if (m) aim(m, false);
        checks.push({ text: lineText(l), met: !!m && meetsTarget(mine, m), optional: true });
        if (m && !meetsTarget(mine, m)) wantMod(m, false);
      }
    } else if (target && target.rarity !== "Unique") {
      for (const m of target.mods.filter((x: Mod) => x.kind !== "enchant" && x.kind !== "rune" && (x.values[0] ?? 0) > 0)) {
        const have = findStatMod(mine, m)?.values[0] ?? 0;
        const want = m.values[0];
        aim(m);
        if (have >= want) continue;
        wantMod(m);
        bars.push({ label: cap(wantName(m)), vals: `${have} of ${want}${m.template.includes("%") ? "%" : ""}`, pct: pct(have, want) });
      }
    }

    const rec = gear.find((r) => r.slot === slot);
    const wantsUnique = target?.rarity === "Unique" && mine?.name !== target.name;
    const missing = wantsUnique ? [target!.name ?? target!.baseType] : [...new Set(lacks.map(wantName))];
    const finished = state === "ok" ? undefined : finishedItem(ctx, slot, survival);
    const buy =
      state !== "ok" && rec?.url
        ? { label: wantsUnique ? `Buy ${target!.name}${rec.priceEx !== undefined ? `, ~${formatEx(rec.priceEx, ctx.prices?.exPerDivine)}` : ""}` : "Trade search", url: finished?.url ?? rec.url }
        : undefined;
    const craftable = !wantsUnique && mine && target && (mine.baseType === target.baseType || mine.rarity === "Normal" || mine.rarity === "Magic");

    return {
      slot,
      state,
      short,
      item: mine ? (mine.name ? `${mine.name}, ${mine.baseType}` : mine.baseType) : "Empty",
      target: target ? (target.rarity === "Unique" ? target.name : `${target.baseType}${guide?.baseNote ? ` (${guide.baseNote})` : ""}`) : undefined,
      bars,
      checks,
      notes: guide?.notes,
      tooltip: mine
        ? {
            name: mine.name ? `${mine.name}\n${mine.baseType}` : mine.baseType,
            rarity: mine.rarity,
            lines: mine.mods.map((m) => ({ text: m.text, kind: m.kind })),
          }
        : undefined,
      buy,
      wants,
      targets,
      missing,
      finished,
      craft: state !== "ok" && craftable ? `or craft on your ${mine!.baseType}` : undefined,
      craftSteps: state !== "ok" && mine && !wantsUnique ? craftSteps(mine, craftKind(slot, mine.baseType), [...missingStats]) : undefined,
    };
  });
}
