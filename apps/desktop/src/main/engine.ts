// App state and logic, free of Electron so it can be unit-tested.
import {
  applyEquipped,
  encodePobCode,
  parsePobXml,
  slotsForItem,
  hasPassive,
  hasThirdRing,
  type Item,
  DEFAULT_THRESHOLDS,
  describeBuild,
  gearDoll,
  vendorSearch,
  modContributions,
  craftKind,
  craftSteps,
  craftPlan,
  craftCost,
  buyOrCraft,
  oddsText,
  coreBuild,
  formatEx,
  similarItemUrl,
  type CraftCost,
  type CraftPlan,
  type CraftWant,
  type CraftBudget,
  isPobCode,
  itemVerdict,
  maxrollStageBuild,
  maxrollStageLevel,
  maxrollStageLevels,
  parseMaxrollBuild,
  splitMaxrollName,
  looksLikeItemText,
  newStageId,
  nextStage,
  parseItemText,
  parsePobCode,
  pickStage,
  rank,
  summarizeLog,
  type Build,
  type Guide,
  type GuideStage,
  type LogEvent,
  type MaxrollBuildFile,
  type LogSummary,
  type PriceIndex,
  addFrame,
  gridGeometry,
  cellsOf,
  clickFrames,
  occupancy,
  placeItem,
  solveFrames,
  itemMarks,
  cellTints,
  validGrid,
  type InvFrame,
  campaignResShift,
  passiveTrail,
  jewelTarget,
  type JewelTarget,
  runeStep,
  type VerdictContext,
  modMaxima,
  filterBands,
  lootFilterBlocks,
  commonDrops,
  parseFilter,
  evaluateFilter,
  filterIndex,
  LOOK_COMMENT,
  previewDropsThrough,
  ruleDrops,
  PREVIEW_STOPS,
  composeByArea,
  filterFileName,
  lootFilterFile,
  lookBlocks,
  filterCatalog,
  filterClass,
  catalogDrop,
  type CatalogItem,
  ENDGAME_AREA,
  STRICTNESS_NAME,
  type FilterBlock,
  type LootFilterStage,
  type Strictness,
  type PreviewData,
  DEFAULT_FILTER_RULES,
} from "@exile-sherpa/core";
import { armourExtra, ascendancyById, baseClass, bases, basesOfType, baseTiers, craftBase, craftData, defenceBase, campaignProgress, dualWield, flaskBase, gemName, itemIcon, itemSize, passiveNode, resolveBase, shieldHit, skillConvert, skillDamage, skillTags, skillWeapons, tradeCategory, tradeStats, treeEdges, treeInfo, treeNode, weaponBase } from "@exile-sherpa/data";
import { CURRENCIES, type PriceCheck, type SeenPrice, type SeenView, type SherpaCommand, type Settings, type SlotPrice, type ViewState } from "../shared/types";

/** Best roll of every mod template, to weigh a copied mod against a full roll. */
const MOD_MAX = modMaxima(craftData);

export const APP_VERSION = "0.19.0";
/** Short fingerprint of copied item text, to know the same item when it is copied again. */
function textKey(text: string): string {
  let h = 5381;
  const t = text.trim();
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
  return `${t.length}:${h >>> 0}`;
}
/** "this ring", "these gloves": the item in a sentence, from its slot. */
const thisItem = (slot?: string) => (/^(Gloves|Boots)$/.test(slot ?? "") ? `these ${slot!.toLowerCase()}` : `this ${(slot ?? "item").replace(/ \d$/, "").toLowerCase()}`);
/** A plan as "Currency ×n: what it does" lines. */
const planText = (p: CraftPlan) => (p.blocked ? [p.blocked] : p.steps.map((st) => `${st.currency}${st.count > 1 ? ` ×${st.count}` : ""}: ${st.text}`));
const VERDICT_TONE: Record<string, string> = { Equip: "green", Sell: "yellow", "Craft base": "blue", Salvage: "salvage", Disenchant: "salvage", Vendor: "salvage", Keep: "blue", Equipped: "blue", Danger: "red" };
export const KNOWN_LEAGUES = ["Conquerors of Wraeclast", "HC Conquerors of Wraeclast", "Standard", "Hardcore"];

export const DEFAULT_SETTINGS: Settings = {
  league: "Conquerors of Wraeclast",
  clientTxtPath: "",
  hotkey: "CommandOrControl+Shift+S",
  cardHotkey: "CommandOrControl+Shift+D",
  gearHotkey: "CommandOrControl+Shift+G",
  framesHotkey: "CommandOrControl+Shift+F",
  inventoryKey: "I",
  treeKey: "P",
  readInventory: true,
  framesEnabled: false, // experimental: placement is unreliable with a full inventory (BUILD_NOTES 82)
  pobBuildFile: "",
  onboardingDone: false,
  alwaysOnTop: false,
  offline: false,
  clipboardWatch: true,
  stageOverride: null,
  thresholds: { ...DEFAULT_THRESHOLDS },
  overlay: { enabled: true, card: true, positions: {}, scale: 100, opacity: 100 },
  lootFilter: { enabled: false, base: "", campaign: "regular", mapsEarly: "strict", mapsLate: "verystrict", looks: {}, ...DEFAULT_FILTER_RULES },
};

export interface Persisted {
  settings: Settings;
  guide: Guide;
  characterCode?: string;
  /** When the character snapshot was taken (ms): passives Client.txt logs after it are applied live. */
  characterAt?: number;
  /** Gear check: item texts confirmed as equipped since the last character refresh, per slot. */
  equipped?: Record<string, string>;
  /** Crafting tab: the copied item (text) or an equipped slot, the budget, and currency stacks counted from Ctrl+C. */
  craft?: { text?: string; slot?: string; budget?: CraftBudget; counts?: Record<string, number>; at?: number; change?: string };
  /** Campaign bonuses ticked off by hand, per character name from Client.txt (the 1.0 log doesn't record them). */
  bonusesDone?: Record<string, string[]>;
  /** Cheapest price the user saw on trade, by what was searched for. */
  seenPrices?: Record<string, SeenPrice>;
}

/** Client.txt time ("2026/12/14 12:21:52", local) in ms. */
export function logTime(ts?: string): number | undefined {
  const m = ts && /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(ts);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : undefined;
}

export function emptyPersisted(): Persisted {
  return { settings: structuredClone(DEFAULT_SETTINGS), guide: { name: "My guide", stages: [] } };
}

/** Merges a loaded file over defaults, dropping anything malformed. */
/** Unknown strictness values (an edited state file) fall back to the defaults. */
function strictnessOk(lf: Settings["lootFilter"]): Settings["lootFilter"] {
  const ok = (v: unknown, d: Strictness): Strictness => (typeof v === "string" && Object.hasOwn(STRICTNESS_NAME, v) ? (v as Strictness) : d);
  const looks = lf.looks && typeof lf.looks === "object" && !Array.isArray(lf.looks) ? lf.looks : {}; // the file writer checks each look
  return { ...lf, looks, campaign: ok(lf.campaign, DEFAULT_SETTINGS.lootFilter.campaign), mapsEarly: ok(lf.mapsEarly, DEFAULT_SETTINGS.lootFilter.mapsEarly), mapsLate: ok(lf.mapsLate, DEFAULT_SETTINGS.lootFilter.mapsLate) };
}

