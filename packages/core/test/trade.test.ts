import { describe, it, expect } from "vitest";
import { buildTradeUrl, filterForMod, makeMod, parseItemText, similarItemUrl } from "../src/index.js";
import { resolveBase, tradeCategory, tradeStats } from "@exile-sherpa/data";

const query = (url: string) => JSON.parse(new URL(url).searchParams.get("q")!).query;
const filter = (text: string) => filterForMod(makeMod(text, "explicit"), tradeStats)!;

describe("trade searches", () => {
  it("includes instant buyout, skips uniques and items above the character's level", () => {
    const q = query(buildTradeUrl({ league: "Standard", slot: "Belt", filters: [filter("+50 to maximum Life")], maxLevel: 45 }));
    expect(q.status.option).toBe("available");
    expect(q.filters.type_filters.filters).toEqual({ rarity: { option: "nonunique" }, category: { option: "accessory.belt" } });
    expect(q.filters.req_filters.filters.lvl).toEqual({ max: 45 });
    expect(q.stats[0]).toMatchObject({ type: "and", filters: [{ value: { min: 40 } }] });
  });

  it("offers both ids of a mod that can be local, and counts it once", () => {
    const evasion = filter("15% increased Evasion Rating");
    expect(evasion.alt).toBeDefined();
    const q = query(buildTradeUrl({ league: "Standard", slot: "Amulet", filters: [evasion, filter("+50 to maximum Life")] }));
    expect(q.stats[0]).toMatchObject({ type: "count", value: { min: 2 } });
    expect(q.stats[0].filters).toHaveLength(3);
  });

  it("asks for all of 3 mods, but not for every one of 4 or more", () => {
    const four = ["+50 to maximum Life", "+50 to maximum Mana", "+20% to Fire Resistance", "+20% to Cold Resistance"].map(filter);
    expect(query(buildTradeUrl({ league: "Standard", slot: "Belt", filters: four.slice(0, 3) })).stats[0].type).toBe("and");
    expect(query(buildTradeUrl({ league: "Standard", slot: "Belt", filters: four })).stats[0].value).toEqual({ min: 3 });
  });

  it("compares added damage by its average", () => {
    expect(filter("Adds 10 to 20 Cold Damage").min).toBe(12);
    expect(filter("Adds 1 to 1 Cold Damage").min).toBeUndefined();
  });

  const similar = (lines: string[], slot?: string) => {
    const item = parseItemText(lines.join("\n"), { resolveBase })!;
    return query(similarItemUrl(item, { league: "Standard", slot, category: tradeCategory(item.baseType), baseType: item.baseType }, tradeStats));
  };

  // Lukas's bow, 19 Dec 2026: the search used to ask for any bow with 3 of its 4 mods.
  it("price check of a weapon: DPS at 20% quality, early level, not corrupted; minor mods unticked", () => {
    const q = similar(
      ["Item Class: Bows", "Rarity: Rare", "Dragon Rain", "Cultist Bow", "--------", "Physical Damage: 49-81 (augmented)", "Cold Damage: 23-40 (augmented)", "Chaos Damage: 7-19", "Critical Hit Chance: 6.50%", "Attacks per Second: 1.20", "--------", "Requires: Level 33, 51 (augmented) Dex", "--------", "Item Level: 45", "--------", "Adds 6 to 10 Cold Damage (rune)", "--------", "Adds 17 to 30 Cold Damage", "68% increased Physical Damage", "Adds 7 to 11 Physical Damage", "15% reduced Attribute Requirements", "Leeches 6.53% of Physical Damage as Life"],
      "Weapon 1",
    );
    expect(q.filters.type_filters.filters).toEqual({ rarity: { option: "nonunique" }, category: { option: "weapon.bow" } });
    expect(q.filters.equipment_filters.filters).toEqual({ dps: { min: 132 }, pdps: { min: 84 } });
    expect(q.filters.req_filters.filters.lvl).toEqual({ max: 38 });
    expect(q.filters.misc_filters.filters.corrupted).toEqual({ option: "false" });
    expect(q.stats).toEqual([
      { type: "and", filters: [] },
      { type: "and", filters: [{ id: tradeStats["Leeches #% of Physical Damage as Life"].explicit, value: { min: 5 }, disabled: true }] },
    ]);
  });

  it("price check of armour: its defences and total resistance instead of the single mods", () => {
    const q = similar(
      ["Item Class: Boots", "Rarity: Rare", "Doom Trail", "Some Boots", "--------", "Quality: +20% (augmented)", "Evasion Rating: 300 (augmented)", "--------", "Requires: Level 70", "--------", "Item Level: 80", "--------", "50% increased Evasion Rating", "30% increased Movement Speed", "+100 to maximum Life", "+40% to Fire Resistance", "+30% to Cold Resistance", "+20 to Strength", "--------", "Corrupted"],
      "Boots",
    );
    expect(q.filters.equipment_filters.filters).toEqual({ ev: { min: 270 } });
    expect(q.filters.req_filters).toBeUndefined();
    expect(q.filters.misc_filters).toBeUndefined();
    expect(q.stats[0].type).toBe("and");
    expect(q.stats[0].filters.map((f: { value: unknown }) => f.value)).toEqual([{ min: 63 }, { min: 27 }, { min: 90 }]);
    expect(q.stats[0].filters[2].id).toBe(tradeStats["# to maximum Life"].explicit);
    expect(q.stats[1].filters).toMatchObject([{ disabled: true, value: { min: 18 } }]);
  });

  it("price check: whole skill levels, minor mods when there is nothing else, and bare bases by name", () => {
    const wand = similar(["Item Class: Wands", "Rarity: Rare", "Doom Song", "Withered Wand", "--------", "Item Level: 78", "--------", "+3 to Level of all Spell Skills"], "Weapon 1");
    expect(wand.stats[0].filters[0].value).toEqual({ min: 3 });
    const ring = similar(["Item Class: Rings", "Rarity: Rare", "Grim Loop", "Iron Ring", "--------", "Item Level: 31", "--------", "+20 to Strength"], "Ring 1");
    expect(ring.stats[0].filters).toMatchObject([{ disabled: false, value: { min: 18 } }]);
    const base = similar(["Item Class: Rings", "Rarity: Normal", "Sapphire Ring", "--------", "Item Level: 82", "--------", "+24% to Cold Resistance (implicit)"], "Ring 1");
    expect(base.type).toBe("Sapphire Ring");
    expect(base.filters.type_filters.filters).toEqual({ rarity: { option: "normal" }, ilvl: { min: 82 } });
  });

  it("trade categories for weapons and off hands only", () => {
    expect(["Crude Bow", "Sacral Quiver", "Stone Charm"].map(tradeCategory)).toEqual(["weapon.bow", "armour.quiver", undefined]);
  });
});
