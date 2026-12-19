// Rune advisor: which rune (or soul core) to put in an item's empty or replaceable rune sockets.
// Guides don't name runes (.build files have no gear), so each candidate is scored by putting it in the
// item and asking the verdict how much better the item gets (weapon DPS, defences, resistances up to the cap).
import { DEF_PROPS } from "./mods.js";
import type { Item } from "./types.js";
import type { CraftData, CraftStep } from "./craftPlan.js";
import { makeMod, sameStat } from "./mods.js";
import { slotGain, weaponDps, type VerdictContext } from "./verdict.js";

/** Rune sockets on a copied item ("Sockets: S S"). */
export const runeSockets = (item: Item) => (item.sockets?.match(/S/gi) ?? []).length;

/** Slot keys a rune's lines are listed under for this item, most specific first. */
function runeKeys(item: Item, ctx: VerdictContext): string[] {
  const cls = (item.itemClass ?? ctx.baseClass ?? "").toLowerCase();
  const one = cls.replace(/staves$/, "staff").replace(/^foci$/, "focus").replace(/(?<!glove|boot)s$/, "");
  const generic = /^(wand|staff|sceptre)$/.test(one) ? "caster" : ctx.weaponBase?.(item.baseType) ? "weapon" : "armour";
  return [cls, one, generic];
}

const SCORE_MIN = 0.5; // below this a rune changes nothing that matters
/** Plain runes (Lesser/normal/Greater) drop everywhere; soul cores and named runes only count when you have one. */
const COMMON = /^(Lesser |Greater )?[A-Z][a-z]+ Rune$/;

/**
 * Best rune for the item's rune sockets, as one craft step (the same rune in every socket), or undefined
 * when the item has no sockets or its current runes are already best. owned: rune stacks counted from Ctrl+C.
 * shortcut: one rune type for all sockets and no global damage scaling (passives, gems), fine for picking between runes.
 */
export function runeStep(item: Item, slot: string, ctx: VerdictContext, data: CraftData, owned: Record<string, number> = {}): CraftStep | undefined {
  const n = runeSockets(item);
  if (!n || !data.runes?.length) return undefined;
  const level = ctx.character?.level ?? 100;
  const keys = runeKeys(item, ctx);
  const byName = new Map<string, string[]>();
  for (const k of keys)
    for (const [name, key, req, lines] of data.runes) if (key === k && req <= level && (COMMON.test(name) || (owned[name] ?? 0) > 0) && !byName.has(name)) byName.set(name, lines);
  if (!byName.size) return undefined;
  // Copied armour shows its final defences; drop them so the rune's "% increased Armour" is computed in.
  const props = Object.fromEntries(Object.entries(item.properties).filter(([k]) => !DEF_PROPS.test(k)));
  const now: Item = { ...item, properties: props };
  const bare = item.mods.filter((m) => m.kind !== "rune");
  const scored = [...byName].map(([name, lines]) => {
    const it: Item = { ...now, mods: [...bare, ...Array.from({ length: n }, () => lines.map((l) => makeMod(l, "rune"))).flat()] };
    return { name, lines, it, gain: slotGain(it, now, slot, ctx) };
  });
  scored.sort((a, b) => b.gain - a.gain);
  const best = scored[0];
  if (best.gain < SCORE_MIN) return undefined;
  const wb = ctx.weaponBase?.(item.baseType);
  const dps = (it: Item) => weaponDps(it, wb) ?? 0;
  const pct = (it: Item) => Math.round((dps(it) / dps(now) - 1) * 100);
  const what = (s: (typeof scored)[number]) => (wb && dps(now) ? `+${pct(s.it)}% weapon DPS (${Math.round(dps(now))} → ${Math.round(dps(s.it))})` : s.lines.join(", "));
  const parts = [`${n > 1 ? `One in each of the ${n} rune sockets` : "In the rune socket"}: ${what(best)}.`];
  const guide = ctx.stageBuild?.items[slot]?.mods ?? [];
  const asGuide = best.it.mods.filter((m) => m.kind === "rune").find((m) => guide.some((g) => sameStat(g, m)));
  // "Adds # to # Lightning Damage" -> "added Lightning Damage", "#% to Cold Resistance" -> "Cold Resistance"
  const label = (t: string) => t.replace(/^adds # to # /i, "added ").replace(/^#%? (to )?/, "").trim();
  if (asGuide) parts.push(`Your guide's ${slot} has ${label(asGuide.template)} too, so it counts extra.`);
  const next = scored[1];
  if (next && next.gain > 0) parts.push(`Next best: ${next.name}${wb ? ` (+${pct(next.it)}%)` : ""}.`);
  const mine = scored.find((s) => s !== best && (owned[s.name] ?? 0) > 0 && s.gain >= SCORE_MIN);
  if (!(owned[best.name] ?? 0) && mine) parts.push(`Of the runes you counted, ${mine.name} is best${wb ? ` (+${pct(mine.it)}%)` : ""}.`);
  if (item.mods.some((m) => m.kind === "rune")) parts.push("It replaces the rune in it now: runes can't be taken out.");
  return { currency: best.name, count: n, text: parts.join(" "), risk: "safe" };
}
