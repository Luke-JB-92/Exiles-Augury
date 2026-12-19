import { hasPassive, hasThirdRing } from "./passives.js";
import type { JewelTarget } from "./jewel.js";
import type { Build, GuideStage, Item, Mod, PriceIndex, Thresholds, TreeInfo } from "./types.js";
import { DEFAULT_THRESHOLDS } from "./types.js";
import { STAT_LABEL, itemContributions, modContributions, modLabel, sameStat, type StatKey } from "./mods.js";
import { buildTradeUrl, filterForMod, resFilter, USEFUL_ROLL, type TradeFilter, type TradeStatMap } from "./trade.js";

export type Tier = 1 | 2 | 3 | 4 | 5;
export type Panel = "activity" | "gear";

export interface Gap {
  tier: Tier;
  panel: Panel;
  kind: string;
  slot?: string;
  /** Size of the gap, roughly 0..3. */
  size: number;
  /** Rough cost of fixing it, 1 (cheap/fast) .. 10. */
  cost: number;
  /** Short reason fragment, for example "cold res 14% under cap". */
  reason: string;
  /** Activities: the detail under the title ("now 13"). */
  note?: string;
  /** Trade filters that would close this gap (gear gaps). */
  filters?: TradeFilter[];
  /** Stats this gap is about (used to avoid repeating a stat in one slot line). */
  stats?: StatKey[];
  /** Per-mod reason parts for tier 4 gaps. */
  parts?: { stats: StatKey[]; text: string }[];
  /** What to do, when it depends on the gap (activity gaps; else the kind's default). */
  how?: string;
  /** Items the player can tick off by hand (campaign bonuses the log can't confirm). */
  checklist?: string[];
}

export interface Recommendation {
  tier: Tier;
  score: number;
  title: string;
  /** The detail under an activity's title ("now 13", "next: Catlike Agility"). */
  note?: string;
  /** "How" line for gear: buy/trade/craft. */
  how?: string;
  url?: string;
  slot?: string;
  priceEx?: number;
  /** Items the player can tick off by hand (campaign bonuses the log can't confirm). */
  checklist?: string[];
}

/** How to do each activity, in general terms (no act numbers or locations we can't check). */
const ACTIVITY_HOW: Record<string, string> = {
  ascendancy: "Run the Trial of the Sekhemas or the Trial of Chaos, then take the guide's next ascendancy node.",
  "quest-bonus": "Go back through earlier acts and finish the side quests you skipped: their rewards (passive points, resistances, life) are permanent.",
  "missing-gem": "Cut it from an Uncut Skill Gem (they drop in the campaign) or buy it on trade.",
  "missing-support": "Cut it from an Uncut Support Gem and put it in your main skill's sockets.",
  "gem-level": "Level it up with a higher-level Uncut Skill Gem.",
  "unspent-passives": "Open the passive tree and follow the guide's path.",
  "jewel-socket": "Copy jewels you find with Ctrl+C: Augury marks the ones for your build and plans a craft from a white one. Socketed one already? Re-import your character in Path of Building.",
  "guide-jewel": "Buy it on trade or look for it while mapping, then socket it where your guide does.",
  "off-path-passives": "Refund them with gold in the passive tree, then follow the guide's path.",
  farm: "Clear content you are fast at and sell what Augury marks SELL.",
};

export interface RankResult {
  activities: Recommendation[];
  gear: Recommendation[];
  gaps: Gap[];
}

export interface RankContext {
  character: Build;
  stage: GuideStage;
  stageBuild: Build;
  nextStage?: GuideStage;
  /** Live level from Client.txt, if newer than the PoB code. */
  liveLevel?: number;
  /** Highest campaign act seen in Client.txt (1-6), 0 or absent when unknown. */
  act?: number;
  tree?: TreeInfo;
  prices?: PriceIndex;
  tradeStats?: TradeStatMap;
  /** Trade category of a base ("weapon.bow"), for weapon and off-hand searches. */
  tradeCategory?: (baseType: string) => string | undefined;
  thresholds?: Partial<Thresholds>;
  league?: string;
  /** Campaign permanent bonuses: received vs expected so far, only when the log covers the whole campaign. */
  campaign?: { received: number; expected: number; throughAct: string; missing?: string[] };
  maxPerPanel?: number;
  /** The build's jewel target and the character's jewel sockets (jewelTarget). */
  jewel?: JewelTarget;
}

