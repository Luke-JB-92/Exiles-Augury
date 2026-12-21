import type { Item } from "./types.js";
import { identifyMod, type CraftBase, type CraftData } from "./craftPlan.js";
import { explicitMods } from "./itemText.js";

/**
 * How much buyers want an affix family (the game's mod group), whatever build they play. From trade and crafting
 * guides (checked 21 Dec 2026): damage sells first (weapons, rings, amulets), then resistances on the other slots;
 * crafters pay for movement speed, spirit, skill levels, energy shield and crit, attack speed and flat damage.
 * 3 = chase, 2 = sells well, 1 = filler that adds to a good item. Groups not listed count 0.5.
 * Half steps for mods that roll rarely (poe2db spawn weights, checked 22 Dec 2026): chaos resistance rolls about
 * 2% of suffixes against 8 to 12% for one element, all attributes on rings about 2%, % maximum life on amulets about 1%.
 */
export const DEMAND: [RegExp, number][] = [
  // Niche first: buffs for allies, minions' own stats (but minion damage), trap and mark levels, caster weapons' own common damage lines.
  [/^AlliesInPresence/, 1],
  [/^Minion(?!Damage$)/, 1],
  [/Trap|^MarkSkillGemLevels$/, 2],
  [/MoreSpellDamage|^SpellCriticalStrike/, 2],
  [/SkillGemLevel/, 3],
  [/^MovementVelocity$/, 3],
  [/Spirit/, 3],
  [/^LocalPhysicalDamagePercent$|^LocalIncreasedPhysicalDamagePercentAndAccuracyRating$/, 3],
  [/^DamageGainedAs/, 2],
  [/CriticalStrikeMultiplier$/, 3],
  [/^MaximumLifeIncreasePercent$/, 3],
  [/^(ChaosResistance|AllAttributes)$/, 2.5],
  [/^(IncreasedLife|AllResistances)$/, 2],
  [/^(Fire|Cold|Lightning)Resistance$|^(Fire|Cold|Lightning)AndChaosDamageResistance$/, 2],
  [/^Local(Physical|Fire|Cold|Lightning)Damage$|^(Physical|Fire|Cold|Lightning)Damage$/, 2],
  [/AttackSpeed$|^IncreasedCastSpeed$/, 2],
  [/CriticalStrikeChance$/, 2],
  [/^SpellDamage$|^(Fire|Cold|Lightning|Physical)DamagePercentage$|^IncreasedChaosDamage$|^ElementalDamagePercent$|^IncreasedWeaponElementalDamagePercent$/, 2],
  [/EnergyShield/, 2],
  [/^(ItemFoundRarityIncrease|ItemFoundRarityIncreasePrefix|MinionDamage)$/, 2],
  [/^Local(Increased)?(Armour|Evasion|PhysicalDamageReduction)|^(Strength|Dexterity|Intelligence|IncreasedMana|IncreasedAccuracy|LocalAccuracyRating|LifeLeech|LifeRegeneration|ProjectileDamage|MinionLife)/, 1],
];
export const demand = (group: string | undefined) => DEMAND.find(([re]) => re.test(group ?? ""))?.[1] ?? 0.5;
/** Mods have 6 to 9 tiers: T3 is above average, T5 average. */
const TIER_FACTOR = [0, 1, 0.8, 0.6, 0.4, 0.25];
// Short ladders (rarity has few tiers) make T3 a low roll: the tier's place in its own ladder counts too.
const factor = (tier: number, tiers = 9) => Math.min(TIER_FACTOR[tier] ?? 0.1, tiers > 1 ? 1 - (tier - 1) / (tiers - 1) : 1);

export interface ValueHint {
  /** A reason to look the item up on trade before selling or vendoring it. */
  worth: boolean;
  score: number;
  /** The mods that make it worth a look, best first: "T1 30% increased Movement Speed". */
  highlights: string[];
}

/**
 * Whether a magic or rare item may sell, from its mods' tiers and how much buyers want them. No market data: a reason
 * to price-check, not a price. Tiers come from the values (Ctrl+C) or the game's own (Ctrl+Alt+C); a value that fits
 * no tier's range is skipped instead of guessed.
 */
export function valueHint(item: Item, base: CraftBase, data: CraftData): ValueHint | undefined {
  if (item.rarity !== "Magic" && item.rarity !== "Rare") return undefined;
  const ilvl = item.itemLevel ?? 100;
  const mods = explicitMods(item).flatMap((m) => {
    const id = identifyMod(data, base, m, ilvl);
    if (!id?.exact || !id.tier) return [];
    const w = demand(id.row);
    const f = factor(id.tier, id.tiers);
    return [{ text: m.text, tier: id.tier, w, f, v: w * f }];
  });
  const score = mods.reduce((s, m) => s + m.v, 0);
  const good = mods.filter((m) => m.w >= 2 && m.f >= 0.6);
  // Two good mods that fit together are worth more than their parts; one top chase mod alone is enough.
  const worth = score >= 4 || good.length >= 3 || mods.some((m) => m.w >= 3 && m.f >= 0.8) || (item.rarity === "Magic" && good.length >= 2 && good.every((m) => m.f >= 0.8));
  const highlights = good.sort((a, b) => b.v - a.v).map((m) => `T${m.tier} ${m.text}`);
  return { worth, score: Math.round(score * 10) / 10, highlights };
}