export function sanitizePersisted(raw: unknown): Persisted {
  const p = emptyPersisted();
  if (!raw || typeof raw !== "object") return p;
  const r = raw as Record<string, any>;
  if (r.settings && typeof r.settings === "object") {
    p.settings = {
      ...p.settings,
      ...r.settings,
      thresholds: { ...p.settings.thresholds, ...(r.settings.thresholds ?? {}) },
      overlay: { ...p.settings.overlay, ...(r.settings.overlay ?? {}) },
      lootFilter: strictnessOk({ ...p.settings.lootFilter, ...(r.settings.lootFilter ?? {}) }),
    };
  }
  if (r.guide && Array.isArray(r.guide.stages)) {
    p.guide = {
      name: typeof r.guide.name === "string" ? r.guide.name : "My guide",
      stages: r.guide.stages
        .filter((s: any) => s && typeof s.code === "string" && typeof s.id === "string")
        .map((s: any) => ({ ...s, source: s.source === "maxroll" ? "maxroll" : undefined })),
    };
  }
  if (typeof r.characterCode === "string") p.characterCode = r.characterCode;
  const inv = p.settings.inventory;
  if (inv && !["x0", "y0", "x1", "y1"].every((k) => Number.isFinite((inv as Record<string, unknown>)[k]))) delete p.settings.inventory;
  if (typeof r.characterAt === "number" && Number.isFinite(r.characterAt)) p.characterAt = r.characterAt;
  if (r.equipped && typeof r.equipped === "object")
    p.equipped = Object.fromEntries(Object.entries(r.equipped).filter(([k, v]) => typeof k === "string" && typeof v === "string")) as Record<string, string>;
  if (r.craft && typeof r.craft === "object") {
    const c = r.craft;
    p.craft = {
      text: typeof c.text === "string" ? c.text : undefined,
      slot: typeof c.slot === "string" ? c.slot : undefined,
      budget: ["cheap", "safe", "best"].includes(c.budget) ? c.budget : undefined,
      counts: c.counts && typeof c.counts === "object" ? Object.fromEntries(Object.entries(c.counts).filter(([, v]) => Number.isFinite(v))) as Record<string, number> : undefined,
    };
  }
  if (r.bonusesDone && typeof r.bonusesDone === "object")
    p.bonusesDone = Object.fromEntries(
      Object.entries(r.bonusesDone)
        .filter(([, v]) => Array.isArray(v))
        .map(([k, v]) => [k, (v as unknown[]).filter((x): x is string => typeof x === "string")]),
    );
  if (r.seenPrices && typeof r.seenPrices === "object") p.seenPrices = Object.fromEntries(Object.entries(r.seenPrices).filter(([, v]) => okPrice(v))) as Record<string, SeenPrice>;
  p.settings.overlay.scale = clampScale(p.settings.overlay.scale);
  p.settings.overlay.opacity = clampOpacity(p.settings.overlay.opacity);
  return p;
}

const okPrice = (v: unknown): v is SeenPrice => {
  const { n, cur, at } = (v ?? {}) as SeenPrice;
  return typeof n === "number" && n > 0 && n < 1e8 && Object.hasOwn(CURRENCIES, cur) && (at === undefined || typeof at === "number");
};
/** A typed price counts as fresh for this many days, then as a hint, then it has to be looked up again. */
const PRICE_DAYS = { fresh: 1, max: 3 };
const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
function clampOpacity(v: unknown): number {
  const n = Number(v);
  return v !== undefined && Number.isFinite(n) ? Math.min(100, Math.max(30, Math.round(n))) : 100;
}
function clampScale(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(200, Math.max(75, Math.round(n))) : 100;
}

export interface EngineIO {
  save(p: Persisted): void;
  emit(s: ViewState): void;
  openUrl?(url: string): void;
  defaultLogPaths?: string[];
}

const ALLOWED_URL = /^https:\/\/(www\.pathofexile\.com\/trade2\/|poe\.ninja\/|github\.com\/)/;

export class Engine {
  p: Persisted;
  private builds = new Map<string, Build>();
  private maxrollFiles = new Map<string, MaxrollBuildFile | null>();
  /** The character as last loaded from Path of Building. */
  private pobCharacter?: Build;
  /** Gear check: items confirmed as equipped since then, per slot. */
  private equipped: Record<string, Item> = {};
  private gearActive = false;
  private gearCaptured: string[] = [];
  private pobInfo: ViewState["pob"] = { builds: [] };
  private pendingCode?: string;
  private pendingSummary?: string;
  /** Newest first, at most 4. */
  private verdicts: NonNullable<ViewState["verdict"]>[] = [];
  /** Text of the last copied item, for "verdict:equip". */
  private lastItemText?: string;
  private hint?: string;
  private hintTimer?: ReturnType<typeof setTimeout>;
  /** The hint's text when it is the town reminder. */
  private townHint?: string;
  /** Entered town or hideout and the character wasn't refreshed since. */
  private inTown = false;
  private log: LogSummary = { levels: {}, bonuses: {}, fullHistory: {}, highestAct: 0 };
  private logInfo: ViewState["log"] = { found: false };
  prices: PriceIndex = { uniques: {}, currency: {} };
  private errors: string[] = [];
  private activeClass?: string;
  hotkeyError?: string;
  update?: ViewState["update"];
  updateCheck?: ViewState["updateCheck"];
  keyListenError?: string;

  constructor(persisted: Persisted, private io: EngineIO) {
    this.p = persisted;
    this.relevel(); // guides imported before stage names set the level
    if (persisted.characterCode) {
      try {
        this.pobCharacter = parsePobCode(persisted.characterCode);
      } catch {
        this.errors.push("Saved character code could not be read; copy it again.");
      }
    }
    for (const [slot, text] of Object.entries(persisted.equipped ?? {})) {
      try {
        this.equipped[slot] = parseItemText(text, { resolveBase: (n) => resolveBase(n) });
      } catch {
        /* dropped: unreadable */
      }
    }
  }

  /** The character used everywhere: PoB's snapshot with gear-check items swapped in. */
  private get character(): Build | undefined {
    if (!this.pobCharacter) return undefined;
    const b = applyEquipped(this.pobCharacter, this.equipped);
    if (!this.livePassives.size) return b;
    const set = new Set(b.passives);
    for (const [node, on] of this.livePassives) on ? set.add(node) : set.delete(node);
    return { ...b, passives: [...set] };
  }

  /** Passives allocated (true) or refunded (false) in game since the character snapshot, by PoB node id. */
  private livePassives = new Map<number, boolean>();

  private onPassive(e: { ts?: string; id: string; allocated: boolean }) {
    const node = passiveNode(e.id);
    const at = logTime(e.ts);
    // Events from before the snapshot are already in it; without a time, only lines read live count.
    if (node === undefined || at === undefined || at <= (this.p.characterAt ?? this.startedAt)) return false;
    if (this.pobCharacter?.passives.includes(node) === e.allocated) this.livePassives.delete(node);
    else this.livePassives.set(node, e.allocated);
    return true;
  }
  private readonly startedAt = Date.now();

  private frames: InvFrame[] = [];
  private framesShown = false;
  private calibrating: 0 | 1 | 2 = 0;
  private calA?: { x: number; y: number };
  /** Enter opens and closes the game chat; while it is open, I is typing, not the inventory key. */
  private chatOpen = false;
  /** Full cells from the last inventory picture, kept up to date by followed clicks (index row * 12 + col). */
  private occupied?: boolean[];
  private tints?: number[][];
  /** The empty-cell look, learned from pictures. */
  private emptyLook?: number[];
  private held?: InvFrame;
  private heldFrom?: InvFrame;
  /** Set when a user key press opened the frames: main takes one picture of the grid, then clears it. */
  wantPicture = false;

  /** A picture of the grid, as cell fingerprints (core cellPrints): which cells are full now. */
  onInventoryPicture(prints: number[][]) {
    const r = occupancy(prints, this.emptyLook);
    if (r.template) this.emptyLook = r.template;
    if (!r.occupied.length) return;
    this.occupied = r.occupied;
    this.tints = cellTints(prints);
    this.frames = solveFrames(this.frames, { occupied: r.occupied, tints: this.tints });
    this.emit();
  }

  /** A left click while the inventory is open (screen DIP): frames follow the item the user moves. */
  onInventoryClick(at: { x: number; y: number }, ctrl: boolean) {
    const grid = this.p.settings.inventory;
    if (!grid || !this.framesShown || this.calibrating || !this.p.settings.framesEnabled) return;
    const before = this.frames;
    const s = clickFrames({ frames: this.frames, held: this.held, heldFrom: this.heldFrom }, grid, at, ctrl);
    if (s.frames === before && s.held === this.held) return;
    this.frames = s.frames;
    this.held = s.held;
    this.heldFrom = s.heldFrom;
    if (this.occupied) {
      for (const f of before) if (!s.frames.includes(f)) for (const i of cellsOf(f)) this.occupied[i] = false;
      for (const f of s.frames) if (!before.includes(f)) for (const i of cellsOf(f)) this.occupied[i] = true;
    }
    this.emit();
  }

  private uncheckedCells() {
    if (!this.occupied) return [];
    const covered = new Set(this.frames.flatMap((f) => cellsOf(f)));
    const free = this.occupied.flatMap((o, i) => (o && !covered.has(i) ? [i] : []));
    return itemMarks(free, this.tints).map((i) => ({ col: i % 12, row: Math.floor(i / 12) }));
  }

