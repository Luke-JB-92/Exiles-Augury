// Maxroll guides that differ from the usual export: no level ranges, weapon sets, uniques in odd slots. Made-up files, so this always runs.
import { describe, expect, it } from "vitest";
import { itemVerdict, makeMod, maxrollStageBuild, maxrollStageLevels, parseMaxrollBuild, rank, type Build, type Item } from "@exile-sherpa/core";
import * as D from "@exile-sherpa/data";
import { Engine, emptyPersisted } from "../apps/desktop/src/main/engine";

const ctx = { gemName: D.gemName, resolveBase: D.resolveBase, ascendancy: D.ascendancyById, passiveNode: D.passiveNode, passiveName: (n: number) => D.treeNode(n)?.name, skillTags: D.skillTags };
const gem = (name: string) => `Metadata/Items/Gems/SkillGem${name}`;
interface Opts { from?: number; skills?: string[]; passives?: object[]; slots?: object[]; link?: string; description?: string }
const text = (name: string, o: Opts = {}) => {
  const level_interval = [o.from ?? 0, 100];
  return JSON.stringify({
    name, link: o.link ?? "https://example.com/a", description: o.description ?? "", ascendancy: "Huntress1",
    passives: (o.passives ?? [{ id: "projectiles15" }]).map((p) => ({ level_interval, ...p })),
    skills: (o.skills ?? []).map((s) => ({ id: gem(s), level_interval })),
    inventory_slots: (o.slots ?? []).map((s) => ({ slot_x: 0, slot_y: 0, level_interval, ...s })),
  });
};
const file = (name: string, o?: Opts) => parseMaxrollBuild(text(name, o));
const stage = (name: string, o?: Opts) => maxrollStageBuild(file(name, o), 60, ctx);
const item = (rarity: Item["rarity"], baseType: string, name?: string, mods: string[] = []): Item => ({ rarity, baseType, name, properties: {}, mods: mods.map((m) => makeMod(m, "explicit")), corrupted: false, unidentified: false });
const judge = (i: Item, stageBuild: Build, items: Build["items"]) =>
  itemVerdict(i, {
    stageBuild, character: { ...stageBuild, level: 60, items, stats: { life: 1500 } }, baseClass: D.baseClass(i.baseType), weaponBase: D.weaponBase, defenceBase: D.defenceBase, armourExtra: D.armourExtra,
    flaskBase: D.flaskBase, skillWeapons: D.skillWeapons, skillTags: D.skillTags, skillDamage: D.skillDamage, skillConvert: D.skillConvert, shieldHit: D.shieldHit, dualWield: D.dualWield, classOf: D.baseClass,
  });

describe("Maxroll stages without levels", () => {
  it("take the start level from the stage names", () => {
    const at = (...stages: string[]) => maxrollStageLevels(stages.map((s) => file(`Guide - ${s}`)));
    expect(at("Endgame", "Level 1-22", "Big Campaign")).toEqual([65, 1, 22]);
    expect(at("Campaign", "Mapping", "Endgame")).toEqual([1, 65, 80]);
    expect(at("Sand version", "Level 1-41")).toEqual([65, 1]);
    expect(at("Endgame")).toEqual([1]);
    expect(maxrollStageLevels([file("G - Level 1-41"), file("G - Swap", { from: 41 })])).toEqual([1, 41]); // a level in the file wins
  });
  it("the engine picks the stage by level, whatever the file order, and takes one guide at a time", () => {
    const e = new Engine(emptyPersisted(), { save: () => {}, emit: () => {} });
    e.importBuilds([
      { name: "a", text: text("G - Endgame") },
      { name: "b", text: text("G - Level 1-22") },
      { name: "c", text: text("Other - Campaign", { link: "https://example.com/b" }) },
    ]);
    const v = e.view();
    expect(v.guide.stages.map((s) => `${s.level} ${s.label}`)).toEqual(["1 Level 1-22", "65 Endgame"]);
    expect(v.stage?.label).toBe("Level 1-22");
    expect(v.errors.at(-1)).toContain('Only "G" was imported');
  });
  it("keeps a level the player typed in, after a restart and a later import", () => {
    const p = emptyPersisted();
    const io = { save: () => {}, emit: () => {} };
    new Engine(p, io).importBuilds([{ name: "a", text: text("G - Endgame") }, { name: "b", text: text("G - Level 1-22") }]);
    p.guide.stages[0].level = 72;
    const e = new Engine(p, io);
    e.importBuilds([{ name: "c", text: text("G - Big Campaign") }]);
    expect(e.view().guide.stages.map((s) => `${s.level} ${s.label}`)).toEqual(["1 Level 1-22", "22 Big Campaign", "72 Endgame"]);
  });
});

