import type { Build } from "./types.js";

/** Keystones and ascendancy notables that change what gear does or what can be worn: node ids in PoB's 1.0 tree. */
const NODES = {
  "Giant's Blood": 32349, "Chaos Inoculation": 56349, "Resolute Technique": 44017, "Blood Magic": 51749,
  "Iron Reflexes": 28492, "Eldritch Battery": 57513, "Mind Over Matter": 45918, "Vaal Pact": 33369, "Zealot's Oath": 52, "Scarred Faith": 49547, "Eternal Youth": 33404,
  "Embrace the Night": 14793, "Avatar of Fire": 18684, "Blackflame Covenant": 42680, "Hollow Palm Technique": 64601, "Arcane Archery": 55208, "Lord of the Wilds": 61942,
  "Trarthan Ingenuity": 33420, "Necromantic Talisman": 39935, Oasis: 25100,
  "Smith's Masterwork": 9988, "Instruments of Power": 20701, "Renly's Training": 23005, "Stone Skin": 24807, "Stalking Panther": 63254, "Crimson Power": 31223, "Coal Stoker": 57959,
  "Chayula's Gift": 59759, "Lead me through Grace...": 8143, "Sacred Flow": 16204, "Way of the Stonefist": 39595, "Unfurled Finger": 34785,
} as const;
export type PassiveName = keyof typeof NODES;

/** Does the build have this passive: allocated, on its path, or granted by an item ("Giant's Blood" as a mod)? */
export function hasPassive(b: Build | undefined, name: PassiveName): boolean {
  if (!b) return false;
  return b.passives.includes(NODES[name]) || !!b.passiveSteps?.some((p) => p.name === name) || Object.values(b.items).some((i) => i.mods.some((m) => m.text === name));
}

/** Ritualists and some uniques have a third ring slot. */
export function hasThirdRing(b: Build | undefined): boolean {
  return !!b && (!!b.items["Ring 3"] || hasPassive(b, "Unfurled Finger") || Object.values(b.items).some((i) => i.mods.some((m) => m.template === "# Ring Slot" || m.text === "+1 Ring Slot")));
}
