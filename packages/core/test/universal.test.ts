// The verdict has to work for every class: each skill a player can use, every weapon type, and the passives that change gear.
import { describe, expect, it } from "vitest";
import { gearDoll, hasPassive, hasThirdRing, itemVerdict, modMaxima, parseItemText, slotsForItem, vendorSearch, type Build, type CraftData, type Item, type VerdictContext } from "../src/index.js";
import craftJson from "../../data/generated/crafting.json";
import gemsJson from "../../data/generated/gems.json";
import treeJson from "../../data/generated/tree.json";
import * as D from "../../data/src/index.js";
import { readFileSync } from "node:fs";

const MAX = modMaxima(craftJson as unknown as CraftData);
const gear = (baseType: string, mods: string[] = [], rarity = "Rare"): Item => ({
  ...parseItemText(`Rarity: ${rarity}\n${rarity === "Rare" ? "New Thing\n" : ""}${baseType}\n--------\nItem Level: 60\n--------\n${mods.join("\n")}\n`, { resolveBase: (n) => n }),
  baseType,
});
const build = (mainSkill: string | undefined, items: Record<string, Item> = {}, passives: number[] = [], stats: Build["stats"] = {}): Build => ({
  className: "X",
  level: 55,
  passives,
  skills: mainSkill ? [{ enabled: true, gems: [{ name: mainSkill, level: 12, quality: 0, enabled: true, support: false }] }] : [],
  stats: { life: 1500, mana: 400, fireRes: 75, coldRes: 75, lightningRes: 75, ...stats },
  statsFromPob: true,
  mainSkill,
  items,
}) as Build;
const verdict = (i: Item, character: Build) =>
  itemVerdict(i, {
    character, baseClass: D.baseClass(i.baseType), weaponBase: D.weaponBase, defenceBase: D.defenceBase, armourExtra: D.armourExtra, flaskBase: D.flaskBase, skillWeapons: D.skillWeapons,
    skillTags: D.skillTags, skillDamage: D.skillDamage, skillConvert: D.skillConvert, shieldHit: D.shieldHit, dualWield: D.dualWield, classOf: D.baseClass, modMax: (t) => MAX[t], resShift: 0,
  } as VerdictContext);
/** The best base of a type for a level 55 character. */
const base = (type: string, ok: (b: string) => boolean = () => true) =>
  D.basesOfType(type).filter((n) => ok(n) && !/^Runeforged/.test(n) && (D.bases[n].level ?? 0) < 50).sort((a, b) => (D.bases[b].level ?? 0) - (D.bases[a].level ?? 0))[0];
const plain = (type: string) => gear(base(type));
const says = (i: Item, b: Build) => verdict(i, b).reasons.join(" | ");

describe("every skill", () => {
  const { gems, tags } = gemsJson as { gems: Record<string, string>; tags: Record<string, string[]> };
  const skills = [...new Set(Object.entries(gems).filter(([id]) => !/Support/.test(id)).map(([, n]) => n))].filter((n) => tags[n]?.length);
  const fails = (kind: string, check: (skill: string, weapon: string, v: (i: Item) => string) => string | undefined) =>
    skills.filter((s) => dealt(s) === kind).flatMap((s) => {
      const type = D.skillWeapons(s)?.find((x) => x !== "None");
      const unarmed = !type && !!D.skillWeapons(s)?.length;
      const weapon = base(type ?? (kind === "attack" ? "One Hand Mace" : "Wand"), (b) => kind !== "attack" || !!D.weaponBase(b));
      const ch = build(s, { ...(unarmed ? {} : { "Weapon 1": gear(weapon) }), "Ring 1": gear("Iron Ring"), "Ring 2": gear("Iron Ring"), Amulet: gear("Crimson Amulet") });
      const bad = check(s, unarmed ? "" : weapon, (i) => verdict(i, ch).verdict);
      return bad ? [`${s}: ${bad}`] : [];
    });
  const dealt = (s: string) => (tags[s].includes("minion") ? "minion" : tags[s].includes("attack") ? "attack" : tags[s].includes("spell") ? "spell" : "none");

  it("attacks: weapon damage and added damage on rings count", () => {
    expect(skills.length).toBeGreaterThan(500);
    expect(
      fails("attack", (s, w, v) => {
        if (v(gear("Iron Ring", ["Adds 10 to 20 Fire Damage to Attacks"])) !== "Equip") return "added damage ring";
        // skills that hit with the shield get nothing from the weapon
        if (w && D.shieldHit(s, 1, 0, 0) === undefined && v(gear(w, ["80% increased Physical Damage"])) !== "Equip") return "better weapon";
      }),
    ).toEqual([]);
  });
  it("spells: spell damage and levels count, added attack damage doesn't", () => {
    expect(
      fails("spell", (s, w, v) => {
        if (D.skillWeapons(s)?.length) return; // a buff for weapon attacks
        if (!D.weaponBase(w) && v(gear(w, ["60% increased Spell Damage"])) !== "Equip") return "spell damage";
        const grows = D.skillDamage(s, 14) !== D.skillDamage(s, 12) || D.skillDamage(s, 12) === undefined;
        if (grows && v(gear("Crimson Amulet", ["+2 to Level of all Spell Skills"])) !== "Equip") return "spell levels";
        if (!D.weaponBase(w) && v(gear("Iron Ring", ["Adds 10 to 20 Fire Damage to Attacks"])) === "Equip") return "attack ring is an upgrade";
      }),
    ).toEqual([]);
  });
  it("minions: minion damage and levels count, the player's own damage doesn't", () => {
    expect(
      fails("minion", (_s, w, v) => {
        if (v(gear(w, ["Minions deal 50% increased Damage"])) !== "Equip") return "minion damage";
        if (v(gear("Crimson Amulet", ["+2 to Level of all Minion Skills"])) !== "Equip") return "minion levels";
        if (!tagsOf(_s).includes("attack") && v(gear("Iron Ring", ["Adds 10 to 20 Fire Damage to Attacks"])) === "Equip") return "attack ring is an upgrade";
      }),
    ).toEqual([]);
  });
  const tagsOf = (s: string) => tags[s];
});