export const RES_SLOTS = ["Helmet", "Body Armour", "Gloves", "Boots", "Amulet", "Ring 1", "Ring 2", "Belt"];
const ELEMENTS: { key: "fireRes" | "coldRes" | "lightningRes"; stat: "fireRes" | "coldRes" | "lightningRes" }[] = [
  { key: "fireRes", stat: "fireRes" },
  { key: "coldRes", stat: "coldRes" },
  { key: "lightningRes", stat: "lightningRes" },
];

const STAT_WEIGHT: Partial<Record<StatKey, number>> = {
  life: 1.2,
  lifePct: 1.2,
  energyShield: 1.0,
  esPct: 1.0,
  fireRes: 1.0,
  coldRes: 1.0,
  lightningRes: 1.0,
  chaosRes: 0.6,
  movementSpeed: 1.5,
  skillLevels: 1.5,
  spirit: 1.2,
  mana: 0.5,
  strength: 0.5,
  dexterity: 0.5,
  intelligence: 0.5,
};

export function modWeight(m: Mod): number {
  const keys = Object.keys(modContributions(m)) as StatKey[];
  if (!keys.length) return 0.7;
  return Math.max(...keys.map((k) => STAT_WEIGHT[k] ?? 0.6));
}

export function ascendancyPoints(build: Build, tree?: TreeInfo): number | undefined {
  if (build.ascendancyPoints !== undefined) return build.ascendancyPoints;
  if (!tree) return undefined;
  if (!build.ascendancy) return 0;
  const nodes = new Set(tree.ascendancyNodes[build.ascendancy] ?? []);
  return build.passives.filter((n) => nodes.has(n)).length;
}

function allAscNodes(tree?: TreeInfo): Set<number> {
  const s = new Set<number>();
  if (tree) for (const ids of Object.values(tree.ascendancyNodes)) for (const id of ids) s.add(id);
  return s;
}

function relevantMods(item: Item | undefined): Mod[] {
  return (item?.mods ?? []).filter((m) => m.kind !== "enchant" && m.kind !== "rune");
}

export function findStatMod(item: Item | undefined, target: Mod): Mod | undefined {
  return relevantMods(item).find((m) => sameStat(m, target));
}

/** Does the item have the target's stat, at 60% or more of the target's value when it has one? */
export function meetsTarget(item: Item | undefined, target: Mod): boolean {
  const have = findStatMod(item, target);
  const want = target.values[0] ?? 0;
  return !!have && (!(want > 0) || (have.values[0] ?? 0) >= 0.6 * want);
}

function fmt(n: number): string {
  return String(Math.round(n));
}

/**
 * What to add to PoB's resistance totals to get the real ones: PoB uses its penalty setting (endgame by default),
 * the campaign act from Client.txt has its own (Act 1: 0 ... Act 6: -50). 0 outside the campaign;
 * null when the PoB code doesn't say which penalty it used, so the real value is unknown.
 */
export function campaignResShift(ch: Build, act: number | undefined): number | null {
  const a = act && act >= 1 && act <= 6 ? Math.floor(act) : undefined;
  return a === undefined ? 0 : ch.resPenalty === undefined ? null : -(a - 1) * 10 - ch.resPenalty;
}

