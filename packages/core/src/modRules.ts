// Every item and jewel mod: which builds use it and what it is worth to them. One table for gear verdicts and jewels.
// A rule's weight is the value of a full roll (the highest the mod rolls in PoB's data): 3 = a core damage mod for the
// build, 2 = strong, 1 = useful, 0.5 = minor, 0 = no use (light radius, fishing). A negative weight marks a stat that
// hurts when it is "increased" (ailment duration on you): the game's "reduced" lines then count as gains.
// Weights PoB can measure (DPS, effective HP) are checked against Path of Building with `pnpm pob:check`, on a real build
// and on one made-up build per class (tools/pob-check/archetypes.py): about 10% DPS at a top roll is worth 1, a top life roll 3.
import type { Build } from "./types.js";
import { makeMod } from "./mods.js";
import { hasPassive } from "./passives.js";
import type { CraftData } from "./craftPlan.js";

export type Keywords = Set<string>;
type Rule = [RegExp, (k: Keywords, m: RegExpExecArray) => boolean, number];

export interface KeywordContext {
  skillTags?: (skill: string) => readonly string[] | undefined;
  skillWeapons?: (skill: string) => readonly string[] | undefined;
  /** Base defences of an armour piece: [armour, evasion, energy shield]. */
  defenceBase?: (baseType: string) => readonly number[] | undefined;
  /** PoB base type of any base ("Crude Bow" -> "Bow"), for shields, quivers and foci. */
  classOf?: (baseType: string) => string | undefined;
}

const WEAPON_WORD: Record<string, string> = {
  Bow: "bows", Crossbow: "crossbows", Dagger: "daggers", Spear: "spears", Staff: "quarterstaves", Flail: "flails", Talisman: "talismans",
  "One Hand Mace": "maces", "Two Hand Mace": "maces", "One Hand Sword": "swords", "Two Hand Sword": "swords", "One Hand Axe": "axes", "Two Hand Axe": "axes",
};
const ELEMENTS = ["fire", "cold", "lightning"];
const DAMAGE_TAGS = new Set(["physical", "fire", "cold", "lightning", "chaos", "attack", "spell", "projectile", "melee", "area"]);

/**
 * What the build is about: the main skill's tags and weapon, the other skills' non-damage tags (curse, warcry,
 * minion, aura...), the gear's main defence types and a held shield, quiver or focus.
 */
export function buildKeywords(b: Build, ctx: KeywordContext): string[] {
  const k = new Set<string>();
  const skill = b.mainSkill;
  if (skill) {
    const tags = ctx.skillTags?.(skill) ?? [];
    // A minion skill's damage tags describe the minions: the player's own damage mods don't reach them.
    for (const t of tags) if (!tags.includes("minion") || !DAMAGE_TAGS.has(t)) k.add(t);
    for (const w of ctx.skillWeapons?.(skill) ?? []) if (!tags.includes("minion") && WEAPON_WORD[w]) k.add(WEAPON_WORD[w]);
    // Keystones that turn the skill's damage into another type.
    const burns = hasPassive(b, "Avatar of Fire") && (k.has("attack") || k.has("spell"));
    if (burns) ["physical", "cold", "lightning", "chaos"].forEach((t) => k.delete(t));
    if (burns) k.add("fire");
    if (hasPassive(b, "Blackflame Covenant") && k.has("spell") && k.delete("fire")) k.add("chaos");
  }
  for (const g of b.skills ?? []) {
    if (!g.enabled) continue;
    for (const gem of g.gems) if (gem.enabled && !gem.support && gem.name !== skill) {
      const tags = ctx.skillTags?.(gem.name) ?? [];
      // A shapeshift attack next to the main skill (Pounce) is a short detour, and its minion tag isn't about damage.
      for (const t of tags) if (!DAMAGE_TAGS.has(t) && t !== "shapeshift" && !(t === "minion" && tags.includes("attack"))) k.add(t);
    }
  }
  const def = [0, 0, 0];
  for (const it of Object.values(b.items)) (ctx.defenceBase?.(it.baseType) ?? []).slice(0, 3).forEach((v, i) => (def[i] += i === 2 ? v * 2 : v)); // bases have about half as much energy shield
  const total = def[0] + def[1] + def[2];
  // A defence type counts when it is at least a quarter of the gear's base defences.
  if (total > 0) ["armour", "evasion", "energy shield"].forEach((name, i) => def[i] / total >= 0.25 && k.add(name));
  const off = b.items["Weapon 2"] && ctx.classOf?.(b.items["Weapon 2"].baseType);
  if (off === "Shield" || off === "Buckler") k.add("shield");
  if (off === "Quiver") k.add("quiver");
  if (off === "Focus") k.add("focus");
  return [...k];
}

