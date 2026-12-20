import type { ViewState } from "../shared/types";

export interface OverlayText {
  /** Gear slots that need work, as on the grid. */
  gaps: number;
  /** The one-line view: the most urgent item, with what it costs when it is gear. */
  next: { text: string; price?: string };
  /** "Level 58 of 65" */
  who: string;
  /** In town since the last refresh: "Save in PoB (Ctrl+S)" and, when behind, "PoB is level 14". */
  town?: { text: string; more?: string };
  /** The last copied item, for the item pill (the main process shows it for 15 s after each copy). */
  item?: { kind: string; name: string; why?: string; tone: string };
  /** What to do, the gear to get, the skill to level: one short line each. price: shown in gold after the detail. */
  rows: { label: string; text: string; sub?: string; price?: string }[];
  /** Gear check or inventory marking in progress. */
  notice?: { title: string; text: string; more: string };
}

export const SLOT_NAME: Record<string, string> = { "Weapon 1": "Weapon", "Weapon 2": "Off hand", "Body Armour": "Body", "Flask 1": "Life flask", "Flask 2": "Mana flask" };
/** Verdict: its word on the pill and card, and its colour. */
export const KIND: Record<string, [string, string]> = { Equip: ["Equip", "green"], Sell: ["Sell", "yellow"], "Craft base": ["Craft", "blue"], Salvage: ["Salvage", ""], Disenchant: ["Disenchant", ""], Vendor: ["Vendor", ""], Keep: ["Keep", "blue"], Equipped: ["Equipped", "blue"], Danger: ["Danger", "red"] };
const HOW = { buy: "Buy it:", craft: "Craft it:", chance: "Per orb:" };
export const keyLabel = (k: string) => k.replace("CommandOrControl", "Ctrl");

/** "Ring 2: cold resistance and life": the slot and what it misses, in the grid's words. */
export function gearTitle(a: { slot?: string; title: string }, doll: ViewState["doll"]): string {
  const d = doll?.find((x) => x.slot === a.slot);
  const m = d?.missing ?? [];
  if (!a.slot || !m.length) return a.title;
  const what = m.length < 3 ? m.join(" and ") : `${m[0]}, ${m[1]} and ${m.length - 2} more`;
  return `${SLOT_NAME[a.slot] ?? a.slot}: ${what.replace(/ resistance(, | and )(?=\w+ resistance)/g, "$1")}`;
}

/** What the in-game overlay shows, derived from the app state only. */
export function overlayText(s: ViewState): OverlayText {
  const acts = s.ranking?.activities ?? [];
  const gear = s.ranking?.gear[0];
  const gc = s.gearCheck;
  const price = gear && s.doll?.find((d) => d.slot === gear.slot)?.price;
  const cost = price && price.text !== "?" ? price : undefined;
  const rows: OverlayText["rows"] = [];
  if (acts[0]) rows.push({ label: "Do", text: acts[0].title, sub: acts[0].note });
  if (gear) rows.push({ label: "Gear", text: gearTitle(gear, s.doll), sub: cost ? HOW[cost.how] : price?.advice.head, price: cost?.text });
  const skill = acts.slice(1).find((a) => /^(Level|Get) /.test(a.title) && a.tier === 3);
  const tr = s.trail;
  const step = tr?.steps[tr.next];
  if (skill) rows.push({ label: "Skill", text: skill.title, sub: skill.note });
  else if (tr && step) rows.push({ label: "Tree", text: step.name, sub: tr.unspent ? `${tr.unspent} to spend` : tr.steps[tr.next + 1] && `then ${tr.steps[tr.next + 1].name}` });

  let item: OverlayText["item"];
  const v = s.verdict;
  if (v) {
    const [kind, tone] = KIND[v.verdict];
    const plus = v.reasons.filter((r) => r.startsWith("+")).slice(0, 2).map((r) => r.replace(/^\+\s*/, ""));
    const sells = v.headline.match(/^SELL: ~(.*)$/)?.[1];
    const why = v.verdict === "Equip" && plus.length && !v.headline.startsWith("UPGRADE LATER") ? plus.join(", ") : sells ? `${sells} on poe.ninja` : v.reasons[0]?.replace(/^[+-]\s*/, "");
    item = { kind, tone, name: v.itemName, why: v.verdict === "Equip" && v.slot ? [v.slot, why].filter(Boolean).join(": ") : why };
  }
  const town = s.town && {
    text: s.town.viaFile ? "In town: save in PoB (Ctrl+S)" : "In town: refresh your PoB code",
    more: s.town.pobLevel ? `PoB is level ${s.town.pobLevel}` : undefined,
  };
  const level = s.character?.liveLevel ?? s.character?.codeLevel;
  const i = s.guide.stages.findIndex((x) => x.id === s.stage?.id);
  const until = s.stage && (s.guide.stages[i]?.source === "maxroll" ? s.guide.stages[i + 1]?.level : s.guide.stages[i]?.level);
  const cal = s.frames.calibrating;
  const notice: OverlayText["notice"] = cal
    ? { title: "Mark inventory", text: `Point at the ${cal === 1 ? "top-left" : "bottom-right"} corner of the inventory grid`, more: `then press ${keyLabel(s.settings.framesHotkey)}` }
    : gc.active
      ? { title: "Gear check", text: gc.captured.length ? `Recorded: ${gc.captured.join(", ")}` : "Hover each equipped item and press Ctrl+C", more: `${keyLabel(s.settings.gearHotkey)} when done` }
      : undefined;
  const gearFirst = gear && (!acts[0] || gear.tier < acts[0].tier);
  const next = cal
    ? { text: `${notice!.text}, ${notice!.more}` }
    : !s.ranking
      ? { text: "Load your guide and character in the app" }
      : gearFirst
        ? { text: gearTitle(gear, s.doll), price: cost?.text }
        : { text: acts[0]?.title ?? "Stage done: on track" };
  return {
    gaps: (s.doll ?? []).filter((d) => d.state !== "ok").length,
    next,
    who: level ? `Level ${level}${until && until > level ? ` of ${until}` : ""}` : "",
    town,
    item,
    rows,
    notice,
  };
}
