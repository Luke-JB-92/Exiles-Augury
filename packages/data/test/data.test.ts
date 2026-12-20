import { describe, it, expect } from "vitest";
import { itemIcon, treeInfo, resolveBase, baseTiers, baseClass, tradeStats, classes, campaignProgress, itemSize, defenceBase, weaponBase, shieldHit, dualWield, skillWeapons } from "../src/index.js";

describe("game data", () => {
  it("has ascendancies for the 1.0 tree", () => {
    expect(Object.keys(treeInfo.ascendancyNodes)).toContain("Deadeye");
    expect(treeInfo.ascendancyNodes.Deadeye.length).toBeGreaterThan(8);
    expect(classes.Ranger).toContain("Deadeye");
    expect(treeInfo.classStarts.length).toBeGreaterThan(0);
  });
  it("base tiers: the same implicit, else the same defences or weapon speed", () => {
    const names = (b: string) => baseTiers(b).sort((x, y) => x.level - y.level).map((x) => x.name);
    expect(names("Guardian Bow")).toEqual(["Warden Bow", "Protector Bow", "Guardian Bow"]);
    expect(names("Snakewood Shortbow")).toEqual(["Shortbow", "Snakewood Shortbow", "Ironwood Shortbow"]);
    expect(names("Viper Cap")).toContain("Felt Cap");
    expect(baseTiers("Viper Cap").every((x) => defenceBase(x.name)![0] === 0 && defenceBase(x.name)![2] === 0)).toBe(true);
    expect(names("Sacral Quiver")).toEqual(["Sacral Quiver"]);
    expect(names("No Such Base")).toEqual([]);
    expect(names("Runeforged Viper Cap")).toEqual([]);
    // a starter base has no level in the data: it counts as level 1
    expect(baseTiers("Rattling Sceptre")).toContainEqual({ name: "Rattling Sceptre", level: 1 });
  });
  it("resolves magic item bases", () => {
    expect(resolveBase("Crackling Temple Maul of the Brute")).toBe("Temple Maul");
    expect(resolveBase("Sapphire Ring")).toBe("Sapphire Ring");
    expect(baseClass("Sapphire Ring")).toBe("Ring");
    expect(resolveBase("Nothing Like A Base")).toBeUndefined();
  });
  it("maps common mods to trade stat ids", () => {
    expect(tradeStats["# to maximum Life"]?.explicit).toMatch(/^explicit\.stat_/);
    expect(tradeStats["#% increased Movement Speed"]?.explicit).toMatch(/^explicit\.stat_/);
  });
  it("counts expected campaign bonuses for completed acts (tattoos aren't logged, so not counted)", () => {
    expect(campaignProgress(1)).toBeUndefined();
    expect(campaignProgress(3)?.expected).toBe(9);
    expect(campaignProgress(7)).toMatchObject({ expected: 26, received: 0, throughAct: "Act 6" }); // 1.0: six acts
  });
  it("matches real 1.0 log rewards to quests and names the missing ones", () => {
    // Two weapon-set books and the Spirit skull, as the log words them.
    const p = campaignProgress(2, ["2 Weapon Set Passive Skill Points", "+30 to Spirit", "2 Weapon Set Passive Skill Points"]);
    expect(p).toMatchObject({ expected: 5, received: 3, throughAct: "Act 1" });
    expect(p?.missing).toEqual(["Act 1: +10% Cold Resistance (Beira, Clearfell)", "Act 1: Bonus maximum Life (Candlemass, Ogham Manor)"]);
    expect(campaignProgress(2, ["+10% to Cold Resistance", "+20 to maximum Life"])?.missing).toHaveLength(3);
    // Ticked off by the player (the 1.0 log doesn't record stat rewards).
    const t = campaignProgress(2, ["2 Weapon Set Passive Skill Points"], ["Act 1: +10% Cold Resistance (Beira, Clearfell)"]);
    expect(t).toMatchObject({ received: 2 });
    expect(t?.missing).not.toContain("Act 1: +10% Cold Resistance (Beira, Clearfell)");
  });

  it("item sizes come from the picture links; base defences and crit from PoB", () => {
    expect(itemSize(undefined, "Crude Bow")).toEqual({ w: 2, h: 4 });
    expect(itemSize(undefined, "Iron Ring")).toEqual({ w: 1, h: 1 });
    expect(itemSize(undefined, "No Such Base")).toEqual({ w: 1, h: 1 });
    expect(defenceBase("Rusted Greathelm")).toEqual([29, 0, 0]);
    expect(weaponBase("Crude Bow")?.[5]).toBe(5);
  });
  it("finds pictures for PoB normal and magic items stored under their full name", () => {
    for (const n of ["Superior Crude Bow", "Hale Shabby Hood of the Seal", "Humming Suede Bracers of the Cloud", "Lesser Life Flask of the Wide"]) expect(itemIcon(undefined, n), n).toBeTruthy();
  });
});

describe("skills that hit with the shield or both weapons (PoB)", () => {
  it("shield skills: armour adds damage, the gem's level too; other skills have none", () => {
    // PoB at level 12, 18 and 318 armour on the shield: 6.1 and 14.7 average hit
    expect(shieldHit("Shield Charge", 12, 318, 0)! / shieldHit("Shield Charge", 12, 18, 0)!).toBeCloseTo(2.4, 1);
    expect(shieldHit("Shield Throw", 12, 0, 300)).toBeGreaterThan(shieldHit("Shield Throw", 12, 0, 0)!);
    expect(shieldHit("Shield Wall", 20, 100, 0)).toBeGreaterThan(shieldHit("Shield Wall", 12, 100, 0)!);
    expect(shieldHit("Ice Shot", 12, 100, 100)).toBeUndefined();
  });
  it("second weapon: more for some skills, nothing for most, unknown skills and spears", () => {
    expect(dualWield("Earthquake")).toBeGreaterThan(1.3);
    expect(dualWield("Cyclone")).toBeLessThan(0.8);
    for (const s of ["Mace Strike", "Lightning Spear", "Ice Shot", "No Such Skill"]) expect(dualWield(s)).toBe(1);
    expect(skillWeapons("Lightning Spear")).toEqual(["Spear"]);
  });
});