  /** A hint that says something is done: it goes away by itself. */
  private doneHint(text: string) {
    this.hint = text;
    clearTimeout(this.hintTimer);
    this.hintTimer = setTimeout(() => {
      if (this.hint !== text) return;
      this.hint = undefined;
      this.emit();
    }, 15_000);
  }

  /** For main.ts: something it did that the user should know. */
  setHint(text: string) {
    this.hint = text;
    this.emit();
  }

  /** A new character snapshot from PoB (code or saved file) replaces any gear-check items. */
  private setCharacter(code: string, b: Build) {
    this.inTown = false; // refreshed: the town reminder is done
    if (this.hint && this.hint === this.townHint) this.doneHint("Character updated.");
    this.p.characterCode = code;
    this.p.characterAt = Date.now();
    this.livePassives.clear();
    this.pobCharacter = b;
    this.equipped = {};
    this.p.equipped = undefined;
  }

  /** Path of Building saved the followed build file: take it as the character. */
  usePobXml(xml: string, fileName: string) {
    let b: Build;
    try {
      b = parsePobXml(xml);
    } catch (e) {
      this.pobInfo = { ...this.pobInfo, error: `${fileName}: ${(e as Error).message}` };
      return this.emit();
    }
    const code = encodePobCode(xml);
    // An empty save usually means PoB's character import was not done (or failed) before Ctrl+S.
    const missing = [!Object.keys(b.items).length && "items", !b.skills.length && "skills"].filter(Boolean);
    const warning = missing.length
      ? `${fileName} has no ${missing.join(" and no ")}. In PoB: Import/Export → Character import → import passive tree, then items and skills → Ctrl+S.`
      : undefined;
    const isNew = code !== this.p.characterCode;
    if (isNew) {
      this.setCharacter(code, b);
      this.persist();
    }
    // Saved in town with nothing changed: that is a refresh too.
    if (isNew || this.inTown) {
      this.inTown = false;
      if (warning) this.hint = warning;
      else this.doneHint(`Character updated from Path of Building (${fileName}).`);
    }
    this.pobInfo = { ...this.pobInfo, lastRead: Date.now(), error: undefined, warning };
    this.emit();
  }

  setPobInfo(info: Partial<ViewState["pob"]>) {
    this.pobInfo = { ...this.pobInfo, ...info };
  }

  private filterInfo: Omit<ViewState["lootFilter"], "preview" | "file"> = { bases: [], stages: 0 };
  setFilterInfo(info: Partial<ViewState["lootFilter"]>) {
    this.filterInfo = { ...this.filterInfo, ...info };
  }
  /** One filter stage per area-level band: campaign stages, then the current stage for maps. */
  private filterStages(): LootFilterStage[] {
    const level = Math.max(this.character?.level ?? 1, this.liveLevel() ?? 0);
    const current = pickStage(this.p.guide, level, this.p.settings.stageOverride);
    return filterBands(this.p.guide, current).flatMap((b) => {
      const build = this.stageBuild(b.stage, b.stage.level);
      return build
        ? [{ label: b.stage.label, min: b.min, max: b.max, build, jewel: this.jewel(build)?.base, runes: [b.min, b.max ?? 100].flatMap((lv) => this.stageRunes(b.stage, build, lv)) }]
        : [];
    });
  }
  private readonly filterData: PreviewData = {
    classOf: baseClass,
    tiers: baseTiers,
    basesOfType,
    base: (b) => bases[b],
    size: (b, cls) => itemSize(undefined, b, cls),
  };
  private nsFilters: Partial<Record<Strictness, string>> = {};
  /** NeverSink's filters by strictness: the ones shipped with the app or a downloaded update. Set by main. */
  set bundledFilters(t: Partial<Record<Strictness, string>>) {
    this.nsFilters = t;
    if (this.filterBase) this.filterBase.key = ""; // compose again, with a new version for the preview memo
  }
  /** Reads a .filter file (a name, never a path) from the game's folder. Set by main. */
  readFilterBase: (name: string) => string | undefined = () => undefined;
  private filterBase?: { key: string; at: number; text?: string; blocks: FilterBlock[]; version: number };
  /** The base filter for these settings: the user's own file, or NeverSink's with the chosen strictness in the
   *  campaign (area 1-64), early (area 65-74) and late (75+) maps. undefined when the user's file can't be read. */
  baseFilter(lf: Settings["lootFilter"]): { text: string; blocks: FilterBlock[]; version: number } | undefined {
    const key = lf.base || `neversink:${lf.campaign}:${lf.mapsEarly}:${lf.mapsLate}`;
    const now = Date.now();
    // a user's file can change on disk: read it again at most every 30 s, parse only when the text changed
    if (this.filterBase?.key !== key || (lf.base && now - this.filterBase.at > 30_000)) {
      const t = this.nsFilters;
      const ns = (s: Strictness) => t[s] ?? t.regular ?? "";
      const text = lf.base
        ? this.readFilterBase(lf.base)
        : composeByArea([
            { text: ns(lf.campaign), label: `NeverSink's ${STRICTNESS_NAME[lf.campaign]} filter`, min: 1, max: ENDGAME_AREA - 1 },
            { text: ns(lf.mapsEarly), label: `NeverSink's ${STRICTNESS_NAME[lf.mapsEarly] ?? "Regular"} filter`, min: ENDGAME_AREA, max: 74 },
            { text: ns(lf.mapsLate), label: `NeverSink's ${STRICTNESS_NAME[lf.mapsLate] ?? "Regular"} filter`, min: 75 },
          ]);
      const same = this.filterBase?.key === key && this.filterBase.text === text;
      this.filterBase = same
        ? { ...this.filterBase!, at: now }
        : { key, at: now, text, blocks: text ? parseFilter(text) : [], version: (this.filterBase?.version ?? 0) + 1 };
    }
    const b = this.filterBase;
    return b.text === undefined ? undefined : { text: b.text, blocks: b.blocks, version: b.version };
  }
  /** The blocks written before the base filter: the user's own looks, then Augury's for the whole guide (none without one). */
  private auguryBlocks(base: FilterBlock[] | undefined): { blocks: string; stages: number } {
    const lf = this.p.settings.lootFilter;
    const stages = this.filterStages();
    const guide = stages.length ? lootFilterBlocks(stages, lf, this.filterData, base) : "";
    return { blocks: [lookBlocks(lf.looks), guide].filter(Boolean).join("\n"), stages: stages.length };
  }
  /** The guide's own filter file. Guides from PoB codes all start as "My guide", so those get the ascendancy too. */
  filterFile(): string {
    const { name, stages } = this.p.guide;
    const b = name === "My guide" && stages[0] ? this.stageBuild(stages[0], stages[0].level) : undefined;
    return filterFileName(b ? `${name} ${b.ascendancy || b.className}` : name);
  }
  /** What main writes before the base filter; undefined without a guide. */
  lootFilter(): { blocks: string; stages: number } | undefined {
    const out = this.auguryBlocks(this.baseFilter(this.p.settings.lootFilter)?.blocks);
    return out.stages ? out : undefined;
  }
  private catalogMemo?: { version?: number; value: CatalogItem[] };
  /** Every item a look can be set for, from the base filter and the gear bases. */
  private catalog(bf: { blocks: FilterBlock[]; version: number } | undefined): CatalogItem[] {
    if (this.catalogMemo && this.catalogMemo.version === bf?.version) return this.catalogMemo.value;
    const gear = Object.keys(bases).flatMap((name) => {
      const cls = filterClass(bases[name]);
      return cls ? [{ name, cls }] : [];
    });
    this.catalogMemo = { version: bf?.version, value: filterCatalog(bf?.blocks ?? [], gear) };
    return this.catalogMemo.value;
  }
  private previewMemo?: { key: string; value: Pick<ViewState["lootFilter"], "preview" | "items"> };
  /** Sample drops at four points of the game, run through the whole filter file (Augury's blocks + the base filter). */
  private filterPreview(): Pick<ViewState["lootFilter"], "preview" | "items"> {
    const lf = this.p.settings.lootFilter;
    const level = Math.max(this.character?.level ?? 1, this.liveLevel() ?? 0);
    const current = pickStage(this.p.guide, level, this.p.settings.stageOverride);
    const bf = this.baseFilter(lf);
    const base = bf?.blocks ?? [];
    const key = [JSON.stringify(lf), current?.id, this.p.guide.stages.map((s) => `${s.id}:${s.code.length}`).join(","), bf?.version].join("|");
    if (this.previewMemo?.key === key) return this.previewMemo.value;
    const stages = this.filterStages();
    // the file as main writes it, so line numbers in the preview are the file's own
    const blocks = parseFilter(lootFilterFile(this.auguryBlocks(base).blocks, bf?.text ?? "", ""));
    const preview = PREVIEW_STOPS.map((stop) => {
      const st = stages.find((s) => stop.area >= s.min && (s.max === undefined || stop.area <= s.max));
      const named = new Set(st ? Object.values(st.build.items).map((i) => i.baseType) : []);
      const drops = [...(st ? ruleDrops(stop, st, lf, this.filterData, base) : []), ...commonDrops(stop, this.filterData, named)];
      return { ...stop, stage: st?.label, drops: previewDropsThrough(blocks, drops) };
    });
    // every item of the looks list at the four stops, with the looks it gets (one table, the rows point into it)
    const looks: NonNullable<ViewState["lootFilter"]["items"]>["looks"] = [];
    const seen = new Map<string, number>();
    const only = filterIndex(blocks);
    const items = this.catalog(bf).map((c) => ({
      ...c,
      at: PREVIEW_STOPS.map((stop) => {
        const item = catalogDrop(this.filterData, c, lf.looks?.[c.name]?.rarity ?? "Normal", stop);
        const v = evaluateFilter(only(item), item);
        if (!v.shown) return -1;
        const by = !v.line ? "none" : v.block.startsWith(LOOK_COMMENT) ? "you" : v.block.startsWith("Exile's Augury") ? "augury" : "base";
        const k = JSON.stringify([v.style, v.block, by]);
        if (!seen.has(k)) seen.set(k, looks.push({ style: v.style, block: v.block, by }) - 1);
        return seen.get(k)!;
      }),
    }));
    const value = { preview, items: { looks, items } };
    this.previewMemo = { key, value };
    return value;
  }
  private runeCache = new Map<string, string[]>();
  /** The rune the rune advisor picks for each non-unique guide item (with one rune socket), for a character of this level. */
  private stageRunes(st: GuideStage, build: Build, level: number): string[] {
    const key = `${st.id}|${st.code.length}|${level}`;
    let out = this.runeCache.get(key);
    if (!out) {
      out = [];
      for (const slot of ["Weapon 1", "Weapon 2", "Body Armour", "Helmet", "Gloves", "Boots"]) {
        const it = build.items[slot];
        if (!it || it.rarity === "Unique") continue;
        const item = { ...it, sockets: "S", mods: it.mods.filter((m) => m.kind !== "rune") };
        // The guide as the character: the rune depends on the stage only, so the filter doesn't change with your gear.
        const step = runeStep(item, slot, { ...this.verdictCtx(item, build), character: { ...build, level } }, craftData);
        if (step) out.push(step.currency);
      }
      this.runeCache.set(key, out);
    }
    return out;
  }