/** Detects all gaps between the character and the guide stage, per the brief's tier table. */
export function detectGaps(ctx: RankContext): Gap[] {
  const t: Thresholds = { ...DEFAULT_THRESHOLDS, ...ctx.thresholds };
  const ch = ctx.character;
  const gd = ctx.stageBuild;
  const gaps: Gap[] = [];
  const level = Math.max(ch.level, ctx.liveLevel ?? 0);

  // ---- Tier 1: survival -------------------------------------------------
  // PoB totals include its resistance penalty setting, which defaults to the endgame value even at level 1.
  // When Client.txt shows a campaign act, swap PoB's penalty for that act's (Act 1: 0 ... Act 6: -50).
  // If the PoB code doesn't say which penalty it used, resistances can't be judged in the campaign: skip.
  const resShift = campaignResShift(ch, ctx.act);
  for (const { key, stat } of ELEMENTS) {
    if (resShift === null) break;
    const raw = ch.stats[stat];
    if (raw === undefined) continue;
    const have = raw + resShift;
    // Target is the cap, or the guide stage's own value when the guide itself is below the cap (leveling stages).
    const guideRes = gd.stats[stat];
    const target = guideRes !== undefined ? Math.min(t.resCap, guideRes) : t.resCap;
    const missing = target - have;
    if (missing <= 0) continue;
    const slot = bestSlotForStat(ch, gd, key);
    gaps.push({
      tier: 1,
      panel: "gear",
      kind: "resist",
      slot,
      size: Math.min(3, missing / 25),
      cost: 2,
      stats: [key],
      reason: target < t.resCap ? `${STAT_LABEL[key]} ${fmt(missing)}% below guide (${fmt(target)}%)` : `${STAT_LABEL[key]} ${fmt(missing)}% under cap`,
      filters: [resFilter(key, Math.min(missing, USEFUL_ROLL.res))].filter(Boolean) as TradeFilter[],
    });
  }
  for (const pool of ["life", "energyShield"] as const) {
    const have = ch.stats[pool];
    const want = gd.stats[pool];
    if (have === undefined || !want || (pool === "energyShield" && want < 100) || (pool === "life" && hasPassive(ch, "Chaos Inoculation"))) continue;
    const frac = (want - have) / want;
    if (frac <= t.lifeEsGapFraction) continue;
    const slot = bestSlotForStat(ch, gd, pool);
    gaps.push({
      tier: 1,
      panel: "gear",
      kind: pool,
      slot,
      size: Math.min(3, frac * 4),
      cost: 3,
      stats: [pool],
      reason: `${pool === "life" ? "life" : "energy shield"} ${fmt(frac * 100)}% below guide (${fmt(have)} vs ${fmt(want)})`,
      filters: [resFilter(pool, Math.min(USEFUL_ROLL.pool, (want - have) / 3))].filter(Boolean) as TradeFilter[],
    });
  }

  // ---- Tier 2: permanent bonuses ---------------------------------------
  const chAsc = ascendancyPoints(ch, ctx.tree);
  const gdAsc = ascendancyPoints(gd, ctx.tree);
  if (chAsc !== undefined && gdAsc !== undefined && gdAsc > chAsc) {
    const behind = gdAsc - chAsc;
    gaps.push({
      tier: 2,
      panel: "activity",
      kind: "ascendancy",
      size: behind / 2,
      cost: 2,
      reason: "Run an ascendancy trial",
      note: `${behind} point${behind === 1 ? "" : "s"} behind the guide`,
    });
  }
  if (ctx.campaign && ctx.campaign.expected > ctx.campaign.received) {
    const missed = ctx.campaign.expected - ctx.campaign.received;
    gaps.push({
      tier: 2,
      panel: "activity",
      kind: "quest-bonus",
      size: missed / 2,
      cost: 3,
      reason: "Get the permanent bonuses you missed",
      note: `${ctx.campaign.received} of ${ctx.campaign.expected} through ${ctx.campaign.throughAct}`,
      how: ctx.campaign.missing?.length
        ? "The 1.0 log only shows skill books. Tick the rewards you already have; finish the others in earlier acts."
        : undefined,
      checklist: ctx.campaign.missing?.length ? ctx.campaign.missing : undefined,
    });
  }

  // ---- Tier 3: core build ----------------------------------------------
  // Gem names compared without case and punctuation ("Sniper's Mark" vs "Snipers Mark").
  // "Companion: Wolf" counts as the guide's "Companion" (the beast is picked in game).
  const gemKey = (name: string) => name.split(":")[0].toLowerCase().replace(/[^a-z0-9]/g, "");
  const charGems = new Map<string, number>();
  for (const g of ch.skills.flatMap((s) => s.gems)) {
    const k = gemKey(g.name);
    charGems.set(k, Math.max(charGems.get(k) ?? 0, g.level));
  }
  const mainGroup = gd.skills.find((s) => s.enabled && s.gems.some((g) => !g.support && g.name === gd.mainSkill));
  const seen = new Set<string>();
  for (const group of gd.skills) {
    if (!group.enabled) continue;
    const isMain = group === mainGroup;
    for (const g of group.gems) {
      if (!g.enabled) continue;
      const k = gemKey(g.name);
      if (seen.has(k)) continue;
      seen.add(k);
      const have = charGems.get(k);
      if (have === undefined) {
        if (g.support && !isMain) continue; // only the main skill's supports count as core
        gaps.push({
          tier: 3,
          panel: "activity",
          kind: g.support ? "missing-support" : "missing-gem",
          size: isMain ? 2 : g.support ? 1 : 0.8,
          cost: 1,
          reason: `Get ${g.name}`,
          note: g.support ? `support gem for ${gd.mainSkill ?? "your main skill"}` : isMain ? "your main skill gem" : "skill gem",
        });
      } else if (!g.support && g.level - have >= t.gemLevelGap) {
        gaps.push({
          tier: 3,
          panel: "activity",
          kind: "gem-level",
          size: ((g.level - have) / 4) * (isMain ? 1.5 : 1),
          cost: 2,
          reason: `Level ${g.name} to ${g.level}`,
          note: `now ${have}`,
        });
      }
    }
  }
  const ascSet = allAscNodes(ctx.tree);
  const starts = new Set(ctx.tree?.classStarts ?? []);
  const chTree = ch.passives.filter((n) => !ascSet.has(n) && !starts.has(n));
  const gdTree = new Set(gd.passives.filter((n) => !ascSet.has(n) && !starts.has(n)));
  const unspent = level - 1 - chTree.length;
  if (unspent > 0 && ch.passives.length > 0) {
    const have = new Set(ch.passives);
    const step = gd.passiveSteps?.find((p) => p.node !== undefined && !have.has(p.node)) ?? gd.passiveSteps?.[chTree.length];
    gaps.push({
      tier: 3,
      panel: "activity",
      kind: "unspent-passives",
      size: Math.min(2, unspent / 3),
      cost: 1,
      reason: `Spend ${unspent} passive point${unspent === 1 ? "" : "s"}`,
      note: step ? `next: ${step.name}${step.set ? `, weapon set ${step.set}` : ""}` : gd.passiveSteps?.length ? "you have every passive of this guide stage" : "follow the guide's path",
    });
  }
  if (gdTree.size > 0) {
    // A stage can list fewer passives than you have: only points the guide has a place for count.
    const offPath = Math.min(chTree.filter((n) => !gdTree.has(n)).length, [...gdTree].filter((n) => !chTree.includes(n)).length);
    if (offPath >= 3) {
      gaps.push({
        tier: 3,
        panel: "activity",
        kind: "off-path-passives",
        size: Math.min(2, offPath / 10),
        cost: 4,
        reason: `Refund ${offPath} passives`,
        note: "not on the guide's tree",
      });
    }
  }

  const jt = ctx.jewel;
  const free = jt ? jt.sockets - jt.socketed.length : 0;
  if (jt && free > 0)
    gaps.push({
      tier: 3,
      panel: "activity",
      kind: "jewel-socket",
      size: Math.min(2, free),
      cost: 2,
      reason: `Fill ${free} empty jewel socket${free === 1 ? "" : "s"}`,
      note: `${jt.base === "Emerald" ? "an" : "a"} ${jt.base} with ${jt.wants.slice(0, 2).map((w) => w.text).join(" or ")}`,
    });
  const own = new Set((ch.jewels ?? []).map((j) => j.item.name));
  for (const u of jt?.uniques.filter((n) => !own.has(n)) ?? [])
    gaps.push({ tier: 4, panel: "activity", kind: "guide-jewel", size: 1.5, cost: 4, reason: `Get ${u}`, note: "unique jewel your guide sockets" });

  // ---- Tier 4: gear targets --------------------------------------------
  for (const [slot, target] of Object.entries(gd.items)) {
    if (/^(Flask|Charm)/.test(slot)) continue;
    const mine = ch.items[slot];
    if (target.rarity === "Unique") {
      if (mine?.name === target.name) continue;
      gaps.push({
        tier: 4,
        panel: "gear",
        kind: "unique",
        slot,
        size: 1.5,
        cost: 3,
        reason: `guide uses ${target.name}`,
      });
      continue;
    }
    const missing: Mod[] = [];
    for (const m of relevantMods(target)) {
      if (!Object.keys(modContributions(m)).length && m.kind === "implicit") continue;
      if (!meetsTarget(mine, m)) missing.push(m);
    }
    if (!missing.length) continue;
    const weight = missing.reduce((s, m) => s + modWeight(m), 0);
    const parts = missing
      .slice()
      .sort((a, b) => modWeight(b) - modWeight(a))
      .map((m) => {
        const have = findStatMod(mine, m);
        const tv = m.values[0];
        const text = have
          ? `low ${modLabel(m)} (${have.values[0]} vs ${tv})`
          : `no ${modLabel(m)}${tv !== undefined ? ` (guide: ${tv}${m.template.includes("%") ? "%" : ""})` : ""}`;
        return { stats: Object.keys(modContributions(m)) as StatKey[], text };
      });
    const label = parts.slice(0, 2).map((p) => p.text);
    gaps.push({
      tier: 4,
      panel: "gear",
      kind: "target-mods",
      slot,
      size: Math.min(3, weight / 2),
      cost: mine ? 3 : 2,
      reason: label.join(", ") + (missing.length > 2 ? ` +${missing.length - 2} more` : ""),
      parts,
      filters: ctx.tradeStats
        ? (missing.map((m) => filterForMod(m, ctx.tradeStats!)).filter(Boolean) as TradeFilter[])
        : undefined,
    });
  }
  return gaps;
}

