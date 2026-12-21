// Types shared by main, preload and renderer. Type-only: no runtime imports.
import type { DollSlot, Recommendation, Thresholds, Verdict, CraftBudget, CraftPlan, Trail, LootFilterRules, PreviewStop, PreviewResult, Strictness, CatalogItem, FilterStyle, ItemLook } from "@exile-sherpa/core";

export interface Settings {
  league: string;
  /** Empty: auto-detect from the default Steam, standalone and Epic paths. */
  clientTxtPath: string;
  hotkey: string;
  /** Global shortcut: open or close the overlay card without leaving the game. */
  cardHotkey: string;
  /** Global shortcut: start or finish a gear check. */
  gearHotkey: string;
  /** Global shortcut: show or hide the inventory frames (and mark the corners while calibrating). */
  framesHotkey: string;
  /** The game's inventory key (a letter, digit or F1-F12; uiohook key name), so the frames open and close with the inventory. */
  inventoryKey: string;
  /** The game's passive tree key (uiohook key name, "P" by default): the overlay card switches to the passive map with it. */
  treeKey: string;
  /** When the inventory key or the frames key opens the frames: take one picture of the inventory grid (kept in memory only). */
  readInventory: boolean;
  /** Inventory frames (experimental, off by default). */
  framesEnabled: boolean;
  /** Inventory grid on screen (DIP): its outer top-left and bottom-right corners. */
  inventory?: { x0: number; y0: number; x1: number; y1: number };
  /** Path of Building's saved build file to follow as the character ("" = off). */
  pobBuildFile: string;
  /** The getting-started checklist was closed. */
  onboardingDone: boolean;
  alwaysOnTop: boolean;
  offline: boolean;
  clipboardWatch: boolean;
  stageOverride: string | null;
  thresholds: Thresholds;
  overlay: OverlaySettings;
  lootFilter: LootFilterSettings;
}

export interface LootFilterSettings extends LootFilterRules {
  /** Write the guide's filter file into the game's folder (off by default: the only file the app writes outside its own folder). */
  enabled: boolean;
  /** Base filter: "" = NeverSink's filters shipped with the app, else a .filter file name in the game's folder. */
  base: string;
  /** NeverSink's strictness in the campaign (area 1-64), in maps of tier 1-10 (65-74) and of tier 11+ (75+). */
  campaign: Strictness;
  mapsEarly: Strictness;
  mapsLate: Strictness;
  /** The user's own looks by item name (Loot filter tab), written first in the file. */
  looks: Record<string, ItemLook>;
}

export interface OverlaySettings {
  enabled: boolean;
  /** Expanded: do next, upgrade and last item; else one line. */
  card: boolean;
  /** Saved spot per display id: top-left, bottom edge (b), width (w) and expanded height (h). Display is the one it was last on. */
  positions: Record<string, { x: number; y: number; b?: number; w?: number; h?: number }>;
  display?: string;
  /** Size in percent (75-200). */
  scale: number;
  /** Background opacity in percent (30-100, 100 = solid); text and borders stay solid. */
  opacity: number;
  /** The open card shows the passive map ("Passive" in the header) instead of the steps. */
  tree?: boolean;
}

export interface StageView {
  id: string;
  label: string;
  level: number;
  content?: string;
  source?: "pob" | "maxroll";
  summary: string;
}

