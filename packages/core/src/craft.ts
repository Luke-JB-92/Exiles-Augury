// Crafting assistant: the next currency step for an item, from its rarity and how many mods it has.
// Facts checked for PoE2 1.0 (BUILD_NOTES 85): Transmutation normal -> magic with 1 mod; Augmentation adds
// a 2nd mod to a magic item; Regal magic -> rare adding 1; Exalted adds 1 to a rare (max 6 = 3 + 3);
// Chaos swaps one mod; an Essence turns a magic item rare with a guaranteed mod.
import type { Item } from "./types.js";
import type { StatKey } from "./mods.js";

/** Essences whose mod is checked for 1.0: armour, belts and jewellery only. */
const ESSENCE: Partial<Record<StatKey, string>> = {
  fireRes: "Essence of Insulation (fire res)",
  coldRes: "Essence of Thawing (cold res)",
  lightningRes: "Essence of Grounding (lightning res)",
  chaosRes: "Essence of Ruin (chaos res)",
  life: "Essence of the Body (life)",
};

export type CraftKind = "weapon" | "caster" | "armour" | "jewellery";

/** Kind of item for quality and essences, from its slot or class. */
export function craftKind(slotOrClass: string | undefined, baseType: string): CraftKind | undefined {
  const s = `${slotOrClass ?? ""} ${baseType}`;
  if (/\b(Wand|Staff|Staves|Sceptre)s?\b/.test(s)) return "caster";
  if (/Weapon|Bow|Crossbow|Quarterstave|Quarterstaff|Mace|Sword|Axe|Spear|Flail|Dagger|Claw|\bTraps?\b/.test(s)) return "weapon";
  if (/Ring|Amulet|Belt/.test(s)) return "jewellery";
  if (/Helmet|Body|Armour|Gloves|Boots|Shield|Buckler/.test(s)) return "armour";
  return undefined;
}

const QUALITY: Record<CraftKind, string | undefined> = {
  weapon: "Blacksmith's Whetstone",
  caster: "Arcanist's Etcher",
  armour: "Armourer's Scrap",
  jewellery: undefined,
};

const AFFIX = new Set(["explicit", "crafted", "fractured", "desecrated"]);

/**
 * Next crafting steps, most useful first (empty: nothing to craft). missing: stats the slot still lacks,
 * for an essence that guarantees one of them.
 */
export function craftSteps(item: Item, kind: CraftKind | undefined, missing: StatKey[] = []): string[] {
  if (item.corrupted || item.mirrored) return ["Corrupted: it can't be changed any more."];
  if (item.rarity === "Unique") return [];
  if (item.unidentified) return ["Identify it first (Scroll of Wisdom): it may already be good."];
  const n = item.mods.filter((m) => AFFIX.has(m.kind)).length;
  const essence = kind === "armour" || kind === "jewellery" ? missing.map((k) => ESSENCE[k]).find(Boolean) : undefined;
  const steps: string[] = [];
  if (item.rarity === "Normal") {
    steps.push("Orb of Transmutation: makes it magic with 1 mod. Then Augmentation, then Regal.");
    steps.push("Or Orb of Alchemy: makes it rare with 4 mods at once.");
  } else if (item.rarity === "Magic") {
    if (n < 2) steps.push("Orb of Augmentation: adds a 2nd mod.");
    steps.push(
      essence
        ? `${essence}: makes it rare with that mod for sure (Lesser, normal or Greater by item level).`
        : "Regal Orb: makes it rare and adds a mod (room for 6).",
    );
    if (essence && n >= 2) steps.push("Or Regal Orb: makes it rare and adds a random mod.");
  } else if (item.rarity === "Rare") {
    if (n < 6) steps.push(`Exalted Orb: adds a mod (room for ${6 - n} more).`);
    else steps.push("Full (6 mods). A Chaos Orb swaps one random mod: only if one mod is useless.");
  }
  const q = kind && QUALITY[kind];
  if (q && (item.quality ?? 0) < 20) steps.push(`${q}: quality to 20% (now ${item.quality ?? 0}%).`);
  return steps;
}
