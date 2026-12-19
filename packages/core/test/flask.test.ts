import { describe, expect, it } from "vitest";
import { itemVerdict, parseItemText, parsePobCode, type Build, type Item } from "../src/index.js";
import { flaskBase } from "../../data/src/index.js";
import basesJson from "../../data/generated/bases.json";
import { fixture } from "./helpers.js";

const bases = (basesJson as { bases: Record<string, { type: string; subType?: string; f?: number[] }> }).bases;
const base = parsePobCode(fixture("pob/character.txt"));
const item = (cls: string, baseType: string, mods: string[], q = 0) =>
  parseItemText(`Item Class: ${cls}\nRarity: Magic\n${baseType}\n--------\n${q ? `Quality: +${q}% (augmented)\n--------\n` : ""}Item Level: 30\n--------\n${mods.join("\n")}\n`, { resolveBase: () => baseType });
const wearing = (items: Record<string, Item>): Build => ({ ...base, items: { ...Object.fromEntries(Object.entries(base.items).filter(([s]) => !/^(Flask|Charm)/.test(s))), ...items } });
const judge = (it: Item, ch: Build, gd?: Build) => itemVerdict(it, { character: ch, stageBuild: gd, baseClass: bases[it.baseType].type, flaskBase });

describe("flasks", () => {
  const old = item("Life Flasks", "Medium Life Flask", []);
  it("more life per use is an upgrade to Flask 1, with the numbers", () => {
    const v = judge(item("Life Flasks", "Greater Life Flask", ["40% increased Amount Recovered"]), wearing({ "Flask 1": old }));
    expect(v.verdict).toBe("Equip");
    expect(v.slot).toBe("Flask 1");
    expect(v.reasons[0]).toMatch(/^\+ recovers \d+ life per use \(yours \d+\)$/);
  });
  it("a mana flask goes to Flask 2; fewer uses for the same amount is not an upgrade", () => {
    expect(judge(item("Mana Flasks", "Medium Mana Flask", []), wearing({ "Flask 1": old })).slot).toBe("Flask 2");
    const v = judge(item("Life Flasks", "Medium Life Flask", ["40% increased Charges per use"]), wearing({ "Flask 1": old }));
    expect(v.verdict).not.toBe("Equip");
    expect(v.reasons.join("\n")).toContain("- charges for 4.6 uses (yours 6.5)");
  });
  it("a mod the guide's flask has tips a close call", () => {
    const instant = item("Life Flasks", "Medium Life Flask", ["20% of Recovery applied Instantly"]);
    const guide = wearing({ "Flask 1": instant });
    expect(judge(instant, wearing({ "Flask 1": old }), guide).reasons).toContain("+ your guide's has this mod too: 20% of Recovery applied Instantly");
  });
});

