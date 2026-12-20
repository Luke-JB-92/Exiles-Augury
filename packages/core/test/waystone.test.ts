import { describe, it, expect } from "vitest";
import { makeMod, mapDangers, mapProfile, parseItemText, itemVerdict, type Build } from "../src/index.js";

const build = (stats: Build["stats"], extra: Partial<Build> = {}): Build => ({ className: "Ranger", level: 80, passives: [], skills: [], items: {}, stats, statsFromPob: true, ...extra });
const mods = (...lines: string[]) => lines.map((l) => makeMod(l, "explicit"));
const capped = { fireRes: 75, coldRes: 75, lightningRes: 75, chaosRes: 10, fireResOverCap: 40, coldResOverCap: 40, lightningResOverCap: 40 };

describe("waystone dangers", () => {
  it("extra elemental damage is deadly only for the element that isn't capped", () => {
    const p = mapProfile(build({ ...capped, lightningRes: 55 }), ["attack", "cold", "evasion"], 0);
    const d = mapDangers(mods("Monsters deal 30% of Damage as Extra Lightning", "Monsters deal 30% of Damage as Extra Fire"), p);
    expect(d).toEqual([{ level: "deadly", mod: "Monsters deal 30% of Damage as Extra Lightning", why: "your lightning resistance is 55%, the cap is 75%" }]);
  });
  it("chaos: deadly with negative chaos resistance, nothing with Chaos Inoculation", () => {
    const m = mods("Monsters deal 30% of Damage as Extra Chaos", "Monsters have 30% chance to Poison on Hit");
    expect(mapDangers(m, mapProfile(build({ ...capped, chaosRes: -20 }), [], 0)).map((d) => d.level)).toEqual(["deadly", "hard"]);
    const ci = build({ ...capped, chaosRes: -20 }, { passives: [56349] });
    expect(mapDangers(m, mapProfile(ci, [], 0))).toEqual([]);
  });
  it("mods are judged by what the build does: attacks, evasion, armour, spells, crit", () => {
    const m = mods("Monsters are Evasive", "Monsters have 40% increased Accuracy Rating", "Monsters Break Armour equal to 20% of Physical Damage dealt", "Area has patches of Mana Siphoning Ground", "Monsters take 30% reduced Extra Damage from Critical Hits");
    const attacker = mapDangers(m, mapProfile(build(capped), ["attack", "evasion"], 0)).map((d) => d.mod);
    expect(attacker).toEqual(["Monsters are Evasive", "Monsters have 40% increased Accuracy Rating"]);
    const caster = mapDangers(m, mapProfile(build(capped), ["spell", "armour"], 0)).map((d) => d.mod);
    expect(caster).toEqual(["Monsters Break Armour equal to 20% of Physical Damage dealt", "Area has patches of Mana Siphoning Ground"]);
    const crit = build(capped, { items: { Ring: { baseType: "Ring", properties: {}, mods: mods("+20% to Critical Damage Bonus", "30% increased Critical Hit Chance") } as Build["items"][string] } });
    expect(mapDangers(m, mapProfile(crit, ["spell"], 0)).map((d) => d.mod)).toContain("Monsters take 30% reduced Extra Damage from Critical Hits");
  });
  it("without saved stats it says what to check instead of guessing", () => {
    const d = mapDangers(mods("Monsters deal 30% of Damage as Extra Cold", "-15% maximum Player Resistances", "Players are Cursed with Elemental Weakness"), mapProfile(undefined, [], 0));
    expect(d.map((x) => [x.level, x.why])).toEqual([
      ["hard", "make sure your cold resistance is capped"],
      ["hard", "your resistances cap at 60%"],
      ["hard", "your resistances drop under the cap unless you have about 30% over it"],
    ]);
  });
  it("a copied waystone with a deadly mod is DANGER, with the reason first", () => {
    const text = "Item Class: Waystones\nRarity: Rare\nGhastly Path\nWaystone (Tier 15)\n--------\nWaystone Tier: 15\nMonster Pack Size: +25% (augmented)\n--------\nItem Level: 79\n--------\nMonsters deal 37% of Damage as Extra Chaos\nPlayers are Cursed with Temporal Chains\n--------\nCan be used in a Map Device, allowing you to enter a Map.\n";
    const v = itemVerdict(parseItemText(text, { resolveBase: () => undefined }), { character: build({ ...capped, chaosRes: -30 }) });
    expect([v.verdict, v.headline, v.reasons[0], v.reasons[1]]).toEqual([
      "Danger",
      "DANGER: 1 deadly mod for your build",
      "- Monsters deal 37% of Damage as Extra Chaos: your chaos resistance is -30%",
      "- Players are Cursed with Temporal Chains: you and your skills are slower",
    ]);
  });
});
