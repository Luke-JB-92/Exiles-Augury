import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evaluateFilter, parseFilter } from "../src/filterEval.js";
import { DEFAULT_FILTER_RULES, filterBands, filterFileName, lootFilterBlocks, lootFilterFile, lootFilterRules, composeByArea, neverSinkVersion, compareVersions, type Build, type Guide, type Item } from "../src/index.js";

const item = (baseType: string, rarity: Item["rarity"] = "Rare") => ({ baseType, rarity, mods: [] }) as unknown as Item;
const build = (items: Record<string, Item>, mainSkill?: string, gemLevel = 0) =>
  ({ items, mainSkill, skills: gemLevel ? [{ enabled: true, gems: [{ name: mainSkill, level: gemLevel, enabled: true, support: false }] }] : [] }) as unknown as Build;
const BOWS = [["Warden Bow", 11], ["Protector Bow", 48], ["Guardian Bow", 77], ["Better Bow", 80]].map(([name, level]) => ({ name, level }) as { name: string; level: number });
const data = {
  tiers: (b: string) => (BOWS.some((x) => x.name === b) ? BOWS : []),
  // Every name is a real base here except a unique's own name.
  classOf: (b: string) => ({ "Gemini Bow": "Bow", "Withered Wand": "Wand" })[b] ?? (b === "Hyrri's Ire" ? undefined : "Other"),
};
const stage = (id: string, level: number, source?: "maxroll") => ({ id, label: id, level, code: "", source });