  /** Gear check: a copied equipment item goes into its slot (rings: Ring 1, then Ring 2, then a third slot if there is one). */
  private equipItem(text: string) {
    let item: Item;
    try {
      item = parseItemText(text, { resolveBase: (n) => resolveBase(n) });
    } catch (e) {
      this.errors.push(`Could not read the copied item: ${(e as Error).message}`);
      return this.emit();
    }
    const slots = slotsForItem(item, baseClass(item.baseType)).filter((s) => !/^(Flask|Charm)/.test(s));
    if (slots[0] === "Ring 1" && hasThirdRing(this.character)) slots.push("Ring 3");
    if (!slots.length) {
      this.hint = `Gear check: ${item.name ?? item.baseType} is not equipment for the 9 gear slots; skipped.`;
      return this.emit();
    }
    const slot = slots.find((s) => !this.gearCaptured.includes(s)) ?? slots[slots.length - 1];
    this.equipped[slot] = item;
    this.p.equipped = { ...(this.p.equipped ?? {}), [slot]: text };
    this.gearCaptured = [...this.gearCaptured.filter((s) => s !== slot), slot];
    this.hint = `Gear check: ${item.name ?? item.baseType} → ${slot} (${this.gearCaptured.length} slots so far).`;
    this.persist();
    this.emit();
  }

  private build(code: string): Build | undefined {
    let b = this.builds.get(code);
    if (!b) {
      try {
        b = parsePobCode(code);
        this.builds.set(code, b);
      } catch {
        return undefined;
      }
    }
    return b;
  }

  private maxroll(code: string): MaxrollBuildFile | undefined {
    if (!this.maxrollFiles.has(code)) {
      try {
        this.maxrollFiles.set(code, parseMaxrollBuild(code));
      } catch {
        this.maxrollFiles.set(code, null);
      }
    }
    return this.maxrollFiles.get(code) ?? undefined;
  }

  /** The guide target of a stage; Maxroll stages depend on the character level. */
  stageBuild(st: GuideStage, level: number): Build | undefined {
    if (st.source !== "maxroll") return this.build(st.code);
    const f = this.maxroll(st.code);
    return f && { ...maxrollStageBuild(f, level, { gemName, resolveBase, ascendancy: ascendancyById, passiveNode, passiveName: (n) => treeNode(n)?.name, skillTags }), level: st.level };
  }

  /** Start levels of Maxroll stages depend on the guide's other stages. A level that isn't the file's own was set before, maybe by the player: it stays. */
  private relevel() {
    const st = this.p.guide.stages.filter((s) => s.source === "maxroll" && this.maxroll(s.code));
    const files = st.map((s) => this.maxroll(s.code)!);
    maxrollStageLevels(files).forEach((l, i) => st[i].level === maxrollStageLevel(files[i]) && (st[i].level = l));
  }

  /**
   * Imports Maxroll .build files (one per stage). Files from the guide already loaded (same
   * planner link) replace stages with the same name or are added; any other guide is replaced.
   */
  importBuilds(files: { name: string; text: string }[]) {
    const parsed: MaxrollBuildFile[] = [];
    for (const f of Array.isArray(files) ? files.slice(0, 20) : []) {
      try {
        if (typeof f?.text !== "string" || f.text.length > 4_000_000) throw new Error("not a readable file");
        parsed.push(parseMaxrollBuild(f.text));
      } catch (e) {
        this.errors.push(`${String(f?.name ?? "File").slice(0, 80)}: ${(e as Error).message}`);
      }
    }
    if (!parsed.length) return this.emit();
    const link = parsed[0].link;
    const g = this.p.guide;
    const sameGuide = g.stages.length > 0 && g.stages.every((s) => s.source === "maxroll" && this.maxroll(s.code)?.link === link);
    if (!sameGuide) {
      this.p.guide = { name: splitMaxrollName(parsed[0].name).guide, stages: [] };
      this.p.settings.stageOverride = null;
    }
    const others = parsed.filter((f) => f.link !== link);
    if (others.length) this.errors.push(`Only "${this.p.guide.name}" was imported: ${others.length} of the files belong${others.length === 1 ? "s" : ""} to another guide. Import one guide at a time.`);
    for (const file of parsed.filter((f) => f.link === link)) {
      const label = splitMaxrollName(file.name).stage;
      const stage: GuideStage = { id: newStageId(), label, level: maxrollStageLevel(file), code: JSON.stringify(file), source: "maxroll" };
      const i = this.p.guide.stages.findIndex((s) => s.label === label);
      if (i >= 0) this.p.guide.stages[i] = { ...stage, id: this.p.guide.stages[i].id, content: this.p.guide.stages[i].content };
      else this.p.guide.stages.push(stage);
    }
    this.relevel();
    this.persist();
    this.emit();
  }

  /** Live level from Client.txt, if it belongs to the loaded character's class. */
  liveLevel(): number | undefined {
    const ch = this.character;
    const name = this.log.activeChar;
    if (!ch || !name || !this.logMatchesCharacter(this.activeClass)) return undefined;
    const lvl = this.log.levels[name];
    return lvl && lvl > ch.level ? lvl : undefined;
  }

  logMatchesCharacter(charClass?: string): boolean {
    const ch = this.character;
    if (!ch || !charClass) return true;
    return charClass === ch.className || charClass === ch.ascendancy;
  }

