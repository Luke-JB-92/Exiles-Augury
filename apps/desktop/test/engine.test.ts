import { describe, it, expect, vi } from "vitest";
import { mkdtempSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { Engine, emptyPersisted, sanitizePersisted, type Persisted } from "../src/main/engine";
import { LogTail, resolveLogPath } from "../src/main/logTail";
import type { ViewState } from "../src/shared/types";
import { parsePobCode } from "@exile-sherpa/core";
import { passiveNode } from "@exile-sherpa/data";

const demo = (f: string) => readFileSync(join(__dirname, "../demo", f), "utf8");

function makeEngine(p: Persisted = emptyPersisted()) {
  const saved: Persisted[] = [];
  const views: ViewState[] = [];
  const opened: string[] = [];
  const e = new Engine(p, { save: (x) => saved.push(structuredClone(x)), emit: (v) => views.push(v), openUrl: (u) => opened.push(u) });
  return { e, saved, views, opened };
}

describe("desktop engine", () => {
  it("demo PoB guide -> gear doll and verdict history", () => {
    const { e } = makeEngine();
    [1, 2, 3].forEach((n) => e.useCode(demo(`guide-stage-${n}.txt`), "stage"));
    e.useCode(demo("character.txt"), "character");
    e.checkItem(demo("ring-upgrade.txt"));
    const v = e.view();
    const ring2 = v.doll?.find((d) => d.slot === "Ring 2");
    expect(ring2).toMatchObject({ state: "survival", short: "cold res, life" });
    expect(ring2?.bars[0]).toEqual({ label: "Cold resistance, total", vals: "61 of 75%", pct: 81 });
    expect(v.doll?.find((d) => d.slot === "Belt")).toMatchObject({ state: "mods", short: "Headhunter" });
    expect(v.recentVerdicts.map((x) => x.verdict)).toEqual(["Equip"]);
  });
  it("loot filter: one band per demo stage, off by default, rules follow the settings", () => {
    const { e } = makeEngine();
    expect(e.view().settings.lootFilter.enabled).toBe(false);
    expect(e.lootFilter()).toBeUndefined();
    [1, 2, 3].forEach((n) => e.useCode(demo(`guide-stage-${n}.txt`), "stage"));
    const f = e.lootFilter()!;
    expect(f.stages).toBeGreaterThan(1);
    expect(f.blocks).toMatch(/^Show # Exile's Augury: guide base,/);
    expect(f.blocks).toContain("AreaLevel >= 1");
    e.command({ type: "settings:update", settings: { lootFilter: { ...e.view().settings.lootFilter, guideBases: false } } });
    expect(e.lootFilter()!.blocks).not.toContain("guide base,");
  });
  it("loot filter looks: yours come first, the items list follows them at every stop", () => {
    const { e } = makeEngine();
    const ns = (f: string) => readFileSync(join(__dirname, `../src/main/neversink-${f}.filter.txt`), "utf8");
    e.bundledFilters = { regular: ns("regular"), semistrict: ns("semistrict"), strict: ns("strict"), verystrict: ns("verystrict") };
    [1, 2, 3].forEach((n) => e.useCode(demo(`guide-stage-${n}.txt`), "stage"));
    let t = performance.now();
    const before = e.view().lootFilter.items!;
    const ms = performance.now() - t;
    if (process.env.DUMP_PREVIEW) console.log(`items ${before.items.length}, looks ${before.looks.length}, ${ms.toFixed(0)} ms`);
    const row = (n: string) => e.view().lootFilter.items!.items.find((i) => i.name === n)!;
    expect(row("Divine Orb").at.every((i) => i >= 0)).toBe(true);
    expect(row("Orb of Transmutation").at).toContain(-1); // Very Strict in late maps
    const lf = e.view().settings.lootFilter;
    const style = { fontSize: 40, text: [10, 20, 30, 255] as [number, number, number, number], dropSound: true };
    e.command({ type: "settings:update", settings: { lootFilter: { ...lf, looks: { "Orb of Transmutation": { style }, "Divine Orb": { hide: true, style } } } } });
    expect(e.lootFilter()!.blocks).toMatch(/^Hide # You hid: Divine Orb\n\tBaseType == "Divine Orb"\n\nShow # Your look: Orb of Transmutation/);
    const v = e.view().lootFilter;
    expect(row("Divine Orb").at).toEqual([-1, -1, -1, -1]);
    expect(row("Orb of Transmutation").at.map((i) => v.items!.looks[i].by)).toEqual(["you", "you", "you", "you"]);
    expect(v.preview[3].drops.find((d) => d.name === "Orb of Transmutation")).toMatchObject({ shown: true, by: "you", style });
    // a state file with junk in looks
    e.command({ type: "settings:update", settings: { lootFilter: { ...lf, looks: "junk" as never } } });
    expect(e.view().settings.lootFilter.looks).toEqual({});
  });
  it("loot filter preview: drops run through Augury's blocks and the bundled base filter", () => {
    const { e } = makeEngine();
    const ns = (f: string) => readFileSync(join(__dirname, `../src/main/neversink-${f}.filter.txt`), "utf8");
    e.bundledFilters = { regular: ns("regular"), semistrict: ns("semistrict"), strict: ns("strict"), verystrict: ns("verystrict") };
    [1, 2, 3].forEach((n) => e.useCode(demo(`guide-stage-${n}.txt`), "stage"));
    const p = e.view().lootFilter.preview;
    if (process.env.DUMP_PREVIEW)
      for (const s of p) {
        console.log(`== ${s.label} area ${s.area} (${s.stage})`);
        for (const d of s.drops) console.log(` ${d.shown ? "show" : "HIDE"} ${d.by.padEnd(6)} ${(d.rule ?? "").padEnd(10)} ${d.kind.padEnd(8)} ${d.name.padEnd(30)} L${d.line} ${d.block.slice(0, 60)}`);
      }
    expect(p.map((s) => s.id)).toEqual(["early", "late", "maps", "lateMaps"]);
    const late = p[3].drops;
    // the guide's rules win over the base filter: the guide base shows gold even where the base filter would hide it
    expect(late.find((d) => d.rule === "guideBases")).toMatchObject({ shown: true, by: "augury", style: { border: [224, 184, 102, 255] } });
    // off-type normal armour in maps: hidden by NeverSink's hide layer
    expect(late.find((d) => !d.rule && d.kind === "Normal" && d.name !== "Waystone (Tier 15)" && !/Flask/.test(d.name))).toMatchObject({ shown: false, by: "base" });
    // late maps use NeverSink's Very Strict by default: plain currency is hidden there, but not in the campaign
    const transmute = (i: number) => p[i].drops.find((d) => d.name === "Orb of Transmutation")!.shown;
    expect([transmute(1), transmute(3)]).toEqual([true, false]);
    // before the guide's own bases can drop, their best lower tier is green
    expect(p.flatMap((s) => s.drops).find((d) => d.rule === "craftBases")).toMatchObject({ shown: true, by: "augury", style: { border: [124, 207, 128, 255] } });
    // the campaign has its own strictness; Very Strict hides plain gear there too
    const hidden = () => e.view().lootFilter.items!.items.filter((i) => i.at[1] < 0).length;
    const before = hidden();
    e.command({ type: "settings:update", settings: { lootFilter: { ...e.view().settings.lootFilter, campaign: "verystrict" } } });
    expect(hidden()).toBeGreaterThan(before + 200);
    // one file per guide; PoB guides share a name, so the class is added
    expect(e.view().lootFilter.file).toBe("ExilesAugury - My guide Deadeye.filter");
    e.command({ type: "guide:rename", name: "Ice: Shot" });
    expect(e.view().lootFilter.file).toBe("ExilesAugury - Ice Shot.filter");
  });
  it("clipboard PoB code -> choice -> guide stage / character -> ranked panels", () => {
    const { e, saved } = makeEngine();
    expect(e.onClipboard(demo("guide-stage-1.txt"))).toBe("pob");
    expect(e.view().pendingPob?.summary).toContain("Level 30 Deadeye");
    e.command({ type: "pob:use", as: "stage", label: "Leveling" });
    expect(e.view().pendingPob).toBeUndefined();
    e.onClipboard(demo("guide-stage-2.txt"));
    e.command({ type: "pob:use", as: "stage" });
    e.onClipboard(demo("character.txt"));
    e.command({ type: "pob:use", as: "character" });
    const v = e.view();
    expect(v.guide.stages.map((s) => s.label)).toEqual(["Leveling", "Stage 2 (level 65)"]);
    expect(v.stage?.label).toBe("Stage 2 (level 65)");
    expect(v.ranking?.activities.length).toBeGreaterThan(0);
    expect(v.ranking?.gear.length).toBeGreaterThan(0);
    expect(saved.at(-1)?.characterCode).toBeTruthy();
  });
  it("copied item text -> verdict card", () => {
    const { e } = makeEngine();
    e.useCode(demo("guide-stage-2.txt"), "stage");
    e.useCode(demo("character.txt"), "character");
    expect(e.onClipboard(demo("ring-upgrade.txt"))).toBe("item");
    expect(e.view().verdict).toMatchObject({ verdict: "Equip", slot: "Ring 2", itemName: "Storm Spiral", equipSlot: "Ring 2" });
    // "Equip? Yes" in the overlay: the ring becomes the equipped Ring 2 and is no longer an upgrade
    e.command({ type: "verdict:equip", at: e.view().verdict!.at });
    expect(e.view().verdict?.equipSlot).toBeUndefined();
    expect(e.view().hint).toBe("Storm Spiral saved as your Ring 2.");
    e.onClipboard(demo("ring-upgrade.txt"));
    expect(e.view().verdict).toMatchObject({ verdict: "Equipped", slot: "Ring 2" });
  });
  it("a charm upgrade is offered as Equip? too, and once saved it is the worn charm", () => {
    const { e } = makeEngine();
    e.useCode(demo("guide-stage-2.txt"), "stage");
    e.useCode(demo("character.txt"), "character");
    const charm = "Item Class: Charms\nRarity: Magic\nStone Charm of the Doctor\n--------\nLasts 2 Seconds\nConsumes 40 of 40 Charges on use\nCurrently has 40 Charges\n--------\nRequires: Level 8\n--------\nItem Level: 20\n--------\nUsed when you become Stunned\n--------\n+20% to Fire Resistance\n";
    e.onClipboard(charm);
    const v = e.view().verdict!;
    expect(v).toMatchObject({ verdict: "Equip", equipSlot: expect.stringMatching(/^Charm/) });
    e.command({ type: "verdict:equip", at: v.at });
    e.onClipboard(charm);
    expect(e.view().verdict?.equipSlot).toBeUndefined();
  });
  it("crafting tab: copied item, currency counts, and a re-copy after an orb counts as a step", () => {
    const { e, saved } = makeEngine();
    const hood = (mods: string, rarity = "Magic") => `Item Class: Helmets\nRarity: ${rarity}\n${rarity === "Rare" ? "Doom Cowl\nShabby Hood" : "Hale Shabby Hood of the Seal"}\n--------\nEvasion Rating: 19\n--------\nItem Level: 14\n--------\n${mods}\n`;
    e.checkItem(hood("+17 to maximum Life\n+9% to Cold Resistance"));
    let c = e.view().craft!;
    expect(c.source).toBe("copied");
    expect(c.plan.prefixes[0]).toMatchObject({ name: "Hale", tier: 10 });
    const first = c.path[0].currency;
    e.checkItem(`Item Class: Stackable Currency\nRarity: Currency\n${first}\n--------\nStack Size: 3/10\n--------\nItem Level: 1\n`);
    expect(e.view().craft!.path[0].have).toBe(3);
    e.checkItem(hood("+17 to maximum Life\n+9% to Cold Resistance\n+12% to Fire Resistance", "Rare"));
    c = e.view().craft!;
    expect(c.change).toMatch(/^Now rare\. Added: \+12% to Fire Resistance/);
    expect(saved.at(-1)!.craft!.counts![first]).toBe(2);
  });

  it("prices: a unique is live, a rare shows the price you typed, kept per slot", () => {
    const saved: Persisted[] = [];
    const e = new Engine(emptyPersisted(), { save: (p) => saved.push(structuredClone(p)), emit: () => {} });
    [1, 2, 3].forEach((n) => e.useCode(demo(`guide-stage-${n}.txt`), "stage"));
    e.useCode(demo("character.txt"), "character");
    e.setPrices({ uniques: { Headhunter: 91000 }, currency: { "Exalted Orb": 1, "Chaos Orb": 12 }, exPerDivine: 254 });
    const slot = (n: string) => e.view().doll!.find((d) => d.slot === n)!;
    expect(slot("Belt").price).toMatchObject({ how: "buy", text: "358 div", key: undefined });
    expect(slot("Boots").price).toMatchObject({ how: "chance", text: expect.stringMatching(/^1 in \d+$/) });
    const ring = slot("Ring 2").price!;
    expect(ring).toMatchObject({ how: "buy", text: "?", advice: { pick: "look" } });
    e.command({ type: "price:seen", key: ring.key!, price: { n: 30, cur: "Exalted Orb" } });
    e.command({ type: "price:seen", key: "junk", price: { n: -1, cur: "Exalted Orb" } });
    e.command({ type: "price:seen", key: "junk", price: { n: 1, cur: "toString" } });
    expect(slot("Ring 2").price).toMatchObject({ text: "30 ex", seen: { n: 30, cur: "Exalted Orb" }, advice: { pick: "buy" } });
    expect(sanitizePersisted(JSON.parse(JSON.stringify(saved.at(-1)))).seenPrices).toEqual({ [ring.key!]: { n: 30, cur: "Exalted Orb", at: expect.any(Number), want: slot("Ring 2").finished!.text } });
    e.command({ type: "craft:pick", slot: "Ring 2" });
    expect(e.view().craft!.check).toMatchObject({ finished: { seen: { n: 30 } }, craft: { title: expect.stringMatching(/^1 in /) }, advice: { pick: "buy" } });
    // Typed in chaos: its worth follows the rate, and without one it shows as typed.
    e.command({ type: "price:seen", key: ring.key!, price: { n: 2, cur: "Chaos Orb" } });
    expect(slot("Ring 2").price!.text).toBe("24 ex");
    e.setPrices({ uniques: {}, currency: { "Exalted Orb": 1, "Chaos Orb": 20 }, exPerDivine: 254 });
    expect(slot("Ring 2").price!.text).toBe("40 ex");
    // Early campaign: listed in Transmutation Orbs.
    e.setPrices({ uniques: {}, currency: { "Exalted Orb": 1, "Chaos Orb": 20, "Orb of Transmutation": 0.3 } });
    e.command({ type: "price:seen", key: ring.key!, price: { n: 3, cur: "Orb of Transmutation" } });
    expect(slot("Ring 2").price!.text).toBe("0.9 ex");
    e.command({ type: "price:seen", key: ring.key!, price: { n: 2, cur: "Chaos Orb" } });
    e.setPrices({ uniques: {}, currency: {} });
    expect(slot("Ring 2").price).toMatchObject({ text: "2 chaos", advice: { pick: "look" } });
    e.command({ type: "price:seen", key: ring.key! });
    expect(slot("Ring 2").price!.text).toBe("?");
    expect(e.view().core!.map((c) => c.label)).toEqual(["Passives", "Ascendancy", "Lightning Arrow", "Support gems"]);
  });
  it("a typed price ages, and goes when the slot needs other mods", () => {
    vi.useFakeTimers();
    try {
      const saved: Persisted[] = [];
      const e = new Engine(emptyPersisted(), { save: (p) => saved.push(structuredClone(p)), emit: () => {} });
      [1, 2, 3].forEach((n) => e.useCode(demo(`guide-stage-${n}.txt`), "stage"));
      e.useCode(demo("character.txt"), "character");
      e.setPrices({ uniques: {}, currency: { "Exalted Orb": 1 } });
      const ring = () => e.view().doll!.find((d) => d.slot === "Ring 2")!.price!;
      const day = (n: number) => vi.setSystemTime(Date.now() + n * 86_400_000);
      const type = () => e.command({ type: "price:seen", key: ring().key!, price: { n: 30, cur: "Exalted Orb" } });
      const empty = ring();
      type();
      day(0.9);
      expect(ring()).toMatchObject({ text: "30 ex", seen: { age: "new" } });
      day(1.2);
      expect(ring()).toMatchObject({ text: "~30 ex", seen: { age: "aging", note: "2 days ago" }, advice: { pick: "buy", text: expect.stringContaining("2 days old") } });
      e.command({ type: "craft:pick", slot: "Ring 2" });
      expect(e.view().craft!.check).toMatchObject({ finished: { seen: { age: "aging" } }, advice: { text: expect.stringContaining("2 days old") } });
      day(1);
      expect(ring()).toMatchObject({ how: empty.how, text: empty.text, advice: empty.advice, seen: { age: "stale", note: "last: 30 ex, 3 days ago" } });
      // Confirmed: fresh again. Other mods wanted: gone at once.
      type();
      expect(ring()).toMatchObject({ text: "30 ex", seen: { age: "new" } });
      const { key } = ring();
      e.p.seenPrices![key!].want = "Mana 50+";
      expect(ring()).toMatchObject({ text: empty.text, seen: { age: "stale", note: "last: 30 ex, for other mods" } });
      // Saved before prices had a date.
      const old = sanitizePersisted({ ...saved.at(-1)!, seenPrices: { [key!]: { n: 1, cur: "Regal Orb" } } });
      expect(old.seenPrices).toEqual({ [key!]: { n: 1, cur: "Regal Orb" } });
      e.p.seenPrices = old.seenPrices;
      expect(ring()).toMatchObject({ text: empty.text, seen: { age: "stale", note: expect.stringMatching(/^last: 1 regal$/i) } });
    } finally {
      vi.useRealTimers();
    }
  });
  it("ignores unrelated clipboard text and respects the watch toggle", () => {
    const { e } = makeEngine();
    expect(e.onClipboard("hello")).toBe("ignored");
    e.command({ type: "settings:update", settings: { clipboardWatch: false } });
    expect(e.onClipboard(demo("character.txt"))).toBe("ignored");
  });
  it("overlay background opacity: 30-100%, solid when missing (older saves)", () => {
    const { e } = makeEngine();
    expect(e.p.settings.overlay.opacity).toBe(100);
    e.command({ type: "settings:update", settings: { overlay: { ...e.p.settings.overlay, opacity: 5 } } });
    expect(e.p.settings.overlay.opacity).toBe(30);
    const old = sanitizePersisted({ settings: { overlay: { enabled: true, card: true, positions: {}, scale: 100 } } });
    expect(old.settings.overlay.opacity).toBe(100);
  });
  it("stage override and stage edits", () => {
    const { e } = makeEngine();
    e.useCode(demo("guide-stage-1.txt"), "stage");
    e.useCode(demo("guide-stage-3.txt"), "stage");
    e.useCode(demo("character.txt"), "character");
    const [s1] = e.view().guide.stages;
    e.command({ type: "settings:update", settings: { stageOverride: s1.id } });
    expect(e.view().stage?.id).toBe(s1.id);
    e.command({ type: "stage:update", id: s1.id, level: 70, label: "Renamed" });
    expect(e.view().guide.stages.find((s) => s.id === s1.id)).toMatchObject({ level: 70, label: "Renamed" });
    e.command({ type: "stage:remove", id: s1.id });
    expect(e.view().settings.stageOverride).toBeNull();
  });
  it("level-up in Client.txt re-ranks; entering town shows the refresh hint", () => {
    const { e } = makeEngine();
    e.useCode(demo("guide-stage-2.txt"), "stage");
    e.useCode(demo("guide-stage-3.txt"), "stage");
    e.useCode(demo("character.txt"), "character");
    expect(e.view().stage?.label).toContain("level 65");
    e.onLogEvents([{ type: "level-up", charName: "Zap", charClass: "Deadeye", level: 66 }], true);
    expect(e.view().character?.liveLevel).toBe(66);
    expect(e.view().stage?.label).toContain("level 90");
    e.onLogEvents([{ type: "zone", zoneId: "G3_town", areaLevel: 40, isTown: true, isHideout: false }], true);
    expect(e.view().hint).toContain("refresh your character");
    expect(e.view().hint).toContain("you are level 66");
    // another class's level-ups do not count
    e.onLogEvents([{ type: "level-up", charName: "Alt", charClass: "Witch", level: 80 }], true);
    expect(e.view().character?.liveLevel).toBeUndefined();
  });
  it("campaign bonuses the 1.0 log misses can be ticked off by hand", () => {
    const { e } = makeEngine();
    e.useCode(demo("guide-stage-2.txt"), "stage");
    e.useCode(demo("character.txt"), "character");
    e.onLogEvents([2, 20].map((level) => ({ type: "level-up" as const, charName: "Zap", charClass: "Deadeye", level })), true);
    e.onLogEvents([{ type: "zone", zoneId: "G2_town", areaLevel: 20, isTown: true, isHideout: false }], true);
    const card = () => e.view().ranking?.activities.find((a) => a.checklist);
    const first = card()!.checklist![0];
    e.command({ type: "bonus:toggle", label: first });
    expect(card()?.checklist ?? []).not.toContain(first);
  });
  it("only opens allowed URLs", () => {
    const { e, opened } = makeEngine();
    e.command({ type: "open:url", url: "https://www.pathofexile.com/trade2/search/poe2/Standard?q=%7B%7D" });
    e.command({ type: "open:url", url: "https://evil.example.com/" });
    e.command({ type: "open:url", url: "file:///C:/Windows" });
    expect(opened).toHaveLength(1);
  });
  it("sanitises a corrupt state file", () => {
    expect(sanitizePersisted("garbage").guide.stages).toEqual([]);
    const p = sanitizePersisted({ settings: { league: "Standard", thresholds: { resCap: 76 } }, guide: { name: "G", stages: [{ id: "a", code: 5 }, { id: "b", code: "x", label: "B", level: 3 }] } });
    expect(p.settings.league).toBe("Standard");
    expect(p.settings.thresholds.resCap).toBe(76);
    expect(p.settings.thresholds.lifeEsGapFraction).toBe(0.15);
    expect(p.guide.stages).toHaveLength(1);
    // unreadable stage code does not crash the view
    const { e } = makeEngine(p);
    expect(e.view().guide.stages[0].summary).toBe("Unreadable guide stage");
  });
});

describe("Client.txt tail", () => {
  it("reads history, then new lines, and handles truncation", () => {
    const dir = mkdtempSync(join(tmpdir(), "sherpa-"));
    const path = join(dir, "Client.txt");
    writeFileSync(path, "2026/12/12 19:00:01 1 a [INFO Client 1] : Zap (Deadeye) is now level 40\n");
    const got: { types: string[]; live: boolean }[] = [];
    const t = new LogTail(path, (ev, live) => got.push({ types: ev.map((x) => x.type), live }), 1_000_000);
    t.start();
    expect(got[0]).toEqual({ types: ["level-up"], live: false });
    appendFileSync(path, '2026/12/12 19:01:00 2 a [DEBUG Client 1] Generating level 40 area "G3_town" with seed 1\n2026/12/12 19:01:01 2 a [INFO Client 1] : Zap (Deadeye) is now le');
    t.poll();
    expect(got[1]).toEqual({ types: ["zone"], live: true });
    appendFileSync(path, "vel 41\n");
    t.poll();
    expect(got[2]).toEqual({ types: ["level-up"], live: true });
    writeFileSync(path, "2026/12/12 20:00:00 3 a [INFO Client 1] : Zap (Deadeye) is now level 42\n");
    t.poll();
    expect(got[3]).toEqual({ types: ["level-up"], live: true });
    t.stop();
    expect(resolveLogPath(path)).toBe(path);
    expect(resolveLogPath(join(dir, "missing.txt"))).toBeUndefined();
  });

  it("passives allocated in game after the PoB snapshot count live; older ones and refunds don't double count", () => {
    const { e } = makeEngine();
    e.useCode(demo("guide-stage-1.txt"), "stage");
    e.useCode(demo("character.txt"), "character");
    const ts = (ms: number) => {
      const d = new Date(ms);
      const p = (n: number) => String(n).padStart(2, "0");
      return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    };
    const ev = (ms: number, id: string, allocated = true) => ({ type: "passive" as const, ts: ts(ms), id, name: id, allocated });
    // two passives the demo character does not have yet
    const have = new Set(parsePobCode(demo("character.txt")).passives);
    const [a, b] = ["auras1", "companions55", "lightning14", "attributes37", "dexterity80"].filter((id) => !have.has(passiveNode(id)!));
    e.onLogEvents([ev(Date.now() - 3_600_000, a)], false); // before the snapshot: already in it
    expect(e.view().character?.livePassives).toBeUndefined();
    e.onLogEvents([ev(Date.now() + 2000, a), ev(Date.now() + 2000, b)], true);
    expect(e.view().character?.livePassives).toBe(2);
    e.onLogEvents([ev(Date.now() + 3000, b, false)], true); // refunded again
    expect(e.view().character?.livePassives).toBe(1);
    e.useCode(demo("character.txt").trim() + " ", "character"); // a new snapshot includes them
    expect(e.view().character?.livePassives).toBeUndefined();
  });

  it("inventory frames are off by default (experimental)", () => {
    const { e } = makeEngine();
    e.command({ type: "frames:calibrate" });
    e.command({ type: "frames:toggle", at: { x: 1000, y: 600 } });
    e.command({ type: "frames:toggle", at: { x: 1600, y: 850 } });
    e.command({ type: "frames:key", key: "inventory" });
    expect(e.view().frames.shown).toBe(false);
  });
  it("inventory frames: mark two corners with the hotkey, then Ctrl+C over the grid leaves a frame", () => {
    const { e } = makeEngine();
    e.command({ type: "settings:update", settings: { framesEnabled: true } });
    e.command({ type: "frames:calibrate" });
    expect(e.view().frames.calibrating).toBe(1);
    e.command({ type: "frames:toggle", at: { x: 1000, y: 600 } });
    e.command({ type: "frames:toggle", at: { x: 1600, y: 850 } });
    expect(e.view().frames).toMatchObject({ calibrating: 0, shown: true, grid: { x0: 1000, y0: 600, x1: 1600, y1: 850 } });
    e.onClipboard(demo("ring-upgrade.txt"), { x: 1030, y: 630 });
    expect(e.view().frames.items).toEqual([expect.objectContaining({ col: 0, row: 0, w: 1, h: 1 })]);
    e.onClipboard(demo("ring-upgrade.txt"), { x: 500, y: 500 }); // copied outside the inventory: no frame
    expect(e.view().frames.items).toHaveLength(1);
    e.command({ type: "frames:toggle", at: { x: 0, y: 0 } });
    expect(e.view().frames.shown).toBe(false);
    // the inventory key shows and hides them; Esc hides; while chat is open (Enter), I is typing
    e.command({ type: "frames:key", key: "inventory" });
    expect(e.view().frames.shown).toBe(true);
    e.command({ type: "frames:key", key: "escape" });
    expect(e.view().frames.shown).toBe(false);
    e.command({ type: "frames:key", key: "enter" });
    e.command({ type: "frames:key", key: "inventory" });
    expect(e.view().frames.shown).toBe(false);
    e.command({ type: "frames:key", key: "escape" }); // closes chat only
    e.command({ type: "frames:key", key: "inventory" });
    expect(e.view().frames.shown).toBe(true);
    // the same item copied in another cell: one frame, at the new spot
    e.onClipboard(demo("ring-upgrade.txt"), { x: 1330, y: 680 });
    expect(e.view().frames.items).toEqual([expect.objectContaining({ col: 6, row: 1 })]);
    e.command({ type: "frames:clear" });
    expect(e.view().frames.items).toEqual([]);
  });

  it("inventory picture on open, frames follow clicks, unchecked cells get marks", () => {
    const { e } = makeEngine();
    e.command({ type: "settings:update", settings: { framesEnabled: true } });
    e.command({ type: "frames:calibrate" });
    e.command({ type: "frames:toggle", at: { x: 1000, y: 600 } });
    e.command({ type: "frames:toggle", at: { x: 1600, y: 850 } });
    expect(e.wantPicture).toBe(true);
    e.wantPicture = false;
    // picture: cell 0 and 1 full (one 2x1 item would be two cells), the rest empty
    e.onInventoryPicture(Array.from({ length: 60 }, (_, i) => Array(12).fill(i < 2 ? 150 : 30)));
    expect(e.view().frames.unchecked).toEqual([{ col: 0, row: 0 }]); // two touching full cells, alike: one mark
    e.onClipboard(demo("ring-upgrade.txt"), { x: 1030, y: 630 });
    expect(e.view().frames.unchecked).toEqual([{ col: 1, row: 0 }]);
    e.onInventoryClick({ x: 1030, y: 630 }, false); // pick the ring up
    e.onInventoryClick({ x: 1330, y: 680 }, false); // put it down at col 6, row 1
    expect(e.view().frames.items).toEqual([expect.objectContaining({ col: 6, row: 1 })]);
    e.onInventoryClick({ x: 1330, y: 680 }, true); // Ctrl+click: moved out
    expect(e.view().frames.items).toEqual([]);
    // the inventory key opens the frames and asks for a picture; closing with an item held puts it back
    e.command({ type: "frames:key", key: "escape" });
    e.command({ type: "frames:key", key: "inventory" });
    expect(e.wantPicture).toBe(true);
  });
});

describe("passive tree key", () => {
  it("opens the overlay card on the passive map, closes it again, Esc goes back, typed in chat it does nothing", () => {
    const e = new Engine(emptyPersisted(), { save: () => {}, emit: () => {} });
    const o = () => e.p.settings.overlay;
    e.command({ type: "settings:update", settings: { overlay: { ...o(), card: false } } });
    e.command({ type: "frames:key", key: "tree" });
    expect([o().card, o().tree]).toEqual([true, true]);
    e.command({ type: "frames:key", key: "tree" });
    expect(o().tree).toBe(false);
    e.command({ type: "frames:key", key: "tree" });
    e.command({ type: "frames:key", key: "escape" });
    expect(o().tree).toBe(false);
    e.command({ type: "frames:key", key: "enter" }); // chat open: "p" is typed text
    e.command({ type: "frames:key", key: "tree" });
    expect(o().tree).toBe(false);
    e.command({ type: "frames:key", key: "escape" }); // closes chat, not the map (which is off)
    expect(o().card).toBe(true);
  });
});

describe("price check from a verdict", () => {
  it("an item worth selling carries the trade search the overlay and the app open", () => {
    const e = new Engine(emptyPersisted(), { save: () => {}, emit: () => {} });
    e.checkItem("Item Class: Boots\nRarity: Magic\nCavalry Boots of the Penguin\n--------\nEvasion Rating: 200\n--------\nItem Level: 82\n--------\n30% increased Movement Speed\n+44% to Cold Resistance\n");
    const v = e.view().verdict!;
    expect(v.headline).toBe("SELL: price-check it");
    expect(v.priceUrl).toMatch(/^https:\/\/www\.pathofexile\.com\/trade2\/search\/poe2\//);
    e.checkItem("Item Class: Rings\nRarity: Rare\nGhoul Band\nRuby Ring\n--------\nItem Level: 75\n--------\n+12 to maximum Life\n+11% to Cold Resistance\n");
    expect(e.view().verdict!.priceUrl).toBeUndefined();
  });
});