describe("every slot", () => {
  it("each kind of gear is compared with a slot", () => {
    const apart = ["Jewel", "Transcendent Limb", "Prospero's Coin", "Fishing Rod"];
    const types = [...new Set(Object.values(D.bases).map((b) => b.type))].filter((t) => !apart.includes(t));
    expect(types.filter((t) => !slotsForItem({ itemClass: undefined, baseType: "" }, t).length)).toEqual([]);
    expect(verdict(gear("Guarding Arm"), build(undefined)).verdict).toBe("Keep");
  });
  it("a trap weapon is judged by its damage and takes both hands", () => {
    const ch = build("Fire Trap", { "Weapon 1": plain("Trap") });
    expect(verdict(gear(base("Trap"), ["80% increased Physical Damage"]), ch).headline).toBe("UPGRADE: Weapon 1");
  });
  it("a third ring slot (Ritualist) is used, and shown", () => {
    const rings = { "Ring 1": gear("Iron Ring", ["+90 to maximum Life"]), "Ring 2": gear("Iron Ring", ["+90 to maximum Life"]) };
    const ring = gear("Iron Ring", ["+40 to maximum Life"]);
    const ritualist = build("Lightning Spear", rings, [34785]);
    expect(verdict(ring, build("Lightning Spear", rings)).verdict).not.toBe("Equip");
    expect(verdict(ring, ritualist).headline).toBe("UPGRADE: Ring 3");
    expect(hasThirdRing(ritualist)).toBe(true);
    expect(gearDoll({ character: ritualist, stageBuild: ritualist } as never, [], []).some((d) => d.slot === "Ring 3")).toBe(true);
  });
});

describe("energy shield and ward are a pool like life", () => {
  const robe = base("Body Armour", (b) => D.bases[b].subType === "Energy Shield");
  const shield = gear(robe, ["80% increased Energy Shield"]);
  const life = gear(robe, ["+60 to maximum Life"]);
  it("a lot of energy shield beats a little life, more so with the tree's bonus", () => {
    const tree = { energyShield: 600 }; // the gear shows far less: the tree's "% increased" scales it
    expect(verdict(shield, build("Fireball", { "Body Armour": life }, [], tree)).verdict).toBe("Equip");
    expect(verdict(life, build("Fireball", { "Body Armour": shield }, [], tree)).verdict).not.toBe("Equip");
  });
  it("runic ward on a runeforged base counts and is named", () => {
    const [plainBase] = D.basesOfType("Helmet").filter((b) => (D.defenceBase(`Runeforged ${b}`) as number[] | undefined)?.[3]);
    expect(says(gear(`Runeforged ${plainBase}`, ["+10 to Strength"]), build("Fireball", { Helmet: gear(plainBase) }))).toContain("runic ward");
    const copied = parseItemText(`Item Class: Helmets\nRarity: Rare\nNew Thing\nRuneforged ${plainBase}\n--------\nArmour: 80\nRunic Ward: 90\n--------\nItem Level: 60\n--------\n+10 to Strength\n`, { resolveBase: () => `Runeforged ${plainBase}` });
    expect(says(copied, build("Fireball", { Helmet: gear(plainBase) }))).toContain("adds 90 runic ward");
  });
});