  view(): ViewState {
    const s = this.p.settings;
    const stages = [...this.p.guide.stages].sort((a, b) => a.level - b.level);
    const live = this.liveLevel();
    const level = Math.max(this.character?.level ?? 1, live ?? 0);
    const stage = pickStage(this.p.guide, level, s.stageOverride);
    let ranking: ViewState["ranking"];
    let doll: ViewState["doll"];
    let vendor: ViewState["vendor"];
    let core: ViewState["core"];
    const stageBuild = stage ? this.stageBuild(stage, level) : undefined;
    if (this.character && stage && stageBuild) {
      const name = this.log.activeChar;
      let campaign: ReturnType<typeof campaignProgress>;
      if (name && this.log.fullHistory[name] && this.logMatchesCharacter(this.activeClass)) {
        campaign = campaignProgress(this.log.highestAct, this.log.bonuses[name], this.p.bonusesDone?.[name]);
      }
      const ctx = {
        character: this.character,
        stage,
        stageBuild,
        nextStage: nextStage(this.p.guide, stage),
        liveLevel: live,
        act: this.log.activeChar && this.logMatchesCharacter(this.activeClass) ? this.log.highestAct : undefined,
        tree: treeInfo,
        tradeStats,
        tradeCategory,
        prices: this.prices,
        thresholds: s.thresholds,
        league: s.league,
        campaign,
        maxPerPanel: 50,
        jewel: this.jewel(stageBuild),
      };
      const r = rank(ctx);
      ranking = { activities: r.activities, gear: r.gear };
      doll = gearDoll(ctx, r.gaps, r.gear);
      const boots = ctx.character.items["Boots"]?.mods.reduce((n, m) => n + (modContributions(m).movementSpeed ?? 0), 0) ?? 0;
      vendor = vendorSearch(doll, undefined, !hasPassive(this.character, "Chaos Inoculation"), boots);
      core = coreBuild(ctx);
      for (const d of doll) {
        const mine = ctx.character.items[d.slot];
        const plan = d.craftSteps && mine && craftPlan(mine, craftBase(mine.baseType), d.targets ?? [], craftData, this.p.craft?.budget ?? "safe");
        // Slot details show the same steps as the Crafting tab.
        if (plan) d.craftSteps = planText(plan);
        if (d.state !== "ok" && d.finished) d.price = this.slotPrice(d, stage.id, stageBuild.items[d.slot], plan || undefined);
      }
      this.lastDoll = doll;
      if (!s.offline) {
        const ch = ctx.character;
        for (const d of doll) {
          const mine = ch.items[d.slot];
          const want = stageBuild.items[d.slot];
          const url = mine ? itemIcon(mine.name, mine.baseType) : want && itemIcon(want.name, want.baseType);
          if (url) d.icon = { url, target: !mine };
        }
      }
    }
    const nPrices = Object.keys(this.prices.uniques).length + Object.keys(this.prices.currency).length;
    return {
      version: APP_VERSION,
      settings: s,
      guide: {
        name: this.p.guide.name,
        stages: stages.map((st) => {
          const b = this.stageBuild(st, st.level);
          return { id: st.id, label: st.label, level: st.level, content: st.content, source: st.source, summary: b ? describeBuild(b) : "Unreadable guide stage" };
        }),
      },
      stage: stage ? { id: stage.id, label: stage.label, auto: !s.stageOverride || s.stageOverride !== stage.id } : undefined,
      character: this.character
        ? { summary: describeBuild(this.character), codeLevel: this.character.level, liveLevel: live, livePassives: this.livePassives.size || undefined }
        : undefined,
      ranking,
      doll,
      vendor,
      core,
      craft: this.craftView(doll, stageBuild, stage?.id),
      pendingPob: this.pendingSummary ? { summary: this.pendingSummary } : undefined,
      gearCheck: { active: this.gearActive, captured: this.gearCaptured, equipped: Object.keys(this.equipped) },
      frames: {
        shown: this.framesShown && this.p.settings.framesEnabled,
        calibrating: this.calibrating,
        grid: this.p.settings.inventory,
        items: this.frames,
        unchecked: this.uncheckedCells(),
      },
      pob: this.pobInfo,
      verdict: this.verdicts[0],
      recentVerdicts: this.verdicts,
      hint: this.hint,
      hintPob: (this.inTown && !!this.hint && this.hint === this.townHint) || undefined,
      town: this.inTown
        ? { viaFile: !!this.p.settings.pobBuildFile, ...(this.character && (this.liveLevel() ?? 0) > this.character.level ? { pobLevel: this.character.level, level: this.liveLevel() } : {}) }
        : undefined,
      log: this.logInfo,
      prices: {
        status: s.offline ? "offline" : nPrices === 0 ? "none" : this.prices.stale ? "stale" : "ok",
        fetchedAt: this.prices.fetchedAt,
        count: nPrices,
        exPerDivine: this.prices.exPerDivine,
      },
      hotkeyError: this.hotkeyError,
      update: this.update,
      updateCheck: this.updateCheck,
      trail: this.trailView(stageBuild, level),
      keyListenError: this.keyListenError,
      lootFilter: { ...this.filterInfo, file: this.filterFile(), ...this.filterPreview() },
      errors: this.errors.slice(-3),
      knownLeagues: KNOWN_LEAGUES,
      defaultLogPaths: this.io.defaultLogPaths ?? [],
    };
  }

  emit() {
    this.io.emit(this.view());
  }

  private lastDoll?: ViewState["doll"];
  /** The jewel the build wants (guide stage first) and the character's jewel sockets. */
  private jewel(stageBuild: Build | undefined): JewelTarget | undefined {
    return jewelTarget(this.character, stageBuild, craftData, { skillTags, skillWeapons, defenceBase, classOf: baseClass, nodeKind: (n) => treeNode(n)?.kind });
  }
  /** Mods the crafting plan aims for: the guide slot's wants, or the jewel target's for jewels. */
  private wantsFor(item: Item, slot: string | undefined, stageBuild?: Build): NonNullable<ViewState["doll"]>[number]["wants"] & object {
    if (/Jewel/i.test(item.itemClass ?? baseClass(item.baseType) ?? "")) return (this.jewel(stageBuild)?.wants ?? []).map((w) => ({ template: w.template, required: false }));
    return this.lastDoll?.find((d) => d.slot === slot)?.targets ?? [];
  }
  /** Crafting plan as "Currency ×n: what it does" lines, for the verdict card and slot details. */
  private planLines(item: Item, wants: CraftWant[]): string[] {
    return planText(craftPlan(item, craftBase(item.baseType), wants, craftData, this.p.craft?.budget ?? "safe"));
  }

  private money = (ex: number) => formatEx(ex, this.prices.exPerDivine);
  private slotKey = (stageId: string, slot: string) => `${this.p.settings.league}|${stageId}|${slot}`;
  private uniquePrice = (item: Item | undefined) => (item?.rarity === "Unique" && item.name ? this.prices.uniques[item.name] : undefined);

  /**
   * The price the user typed, worth what its currency is worth now; no ex while there is no rate for it, or once it is stale.
   * want: what the slot is searched for now. shortcut: that text names 6 mods at most; compare the filters if more ever matter.
   */
  private seen(key: string | undefined, want?: string): { ex?: number; view?: SeenView; old?: string } {
    const p = key === undefined ? undefined : this.p.seenPrices?.[key];
    if (!p) return {};
    const typed = { n: p.n, cur: p.cur, text: `${p.n} ${CURRENCIES[p.cur]}` };
    const age = p.at === undefined ? Infinity : (Date.now() - p.at) / 86_400_000;
    const ago = days(Math.floor(age));
    if (p.at !== undefined && want !== undefined && p.want !== want) return { view: { ...typed, age: "stale", note: `last: ${typed.text}, for other mods` } };
    if (age >= PRICE_DAYS.max) return { view: { ...typed, age: "stale", note: `last: ${typed.text}${p.at === undefined ? "" : `, ${ago} ago`}` } };
    const rate = p.cur === "Exalted Orb" ? 1 : this.prices.currency[p.cur];
    const ex = rate === undefined ? undefined : p.n * rate;
    const view = { ...typed, text: ex === undefined ? typed.text : this.money(ex) };
    return age < PRICE_DAYS.fresh ? { ex, view: { ...view, age: "new" } } : { ex, view: { ...view, age: "aging", note: `${ago} ago` }, old: ago };
  }
  /** Buy or craft; says so when it rests on a typed price that is getting old. */
  private advice(cost: CraftCost | undefined, live: number | undefined, seen: { ex?: number; old?: string }, slot: string | undefined): SlotPrice["advice"] {
    const a = buyOrCraft(cost, live ?? seen.ex, this.money, thisItem(slot));
    const rests = live === undefined && seen.ex !== undefined && (a.pick === "buy" || !cost?.sure);
    return rests && seen.old ? { ...a, text: `${a.text} That price is ${seen.old} old, so check it again.` } : a;
  }

