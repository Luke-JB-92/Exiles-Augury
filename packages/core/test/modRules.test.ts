import { describe, it, expect } from "vitest";
import { hasModRule, makeMod, modContributions, modMaxima, modRuleWeight, type CraftData } from "../src/index.js";
import craftJson from "../../data/generated/crafting.json";

const data = craftJson as unknown as CraftData;
// Counted by the weapon DPS, attack gear and defence models in verdict.ts, not by a rule.
const MODELLED = /^(# to (Armour|Evasion Rating)|Adds # to # (Physical|Fire|Cold|Lightning) (Damage|damage)( to Attacks)?|#% increased Physical Damage|#% increased Parried Debuff Duration)$/;

describe("mod rules", () => {
  it("every craftable mod is a stat, modelled, or has a rule", () => {
    const missing = new Set<string>();
    for (const [, , , , lines] of data.mods)
      for (const l of lines) {
        const m = makeMod(l.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, "$1"), "explicit");
        if (!Object.keys(modContributions(m)).length && !hasModRule(m.template) && !MODELLED.test(m.template)) missing.add(m.template);
      }
    expect([...missing]).toEqual([]);
  });
  it("weights mods by what the build uses", () => {
    const bow = ["attack", "cold", "projectile", "bows", "evasion"];
    const minion = ["minion", "spell", "persistent"];
    expect(modRuleWeight("Bow Attacks have #% Surpassing chance to fire an additional Projectile", bow)).toBe(3);
    expect(modRuleWeight("# to Accuracy Rating", bow)).toBeGreaterThan(0);
    expect(modRuleWeight("# to Accuracy Rating", minion)).toBe(0);
    expect(modRuleWeight("Minions deal #% increased Damage", bow)).toBe(0);
    expect(modRuleWeight("Minions deal #% increased Damage", minion)).toBe(1.5);
    expect(modRuleWeight("Gain Deflection Rating equal to #% of Evasion Rating", bow)).toBeGreaterThan(0);
    expect(modRuleWeight("#% increased Freeze Duration on you", bow)).toBeLessThan(0);
    expect(modRuleWeight("#% increased Light Radius", bow)).toBe(0);
  });
  it("knows each mod's best roll", () => {
    const max = modMaxima(data);
    expect(max["# to Accuracy Rating"]).toBeGreaterThan(100);
    expect(max["#% increased Cold Damage"]).toBeGreaterThan(10);
  });
});