describe("passives that change gear", () => {
  it("the node ids are still right in PoB's tree", () => {
    const src = readFileSync(new URL("../src/passives.ts", import.meta.url), "utf8");
    const ids = [...src.matchAll(/(?:"([^"]+)"|(\w+)): (\d+)/g)].map((m) => [m[1] ?? m[2], m[3]]);
    const names = (treeJson as unknown as { notables: Record<string, string> }).notables;
    expect(ids.length).toBeGreaterThan(30);
    expect(ids.filter(([name, id]) => names[id] !== name)).toEqual([]);
  });
  it("what can't be worn is never an upgrade", () => {
    const body = base("Body Armour");
    expect(says(gear(body, ["+150 to maximum Life"]), build("Earthquake", {}, [9988]))).toContain("only wear a Normal body armour");
    expect(verdict(gear(body, [], "Normal"), build("Earthquake", {}, [9988])).verdict).toBe("Equip");
    expect(says(plain("Staff"), build("Ice Strike", {}, [64601]))).toContain("both hands empty");
    expect(says(plain("One Hand Mace"), build("Explosive Concoction"))).toContain("needs an empty main hand");
  });
  it("off-hand items some passives allow with a two-handed weapon", () => {
    const pairs: [string, string, string, number][] = [["Lightning Arrow", "Bow", "Wand", 55208], ["Maul", "Talisman", "Sceptre", 61942], ["Fireball", "Staff", "Focus", 20701]];
    for (const [skill, two, off, node] of pairs) {
      const hands = { "Weapon 1": plain(two) };
      const i = gear(base(off), ["+60 to maximum Mana", "+30 to Intelligence"]);
      expect(verdict(i, build(skill, hands)).verdict, `${off} without it`).not.toBe("Equip");
      expect(verdict(i, build(skill, hands, [node])).headline, `${off} with it`).toBe("UPGRADE: Weapon 2");
      // and a better two-handed weapon doesn't push it out
      expect(says(gear(base(two), ["+50 to maximum Life"]), build(skill, { ...hands, "Weapon 2": i }, [node]))).not.toContain("Needs both hands");
    }
    expect(says(plain("Two Hand Mace"), build("Explosive Grenade", {}, [33420]))).not.toContain("can't use");
  });
  it("stats a keystone moves, kills or swaps", () => {
    const belt = (m: string) => gear(base("Belt"), [m]);
    const better = (a: string, b: string, node: number) => verdict(belt(a), build("Fireball", { Belt: belt(b) }, [node])).verdict === "Equip";
    expect(better("+80 to maximum Mana", "+50 to maximum Life", 0)).toBe(false);
    expect(better("+80 to maximum Mana", "+50 to maximum Life", 45918)).toBe(true); // Mind Over Matter
    expect(better("+80 to maximum Energy Shield", "+60 to maximum Mana", 0)).toBe(true);
    expect(better("+80 to maximum Energy Shield", "+60 to maximum Mana", 57513)).toBe(false); // Eldritch Battery
    expect(says(belt("10 Life Regeneration per second"), build("Fireball", {}, [33369]))).toContain("Useless with Vaal Pact");
    expect(says(gear("Crimson Amulet", ["+30 to Spirit"]), build("Fireball", {}, [14793]))).toContain("Useless with Embrace the Night");
    expect(says(gear("Crimson Amulet", ["+90 to maximum Life"]), build("Raise Zombie", {}, [39935]))).toContain("your minions get this amulet's mods");
    // Avatar of Fire: only fire damage is left
    const ring = (el: string) => verdict(gear("Iron Ring", [`30% increased ${el} Damage`]), build("Ice Strike", { "Ring 1": gear("Iron Ring"), "Ring 2": gear("Iron Ring"), "Weapon 1": plain("Staff") }, [18684])).verdict;
    expect(ring("Fire")).toBe("Equip");
    expect(ring("Cold")).not.toBe("Equip");
  });
  it("flasks and charms that do nothing", () => {
    expect(says(gear("Lesser Life Flask", [], "Magic"), build("Fireball", {}, [33369]))).toContain("only leech recovers your life");
    expect(says(gear("Thawing Charm", [], "Magic"), build("Fireball", {}, [25100]))).toContain("can't use charms");
    expect(says(gear("Thawing Charm", [], "Magic"), build("Maul", {}, [16204]))).toContain("empty charm slot");
  });
  it("Chaos Inoculation: no life in the vendor search", () => {
    expect(hasPassive(build("Fireball", {}, [56349]), "Chaos Inoculation")).toBe(true);
    expect(vendorSearch([], undefined, false).levelling).not.toContain("life");
    expect(vendorSearch([]).levelling).toContain("life");
  });
});