function bestSlotForStat(ch: Build, gd: Build, key: StatKey): string {
  let best = RES_SLOTS[0];
  let bestScore = -Infinity;
  const normalBody = hasPassive(ch, "Smith's Masterwork"); // a Normal body armour has no mods
  for (const slot of [...RES_SLOTS, ...(hasThirdRing(ch) ? ["Ring 3"] : [])]) {
    if (normalBody && slot === "Body Armour") continue;
    const mine = ch.items[slot];
    const target = gd.items[slot];
    let score = 0;
    if (!mine) score += 3;
    const mineHas = (itemContributions(mine)[key] ?? 0) > 0;
    const targetHas = (itemContributions(target)[key] ?? 0) > 0;
    if (targetHas) score += 2;
    if (!mineHas) score += 1;
    if (mine?.rarity === "Unique" && target?.name !== mine.name) score -= 0.5;
    if (mine?.rarity === "Unique" && target?.name === mine.name) score -= 3;
    // Fewer valuable mods on the current item: cheaper to replace.
    score -= relevantMods(mine).filter((m) => modWeight(m) >= 1).length * 0.25;
    if (score > bestScore) {
      bestScore = score;
      best = slot;
    }
  }
  return best;
}

const TIER_NAME: Record<Tier, string> = { 1: "survival", 2: "permanent bonus", 3: "core build", 4: "gear target", 5: "next stage" };
export function tierName(t: Tier): string {
  return TIER_NAME[t];
}