  /** "1 in 27" / "0.9 ex" with the line under it, for the single step that gets closest. */
  private craftOffer(c: CraftCost | undefined): SlotPrice["craft"] {
    const b = c?.best;
    if (!c || !b) return undefined;
    const price = b.ex !== undefined ? ` (${this.money(b.ex)})` : "";
    if (c.sure) return { title: c.ex !== undefined ? this.money(c.ex) : "Sure", text: `${b.currency}${price}, works every time` };
    if (!b.oneIn) return b.ex !== undefined ? { title: this.money(b.ex), text: `${b.currency} brings ${b.text}${b.only ? ", the rest takes luck" : ""}` } : undefined;
    return { title: oddsText(b.oneIn), text: `per ${b.currency}${price}, ${b.only ? "and only " : ""}for ${b.text}` };
  }

  /** What closing this slot's gaps costs: a unique's live price, a sure craft, the price the user saw, or the odds of one orb. */
  private slotPrice(d: NonNullable<ViewState["doll"]>[number], stageId: string, target: Item | undefined, plan?: CraftPlan): SlotPrice {
    const unique = target?.rarity === "Unique";
    const liveEx = this.uniquePrice(target);
    const key = unique ? undefined : this.slotKey(stageId, d.slot);
    const typed = this.seen(key, d.finished?.text);
    const seen = typed.view;
    const usable = seen && seen.age !== "stale" ? seen : undefined;
    const cost = plan && craftCost(plan, this.prices.currency);
    const advice = this.advice(cost, liveEx, typed, d.slot);
    const rest = { key, seen, live: liveEx !== undefined ? this.money(liveEx) : undefined, craft: this.craftOffer(cost), advice };
    if (cost?.sure && advice.pick === "craft") return { how: "craft", text: cost.ex !== undefined ? this.money(cost.ex) : "sure", ...rest };
    if (liveEx === undefined && !usable && cost?.oneIn && cost.lucky === 1) return { how: "chance", text: oddsText(cost.oneIn), ...rest };
    return { how: "buy", text: rest.live ?? (usable ? `${usable.age === "aging" ? "~" : ""}${usable.text}` : "?"), ...rest };
  }

  /** Price check on the Crafting tab: what the item is worth now, what a finished one costs, and what crafting it takes. */
  private priceCheck(item: Item, slot: string | undefined, plan: CraftPlan, doll: ViewState["doll"], stageId?: string, target?: Item): PriceCheck {
    const league = this.p.settings.league;
    const live = this.uniquePrice(item);
    const key = item.rarity === "Unique" ? undefined : `${league}|item|${item.name ?? item.baseType}|${textKey(item.mods.map((m) => m.text).join("\n"))}`;
    const now = { live: live !== undefined ? this.money(live) : undefined, key, seen: this.seen(key).view, url: similarItemUrl(item, { league, slot, category: tradeCategory(item.baseType), baseType: resolveBase(item.baseType) ?? item.baseType }, tradeStats) };
    const d = doll?.find((x) => x.slot === slot);
    if (item.rarity === "Unique" || !plan.aims.length || plan.blocked) return { now };
    const fin = d?.finished ?? undefined;
    const uniqueEx = this.uniquePrice(target);
    const finKey = fin && target?.rarity !== "Unique" && stageId && slot ? this.slotKey(stageId, slot) : undefined;
    const finSeen = this.seen(finKey, fin?.text);
    const cost = craftCost(plan, this.prices.currency);
    const each = cost?.ex !== undefined ? `, ${this.money(cost.ex)} ${cost.lucky > 1 ? `each time you try ${cost.lucky > 2 ? "them all" : "both"}` : "a try"}` : "";
    const craft = cost?.sure
      ? { title: cost.ex !== undefined ? this.money(cost.ex) : "Sure", text: "Every step works for sure" }
      : cost?.oneIn
        ? { title: oddsText(cost.oneIn), text: `${["", "One lucky orb", "Two lucky orbs", "Three lucky orbs"][cost.lucky] ?? `${cost.lucky} lucky orbs`} needed${each}` }
        : { title: "No way", text: `Orbs can't bring ${plan.aims.filter((a) => a.step === undefined).map((a) => a.text).join(" or ") || "what is missing"} with this budget` };
    return {
      now,
      finished: fin && { text: fin.text, url: fin.url, key: finKey, seen: finSeen.view, live: uniqueEx !== undefined ? this.money(uniqueEx) : undefined },
      craft,
      advice: this.advice(cost, uniqueEx, finSeen, slot),
    };
  }

  /** First currency of the last shown plan: used up when the item comes back changed. */
  private craftFirst?: string;
  /** The guide's passive path, ticked off by the character's passives (PoB snapshot plus allocations from Client.txt). */
  private trailView(guide: Build | undefined, level: number): ViewState["trail"] {
    if (!guide?.passiveSteps?.length) return undefined;
    const taken = this.character?.passives ?? [];
    const t = passiveTrail(guide.passiveSteps, taken, treeNode, treeEdges, this.trailFocus);
    // Same count as rank's "Spend N unspent passive points": tree nodes only (no class start, no ascendancy).
    const tree = taken.filter((n) => (treeNode(n)?.kind ?? 4) !== 4).length;
    return { ...t, unspent: this.character ? Math.max(0, level - 1 - tree) : 0 };
  }

  /** A later trail step picked in the Tree tab: the map is framed on it (not saved). */
  private trailFocus?: number;

  private craftView(doll: ViewState["doll"], stageBuild?: Build, stageId?: string): ViewState["craft"] {
    const c = this.p.craft;
    const item: Item | undefined = c?.text ? parseItemText(c.text, { resolveBase: (n) => resolveBase(n) }) : c?.slot ? this.character?.items[c.slot] : undefined;
    if (!c || !item) return undefined;
    const wants = /Jewel/i.test(item.itemClass ?? baseClass(item.baseType) ?? "") ? this.wantsFor(item, c.slot, stageBuild) : (doll?.find((d) => d.slot === c.slot)?.targets ?? []);
    const plan = craftPlan(item, craftBase(item.baseType), wants, craftData, c.budget ?? "safe");
    const rune = !plan.blocked && c.slot ? runeStep(item, c.slot, this.verdictCtx(item, stageBuild), craftData, c.counts) : undefined;
    if (rune) {
      const vaal = plan.steps.findIndex((s) => s.currency === "Vaal Orb"); // corrupting stays the very last step
      plan.steps.splice(vaal < 0 ? plan.steps.length : vaal, 0, rune);
    }
    this.craftFirst = plan.steps[0]?.currency;
    const offline = this.p.settings.offline;
    return {
      source: c.text ? "copied" : "equipped",
      slot: c.slot,
      item: {
        name: item.name,
        baseType: item.baseType,
        rarity: item.rarity,
        itemClass: item.itemClass,
        itemLevel: item.itemLevel,
        quality: item.quality,
        implicits: item.mods.filter((m) => m.kind === "implicit").map((m) => m.text),
        uniqueMods: item.rarity === "Unique" ? item.mods.filter((m) => m.kind === "unique").map((m) => ({ text: m.text, roll: m.roll })) : undefined,
        corrupted: item.corrupted,
      },
      plan,
      path: plan.steps.map((st) => ({ currency: st.currency, icon: offline ? undefined : itemIcon(undefined, st.currency), count: st.count, have: c.counts?.[st.currency], price: this.prices.currency[st.currency] !== undefined ? this.money(this.prices.currency[st.currency] * st.count) : undefined })),
      check: this.priceCheck(item, c.slot, plan, doll, stageId, c.slot ? stageBuild?.items[c.slot] : undefined),
      budget: c.budget ?? "safe",
      copiedAt: c.text ? c.at : undefined,
      change: c.change,
    };
  }