export interface ViewState {
  version: string;
  settings: Settings;
  guide: { name: string; stages: StageView[] };
  stage?: { id: string; label: string; auto: boolean };
  /** livePassives: passive changes Client.txt logged since the last PoB snapshot. */
  character?: { summary: string; codeLevel: number; liveLevel?: number; livePassives?: number };
  /** Ranked lists, best first (the main window shows the top 3). */
  ranking?: { activities: Recommendation[]; gear: Recommendation[] };
  /** The gear doll (equipment panel), when a character and a guide stage are loaded. */
  doll?: (DollSlot & { price?: SlotPrice })[];
  /** Have against the guide's number: passives, ascendancy, main skill level, its support gems. */
  core?: { label: string; have: number; want: number }[];
  /** Vendor search strings from what the stage still misses ("" when nothing). */
  vendor?: { key: string; levelling: string };
  /** Crafting tab: the item being crafted (last copied, or an equipped one), its slots with tiers and the steps. */
  craft?: CraftView;
  /** Pictures of equipped flasks and charms ("Flask 1", "Charm 2", ...), for the equipment panel. */
  pendingPob?: { summary: string };
  /** Gear check: copied items count as equipped while active. */
  gearCheck: { active: boolean; captured: string[]; equipped: string[] };
  /** Inventory frames: items copied over the grid, shown on a hotkey. calibrating: 1 = top-left cell next, 2 = bottom-right. */
  frames: { shown: boolean; calibrating: 0 | 1 | 2; grid?: { x0: number; y0: number; x1: number; y1: number }; items: { col: number; row: number; w: number; h: number; tone: string; label: string; key?: string }[]; unchecked: { col: number; row: number }[] };
  /** Path of Building saved builds (file names) and the followed file's status. */
  pob: { folder?: string; builds: string[]; lastRead?: number; error?: string; warning?: string };
  /** equipSlot: an upgrade the overlay may offer to save as equipped (Equip? Yes / No). priceUrl: trade search for an item worth selling. */
  verdict?: Verdict & { itemName: string; at: number; equipSlot?: string; priceUrl?: string };
  /** Last copied items' verdicts, newest first (max 4). */
  recentVerdicts: (Verdict & { itemName: string; at: number; priceUrl?: string })[];
  hint?: string;
  /** The hint is the town reminder: offer to bring Path of Building to the front. */
  hintPob?: boolean;
  /** In town or hideout since the last character refresh: remind to save in PoB. pobLevel/level when they differ. */
  town?: { viaFile: boolean; pobLevel?: number; level?: number };
  log: { path?: string; found: boolean; activeChar?: string; lastZone?: string };
  prices: { status: "ok" | "stale" | "offline" | "none"; fetchedAt?: number; count: number; exPerDivine?: number };
  hotkeyError?: string;
  /** A newer release on GitHub. installed: the installer copy updates itself (ready = downloaded); a portable copy only links to it. */
  update?: { version: string; ready: boolean; installed: boolean };
  /** The last look for a newer app version; absent: this copy doesn't look. */
  updateCheck?: "checking" | "latest" | "failed";
  /** The guide's passive path for the current stage, with points to spend (same count as the "unspent" step). */
  trail?: Trail & { unspent: number };
  keyListenError?: string;
  /** Loot filter: the game's filter folder, the .filter files in it (bases to pick), when the file was last written. */
  lootFilter: {
    folder?: string;
    /** File name of this guide's filter, and other filter files Augury wrote before (other guides, older versions). */
    file: string;
    others?: string[];
    bases: string[];
    written?: number;
    stages: number;
    error?: string;
    /** NeverSink's filters in use: their version, when they were downloaded (undefined: the ones that came with the app),
     *  the app's own version of them, and the last update check (latest: a different version is ready to install). */
    neverSink?: { version: string; downloaded?: number; bundled: string; checking?: boolean; checked?: number; latest?: string; error?: string };
    /** Sample drops at four points of the game as the whole filter file shows them (also while the filter is off). */
    preview: (PreviewStop & { stage?: string; drops: PreviewResult[] })[];
    /** Everything a look can be set for, with the look it gets at each preview stop (an index into looks, -1 hidden). */
    items?: { looks: { style: FilterStyle; block: string; by: PreviewResult["by"] }[]; items: (CatalogItem & { at: number[] })[] };
  };
  errors: string[];
  knownLeagues: string[];
  defaultLogPaths: string[];
}