/** Ranks gaps into the two panels (max 3 each by default). */
export function rank(ctx: RankContext): RankResult {
  const t: Thresholds = { ...DEFAULT_THRESHOLDS, ...ctx.thresholds };
  const max = ctx.maxPerPanel ?? 3;
  const gaps = detectGaps(ctx);
  const league = ctx.league ?? "Standard";

  // Gear: group by slot.
  const bySlot = new Map<string, Gap[]>();
  for (const g of gaps.filter((g) => g.panel === "gear" && g.slot)) {
    bySlot.set(g.slot!, [...(bySlot.get(g.slot!) ?? []), g]);
  }
  const gear: Recommendation[] = [];
  for (const [slot, list] of bySlot) {
    list.sort((a, b) => a.tier - b.tier || b.size / b.cost - a.size / a.cost);
    const tier = list[0].tier;
    const score = list.reduce((s, g) => s + g.size / g.cost, 0);
    const target = ctx.stageBuild.items[slot];
    const mine = ctx.character.items[slot];
    // Don't repeat a stat already named by a higher-tier gap in this slot.
    const named = new Set(list.filter((g) => g.stats).flatMap((g) => g.stats!));
    const reasons = list
      .map((g) => {
        if (!g.parts) return g.reason;
        const left = g.parts.filter((p) => !p.stats.length || !p.stats.every((k) => named.has(k)));
        if (!left.length) return "";
        return left.slice(0, 2).map((p) => p.text).join(", ") + (left.length > 2 ? ` +${left.length - 2} more` : "");
      })
      .filter(Boolean);
    let how: string;
    let url: string | undefined;
    let priceEx: number | undefined;
    const uniqueGap = list.find((g) => g.kind === "unique");
    if (uniqueGap && target?.name) {
      priceEx = ctx.prices?.uniques[target.name];
      how = `Buy ${target.name}${priceEx !== undefined ? `, ~${formatEx(priceEx, ctx.prices?.exPerDivine)} (poe.ninja)` : " (price unknown offline)"}`;
      url = buildTradeUrl({ league, unique: { name: target.name, baseType: target.baseType } });
    } else {
      const filters = dedupeFilters(list.flatMap((g) => g.filters ?? []));
      priceEx = t.rareUpgradeEstimateEx ?? undefined;
      how = `Trade search${priceEx !== undefined ? `, ~${formatEx(priceEx)}` : ""}`;
      url = buildTradeUrl({ league, slot, filters, category: target && ctx.tradeCategory?.(target.baseType), maxLevel: wearerLevel(ctx) });
      if (target && mine && (mine.baseType === target.baseType || mine.rarity === "Normal" || mine.rarity === "Magic")) {
        how += `, or craft on your ${mine.baseType} (craft paths come later)`;
      } else if (target && !mine) {
        how += `; base to look for: ${target.baseType}`;
      }
    }
    gear.push({ tier, score, title: `${slot}: ${reasons.join("; ")}`, how, url, slot, priceEx });
  }
  gear.sort((a, b) => a.tier - b.tier || b.score - a.score);
  const topGear = gear.slice(0, max);

  // Activities.
  const activities: Recommendation[] = gaps
    .filter((g) => g.panel === "activity")
    .map((g) => ({ tier: g.tier, score: g.size / g.cost, title: g.reason, note: g.note, how: g.how ?? ACTIVITY_HOW[g.kind], ...(g.checklist ? { checklist: g.checklist } : {}) }));
  for (const g of topGear) {
    if (g.priceEx === undefined) continue;
    const need = g.priceEx - (t.currencyOnHandEx ?? 0);
    if (t.currencyOnHandEx !== null && need <= 0) continue;
    activities.push({
      tier: g.tier,
      score: 0.4 / Math.max(1, need / 10),
      title: `Farm about ${formatEx(Math.max(1, need), ctx.prices?.exPerDivine)}`,
      note: `for the ${g.slot} upgrade`,
      how: ACTIVITY_HOW.farm,
    });
  }
  const hasCoreGaps = gaps.some((g) => g.tier <= 4);
  if (!hasCoreGaps) {
    activities.push({
      tier: 5,
      score: 1,
      title: ctx.nextStage
        ? `Stage "${ctx.stage.label}" done: push to "${ctx.nextStage.label}"${ctx.nextStage.content ? ` (${ctx.nextStage.content})` : ` (guide level ${ctx.nextStage.level})`}`
        : `Stage "${ctx.stage.label}" done: last guide stage reached, farm for upgrades`,
    });
  }
  activities.sort((a, b) => a.tier - b.tier || b.score - a.score);
  return { activities: activities.slice(0, max), gear: topGear, gaps };
}

