import type { Item, Mod } from "./types.js";
import { FLAT_DEF, LOCAL_DEF, modContributions } from "./mods.js";

/** Mod template (numbers as "#", no leading "+") -> trade stat ids. Supplied by @exile-sherpa/data. */
export type TradeStatMap = Record<string, { explicit?: string; implicit?: string; pseudo?: string; /** Second id for the same wording: local to the item or not. */ alt?: string }>;

const SLOT_CATEGORY: Record<string, string> = {
  Helmet: "armour.helmet",
  "Body Armour": "armour.chest",
  Gloves: "armour.gloves",
  Boots: "armour.boots",
  Amulet: "accessory.amulet",
  "Ring 1": "accessory.ring",
  "Ring 2": "accessory.ring",
  "Ring 3": "accessory.ring",
  Belt: "accessory.belt",
};

const PSEUDO_RES: Record<string, string> = {
  fireRes: "pseudo.pseudo_total_fire_resistance",
  coldRes: "pseudo.pseudo_total_cold_resistance",
  lightningRes: "pseudo.pseudo_total_lightning_resistance",
  chaosRes: "pseudo.pseudo_total_chaos_resistance",
  life: "pseudo.pseudo_total_life",
  energyShield: "pseudo.pseudo_total_energy_shield",
  mana: "pseudo.pseudo_total_mana",
  strength: "pseudo.pseudo_total_strength",
  dexterity: "pseudo.pseudo_total_dexterity",
  intelligence: "pseudo.pseudo_total_intelligence",
};

const TOTAL_RES = "pseudo.pseudo_total_elemental_resistance";
/** Lower-case templates a weapon's DPS already contains. */
const IN_DPS = /^adds # to # (physical|fire|cold|lightning|chaos) damage$|^#% increased (physical damage|attack speed)$/;

export interface TradeFilter {
  id: string;
  /** Same mod under its other id (local to the item or not): an item has only one of them. */
  alt?: string;
  min?: number;
}

/** What one piece can be asked for when a total is short: any useful roll, not the whole gap. */
export const USEFUL_ROLL = { res: 20, pool: 40 };

/** Trade filter for a wanted stat, preferring pseudo totals for resists and life. */
export function filterForMod(mod: Mod, stats: TradeStatMap, minFraction = 0.8): TradeFilter | undefined {
  const contrib = Object.entries(modContributions(mod));
  // "Adds 10 to 20 Cold Damage": the trade site compares the average.
  const value = /^Adds # to #/i.test(mod.template) && mod.values.length > 1 ? (mod.values[0] + mod.values[1]) / 2 : mod.values[0];
  const min = value !== undefined ? Math.floor(value * minFraction) || undefined : undefined;
  if (contrib.length === 1 && PSEUDO_RES[contrib[0][0]]) return { id: PSEUDO_RES[contrib[0][0]], min };
  const ids = stats[mod.template];
  const id = ids?.explicit ?? ids?.pseudo ?? ids?.implicit;
  return id ? { id, min, ...(id === ids?.explicit && ids.alt ? { alt: ids.alt } : {}) } : undefined;
}

export function resFilter(statKey: string, min: number): TradeFilter | undefined {
  const id = PSEUDO_RES[statKey];
  return id ? { id, min: Math.max(1, Math.round(min)) } : undefined;
}

export interface TradeLinkInput {
  league: string;
  slot?: string;
  /** For uniques: search by name and base. */
  unique?: { name: string; baseType: string };
  filters?: TradeFilter[];
  /** Trade category of the base ("weapon.bow"), for slots that hold different kinds of item. */
  category?: string;
  /** Exact base, when there is no category (flasks, charms, jewels). */
  baseType?: string;
  /** Only items this character can wear. */
  maxLevel?: number;
  /** More mods to show unticked, so one click adds them. */
  optional?: TradeFilter[];
  /** The site's own numbers for weapons and armour: "dps", "pdps", "ar", "ev", "es"... */
  equipment?: Record<string, { min: number }>;
  /** "normal" for a bare base; everything but uniques without it. */
  rarity?: "normal";
  minItemLevel?: number;
  /** Leave out corrupted items. */
  clean?: boolean;
}

