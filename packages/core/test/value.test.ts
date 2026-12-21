import { describe, it, expect } from "vitest";
import { parseItemText, valueHint, itemVerdict, DEMAND, demand } from "../src/index.js";
import { craftData, craftBase, resolveBase } from "../../data/src/index.js";

const item = (text: string) => parseItemText(text, { resolveBase: (n) => resolveBase(n) });
const hint = (text: string) => { const i = item(text); return valueHint(i, craftBase(i.baseType), craftData)!; };

describe("value hint", () => {
  it("magic boots with top movement speed and a top resistance are a crafting base worth checking", () => {
    const h = hint("Item Class: Boots\nRarity: Magic\nCavalry Boots of the Penguin\n--------\nEvasion Rating: 200\n--------\nItem Level: 82\n--------\n30% increased Movement Speed\n+44% to Cold Resistance\n");
    expect(h.worth).toBe(true);
    expect(h.highlights[0]).toMatch(/^T\d 30% increased Movement Speed$/);
  });
  it("a rare with only low tiers is not", () => {
    const h = hint("Item Class: Rings\nRarity: Rare\nGhoul Band\nRuby Ring\n--------\nItem Level: 75\n--------\n+12 to maximum Life\n+11% to Cold Resistance\n+5 to Strength\n8% increased Rarity of Items found\n");
    expect(h.worth).toBe(false);
    expect(h.highlights).toEqual([]);
  });
  it("a value outside every tier's range is skipped, not guessed", () => {
    const h = hint("Item Class: Boots\nRarity: Magic\nCavalry Boots of Speed\n--------\nItem Level: 82\n--------\n99% increased Movement Speed\n");
    expect(h.score).toBe(0);
  });
  it("the verdict says why when the data is there", () => {
    const i = item("Item Class: Boots\nRarity: Magic\nCavalry Boots of the Penguin\n--------\nEvasion Rating: 200\n--------\nItem Level: 82\n--------\n30% increased Movement Speed\n+44% to Cold Resistance\n");
    const v = itemVerdict(i, { craftData, craftBase });
    expect([v.verdict, v.headline]).toEqual(["Sell", "SELL: price-check it"]);
    expect(v.reasons[0]).toMatch(/^Worth a price check: T\d 30% increased Movement Speed, T\d \+44% to Cold Resistance$/);
  });
  it("every demand pattern matches a real mod group, and rare rolls rank above common ones", () => {
    const groups = [...new Set(craftData.mods.map((r) => r[3]))];
    for (const [re] of DEMAND) expect(groups.some((g) => re.test(g)), String(re)).toBe(true);
    expect(demand("ChaosResistance")).toBeGreaterThan(demand("FireResistance"));
    expect(demand("MaximumLifeIncreasePercent")).toBeGreaterThan(demand("IncreasedLife"));
    expect(demand("MinionCriticalStrikeMultiplier")).toBeLessThan(demand("CriticalStrikeMultiplier"));
    expect(demand("MinionDamage")).toBe(2);
  });
});