describe("loot filter", () => {
  it("bands: PoB stages run up to their level, one stage from area 65 on (the current one)", () => {
    const g: Guide = { name: "g", stages: [stage("a", 30), stage("b", 60), stage("c", 80), stage("d", 95)] };
    const b = filterBands(g);
    expect(b.map((x) => [x.stage.id, x.min, x.max])).toEqual([["a", 1, 30], ["b", 31, 60], ["c", 61, 64], ["c", 65, undefined]]);
    expect(filterBands(g, g.stages[3]).at(-1)).toMatchObject({ min: 65, stage: { id: "d" } });
  });
  it("bands: Maxroll stages start at their level", () => {
    const g: Guide = { name: "g", stages: [stage("a", 1, "maxroll"), stage("b", 20, "maxroll"), stage("c", 70, "maxroll")] };
    expect(filterBands(g).map((x) => [x.stage.id, x.min, x.max])).toEqual([["a", 1, 19], ["b", 20, 64], ["b", 65, undefined]]);
    expect(filterBands(g, g.stages[2]).at(-1)?.stage.id).toBe("c");
  });
  it("blocks: guide bases and jewel colour, never a whole item class", () => {
    const b = build({ "Body Armour": item("Silk Robe"), Helmet: item("Wrapped Cap"), Gloves: item("Skull Gloves", "Unique"), "Weapon 1": item("Gemini Bow") }, "Ice Shot");
    const out = lootFilterBlocks([{ label: "Act 2", min: 15, max: 30, build: b, jewel: "Sapphire" }], DEFAULT_FILTER_RULES, data);
    expect(out).toContain('BaseType == "Silk Robe" "Wrapped Cap" "Gemini Bow"');
    expect(out).not.toMatch(/Rarity Normal Magic Rare\n\tBaseType == [^\n]*Skull Gloves/);
    expect(out).not.toMatch(/Class == "(Body Armours|Gloves|Bows)"/);
    expect(out).toContain("AreaLevel >= 15\n\tAreaLevel <= 30");
    expect(out).toContain('BaseType == "Sapphire"');
    expect(out).not.toMatch(/^Hide/m);
  });
  it("blocks: other tiers of a guide base, each only until the next one drops", () => {
    const b = build({ "Weapon 1": item("Guardian Bow") });
    const areas = (min: number, max?: number) =>
      lootFilterRules({ label: "x", min, max, build: b }, DEFAULT_FILTER_RULES, data).filter((r) => r.rule === "craftBases").map((r) => [r.example.name, ...r.area!]);
    expect(areas(1, 64)).toEqual([["Warden Bow", 11, 47], ["Protector Bow", 48, 64]]);
    expect(areas(65)).toEqual([["Protector Bow", 65, 76], ["Better Bow", 80, Infinity]]);
    const out = lootFilterBlocks([{ label: "Maps", min: 65, build: b }], { ...DEFAULT_FILTER_RULES, guideBases: false }, data);
    expect(out).toContain('lower tier of Guardian Bow, Maps (area 65-76)\n\tAreaLevel >= 65\n\tAreaLevel <= 76\n\tRarity Normal Magic Rare\n\tBaseType == "Protector Bow"');
    expect(lootFilterBlocks([{ label: "Maps", min: 65, build: b }], { ...DEFAULT_FILTER_RULES, craftBases: false }, data)).not.toContain("Protector Bow");
  });
  it("blocks: a guide base is gold until a better tier drops, then that one is green", () => {
    const b = build({ "Weapon 1": item("Protector Bow"), Helmet: item("Wrapped Cap") });
    const at = (min: number, max?: number, rules = DEFAULT_FILTER_RULES) => lootFilterRules({ label: "x", min, max, build: b }, rules, data).map((r) => [r.example.name, r.guide, ...r.area!]);
    expect(at(60)).toEqual([["Protector Bow", true, 60, 76], ["Wrapped Cap", true, 60, Infinity], ["Guardian Bow", false, 77, 79], ["Better Bow", false, 80, Infinity]]);
    expect(at(78, 79)).toEqual([["Wrapped Cap", true, 78, 79], ["Guardian Bow", false, 78, 79]]);
    // without the green rule nothing takes over, so the guide's own stays
    expect(at(78, 79, { ...DEFAULT_FILTER_RULES, craftBases: false })).toEqual([["Protector Bow", true, 78, 79]]);
    expect(lootFilterBlocks([{ label: "Maps", min: 65, build: b }], DEFAULT_FILTER_RULES, data)).toContain('better tier of Protector Bow, Maps (area 80+)\n\tAreaLevel >= 80\n\tRarity');
  });
  it("blocks: unique bases, flasks and charms, uncut gems at the main skill's level, runes", () => {
    const b = build({ Gloves: item("Skull Gloves", "Unique"), "Flask 1": item("Medium Life Flask", "Magic"), "Charm 1": item("Thawing Charm", "Normal") }, "Ice Shot", 11);
    const out = lootFilterBlocks([{ label: "Act 2", min: 15, max: 30, build: b, runes: ["Storm Rune", "Storm Rune", "Iron Rune"] }], DEFAULT_FILTER_RULES, data);
    expect(out).toMatch(/Rarity Unique\n\tBaseType == "Skull Gloves"/);
    expect(out).toContain('BaseType == "Medium Life Flask" "Thawing Charm"');
    expect(out).toContain('BaseType == "Uncut Skill Gem"\n\tGemLevel >= 11');
    expect(out).toContain('Class == "Augment"\n\tBaseType == "Storm Rune" "Iron Rune"');
  });
  it("blocks: skip names that aren't real bases (a guide giving a unique's own name)", () => {
    const b = build({ "Body Armour": item("Hyrri's Ire", "Unique"), Helmet: item("Hyrri's Ire"), Gloves: item("Skull Gloves", "Unique") });
    const out = lootFilterBlocks([{ label: "Maps", min: 65, build: b }], DEFAULT_FILTER_RULES, data);
    expect(out).not.toContain("Hyrri's Ire");
    expect(out).toMatch(/Rarity Unique\n\tBaseType == "Skull Gloves"/);
  });
  it("rules: preview examples come from the guide, gold for what it names", () => {
    const b = build({ "Body Armour": item("Silk Robe"), Belt: item("Heavy Belt", "Unique") }, "Ice Shot", 9);
    const r = lootFilterRules({ label: "x", min: 1, max: 30, build: b, runes: ["Storm Rune"] }, DEFAULT_FILTER_RULES, data);
    expect(r.map((x) => [x.rule, x.example.name, x.example.kind, x.guide])).toEqual([
      ["guideBases", "Silk Robe", "Rare", true],
      ["uniques", "Heavy Belt", "Unique", true],
      ["gems", "Uncut Skill Gem (Level 9)", "Gem", false],
      ["runes", "Storm Rune", "Currency", false],
    ]);
  });
  it("gems, runes, uniques: keep the base filter's beam and sound, split where they change", () => {
    const base = parseFilter(`Show
\tGemLevel >= 18
\tBaseType "Uncut Skill Gem"
\tPlayEffect Red
\tCustomAlertSound "drop.mp3" 200
Show
\tRarity Unique
\tPlayAlertSound 3 300
\tPlayEffect Brown`);
    const b = build({ Belt: item("Heavy Belt", "Unique") }, "Ice Shot", 16);
    const blocks = lootFilterBlocks([{ label: "x", min: 1, max: 30, build: b, runes: ["Storm Rune"] }], DEFAULT_FILTER_RULES, data, base);
    const gems = blocks.split("\n\n").filter((x) => x.includes("Uncut Skill Gem"));
    expect(gems).toHaveLength(2);
    expect(gems[0]).toMatch(/level 16-17,[^]*GemLevel >= 16\n\tGemLevel <= 17\n[^]*MinimapIcon 2 Green Circle$/);
    expect(gems[1]).toMatch(/level 18\+,[^]*GemLevel >= 18\n[^]*\tPlayEffect Red\n\tCustomAlertSound "drop.mp3" 200$/);
    // the guide's own gold beam stays; only the sound comes from the base filter
    expect(blocks).toMatch(/BaseType == "Heavy Belt"[^]*PlayEffect Yellow[^]*PlayAlertSound 3 300/);
    expect(blocks).not.toContain("PlayEffect Brown");
  });
  it("composeByArea: ranges per part, impossible blocks and comments dropped, equal neighbours merged", () => {
    const a = "# head\nShow # all\n\tRarity Rare\n#\tcommented\n\nShow # maps\n\tAreaLevel >= 65\n\tSetFontSize 40\n#Show # off\n#\tRarity Normal";
    const b = "Hide # strict\n\tRarity Normal\nShow # campaign\n\tAreaLevel <= 64";
    expect(composeByArea([{ text: a, label: "A", min: 1, max: 64 }, { text: a, label: "A", min: 65 }])).toBe(a);
    const out = composeByArea([{ text: a, label: "Regular", min: 1, max: 64 }, { text: b, label: "Strict", min: 65 }]);
    expect(out).toContain("Show # all\n\tAreaLevel <= 64\n\tRarity Rare\n");
    expect(out).not.toContain("Show # maps"); // AreaLevel >= 65 can't match in 1-64
    expect(out).not.toContain("commented");
    expect(out).toContain("# Strict, area 65+");
    expect(out).toContain("Hide # strict\n\tAreaLevel >= 65\n\tRarity Normal");
    expect(out).not.toContain("Show # campaign");
    // parses and evaluates as one filter
    const f = parseFilter(out);
    expect(evaluateFilter(f, { class: "Rings", baseType: "Iron Ring", rarity: "Normal", areaLevel: 70 }).shown).toBe(false);
    expect(evaluateFilter(f, { class: "Rings", baseType: "Iron Ring", rarity: "Normal", areaLevel: 20 }).shown).toBe(true);
  });
  it("neverSinkVersion accepts only a whole NeverSink filter of the right strictness", () => {
    const ns = readFileSync(join(__dirname, "../../../apps/desktop/src/main/neversink-strict.filter.txt"), "utf8");
    expect(neverSinkVersion(ns, "strict")).toMatch(/^\d+\.\d+/);
    expect(neverSinkVersion(ns, "regular")).toBeUndefined();
    expect(neverSinkVersion(ns.slice(0, 90_000), "strict")).toBeUndefined();
    expect(neverSinkVersion("<html>404: Not Found</html>", "strict")).toBeUndefined();
    expect([compareVersions("1.0.10", "1.0.9"), compareVersions("1.0.1a", "1.0.1b"), compareVersions("1.0.1", "1.0.1")]).toEqual([1, -1, 0]);
  });
  it("file names: one per guide, safe for Windows, never a path", () => {
    expect(filterFileName("aer0's Ice Shot Deadeye")).toBe("ExilesAugury - aer0's Ice Shot Deadeye.filter");
    expect(filterFileName('..\\..\\a/b: "c"?\n')).toBe("ExilesAugury - .. .. a b c.filter");
    expect(filterFileName(" ... ")).toBe("ExilesAugury.filter");
    expect(filterFileName("x".repeat(200)).length).toBeLessThan(90);
  });
  it("file: Augury's blocks go above the base filter", () => {
    const f = lootFilterFile("Show # x", "Show # base", "guide");
    expect(f.indexOf("Show # x")).toBeLessThan(f.indexOf("Show # base"));
  });
});