export type SherpaCommand =
  | { type: "pob:use"; as: "character" | "stage"; code?: string; label?: string }
  | { type: "pob:dismiss" }
  | { type: "stage:update"; id: string; label?: string; level?: number; content?: string }
  | { type: "stage:remove"; id: string }
  | { type: "guide:rename"; name: string }
  | { type: "guide:clear" }
  | { type: "guide:import"; files: { name: string; text: string }[] }
  | { type: "character:clear" }
  | { type: "settings:update"; settings: Partial<Settings> }
  | { type: "verdict:dismiss" }
  /** Save the copied upgrade (verdict at this time) as equipped in its slot. */
  | { type: "verdict:equip"; at: number }
  /** Close the overlay's Equip? marker (main process). */
  | { type: "mark:close" }
  | { type: "hint:dismiss" }
  /** Bring Path of Building to the front, or start it (main process). */
  | { type: "pob:show" }
  | { type: "prices:refresh" }
  | { type: "demo:load" }
  | { type: "logpath:browse" }
  | { type: "open:url"; url: string }
  | { type: "window:hide" }
  | { type: "overlay:toggle" }
  | { type: "overlay:hover"; over: boolean }
  | { type: "overlay:move"; x: number; y: number }
  | { type: "overlay:moved" }
  | { type: "overlay:resize"; phase: "start" | "move" | "end" }
  | { type: "overlay:reset" }
  | { type: "gear:toggle" }
  | { type: "frames:toggle"; at?: { x: number; y: number } }
  | { type: "frames:calibrate" }
  | { type: "frames:clear" }
  /** From the key listener: the game's inventory key, Esc or Enter (chat). */
  | { type: "frames:key"; key: "inventory" | "tree" | "escape" | "enter" }
  | { type: "trail:focus"; step?: number }
  | { type: "gear:clear" }
  | { type: "pob:browse" }
  | { type: "card:toggle" }
  | { type: "onboarding:dismiss" }
  /** Restart now and install the downloaded update (handled in main). */
  | { type: "update:install" }
  | { type: "update:check" }
  | { type: "filter:check" }
  | { type: "filter:update" }
  | { type: "filter:bundled" }
  /** A campaign bonus ("Act 1: +30 Spirit (…)") the player has, ticked by hand for the current character. */
  | { type: "bonus:toggle"; label: string }
  | { type: "clipboard:paste" }
  | { type: "craft:pick"; slot: string }
  | { type: "craft:budget"; budget: CraftBudget }
  /** The cheapest price the user saw on trade for a search (SlotPrice.key, PriceCheck keys); no price: forget it. */
  | { type: "price:seen"; key: string; price?: SeenPrice };

/** What sellers list items for, with the short name the app shows. */
export const CURRENCIES: Record<string, string> = {
  "Exalted Orb": "ex",
  "Orb of Transmutation": "transmute",
  "Orb of Augmentation": "aug",
  "Divine Orb": "div",
  "Chaos Orb": "chaos",
  "Orb of Annulment": "annul",
  "Regal Orb": "regal",
  "Orb of Alchemy": "alch",
  "Vaal Orb": "vaal",
  "Mirror of Kalandra": "mirror",
};
/** A price as listed on trade, kept in its own currency so its worth follows the market. */
export interface SeenPrice {
  n: number;
  cur: string;
  /** When it was typed (ms). Absent: saved before prices had a date, so it counts as old. */
  at?: number;
  /** What the slot was searched for then ("Life 56+, cold resistance 27%+"). Other wants: the price no longer fits. */
  want?: string;
}
/** text: its worth now ("1.2 div"), or as typed without a rate. stale: too old or for other mods, so only a reminder. */
export interface SeenView {
  n: number;
  cur: string;
  text: string;
  age: "new" | "aging" | "stale";
  /** "2 days ago", "last: 35 ex" */
  note?: string;
}

/** What closing a slot's gaps costs. buy: a unique's live price, or what the user saw on trade ("?": not looked up). */
export interface SlotPrice {
  how: "buy" | "craft" | "chance";
  text: string;
  /** Where a typed price is kept; absent when the price is live. */
  key?: string;
  seen?: SeenView;
  live?: string;
  /** Crafting it: "1 in 27" or "0.9 ex", and what that gets. */
  craft?: { title: string; text: string };
  advice: { pick: "buy" | "craft" | "look"; head: string; text: string };
}

/** Price check of the item on the Crafting tab. */
export interface PriceCheck {
  now: { live?: string; key?: string; seen?: SeenView; url: string };
  finished?: { text: string; live?: string; key?: string; seen?: SeenView; url: string };
  craft?: { title: string; text: string };
  advice?: SlotPrice["advice"];
}

export interface CraftView {
  source: "copied" | "equipped";
  slot?: string;
  item: { name?: string; baseType: string; rarity: string; itemClass?: string; itemLevel?: number; quality?: number; implicits: string[]; corrupted: boolean; uniqueMods?: { text: string; roll?: number }[] };
  plan: CraftPlan;
  /** One entry per step: currency picture and how many you have (from copied stacks; undefined = not counted). */
  path: { currency: string; icon?: string; count: number; have?: number; price?: string }[];
  check: PriceCheck;
  budget: CraftBudget;
  /** When the item was last copied, and what changed against the copy before. */
  copiedAt?: number;
  change?: string;
}

export interface SherpaApi {
  getState(): Promise<ViewState>;
  send(cmd: SherpaCommand): Promise<void>;
  onState(cb: (s: ViewState) => void): () => void;
}