const has = (...t: string[]) => (k: Keywords) => t.some((x) => k.has(x));
const all = (...t: string[]) => (k: Keywords) => t.every((x) => k.has(x));
const always = () => true;
const tag = (i = 1) => (k: Keywords, m: RegExpExecArray) => k.has(m[i].toLowerCase());
const elemental = (k: Keywords) => ELEMENTS.some((e) => k.has(e));
const hits = has("attack", "spell");
const minions = has("minion", "companion");

/** First rule that matches a mod template decides. Order: specific before general. */
export const MOD_RULES: Rule[] = [
  // Damage of the build's own kind
  [/^#% increased Damage with (Bows|Crossbows|Daggers|Maces|Quarterstaves|Spears|Swords|Axes|Flails|Talismans)$/i, (k, m) => k.has(m[1].toLowerCase()), 0.7],
  [/^#% increased Damage with Bow Skills$/i, has("bows"), 1.5],
  [/^#% increased Projectile Damage$/i, has("projectile"), 1.5],
  [/^#% increased (Fire|Cold|Lightning|Chaos) Damage$/i, tag(), 1.5],
  [/^#% increased Global Physical Damage$/i, (k) => k.has("physical") || (k.has("attack") && !elemental(k) && !k.has("chaos")), 0.7],
  [/^#% increased Damage$/i, hits, 3],
  [/^Gain #% of Damage as Extra \w+ Damage$/i, hits, 4],
  [/^#% more Spell Damage$/i, has("spell"), 7],
  [/^#% increased Elemental Damage with Attacks$/i, (k) => k.has("attack") && elemental(k), 4],
  [/^#% increased Attack Damage$/i, has("attack"), 0.7],
  [/^#% increased Melee Damage$/i, has("melee"), 0.7],
  [/^#% increased Spell Damage$/i, has("spell"), 1.2],
  [/^Damage Penetrates #% (Fire|Cold|Lightning) Resistance$/i, tag(), 1.5],
  [/^#% increased Elemental Damage$/i, elemental, 0.5],
  [/^#% to (Fire|Cold|Chaos|Physical) Damage over Time Multiplier$/i, tag(), 2],
  [/^#% increased Damage with Hits against Rare and Unique Enemies$/i, hits, 0.7],
  [/^#% increased Spell Damage during any Flask Effect$/i, has("spell"), 2],
  [/^Triggered Spells deal #% increased Spell Damage$/i, all("trigger", "spell"), 2],
  [/^#% increased Damage while Shapeshifted$/i, has("shapeshift"), 2],
  [/^#% increased bonuses gained from Shapeshifting forms$/i, has("shapeshift"), 1.5],
  // Often just a side skill, so under the main skill's own damage.
  [/^(\w+) Skills deal #% increased Damage$/i, tag(), 1], // Herald, Fragment
  [/^#% increased Damage with (\w+) Skills$/i, tag(), 1], // Plant, Ambushing
  [/^#% increased (Totem|Trap|Hazard) Damage$/i, tag(), 3],
  [/^#% increased Damage with Warcries$/i, has("warcry"), 2],
  [/^Empowered Attacks deal #% increased Damage$/i, has("warcry"), 1.5],
  [/^#% increased Damage while you have an active Charm$/i, always, 0.5],
  [/^#% increased Damage against Enemies with Fully Broken Armour$/i, has("physical", "melee"), 1],
  [/^#% increased Damage if you have Consumed a Corpse Recently$/i, has("minion", "remnant"), 0.5],
  [/^#% increased (Projectile|Melee) Damage if you've dealt a (Melee|Projectile Attack) Hit in the past eight seconds$/i, all("projectile", "melee"), 1],
  [/^#% increased Parry Damage$/i, has("active_blocking"), 1],
  [/^#% increased Thorns damage$/i, always, 0.3],
  // Speed
  [/^#% increased Attack Speed$/i, has("attack"), 2],
  [/^#% increased Cast Speed during any Mana Flask Effect$/i, has("spell"), 1.5],
  [/^#% increased Cast Speed$/i, has("spell"), 3],
  [/^#% increased Skill Speed$/i, hits, 3],
  [/^#% increased Crossbow Reload speed$/i, has("crossbows"), 1.5],
  [/^#% increased Warcry Speed$/i, has("warcry"), 1],
  [/^#% increased Totem Placement speed$/i, has("totem"), 1],
  // Critical hits
  [/^#% increased Critical Hit Chance for Spells$/i, has("spell"), 1],
  [/^#% increased Critical Spell Damage Bonus$/i, has("spell"), 0.5],
  [/^#% to Critical Hit Chance( for Attacks)?$/i, hits, 2],
  [/^#% increased Critical Hit Chance( for Attacks)?$/i, hits, 0.5],
  [/^#% (increased|to) Critical Damage Bonus( for Attack Damage)?$/i, hits, 0.5],
  [/^Hits against you have #% increased Critical Damage Bonus$/i, always, -1],
  // Accuracy and projectiles
  [/^# to Accuracy Rating$/i, has("attack"), 2],
  [/^#% increased Accuracy Rating with Bows$/i, has("bows"), 0.5],
  [/^#% increased Accuracy Rating$/i, has("attack"), 0.5],
  [/^Bow Attacks have #% Surpassing chance to fire an additional Projectile$/i, has("bows"), 3],
  [/^#% Surpassing chance to fire an additional Projectile$/i, has("projectile"), 3],
  [/^#% chance for Spell Skills to fire # additional Projectiles$/i, all("spell", "projectile"), 3],
  [/^Grenade Skills Fire (an|#) additional Projectiles?$/i, has("grenade"), 3],
  [/^Loads (an|#) additional bolts?$/i, has("crossbows"), 3],
  [/^Grenade Skills have # Cooldown Uses?$/i, has("grenade"), 1.5],
  [/^#% increased Cooldown Recovery Rate for Grenade Skills$/i, has("grenade"), 1.5],
  [/^#% Surpassing chance to Pierce a target$/i, has("projectile"), 1],
  [/^Projectiles have #% chance (to Chain an additional time from terrain|for an additional Projectile when Forking)$/i, has("projectile"), 0.5],
  [/^#% increased Projectile Speed$/i, has("projectile"), 1],
  [/^#% increased bonuses gained from Equipped Quiver$/i, has("quiver"), 1.5],
  // Area
  [/^Spell Skills have #% increased Area of Effect$/i, all("spell", "area"), 1.5],
  [/^(Warcry|Banner) Skills have #% increased Area of Effect$/i, tag(), 1],
  [/^#% increased Area of Effect of Curses$/i, has("curse"), 1],
  [/^Sand Disks have #% increased Area of Effect$|^#% increased Sand Disk Travel Distance$/i, has("sand"), 0.5],
  [/^#% increased Presence Area of Effect$/i, has("aura", "minion"), 0.5],
  [/^#% increased Area of Effect$/i, has("area"), 1.5],
  // Ailments and debuffs you inflict
  [/^#% increased Freeze Buildup with Quarterstaves$/i, all("cold", "quarterstaves"), 0.5],
  [/^#% increased Freeze Buildup$|^#% increased Chill Duration on Enemies$/i, has("cold"), 0.5],
  [/^#% increased (chance to Shock|Magnitude of Shock you inflict|Shock Duration)$/i, has("lightning"), 1],
  [/^#% increased (Ignite Magnitude|Flammability Magnitude)$/i, has("fire"), 1],
  [/^#% increased Duration of Ignite, Shock and Chill on Enemies$/i, elemental, 0.5],
  [/^#% increased (Magnitude of Bleeding you inflict|Bleeding Duration)$/i, has("physical"), 1],
  [/^#% increased (Magnitude of Poison you inflict|Poison Duration)$/i, has("chaos", "physical"), 1],
  [/^#% increased (Magnitude of (Damaging )?Ailments you inflict( with Critical Hits)?|chance to inflict Ailments|Duration of Damaging Ailments on Enemies)$/i, hits, 0.5],
  [/^Damaging Ailments deal damage #% faster$/i, hits, 0.5],
  [/^#% increased (Withered Magnitude|Decay inflicted)$/i, has("chaos"), 1],
  [/^#% increased Exposure Effect$/i, elemental, 1],
  [/^#% increased (Impale Magnitude)$|^#% Surpassing chance to extract an additional Impale$|^You can apply # Maximum Impales on targets$/i, all("physical", "attack"), 1],
  [/^(Causes )?#% increased Stun Buildup( with Maces)?$|^#% increased Pin Buildup$/i, has("melee", "projectile"), 0.5],
  [/^Break #% increased Armour$|^#% increased (Armour Break Duration|effect of Fully Broken Armour)$/i, has("physical"), 0.5],
  [/^#% increased Blind Effect$/i, always, 0.5],
  [/^#% increased Knockback Distance$/i, always, 0],
  // Curses, marks, auras, minions, warcries and other skill kinds
  [/^#% increased Curse (Magnitudes|Duration)$|^#% faster Curse Activation$/i, has("curse"), 1.5],
  [/^#% increased Effect of your Mark Skills$|^Mark Skills have #% increased (Skill Effect Duration|Use Speed)$/i, has("mark"), 1],
  [/^#% increased effect of Arcane Surge on you$/i, has("spell"), 0.5],
  [/^Minions deal #% increased Damage( with Command Skills)?$/i, minions, 1.5],
  [/^Minions have #% increased (maximum Life|Attack and Cast Speed)$/i, minions, 1],
  [/^Minions have #% (to all Elemental Resistances|to Chaos Resistance|additional Physical Damage Reduction|increased Critical Hit Chance|increased Critical Damage Bonus|increased Area of Effect|increased Movement Speed|increased Immobilisation buildup)$/i, minions, 0.5],
  [/^Minions Revive #% faster$/i, has("minion"), 1],
  [/^Companions (deal #% increased Damage|have #% increased maximum Life)$/i, has("companion"), 2],
  [/^Allies in your Presence deal (#%|# to # added)/i, minions, 3],
  [/^Allies in your Presence (deal|have|Regenerate)/i, minions, 1],
  [/^(Offerings have #% increased Maximum Life|Offering Skills have #% increased Duration)$/i, has("offering"), 1],
  [/^(Shades have #% increased maximum Life|#% increased Shade duration|# to Shade Limit)$/i, has("minion"), 0.5],
  [/^#% increased Totem Life$/i, has("totem"), 1.5],
  [/^(# to Trap Limit|#% increased Cooldown Recovery Rate for throwing Traps)$/i, has("trap"), 1.5],
  [/^Hazards have #% Surpassing Chance to Rearm$/i, has("hazard"), 1],
  [/^(#% Surpassing chance for Slam Skills you use yourself to cause an Aftershock|Skills which create Fissures have a #% chance to create an additional Fissure|#% Surpassing Chance to create an additional Fissure)$/i, has("slam"), 1.5],
  [/^(Warcries Empower an additional Attack|#% increased Warcry Cooldown Recovery Rate|#% increased total Power counted by Warcries|Recover #% of maximum Life when you use a Warcry)$/i, has("warcry"), 1],
  [/^Warcry Skills have/i, has("warcry"), 1],
  [/^(# to Maximum Rage|Gain # Rage (when Hit by an Enemy|on Melee Hit)|Inherent Rage loss starts # seconds? later|#% increased Rage Cost Efficiency)$/i, has("warcry", "melee"), 0.5],
  [/^(Generate # Glory when you kill an enemy|#% increased Glory generation( for Banner Skills)?|Banner Skills have #% increased Duration)$/i, has("banner"), 1],
  [/^#% chance to build an additional Combo on Hit$/i, has("strike"), 0.5],
  [/^#% chance when you gain an? (Endurance|Frenzy|Power) Charge to gain an additional/i, always, 0.5],
  [/^# to Maximum Darkness$/i, always, 0.5],
  [/^# to maximum number of Elemental Infusions$/i, has("spell"), 0.5],
  [/^(#% chance for Remnants you pick up to count as picking up an additional Remnant|Remnants can be collected from #% further away)$/i, has("remnant"), 1],
  [/^Meta Skills gain #% increased Energy$/i, has("meta", "trigger"), 1],
  [/^#% increased Spirit$/i, has("persistent", "minion", "aura"), 2],
  [/^#% increased Skill Effect Duration$/i, has("duration"), 0.5],
  [/^(Spells have )?#% increased Cooldown Recovery Rate$/i, always, 1],
  [/^#% increased Mana Cost Efficiency of Spells$/i, has("spell"), 0.5],
  [/^#% of Skill Mana Costs Converted to Life Costs$/i, always, 0],
  [/^Skills have #% chance to not remove Charges but still count as consuming them$/i, always, 0.5],
  // Defence and recovery (life, resistances and attributes count as stats in gear verdicts; these weights are for jewels)
  [/^#% increased maximum Energy Shield$/i, has("energy shield"), 2.5],
  [/^#% increased (Evasion Rating|Armour|Energy Shield)$/i, (k, m) => k.has(/^eva/i.test(m[1]) ? "evasion" : /^arm/i.test(m[1]) ? "armour" : "energy shield"), 0.5],
  [/^#% increased (Armour and Evasion|Armour and Energy Shield|Evasion and Energy Shield|Armour, Evasion and Energy Shield)$/i, has("armour", "evasion", "energy shield"), 0.5],
  [/^#% increased maximum Life$/i, always, 2],
  [/^#% to (all Elemental|Fire|Cold|Lightning|Chaos) Resistances?$|^#% to (Fire|Cold|Lightning) and (Fire|Cold|Lightning|Chaos) Resistances$/i, always, 1.8],
  [/^# to (Strength|Dexterity|Intelligence|all Attributes)( and (Strength|Dexterity|Intelligence))?$/i, always, 0.5],
  [/^#% to all Maximum Elemental Resistances$/i, always, 3],
  [/^#% to Maximum (Fire|Cold|Lightning) Resistance$/i, always, 2],
  [/^#% to Maximum Chaos Resistance$/i, always, 1.5],
  [/^#% additional Physical Damage Reduction$/i, always, 0.5],
  [/^#% increased Block chance$/i, has("shield"), 2],
  [/^#% increased Armour, Evasion and Energy Shield from Equipped Shield$/i, has("shield"), 0.5],
  [/^#% increased Energy Shield from Equipped Focus$/i, has("focus"), 0.5],
  [/^#% of Armour also applies to Elemental Damage$/i, has("armour"), 1.5],
  [/^Gain Deflection Rating equal to #% of Evasion Rating$/i, has("evasion"), 0.5],
  [/^#% increased Energy Shield Recharge Rate$|^#% faster start of Energy Shield Recharge$/i, has("energy shield"), 1],
  [/^Add #% of maximum Energy Shield to your (Stun|Ailment) Threshold$/i, has("energy shield"), 0.5],
  [/^# to Stun Threshold$|^#% increased (Stun Threshold|Elemental Ailment Threshold|Freeze Threshold)$/i, always, 0.5],
  [/^#% increased Stun Threshold (if you haven't been Stunned Recently|while Parrying)$/i, always, 0.3],
  [/^#% of Damage taken Recouped as Life$/i, always, 1.5],
  [/^#% of Damage is taken from Mana before Life$/i, always, 2],
  [/^#% of Damage taken Recouped as Mana$/i, always, 0.5],
  [/^Leech(es)? #% of Physical (Attack )?Damage as Life$|^#% increased amount of Life Leeched$/i, has("attack"), 1.5],
  [/^Leech(es)? #% of Physical (Attack )?Damage as Mana$|^#% increased amount of Mana Leeched$/i, has("attack"), 0.5],
  [/^Leech Life #% (faster|slower)$/i, has("attack"), 0.3],
  [/^Grants # Life per Enemy Hit$/i, has("attack"), 1],
  [/^#% increased Life Regeneration rate$|^Recover #% of maximum Life on Kill$/i, always, 0.5],
  [/^Recover #% of maximum Mana on Kill$/i, always, 0.5],
  [/^#% increased Mana Regeneration Rate$/i, always, 1],
  [/^#% increased maximum Mana$/i, always, 0.8],
  [/^#% increased (Duration of Bleeding|Poison Duration|Ignite Duration|Shock duration|Chill Duration|Freeze Duration|duration of Ailments) on you$/i, always, -0.5],
  [/^#% increased Slowing Potency of Debuffs on You$/i, always, -0.5],
  [/^Debuffs on you expire #% faster$/i, always, 0.5],
  // Flasks, charms and movement
  [/^#% increased (Flask Life Recovery rate|Life Recovery from Flasks)$/i, always, 0.5],
  [/^#% increased (Flask Mana Recovery rate|Mana Recovery from Flasks)$/i, always, 0.3],
  [/^#% increased (Flask|Charm|Life Flask|Mana Flask) Charges gained$|^Flasks gain # charges per Second$/i, always, 0.5],
  [/^#% increased (Flask|Charm) Charges used$/i, always, -0.5],
  [/^#% increased (Charm|Flask) Effect Duration$/i, always, 0.5],
  [/^#% increased Movement Speed$/i, always, 2],
  [/^#% increased Movement Speed while Sprinting$|^# metres to Dodge Roll distance$/i, always, 0.3],
  [/^#% increased Movement Speed Penalty from using Skills while moving$/i, always, -0.5],
  // Jewels, crafting and things that change no fight
  [/^#% increased Effect of (Small|Notable) Passive Skills in Radius$|^Upgrades Radius to (Medium|Large)$/i, always, 0.5],
  [/^#% increased Explicit .+ Modifier magnitudes$/i, always, 0.5],
  [/^#% increased (Light Radius|Attribute Requirements)$/i, always, 0],
  [/Fish|Lure|Hook/i, always, 0],
];

/** Weight of a mod template for these keywords: 0 when the build has no use for it (negative: bad when increased). */
export function modRuleWeight(template: string, keywords: Iterable<string>): number {
  const k = keywords instanceof Set ? (keywords as Keywords) : new Set(keywords);
  for (const [re, ok, w] of MOD_RULES) {
    const m = re.exec(template);
    if (m) return ok(k, m) ? w : 0;
  }
  return 0;
}
/** Whether any rule knows the template (used or deliberately ignored). */
export const hasModRule = (template: string) => MOD_RULES.some(([re]) => re.test(template));

const ROLL = /\((-?[\d.]+)-(-?[\d.]+)\)/;
/** Highest first value each mod template rolls in PoB's data, by template ("#% increased Cold Damage" -> 39). */
export function modMaxima(data: CraftData): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [, , , , lines] of data.mods)
    for (const line of lines) {
      const r = ROLL.exec(line);
      const v = r ? Math.max(Math.abs(+r[1]), Math.abs(+r[2])) : Math.abs(+(/-?[\d.]+/.exec(line)?.[0] ?? NaN));
      if (!Number.isFinite(v) || v === 0) continue;
      const t = makeMod(line.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, "$1"), "explicit").template;
      out[t] = Math.max(out[t] ?? 0, v);
    }
  return out;
}