const MAX_FILTERS = 6;
/** Filters an item must have: asking for every one of 4 or more finds nothing. */
export const needed = (n: number) => (n <= 3 ? n : Math.ceil(Math.min(n, MAX_FILTERS) * 0.7));

/** Useful, but rarely what sets the price: these go in unticked. */
const MINOR = /^# to (Strength|Dexterity|Intelligence|maximum Mana|Accuracy Rating)$|Light Radius|Thorns|Leech|Regeneration|per enemy killed|Stun|Ailment|(Bleeding|Ignite|Freeze|Chill|Shock|Poison) Duration on you/i;
/** Below this level a weaker item is worth more, because it can be worn early. */
const EARLY = 60;

/**
 * The numbers the trade site works out for a copied weapon or armour piece, at 90%: DPS or defences.
 * The site counts them at 20% quality (corrupted items as they are), and DPS with chaos damage (checked on listings, 19 Dec 2026).
 */
function equipmentFilters(item: Item): Record<string, { min: number }> {
  const quality = item.corrupted || item.mirrored ? 1 : 1.2 / (1 + Math.min(20, item.quality ?? 0) / 100);
  const avg = (what: RegExp) =>
    Object.entries(item.properties)
      .filter(([k]) => what.test(k))
      .flatMap(([, v]) => [...v.matchAll(/(\d+)-(\d+)/g)])
      .reduce((s, [, lo, hi]) => s + (Number(lo) + Number(hi)) / 2, 0);
  const aps = parseFloat(item.properties["Attacks per Second"] ?? "");
  const out: Record<string, { min: number }> = {};
  const add = (id: string, n: number) => n > 0 && (out[id] = { min: Math.floor(n * 0.9) });
  if (aps) {
    const pdps = avg(/^Physical Damage$/) * quality * aps;
    const edps = avg(/^(Fire|Cold|Lightning|Elemental) Damage$/) * aps;
    add("dps", pdps + edps + avg(/^Chaos Damage$/) * aps);
    // Mostly one kind: builds that want it pay for that kind.
    if (edps && pdps > 2 * edps) add("pdps", pdps);
    if (pdps && edps > 2 * pdps) add("edps", edps);
  }
  for (const [id, name] of [["ar", "Armour"], ["ev", "Evasion Rating"], ["es", "Energy Shield"]]) add(id, parseInt((item.properties[name] ?? "").replace(/\D/g, ""), 10) * quality);
  return out;
}