  /** A copied item becomes the crafting tab's item; the same base copied again after an orb counts as a step. */
  private craftCopied(item: Item, text: string, slot?: string) {
    const c = (this.p.craft ??= {});
    if (item.rarity === "Currency") {
      const n = parseInt((item.properties["Stack Size"] ?? "").split("/")[0].replace(/\D/g, ""), 10);
      if (Number.isFinite(n)) (c.counts ??= {})[item.baseType] = n;
      this.persist();
      return;
    }
    if (!slot || !["Normal", "Magic", "Rare", "Unique"].includes(item.rarity)) return;
    let change: string | undefined;
    const prev = c.text && parseItemText(c.text, { resolveBase: (n) => resolveBase(n) });
    if (prev && prev.baseType === item.baseType && prev.itemLevel === item.itemLevel && textKey(c.text!) !== textKey(text)) {
      const was = new Set(prev.mods.map((m) => m.text));
      const now = new Set(item.mods.map((m) => m.text));
      const added = item.mods.filter((m) => !was.has(m.text) && m.kind !== "implicit").map((m) => m.text);
      const removed = prev.mods.filter((m) => !now.has(m.text) && m.kind !== "implicit").map((m) => m.text);
      change = [
        prev.rarity !== item.rarity ? `Now ${item.rarity.toLowerCase()}.` : "",
        added.length ? `Added: ${added.join(", ")}.` : "",
        removed.length ? `Removed: ${removed.join(", ")}.` : "",
        prev.quality !== item.quality ? `Quality ${item.quality ?? 0}%.` : "",
      ]
        .filter(Boolean)
        .join(" ");
      const used = this.craftFirst;
      if (used && c.counts?.[used] !== undefined) c.counts[used] = Math.max(0, c.counts[used] - 1);
    } else if (prev && textKey(c.text!) === textKey(text)) change = c.change;
    Object.assign(c, { text, slot, at: Date.now(), change });
    this.persist();
  }
  private persist() {
    this.io.save(this.p);
  }

  /** Handles new clipboard text. Returns what it was recognised as. */
  /** at: where the cursor was at Ctrl+C (screen DIP), for the inventory frames. */
  onClipboard(text: string, at?: { x: number; y: number }): "pob" | "item" | "ignored" {
    if (!this.p.settings.clipboardWatch || !text) return "ignored";
    if (looksLikeItemText(text)) {
      if (this.gearActive) this.equipItem(text);
      else this.checkItem(text, at);
      return "item";
    }
    if (isPobCode(text)) {
      const b = this.build(text.trim());
      if (!b) return "ignored";
      this.pendingCode = text.trim();
      this.pendingSummary = describeBuild(b);
      this.emit();
      return "pob";
    }
    return "ignored";
  }

  /** What the verdict (and the rune advisor) needs about the character, guide stage and game data. */
  private verdictCtx(item: Item, sb: Build | undefined): VerdictContext {
    return {
      character: this.character,
      stageBuild: sb,
      jewel: this.jewel(sb),
      prices: this.prices,
      thresholds: this.p.settings.thresholds,
      baseClass: baseClass(item.baseType),
      weaponBase,
      defenceBase,
      armourExtra,
      flaskBase,
      skillWeapons,
      skillTags,
      skillDamage,
      skillConvert,
      shieldHit,
      dualWield,
      classOf: baseClass,
      craftData,
      craftBase,
      modMax: (t) => MOD_MAX[t],
      resShift: this.character ? campaignResShift(this.character, this.log.activeChar && this.logMatchesCharacter(this.activeClass) ? this.log.highestAct : undefined) : 0,
    };
  }

  checkItem(text: string, at?: { x: number; y: number }) {
    try {
      const item = parseItemText(text, { resolveBase: (n) => resolveBase(n) });
      const level = Math.max(this.character?.level ?? 1, this.liveLevel() ?? 0);
      const stage = pickStage(this.p.guide, level, this.p.settings.stageOverride);
      const sb = stage ? this.stageBuild(stage, level) : undefined;
      const v = itemVerdict(item, { ...this.verdictCtx(item, sb), character: this.character && { ...this.character, level }, stageLabel: stage?.label });
      if (v.verdict === "Equip" || v.verdict === "Craft base") {
        const steps = this.planLines(item, this.wantsFor(item, v.slot, sb));
        if (steps.length) v.craft = steps;
      }
      // Only a clear upgrade for a slot is offered as "Equip?": not "UPGRADE LATER", and not jewels (no slot).
      const equipSlot = v.verdict === "Equip" && v.slot && v.headline.startsWith("UPGRADE:") ? v.slot : undefined;
      // Items worth selling get a trade search the player opens in the browser (the app never searches itself).
      const league = this.p.settings.league;
      const priceUrl = v.verdict === "Sell" || /price-check it/.test(v.headline) ? similarItemUrl(item, { league, slot: v.slot, category: tradeCategory(item.baseType), baseType: resolveBase(item.baseType) ?? item.baseType }, tradeStats) : undefined;
      this.verdicts = [{ ...v, itemName: item.name ?? item.baseType, at: Date.now(), equipSlot, priceUrl }, ...this.verdicts].slice(0, 4);
      this.lastItemText = text;
      const jewel = /Jewel/i.test(item.itemClass ?? baseClass(item.baseType) ?? "");
      this.craftCopied(item, text, v.slot ?? slotsForItem(item, baseClass(item.baseType))[0] ?? (jewel ? "Jewel" : undefined));
      const grid = this.p.settings.inventory;
      const size = itemSize(item.name, item.baseType, item.itemClass);
      const key = textKey(text);
      const others = this.frames.filter((f) => f.key !== key);
      const spot = grid && at && this.p.settings.framesEnabled && placeItem(grid, at, size.w, size.h, { occupied: this.occupied, tints: this.tints, others });
      if (spot && grid && at) {
        const { cw, ch, left, top } = gridGeometry(grid);
        // key: the same item copied again elsewhere was moved, so its old frame goes
        const f = { ...spot, tone: VERDICT_TONE[v.verdict], label: `${v.verdict}: ${item.name ?? item.baseType}`, key, ac: (at.x - left) / cw, ar: (at.y - top) / ch };
        // with a picture, all frames are placed again together; without, the new one replaces those it overlaps
        this.frames = this.occupied ? solveFrames([...others, f], { occupied: this.occupied, tints: this.tints }) : addFrame(this.frames, f);
        this.framesShown = true; // copied over the grid: the inventory is open
      }
    } catch (e) {
      this.errors.push(`Could not read the copied item: ${(e as Error).message}`);
    }
    this.emit();
  }

  useCode(code: string, as: "character" | "stage", label?: string) {
    const b = this.build(code.trim());
    if (!b) {
      this.errors.push("That is not a readable Path of Building code.");
      this.emit();
      return;
    }
    if (as === "character") {
      this.setCharacter(code.trim(), b);
    } else {
      const n = this.p.guide.stages.length + 1;
      this.p.guide.stages.push({ id: newStageId(), label: label?.trim() || `Stage ${n} (level ${b.level})`, level: b.level, code: code.trim() });
    }
    this.persist();
    this.emit();
  }

  onLogEvents(events: LogEvent[], live: boolean) {
    const before = this.liveLevel();
    this.log = summarizeLog(events, this.log);
    let changed = false;
    for (const e of events) {
      if (e.type === "level-up") this.activeClass = e.charClass;
      if (e.type === "passive" && this.onPassive(e)) changed = true;
      // A new area out in the world: the inventory is changing, old frames would lie.
      if (live && e.type === "zone" && !e.isTown && !e.isHideout && (this.frames.length || this.occupied)) {
        this.frames = [];
        this.occupied = this.tints = undefined;
        this.held = this.heldFrom = undefined;
        changed = true;
      }
      if (!live) continue;
      if (e.type === "zone") this.inTown = e.isTown || e.isHideout;
      if (e.type === "zone" && (e.isTown || e.isHideout)) {
        const lvl = this.liveLevel();
        const stale = lvl && this.character ? ` Your saved character is level ${this.character.level}, you are level ${lvl}.` : "";
        const how = this.p.settings.pobBuildFile ? "re-import in Path of Building and press Ctrl+S" : "re-import in Path of Building, copy the code";
        this.hint = this.townHint = `In ${e.isHideout ? "your hideout" : "town"}: refresh your character (${how}).${stale}`;
        changed = true;
      }
    }
    this.logInfo = {
      ...this.logInfo,
      activeChar: this.log.activeChar,
      lastZone: this.log.lastZone?.zoneId,
    };
    if (this.liveLevel() !== before) changed = true; // level-up: re-rank
    if (changed || live) this.emit();
  }