/** The character's level, for "only what I can wear" searches. */
export const wearerLevel = (ctx: RankContext) => Math.max(ctx.character.level, ctx.liveLevel ?? 0) || undefined;

function dedupeFilters(filters: TradeFilter[]): TradeFilter[] {
  const m = new Map<string, TradeFilter>();
  for (const f of filters) {
    const prev = m.get(f.id);
    if (!prev || (f.min ?? 0) > (prev.min ?? 0)) m.set(f.id, f);
  }
  return [...m.values()];
}

/** "30 ex", "3.3 ex", or divines from one divine up when the rate is known: "358 div". */
export function formatEx(ex: number, exPerDivine?: number): string {
  const [v, unit] = exPerDivine && ex >= exPerDivine ? [ex / exPerDivine, "div"] : [ex, "ex"];
  return `${v >= 10 ? Math.round(v) : v >= 0.1 ? Math.round(v * 10) / 10 : Math.round(v * 100) / 100} ${unit}`;
}

/** The numbers behind the build, have against the guide's: passives, ascendancy, main skill and its support gems. */
export function coreBuild(ctx: RankContext): { label: string; have: number; want: number }[] {
  const { character: ch, stageBuild: gd, tree } = ctx;
  const asc = allAscNodes(tree);
  const starts = new Set(tree?.classStarts ?? []);
  const treeNodes = (b: Build) => b.passives.filter((n) => !asc.has(n) && !starts.has(n)).length;
  const steps = gd.passiveSteps?.filter((p) => p.node !== undefined) ?? [];
  const mine = new Set(ch.passives);
  const key = (n: string) => n.split(":")[0].toLowerCase().replace(/[^a-z0-9]/g, "");
  const gems = new Map(ch.skills.flatMap((s) => s.gems).map((g) => [key(g.name), g.level]));
  const group = gd.skills.find((s) => s.enabled && s.gems.some((g) => !g.support && g.name === gd.mainSkill));
  const main = group?.gems.find((g) => !g.support && g.name === gd.mainSkill);
  const supports = group?.gems.filter((g) => g.support && g.enabled) ?? [];
  const skills = new Set(gd.skills.filter((s) => s.enabled).flatMap((s) => s.gems.filter((g) => !g.support && g.enabled).map((g) => key(g.name))));
  return [
    { label: "Passives", have: steps.length ? steps.filter((p) => mine.has(p.node!)).length : treeNodes(ch), want: steps.length || treeNodes(gd) },
    { label: "Ascendancy", have: ascendancyPoints(ch, tree) ?? 0, want: ascendancyPoints(gd, tree) ?? 0 },
    // Maxroll stages name gems without a level (stored as 1): count the skill gems you own instead.
    main && main.level > 1
      ? { label: main.name, have: gems.get(key(main.name)) ?? 0, want: main.level }
      : { label: "Skill gems", have: [...skills].filter((n) => gems.has(n)).length, want: skills.size },
    { label: "Support gems", have: supports.filter((g) => gems.has(key(g.name))).length, want: supports.length },
  ].filter((x) => x.want > 0);
}