describe("charms", () => {
  const golden = item("Charms", "Golden Charm", []);
  it("empty slot: any charm fills it", () => {
    expect(judge(item("Charms", "Stone Charm", []), wearing({})).reasons[0]).toBe("+ fills your empty charm slot (stun)");
  });
  it("no guide charms: the general order decides (freeze beats rarity)", () => {
    const v = judge(item("Charms", "Thawing Charm", []), wearing({ "Charm 1": golden }));
    expect(v.verdict).toBe("Equip");
    expect(v.reasons[0]).toBe("+ Thawing Charm (freeze) is generally more useful than your Golden Charm");
    expect(judge(golden, wearing({ "Charm 1": item("Charms", "Thawing Charm", []) })).verdict).not.toBe("Equip");
  });
  it("the guide's charm types win over the general order", () => {
    const guide = wearing({ "Charm 1": golden });
    expect(judge(golden, wearing({ "Charm 1": item("Charms", "Thawing Charm", []) }), guide).verdict).toBe("Equip");
  });
  it("same type: compared on duration and uses", () => {
    const v = judge(item("Charms", "Thawing Charm", ["30% increased Duration"]), wearing({ "Charm 1": item("Charms", "Thawing Charm", []) }));
    expect(v.verdict).toBe("Equip");
    expect(v.reasons[0]).toBe("+ lasts 3.9s (yours 3.0s)");
  });
  it("Lukas's Silver Charm: small mana and charge chance beat a plain one", () => {
    const v = judge(item("Charms", "Silver Charm", ["Recover 22 Mana when Used", "35% Chance to gain a charge when you kill an enemy"]), wearing({ "Charm 1": item("Charms", "Silver Charm", []) }));
    expect(v.headline).toBe("UPGRADE: Charm 1");
    expect(v.reasons).toEqual(["+ recovers 22 mana when used (yours 0)", "+ refills faster: about +35% charges (yours +0%)"]);
  });
  it("the game's own text: trigger line and help text are no affixes", () => {
    const text = (h: boolean) => ["Item Class: Charms", "Rarity: Magic", "Silver Charm of the Surgeon", "--------", "Lasts 3 Seconds", "Consumes 20 of 40 Charges on use", "Currently has 0 Charges", "Your speed is unaffected by Slows", "--------", "Requires: Level 36", "--------", "Item Level: 51", "--------", ...(h ? ["{ Implicit Modifier }"] : []), "Used when you are affected by a Slow", "--------", ...(h ? ['{ Suffix Modifier "of the Surgeon" (Tier: 1) }'] : []), "35% Chance to gain a charge when you kill an enemy", "--------", "Used automatically when condition is met. Can only hold charges while in belt. Refill at Wells or by killing monsters."].join("\r\n");
    for (const h of [true, false]) {
      const it = parseItemText(text(h), { resolveBase: () => "Silver Charm" });
      expect(it.mods.map((m) => m.kind)).toEqual(["implicit", "explicit"]);
      expect(judge(it, wearing({ "Charm 1": item("Charms", "Silver Charm", []) })).reasons).toEqual(["+ refills faster: about +35% charges (yours +0%)"]);
    }
  });
  it("a worn magic charm is known by its type, though PoB keeps its full name as the base", () => {
    const worn = { ...item("Charms", "Stone Charm", ["26% Chance to gain a charge when you kill an enemy"]), baseType: "Stone Charm of the Doctor" };
    expect(judge(item("Charms", "Stone Charm", []), wearing({ "Charm 1": worn })).verdict).toBe("Disenchant");
    expect(judge(golden, wearing({ "Charm 1": worn })).reasons).toContain("- your charms are generally more useful (Stone Charm)");
  });
  it("a guide charm with every slot full: KEEP; the guide's own unique: UPGRADE", () => {
    const stone = item("Charms", "Stone Charm", []);
    const axe = { ...item("Charms", "Silver Charm", []), rarity: "Unique" as const, name: "The Fall of the Axe" };
    const guide = wearing({ "Charm 1": stone, "Charm 2": axe });
    expect(judge(stone, wearing({ "Charm 1": item("Charms", "Silver Charm", []) }), guide).headline).toBe("KEEP: for your next charm slot");
    expect(judge(axe, wearing({ "Charm 1": item("Charms", "Silver Charm", []) }), guide).headline).toBe("UPGRADE: Charm 1");
  });
  it("effects nobody can score are named, not dropped", () => {
    const worn = { ...item("Charms", "Stone Charm", ["Gain 2 Frenzy Charges when used"]), rarity: "Unique" as const, name: "Odd Stone" };
    const v = judge(item("Charms", "Stone Charm", ["20% increased Duration"]), wearing({ "Charm 1": worn }));
    expect(v.reasons).toContain("- loses an effect that can't be scored, so decide yourself: Gain 2 Frenzy Charges when used");
  });
});

// Every affix that rolls on flasks and charms (PoB ModFlask.lua, ModCharm.lua), at its lowest tier.
const BOTH = ["23% increased Charges gained", "23% increased maximum Charges", "15% reduced Charges per use", "21% Chance to gain a charge when you kill an enemy", "Gains 0.15 Charges per Second"];
const CHARM = ["16% increased Duration", "Recover 16 Mana when Used", "Also grants 44 Guard"];
const FLASK = ["41% increased Recovery rate", "41% increased Amount Recovered", "20% of Recovery applied Instantly"];
describe("every useful affix beats a plain flask or charm", () => {
  const all = Object.entries(bases).filter(([, b]) => b.f);
  it.each(all.map(([n, b]) => [n, b] as const))("%s", (n, b) => {
    const charm = b.type === "Charm";
    const cls = charm ? "Charms" : `${b.subType} Flasks`;
    const slot = charm ? "Charm 1" : b.subType === "Mana" ? "Flask 2" : "Flask 1";
    const own = charm ? CHARM : [...FLASK, `51% more Recovery if used while on Low ${b.subType}`];
    for (const mod of [...BOTH, ...own]) {
      const v = judge(item(cls, n, [mod]), wearing({ [slot]: item(cls, n, []) }));
      expect(`${mod}: ${v.verdict}`).toBe(`${mod}: Equip`);
      expect(judge(item(cls, n, []), wearing({ [slot]: item(cls, n, [mod]) })).verdict).not.toBe("Equip");
    }
  });
});