  setLogInfo(info: Partial<ViewState["log"]>) {
    this.logInfo = { ...this.logInfo, ...info };
  }
  resetLog() {
    this.log = { levels: {}, bonuses: {}, fullHistory: {}, highestAct: 0 };
  }

  setPrices(p: PriceIndex) {
    this.prices = p;
    this.emit();
  }

  command(cmd: SherpaCommand): void {
    switch (cmd.type) {
      case "pob:use": {
        const code = cmd.code ?? this.pendingCode;
        if (code) this.useCode(code, cmd.as, cmd.label);
        this.pendingCode = undefined;
        this.pendingSummary = undefined;
        break;
      }
      case "pob:dismiss":
        this.pendingCode = undefined;
        this.pendingSummary = undefined;
        break;
      case "stage:update": {
        const st = this.p.guide.stages.find((s) => s.id === cmd.id);
        if (st) {
          if (cmd.label !== undefined) st.label = cmd.label;
          if (cmd.level !== undefined && Number.isFinite(cmd.level)) st.level = Math.max(1, Math.min(100, Math.round(cmd.level)));
          if (cmd.content !== undefined) st.content = cmd.content || undefined;
          this.persist();
        }
        break;
      }
      case "stage:remove":
        this.p.guide.stages = this.p.guide.stages.filter((s) => s.id !== cmd.id);
        if (this.p.settings.stageOverride === cmd.id) this.p.settings.stageOverride = null;
        this.persist();
        break;
      case "guide:rename":
        this.p.guide.name = cmd.name;
        this.persist();
        break;
      case "guide:import":
        this.importBuilds(cmd.files);
        return;
      case "guide:clear":
        this.p.guide = { name: "My guide", stages: [] };
        this.p.settings.stageOverride = null;
        this.persist();
        break;
      case "character:clear":
        this.p.characterCode = undefined;
        this.pobCharacter = undefined;
        this.livePassives.clear();
        this.equipped = {};
        this.p.equipped = undefined;
        this.persist();
        break;
      case "gear:toggle":
        this.gearActive = !this.gearActive;
        if (this.gearActive) this.gearCaptured = [];
        this.hint = this.gearActive
          ? undefined // the doll card and the overlay show the gear check state
          : this.gearCaptured.length
            ? `Gear check done: ${this.gearCaptured.join(", ")} updated.`
            : "Gear check off.";
        break;
      case "frames:calibrate":
        if (!this.p.settings.framesEnabled) break;
        this.calibrating = 1;
        this.calA = undefined;
        this.framesShown = false;
        break;
      case "frames:toggle":
        if (!this.p.settings.framesEnabled) break;
        if (this.calibrating && cmd.at) {
          if (this.calibrating === 1) {
            this.calA = cmd.at;
            this.calibrating = 2;
          } else if (this.calA) {
            const g = { x0: this.calA.x, y0: this.calA.y, x1: cmd.at.x, y1: cmd.at.y };
            this.calibrating = 0;
            if (validGrid(g)) {
              this.p.settings.inventory = g;
              this.frames = [];
              this.framesShown = true;
              this.wantPicture = true;
              this.hint = "Inventory marked. Ctrl+C items in it, then press the frames key to see their colours.";
              this.persist();
            } else this.hint = "Those two points don't look like the inventory's corners. Start again from Settings.";
          }
        } else {
          this.framesShown = !this.framesShown;
          if (this.framesShown) this.wantPicture = true;
        }
        break;
      case "frames:key": {
        // Game panel keys (sent while the game is in front). Enter opens chat, where they are typed text.
        const chatWas = this.chatOpen;
        if (cmd.key === "enter") this.chatOpen = !this.chatOpen;
        if (cmd.key === "escape") this.chatOpen = false;
        // The overlay card follows the passive tree panel: its key opens the map and goes back, Esc goes back.
        const o = this.p.settings.overlay;
        if (o.enabled && !chatWas && (cmd.key === "tree" || (cmd.key === "escape" && o.card && o.tree))) {
          this.p.settings = { ...this.p.settings, overlay: { ...o, card: true, tree: cmd.key === "tree" && !(o.card && o.tree) } };
          this.persist();
        }
        if (!this.p.settings.framesEnabled || cmd.key === "tree") break;
        const was = this.framesShown;
        if (cmd.key === "escape") {
          if (!chatWas) this.framesShown = false;
        } else if (cmd.key === "inventory" && !this.chatOpen && !this.calibrating) this.framesShown = !this.framesShown;
        if (!was && this.framesShown) this.wantPicture = true; // the inventory key opened it: one picture of the grid
        if (was && !this.framesShown && this.held) {
          // closed with an item on the cursor: the game puts it back
          if (this.heldFrom) this.frames = addFrame(this.frames, this.heldFrom);
          this.held = this.heldFrom = undefined;
        }
        break;
      }
      case "trail:focus":
        this.trailFocus = cmd.step;
        break;
      case "frames:clear":
        this.frames = [];
        break;
      case "gear:clear":
        this.equipped = {};
        this.p.equipped = undefined;
        this.persist();
        break;
      case "craft:pick":
        this.p.craft = { ...this.p.craft, text: undefined, slot: cmd.slot, at: undefined, change: undefined };
        this.persist();
        break;
      case "craft:budget":
        this.p.craft = { ...this.p.craft, budget: cmd.budget };
        this.persist();
        break;
      case "price:seen": {
        if (typeof cmd.key !== "string" || cmd.key.length > 300) break;
        const { [cmd.key]: _old, ...rest } = this.p.seenPrices ?? {};
        const want = this.lastDoll?.find((d) => d.price?.key === cmd.key)?.finished?.text;
        // the newest 200 are plenty: old searches never come back
        this.p.seenPrices = Object.fromEntries([...Object.entries(rest).slice(-199), ...(okPrice(cmd.price) ? [[cmd.key, { n: cmd.price.n, cur: cmd.price.cur, at: Date.now(), want }] as const] : [])]);
        this.persist();
        break;
      }
      case "bonus:toggle": {
        const name = this.log.activeChar;
        if (!name) break;
        const all = { ...this.p.bonusesDone };
        const mine = all[name] ?? [];
        all[name] = mine.includes(cmd.label) ? mine.filter((l) => l !== cmd.label) : [...mine, cmd.label];
        this.p.bonusesDone = all;
        this.persist();
        break;
      }
      case "onboarding:dismiss":
        this.p.settings.onboardingDone = true;
        this.persist();
        break;
      case "settings:update":
        if (typeof cmd.settings.inventoryKey === "string") cmd.settings.inventoryKey = cmd.settings.inventoryKey.trim().toUpperCase() || "I";
        if (typeof cmd.settings.treeKey === "string") cmd.settings.treeKey = cmd.settings.treeKey.trim().toUpperCase() || "P";
        this.p.settings = {
          ...this.p.settings,
          ...cmd.settings,
          thresholds: { ...this.p.settings.thresholds, ...(cmd.settings.thresholds ?? {}) },
          overlay: { ...this.p.settings.overlay, ...(cmd.settings.overlay ?? {}) },
          lootFilter: strictnessOk({ ...this.p.settings.lootFilter, ...(cmd.settings.lootFilter ?? {}) }),
        };
        this.p.settings.overlay.scale = clampScale(this.p.settings.overlay.scale);
        this.p.settings.overlay.opacity = clampOpacity(this.p.settings.overlay.opacity);
        this.persist();
        break;
      case "verdict:dismiss":
        this.verdicts = [];
        break;
      case "verdict:equip": {
        const v = this.verdicts[0];
        const slot = v?.equipSlot;
        if (!slot || v.at !== cmd.at || !this.lastItemText) break;
        this.equipped[slot] = parseItemText(this.lastItemText, { resolveBase: (n) => resolveBase(n) });
        this.p.equipped = { ...(this.p.equipped ?? {}), [slot]: this.lastItemText };
        this.verdicts[0] = { ...v, equipSlot: undefined };
        this.hint = `${v.itemName} saved as your ${slot}.`;
        this.persist();
        break;
      }
      case "hint:dismiss":
        this.hint = undefined;
        break;
      case "open:url":
        if (ALLOWED_URL.test(cmd.url)) this.io.openUrl?.(cmd.url);
        return;
      default:
        return; // handled by main (demo, browse, prices, window)
    }
    this.emit();
  }

  hasCharacter() {
    return !!this.character;
  }
}
