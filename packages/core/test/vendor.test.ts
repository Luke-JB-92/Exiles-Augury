import { describe, expect, it } from "vitest";
import { searchFragment, vendorSearch, type DollSlot } from "../src/index.js";

const slot = (wants: DollSlot["wants"]): DollSlot => ({ slot: "Boots", state: "mods", short: "", item: "", bars: [], checks: [], wants });
/** The game matches each line of the item text on its own, case ignored. */
const lights = (search: string, text: string) => {
  const re = new RegExp(search.replace(/^"|"$/g, ""), "i");
  return text.split("\n").some((l) => re.test(l));
};

// Items with no mods: every line here is a header or property, so nothing may light them up.
const MODLESS = [
  "Item Class: Body Armours\nRarity: Normal\nSilk Robe\n--------\nArmour: 40\nEvasion Rating: 35\nEnergy Shield: 30\n--------\nRequires: Level 11, 23 Str, 23 Int\n--------\nItem Level: 15",
  "Item Class: Sceptres\nRarity: Normal\nRattling Sceptre\n--------\nSpirit: 100\n--------\nRequires: Level 10, 26 Int\n--------\nItem Level: 12",
  "Item Class: Bows\nRarity: Normal\nRecurve Bow\n--------\nPhysical Damage: 10-20\nCold Damage: 3-6\nCritical Hit Chance: 5.00%\nAttacks per Second: 1.10\n--------\nRequires: Level 16, 38 Dex\n--------\nItem Level: 18",
  "Item Class: Boots\nRarity: Magic\nLaced Boots of the Hare\n--------\nEvasion Rating: 50\n--------\nItem Level: 20\n--------\n15% increased Movement Speed",
].join("\n");

describe("vendor search", () => {
  it("shortens mod templates", () => {
    expect(searchFragment("#% increased Movement Speed")).toBe("% i.+mov");
    expect(searchFragment("+# to Level of all Projectile Skills")).toBe("proj.*sk");
    expect(searchFragment("Adds # to # Cold Damage")).toBe("\\d cold");
    expect(searchFragment("+#% to Cold Resistance")).toBe("cold.*res|all ele");
    expect(searchFragment("#% total Resistance")).toBe("resist");
    expect(searchFragment("#% increased Attack Speed")).toBe("\\d.*atta.*spe");
    expect(searchFragment("+# to Accuracy Rating")).toBe("\\d.*accu.*rat");
  });
  it("key: survival first, then required mods; levelling adds optional and merges resistances", () => {
    const doll = [
      slot([{ stat: "coldRes", required: true }, { template: "#% increased Movement Speed", required: true }]),
      slot([{ template: "+# to Level of all Projectile Skills", required: true }, { template: "#% increased Attack Speed", required: false }]),
    ];
    const s = vendorSearch(doll);
    expect(s.key).toBe('"cold.*res|all ele|% i.+mov|proj.*sk"');
    expect(s.levelling).toBe('"resist|% i.+mov|max.*life|proj.*sk|\\d.*atta.*spe"');
  });
  it("keeps within the length limit by whole fragments; nothing missing gives no search", () => {
    const doll = [slot([{ stat: "coldRes", required: true }, { stat: "fireRes", required: true }])];
    expect(vendorSearch(doll, 21).key).toBe('"cold.*res|all ele"');
    expect(vendorSearch([slot([])]).key).toBe("");
  });
  it("movement speed: only rolls above the boots you wear, none once you have the best", () => {
    const doll = [slot([{ stat: "movementSpeed", required: true }])];
    const s = vendorSearch(doll, undefined, true, 15);
    expect(s.key).toBe('"(20|25|30|35)% i.+mov"');
    expect(lights(s.key, "Item Class: Boots\n15% increased Movement Speed")).toBe(false);
    expect(lights(s.key, "Item Class: Boots\n25% increased Movement Speed")).toBe(true);
    expect(vendorSearch(doll, undefined, true, 35).levelling).not.toContain("mov");
  });
  it("resistances catch two-element and all-elemental mods", () => {
    const s = vendorSearch([slot([{ stat: "fireRes", required: true }])]).key;
    for (const line of ["+20% to Fire Resistance", "+12% to Fire and Cold Resistances", "+10% to all Elemental Resistances"]) expect(lights(s, line), line).toBe(true);
  });
  it("no fragment lights up an item through its headers or properties", () => {
    const stats = ["fireRes", "coldRes", "lightningRes", "chaosRes", "life", "energyShield", "mana", "spirit", "movementSpeed", "strength", "dexterity", "intelligence", "skillLevels", "lifeRegen", "rarityPct", "thorns"] as const;
    const templates = ["#% increased Attack Speed", "#% increased Critical Hit Chance", "Adds # to # Physical Damage to Attacks", "Adds # to # Cold Damage", "+# to Armour", "+# to Evasion Rating", "#% increased Armour", "+# to maximum Energy Shield", "#% increased Rarity of Items found", "+# to Spirit", "#% increased Spell Damage", "+# to all Attributes"];
    const doll = [slot([...stats.map((stat) => ({ stat, required: true })), ...templates.map((template) => ({ template, required: true }))])];
    const s = vendorSearch(doll, 2000, true, 15);
    for (const frag of s.key.replace(/^"|"$/g, "").split(/\|(?![^(]*\))/)) expect(lights(frag, MODLESS), frag).toBe(false);
    for (const t of templates) expect(lights(s.key, t.replace(/#/g, "12")), t).toBe(true);
  });
});