/** A price check: items about as good as this one or better, so the cheapest ones show what it can sell for. */
export function similarItemUrl(item: Item, at: Pick<TradeLinkInput, "league" | "slot" | "category" | "baseType">, stats: TradeStatMap): string {
  const { league } = at;
  if (item.rarity === "Unique" && item.name) return buildTradeUrl({ league, unique: { name: item.name, baseType: item.baseType } });
  const clean = item.corrupted ? undefined : true;
  if (item.rarity === "Normal") return buildTradeUrl({ league, baseType: at.baseType ?? item.baseType, rarity: "normal", minItemLevel: item.itemLevel, clean });
  const equipment = equipmentFilters(item);
  const main = new Map<string, TradeFilter>();
  const minor = new Map<string, TradeFilter>();
  const res = item.mods.map((m) => modContributions(m)).map((c) => [c.fireRes ?? 0, c.coldRes ?? 0, c.lightningRes ?? 0]);
  const elements = [0, 1, 2].map((i) => res.reduce((s, r) => s + r[i], 0)).filter((n) => n > 0);
  const total = elements.length > 1;
  if (total) main.set(TOTAL_RES, { id: TOTAL_RES, min: Math.round(elements.reduce((a, b) => a + b, 0) * 0.9) });
  for (const m of item.mods.filter((m) => m.kind !== "implicit" && m.kind !== "enchant" && m.kind !== "rune")) {
    const t = m.template.toLowerCase();
    // Downsides and requirement lines don't set the price.
    if ((m.values[0] ?? 0) < 0 || /attribute requirements/.test(t)) continue;
    if (total && /^#% to .*(fire|cold|lightning|elemental).* resistances?$/.test(t) && !t.includes("chaos") && !t.includes("maximum")) continue;
    if (equipment.dps && IN_DPS.test(t)) continue;
    if ((equipment.ar || equipment.ev || equipment.es) && (FLAT_DEF.test(t) || LOCAL_DEF.test(t))) continue;
    const f = filterForMod(m, stats, 1);
    if (!f) continue;
    // The site's total life counts 2 life per strength, so a ring with no life at all would match.
    if (f.id === PSEUDO_RES.life) f.id = stats[m.template]?.explicit ?? f.id;
    const into = MINOR.test(m.template) ? minor : main;
    const min = f.min !== undefined ? Math.round(f.min * 0.9) + (into.get(f.id)?.min ?? 0) : undefined;
    into.set(f.id, { ...f, min });
  }
  const bare = !main.size && !Object.keys(equipment).length; // nothing else to go by
  return buildTradeUrl({
    baseType: item.baseType,
    ...at,
    filters: [...(bare ? minor : main).values()],
    optional: bare ? [] : [...minor.values()],
    equipment,
    clean,
    maxLevel: item.requiredLevel && item.requiredLevel < EARLY ? item.requiredLevel + 5 : undefined,
  });
}

/** Builds a pathofexile.com trade2 search URL that opens in the user's browser. */
export function buildTradeUrl(input: TradeLinkInput): string {
  const query: Record<string, any> = { status: { option: "available" } }; // instant buyout and in person; "online" leaves out everything listed for instant buyout
  if (input.unique) {
    query.name = input.unique.name;
    query.type = input.unique.baseType;
  } else {
    const wanted = (input.filters ?? []).slice(0, MAX_FILTERS);
    const filters = wanted.flatMap((f) =>
      [f.id, ...(f.alt ? [f.alt] : [])].map((id) => ({ id, value: f.min !== undefined ? { min: f.min } : {}, disabled: false })),
    );
    const need = needed(wanted.length);
    query.stats = [need < filters.length ? { type: "count", value: { min: need }, filters } : { type: "and", filters }];
    if (input.optional?.length) query.stats.push({ type: "and", filters: input.optional.map((f) => ({ id: f.id, value: f.min !== undefined ? { min: f.min } : {}, disabled: true })) });
    const cat = input.category ?? (input.slot ? SLOT_CATEGORY[input.slot] : undefined);
    const type: Record<string, unknown> = { rarity: { option: input.rarity ?? "nonunique" } };
    if (input.minItemLevel) type.ilvl = { min: input.minItemLevel };
    if (cat) type.category = { option: cat };
    else if (input.baseType) query.type = input.baseType;
    query.filters = { type_filters: { filters: type } };
    if (input.maxLevel) query.filters.req_filters = { filters: { lvl: { max: input.maxLevel } } };
    if (input.equipment && Object.keys(input.equipment).length) query.filters.equipment_filters = { filters: input.equipment };
    if (input.clean) query.filters.misc_filters = { filters: { corrupted: { option: "false" } } };
  }
  const q = JSON.stringify({ query, sort: { price: "asc" } });
  return `https://www.pathofexile.com/trade2/search/poe2/${encodeURIComponent(input.league)}?q=${encodeURIComponent(q)}`;
}

/** Slot names an item of this class goes in. */
export function slotsForItem(item: Pick<Item, "itemClass" | "baseType">, baseTypeClass?: string): string[] {
  const c = (item.itemClass ?? baseTypeClass ?? "").toLowerCase();
  if (c.startsWith("ring")) return ["Ring 1", "Ring 2"];
  if (c.startsWith("amulet")) return ["Amulet"];
  if (c.startsWith("belt")) return ["Belt"];
  if (c.startsWith("helmet")) return ["Helmet"];
  if (c.startsWith("body armour")) return ["Body Armour"];
  if (c.startsWith("glove")) return ["Gloves"];
  if (c.startsWith("boot")) return ["Boots"];
  if (/^(shield|foci|focus|quiver|buckler)/.test(c)) return ["Weapon 2"];
  if (/^(charm)/.test(c)) return ["Charm 1", "Charm 2", "Charm 3"];
  if (/flask/.test(c)) return ["Flask 1", "Flask 2"];
  if (
    /(bow|crossbow|wand|staff|staves|sceptre|mace|sword|axe|dagger|claw|spear|flail|quarterstaff|talisman|trap|one hand|two hand)/.test(c)
  )
    return ["Weapon 1"];
  return [];
}