describe("Maxroll main skill", () => {
  it("is the damage skill the guide is about, not the first gem listed", () => {
    expect(stage("Eviscerate guide - Late", { skills: ["Engage", "Eviscerate", "InfernalCry"] }).mainSkill).toBe("Eviscerate");
    expect(stage("Some guide - Late", { skills: ["InfernalCry", "Sunder", "LightningSpear"], description: "<s>{Use <rgb(1, 2, 3)>{Lightning Spear}, then Sunder}" }).mainSkill).toBe("Lightning Spear");
    expect(stage("Some guide - Late", { skills: ["InfernalCry", "HeraldOfAsh", "Sunder"] }).mainSkill).toBe("Sunder");
    expect(stage("Some guide - Late", { skills: ["InfernalCry"] }).mainSkill).toBe("Infernal Cry");
  });
  it("Spectres are minions", () => expect(D.skillTags("Spectre")).toContain("minion"));
});

describe("Maxroll passives and weapon sets", () => {
  it("passives are named by the tree and say which weapon set they belong to", () => {
    const b = stage("G - A", { passives: [{ id: "projectiles15", additional_text: "Next node: Skill Speed" }, { id: "evasion31", weapon_set: 2 }] });
    expect(b.passiveSteps!.map((s) => [s.name, s.set])).toEqual([["Projectile Damage", undefined], ["Escape Velocity", 2]]);
    const character: Build = { ...b, level: 10, passives: [b.passiveSteps![0].node!] };
    const st = { id: "s", label: "A", level: 1, code: "", source: "maxroll" as const };
    expect(rank({ character, stage: st, stageBuild: b, tree: D.treeInfo, tradeStats: D.tradeStats, league: "Standard" }).activities).toContainEqual(expect.objectContaining({ note: "next: Escape Velocity, weapon set 2" }));
  });
  it("a stage with fewer passives than you have doesn't ask for a refund", () => {
    const b = stage("G - A", { passives: [{ id: "projectiles15" }] });
    const character: Build = { ...b, level: 60, passives: [...b.passives, 900001, 900002, 900003, 900004] };
    const st = { id: "s", label: "A", level: 1, code: "", source: "maxroll" as const };
    expect(rank({ character, stage: st, stageBuild: b, tree: D.treeInfo, tradeStats: D.tradeStats, league: "Standard" }).activities.filter((a) => /Refund/.test(a.title))).toEqual([]);
  });
  const spear = { inventory_id: "Weapon1", additional_text: "Seaglass Spear" };
  const b = stage("Lightning Spear - A", {
    skills: ["LightningSpear"],
    slots: [
      spear,
      { inventory_id: "Offhand1", unique_name: "Sacred Flame", additional_text: "Shrine Sceptre" },
      { inventory_id: "Weapon2", unique_name: "The Flame of Hope", additional_text: "Tribal Bow" },
      { inventory_id: "Weapon3", additional_text: "Changeling Talisman" },
    ],
  });
  const worn = { "Weapon 1": item("Rare", "Seaglass Spear") };
  it("the guide's unique off-hand is an upgrade, though the main skill can't attack with it", () => {
    const v = judge(item("Unique", "Shrine Sceptre", "Sacred Flame"), b, worn);
    expect(v).toMatchObject({ verdict: "Equip", slot: "Weapon 2" });
    expect(v.reasons.join()).not.toContain("can't use");
    expect(judge(item("Unique", "Shrine Sceptre", "Another Sceptre"), b, worn).verdict).toBe("Disenchant");
  });
  it("items for the guide's other weapon sets are kept", () => {
    expect(judge(item("Unique", "Tribal Bow", "The Flame of Hope"), b, worn).headline).toBe("KEEP: for your weapon swap");
    expect(judge(item("Rare", "Changeling Talisman"), b, worn).headline).toBe("KEEP: for your weapon swap");
    expect(judge(item("Rare", "Tribal Bow"), b, worn).verdict).toBe("Disenchant");
  });
});
