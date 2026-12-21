import { app, BrowserWindow, clipboard, desktopCapturer, dialog, globalShortcut, ipcMain, screen, shell, utilityProcess, type Display, type UtilityProcess } from "electron";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, unwatchFile, watchFile, writeFileSync, renameSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { autoUpdater } from "electron-updater";
import { execFile } from "node:child_process";
import { GameWindow } from "./gameWindow";
import { MemoryCache, NinjaClient, type CacheEntry } from "@exile-sherpa/data";
import { APP_VERSION, Engine, sanitizePersisted, type Persisted } from "./engine";
import { LogTail, defaultLogPaths, resolveLogPath } from "./logTail";
import type { SherpaCommand, ViewState } from "../shared/types";
import { cellPrints, compareVersions, FILTER_PREFIX, gridGeometry, lootFilterFile, NEVERSINK_FILE, neverSinkVersion, STRICTNESS_NAME, validGrid, type Strictness } from "@exile-sherpa/core";
import neverSinkRegular from "./neversink-regular.filter.txt";
import neverSinkSemiStrict from "./neversink-semistrict.filter.txt";
import neverSinkStrict from "./neversink-strict.filter.txt";
import neverSinkVeryStrict from "./neversink-verystrict.filter.txt";
import demoStage1 from "../../demo/guide-stage-1.txt";
import demoStage2 from "../../demo/guide-stage-2.txt";
import demoStage3 from "../../demo/guide-stage-3.txt";
import demoChar from "../../demo/character.txt";
import demoItem from "../../demo/ring-upgrade.txt";
import demoTreeStage from "../../demo/tree-stage.build.txt";
import demoTreeChar from "../../demo/tree-character.txt";

const SCREENSHOT = process.env.SHERPA_SCREENSHOT;
const DEMO = process.env.SHERPA_DEMO === "1";
if (process.env.SHERPA_USER_DATA) app.setPath("userData", process.env.SHERPA_USER_DATA);

let win: BrowserWindow | null = null;
let overlay: BrowserWindow | null = null;
let engine: Engine;
let tail: LogTail | undefined;
let ninja: NinjaClient;
let ninjaCache: MemoryCache;
const registeredHotkeys = new Map<string, string>(); // accelerator -> setting name
let consoleErrors = 0;

const dataDir = () => app.getPath("userData");
const statePath = () => join(dataDir(), "exile-sherpa-state.json");
const cachePath = () => join(dataDir(), "prices-cache.json");
const diagPath = () => join(dataDir(), "diagnostics.log");

/** Small local log for finding problems on the user's PC. Never contains copied text other than an item's first lines. */
function diag(msg: string) {
  try {
    const p = diagPath();
    if ((statSync(p, { throwIfNoEntry: false })?.size ?? 0) > 200_000) writeFileSync(p, "");
    appendFileSync(p, `${new Date().toISOString()} ${msg}\n`);
  } catch {
    /* logging must never break the app */
  }
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}
function writeJsonAtomic(path: string, data: unknown) {
  try {
    mkdirSync(dataDir(), { recursive: true });
    const tmp = `${path}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 1));
    renameSync(tmp, path);
  } catch (e) {
    console.error("save failed", e);
  }
}

let saveTimer: NodeJS.Timeout | undefined;
function save(p: Persisted) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => writeJsonAtomic(statePath(), p), 300);
}

function applyWindowSettings() {
  if (!win) return;
  win.setAlwaysOnTop(engine.p.settings.alwaysOnTop, "floating");
}

// Global shortcuts work while the game has focus, so the overlay needs no clicks.
function registerHotkeys() {
  if (SCREENSHOT) return; // screenshot runs take no keys (and a running copy would make them show "could not register")
  const s = engine.p.settings;
  const wanted: [string, SherpaCommand][] = [
    [s.hotkey, { type: "overlay:toggle" }],
    [s.cardHotkey, { type: "card:toggle" }],
    [s.gearHotkey, { type: "gear:toggle" }],
    [s.framesHotkey, { type: "frames:toggle" }],
  ];
  globalShortcut.unregisterAll();
  registeredHotkeys.clear();
  const errors: string[] = [];
  for (const [key, cmd] of wanted) {
    if (!key) continue;
    try {
      // The frames key also marks inventory corners: it passes where the cursor is (no screen read).
      const run = () => void handleCommand(cmd.type === "frames:toggle" ? { ...cmd, at: screen.getCursorScreenPoint() } : cmd);
      if (globalShortcut.register(key, run)) registeredHotkeys.set(key, cmd.type);
      else errors.push(`Could not register ${key}; another program may be using it.`);
    } catch {
      errors.push(`"${key}" is not a valid shortcut.`);
    }
  }
  engine.hotkeyError = errors.join(" ") || undefined;
}

// ---- Loot filter: one "ExilesAugury - <guide>.filter" per guide in the game's folder = Augury's blocks above a base filter.
// Only written when on in Settings; only the loaded guide's file is touched.
// A test state folder (SHERPA_USER_DATA) gets its own game folder, so test runs never write into the real one.
const filterFolder = () => join(process.env.SHERPA_USER_DATA ?? app.getPath("documents"), "My Games", "Path of Exile 2");
let filterWritten = "";

/** The .filter files in the game's folder: ones to use as a base, and the ones Augury wrote. */
function listFilters(): { bases: string[]; others: string[] } {
  try {
    const all = readdirSync(filterFolder()).filter((f) => f.toLowerCase().endsWith(".filter")).sort((a, b) => a.localeCompare(b));
    const ours = (f: string) => f === `${FILTER_PREFIX}.filter` || f.startsWith(`${FILTER_PREFIX} - `);
    const file = engine.filterFile();
    return { bases: all.filter((f) => !ours(f)), others: all.filter((f) => ours(f) && f !== file) };
  } catch {
    return { bases: [], others: [] };
  }
}

/** A .filter file in the game's folder by name (never a path). */
function readFilterBase(name: string): string | undefined {
  if (basename(name) !== name || !name.toLowerCase().endsWith(".filter")) return undefined;
  try {
    return readFileSync(join(filterFolder(), name), "utf8");
  } catch {
    return undefined;
  }
}

/** NeverSink's filters: the ones in the app, or an update downloaded from his GitHub repository into the app's folder. */
type NeverSinkSet = { version: string; texts: Record<Strictness, string>; at?: number };
const STRICTNESS = Object.keys(NEVERSINK_FILE) as Strictness[];
const bundledSet: NeverSinkSet = {
  version: neverSinkVersion(neverSinkRegular, "regular") ?? "?",
  texts: { regular: neverSinkRegular, semistrict: neverSinkSemiStrict, strict: neverSinkStrict, verystrict: neverSinkVeryStrict },
};
let activeSet = bundledSet;
let pendingSet: NeverSinkSet | undefined;
const neverSinkDir = () => join(dataDir(), "neversink");

function loadDownloadedSet(): NeverSinkSet | undefined {
  try {
    const meta = JSON.parse(readFileSync(join(neverSinkDir(), "version.json"), "utf8")) as { version: string; at: number };
    const texts = Object.fromEntries(STRICTNESS.map((s) => [s, readFileSync(join(neverSinkDir(), `${s}.filter`), "utf8")])) as NeverSinkSet["texts"];
    return STRICTNESS.every((s) => neverSinkVersion(texts[s], s)) ? { version: meta.version, at: meta.at, texts } : undefined;
  } catch {
    return undefined;
  }
}

function useNeverSink(set: NeverSinkSet, info: Partial<NonNullable<ViewState["lootFilter"]["neverSink"]>> = {}) {
  activeSet = set;
  engine.bundledFilters = set.texts;
  engine.setFilterInfo({ neverSink: { version: set.version, downloaded: set.at, bundled: bundledSet.version, ...info } });
  engine.emit();
}

/** Downloads NeverSink's current filters and keeps them aside when they differ from the ones in use. */
async function checkNeverSink() {
  const now = engine.view().lootFilter.neverSink;
  if (now?.checking) return;
  const keep = { checked: now?.checked, latest: now?.latest };
  useNeverSink(activeSet, { ...keep, checking: true });
  try {
    const texts = {} as NeverSinkSet["texts"];
    for (const s of STRICTNESS) {
      const res = await fetch(`https://raw.githubusercontent.com/NeverSinkDev/NeverSink-Filter-for-PoE2/main/${encodeURIComponent(NEVERSINK_FILE[s])}`, {
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      const text = (await res.text()).replace(/\r/g, "");
      if (!neverSinkVersion(text, s)) throw new Error(`${NEVERSINK_FILE[s]} on GitHub isn't a complete filter`);
      texts[s] = text;
    }
    const same = STRICTNESS.every((s) => texts[s] === activeSet.texts[s]);
    pendingSet = same ? undefined : { version: neverSinkVersion(texts.regular, "regular")!, texts };
    useNeverSink(activeSet, { checked: Date.now(), latest: pendingSet?.version });
  } catch (e) {
    useNeverSink(activeSet, { ...keep, error: `Update check failed: ${(e as Error).message}` });
  }
}

/** Keeps the checked filters in the app's folder and switches to them; the game file is rewritten right after. */
function installNeverSink() {
  if (!pendingSet) return;
  const set = { ...pendingSet, at: Date.now() };
  try {
    const dir = neverSinkDir();
    mkdirSync(dir, { recursive: true });
    for (const s of STRICTNESS) writeFileSync(join(dir, `${s}.filter`), set.texts[s], "utf8");
    writeFileSync(join(dir, "version.json"), JSON.stringify({ version: set.version, at: set.at }), "utf8"); // last: marks the set complete
    pendingSet = undefined;
    useNeverSink(set, { checked: Date.now() });
  } catch (e) {
    useNeverSink(activeSet, { error: `Couldn't save the update: ${(e as Error).message}` });
  }
}

/** Back to the filters that came with the app. */
function bundledNeverSink() {
  try {
    rmSync(neverSinkDir(), { recursive: true, force: true });
  } catch (e) {
    diag(`couldn't remove the downloaded filters: ${(e as Error).message}`);
  }
  useNeverSink(bundledSet);
}

/** Rewrites the filter when its content changed (guide, stage for maps, settings or base filter). */
function syncFilter(s: ViewState) {
  const lf = s.settings.lootFilter;
  if (!lf.enabled || (SCREENSHOT && !process.env.SHERPA_USER_DATA)) return void (filterWritten = "");
  const folder = filterFolder();
  const set = (info: Partial<ViewState["lootFilter"]>) => setImmediate(() => (engine.setFilterInfo(info), engine.emit()));
  const out = engine.lootFilter();
  if (!out) return void (filterWritten = "");
  const base = engine.baseFilter(lf)?.text;
  if (base === undefined) {
    if (s.lootFilter.error?.startsWith(lf.base)) return;
    return set({ error: `${lf.base} can't be read: pick another base filter` });
  }
  const ns = `NeverSink's filter 2 version ${activeSet.version}${activeSet.at ? "" : " (bundled)"}: ${STRICTNESS_NAME[lf.campaign]} in the campaign, ${STRICTNESS_NAME[lf.mapsEarly]} in maps tier 1-10, ${STRICTNESS_NAME[lf.mapsLate]} from tier 11`;
  const text = lootFilterFile(out.blocks, base, `${s.guide.name}, base ${lf.base || ns}`);
  const file = engine.filterFile();
  if (file + text === filterWritten) return;
  if (!existsSync(folder)) {
    if (s.lootFilter.error?.startsWith("Path of Exile 2")) return;
    return set({ folder, error: "Path of Exile 2's folder (Documents\\My Games\\Path of Exile 2) wasn't found: start the game once" });
  }
  filterWritten = file + text; // also on failure: retried when the content changes, not on every update
  try {
    const tmp = join(folder, `${file}.tmp`);
    writeFileSync(tmp, text, "utf8");
    renameSync(tmp, join(folder, file));
    set({ folder, ...listFilters(), written: Date.now(), stages: out.stages, error: undefined });
  } catch (e) {
    set({ folder, error: `Couldn't write ${file}: ${(e as Error).message}` });
  }
}

// ---- Path of Building watcher: follow one saved build file; a save there refreshes the character.
const pobFolder = () => join(app.getPath("documents"), "Path of Building (PoE2)", "Builds");
let watchedPob: string | undefined;

function listPobBuilds() {
  const folder = pobFolder();
  const out: string[] = [];
  const walk = (dir: string, depth: number) => {
    let entries: import("node:fs").Dirent[] = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory() && depth < 2) walk(join(dir, e.name), depth + 1);
      else if (e.isFile() && e.name.toLowerCase().endsWith(".xml")) out.push(relative(folder, join(dir, e.name)));
    }
  };
  walk(folder, 0);
  engine.setPobInfo({ folder, builds: out.sort((a, b) => a.localeCompare(b)) });
}

function readPobFile(path: string) {
  try {
    if (statSync(path).size > 8_000_000) throw new Error("file too large");
    const xml = readFileSync(path, "utf8");
    const gems = [...xml.matchAll(/nameSpec="([^"]*)"/g)].map((m) => m[1]);
    diag(`PoB file read: ${basename(path)}, level ${/<Build [^>]*\blevel="(\d+)"/.exec(xml)?.[1] ?? "?"}, gems: ${gems.join(", ") || "none"}`);
    engine.usePobXml(xml, basename(path));
  } catch (e) {
    engine.setPobInfo({ error: `${basename(path)}: ${(e as Error).message}` });
    engine.emit();
  }
}

function watchPob() {
  const set = engine.p.settings.pobBuildFile;
  const path = set && !isAbsolute(set) ? join(pobFolder(), set) : set; // the Settings list sends names relative to PoB's folder
  if (watchedPob === path) return;
  if (watchedPob) unwatchFile(watchedPob);
  watchedPob = path || undefined;
  engine.setPobInfo({ lastRead: undefined, error: undefined });
  if (!path) return engine.emit();
  // Polling, not fs.watch: reliable for files in OneDrive-synced Documents.
  watchFile(path, { interval: 1000 }, (cur, prev) => {
    if (cur.mtimeMs !== prev.mtimeMs && cur.size > 0) readPobFile(path);
  });
  readPobFile(path);
}

// ---- Overlay add-on: a click-through, always-on-top panel that only shows text from the app.
// The window is the panel. Its position, width and expanded height are saved per display.
const ROW_H = 46; // one-line bar with its frame, CSS px at 100%
const DEF_W = 440;
const DEF_H = 212; // expanded
// The open card never gets smaller than three step rows or a readable passive map.
const MIN_W = 320;
const MIN_H = 212;
// The passive map needs more room than the steps: the card grows to this when it opens on the map.
const TREE_MIN_W = 440;
const TREE_MIN_H = 320;
const onMap = () => engine.p.settings.overlay.card && !!engine.p.settings.overlay.tree;
const minW = () => (onMap() ? TREE_MIN_W : MIN_W) * overlayScale();
const minH = () => (onMap() ? TREE_MIN_H : MIN_H) * overlayScale();
const overlayScale = () => engine.p.settings.overlay.scale / 100;
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

function overlayDisplay(): Display {
  const id = engine.p.settings.overlay.display;
  return screen.getAllDisplays().find((d) => String(d.id) === id) ?? screen.getPrimaryDisplay();
}

function overlayBounds() {
  const o = engine.p.settings.overlay;
  const d = overlayDisplay();
  const wa = d.workArea;
  const sc = overlayScale();
  const raw = o.positions[String(d.id)];
  const ok = (v?: number) => (Number.isFinite(v) ? v : undefined); // the state file is user-editable
  const saved = raw && ok(raw.x) !== undefined && ok(raw.y) !== undefined ? { x: raw.x, y: raw.y, b: ok(raw.b), w: ok(raw.w), h: ok(raw.h) } : undefined;
  const width = Math.round(clamp(saved?.w ?? DEF_W * sc, minW(), wa.width));
  const height = Math.round(o.card ? clamp(saved?.h ?? DEF_H * sc, minH(), wa.height) : ROW_H * sc);
  // Default: top edge, a quarter in from the left (clear of the boss bar and the minimap).
  const x = saved?.x ?? wa.x + Math.round(wa.width / 4 - width / 2);
  // In the lower half the panel grows upward, so expanding never pushes it off the bottom.
  const y = saved?.b !== undefined && saved.b > wa.y + wa.height / 2 ? saved.b - height : (saved?.y ?? wa.y + 8);
  return { width, height, x: clamp(x, wa.x, wa.x + wa.width - width), y: clamp(y, wa.y, wa.y + wa.height - height) };
}

function createOverlay() {
  overlay = new BrowserWindow({
    ...overlayBounds(),
    frame: false,
    transparent: true,
    backgroundColor: "#00000000",
    hasShadow: false,
    resizable: false, // sized by the panel's own handle
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false, // never takes focus from the game
    alwaysOnTop: true,
    show: false,
    title: "Exile's Augury overlay",
    webPreferences: { preload: join(__dirname, "../preload/preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  overlay.setAlwaysOnTop(true, "screen-saver");
  overlay.setIgnoreMouseEvents(true, { forward: true });
  overlay.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  overlay.webContents.on("will-navigate", (e) => e.preventDefault());
  overlay.webContents.on("console-message", (details: any, ...legacy: any[]) => {
    const level = details?.level ?? legacy[0];
    if (level === "error" || level === 3) consoleErrors++;
    console.log(`[overlay:${level}] ${details?.message ?? legacy[1]}`);
  });
  overlay.webContents.on("did-finish-load", () => overlay?.webContents.setZoomFactor(overlayScale()));
  overlay.once("ready-to-show", () => overlay?.showInactive());
  overlay.on("closed", () => (overlay = null));
  void overlay.loadFile(join(__dirname, "../renderer/overlay.html"));
}

// ---- Item pill: a small click-through window next to the panel, shown for a while after each Ctrl+C.
const PILL_MS = 15_000; // a new copy restarts it
const PILL_H = 40;
let pill: BrowserWindow | null = null;
let pillTimer: ReturnType<typeof setTimeout> | undefined;
let pillAt = 0;

/**
 * In the empty bar under the inventory grid (right of the gold count) when the grid is calibrated,
 * else under the panel, or above it when it sits in the lower half of the screen.
 */
function pillBounds() {
  const sc = overlayScale();
  const g = engine.p.settings.inventory;
  if (g && validGrid(g)) {
    // Measured on Lukas's 1440p screenshot: the bar spans 19% to 70% of the grid width, about half a cell tall, just below it.
    const { left, top, width, height, ch } = gridGeometry(g);
    const h = Math.round(PILL_H * sc);
    return { x: Math.round(left + width * 0.19), y: Math.round(top + height + ch * 0.43 - h / 2), width: Math.round(width * 0.51), height: h };
  }
  const ob = overlay?.getBounds() ?? overlayBounds();
  const wa = screen.getDisplayMatching(ob).workArea;
  const width = Math.round(clamp(Math.max(ob.width, 420 * sc), 0, wa.width));
  const height = Math.round(PILL_H * sc);
  const below = ob.y + ob.height < wa.y + wa.height / 2;
  return { x: clamp(ob.x, wa.x, wa.x + wa.width - width), y: below ? ob.y + ob.height + 4 : ob.y - height - 4, width, height };
}

/** A small always-on-top overlay window (item pill, Equip? marker) that never takes focus from the game. */
function smallOverlay(bounds: Electron.Rectangle, hash: string, title: string) {
  const w = new BrowserWindow({
      ...bounds,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      hasShadow: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      alwaysOnTop: true,
      show: false,
      title,
      webPreferences: { preload: join(__dirname, "../preload/preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
  w.setAlwaysOnTop(true, "screen-saver");
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-navigate", (e) => e.preventDefault());
  w.webContents.on("console-message", (details: any, ...legacy: any[]) => {
    const level = details?.level ?? legacy[0];
    if (level === "error" || level === 3) consoleErrors++;
  });
  w.webContents.on("did-finish-load", () => w.webContents.setZoomFactor(overlayScale()));
  w.once("ready-to-show", () => w.showInactive());
  void w.loadFile(join(__dirname, "../renderer/overlay.html"), { hash });
  return w;
}

function showPill() {
  if (!pill) {
    pill = smallOverlay(pillBounds(), "pill", "Exile's Augury item");
    pill.setIgnoreMouseEvents(true); // shows text only, never takes the mouse
    pill.on("closed", () => (pill = null));
  } else {
    pill.setBounds(pillBounds());
    pill.webContents.setZoomFactor(overlayScale());
    pill.showInactive();
  }
  clearTimeout(pillTimer);
  pillTimer = setTimeout(() => pill?.hide(), PILL_MS);
}

// ---- Equip? marker: a small clickable card next to the item under the mouse, for a copied upgrade.
const MARK_MS = 12_000;
let mark: BrowserWindow | null = null;
let markTimer: ReturnType<typeof setTimeout> | undefined;
/** Where the mouse was at the last Ctrl+C in game: the item is under it. */
let copyAt: { x: number; y: number } | undefined;

/** Above and right of the item, inside the screen. */
function markBounds(at: { x: number; y: number }) {
  const sc = overlayScale();
  const [width, height] = [Math.round(280 * sc), Math.round(72 * sc)];
  const wa = screen.getDisplayNearestPoint(at).workArea;
  return { x: clamp(at.x + 12, wa.x, wa.x + wa.width - width), y: clamp(at.y - height - 12, wa.y, wa.y + wa.height - height), width, height };
}

function showMark(at: { x: number; y: number }) {
  // Takes clicks (the buttons) but never focus: the game stays the active window.
  if (!mark) {
    mark = smallOverlay(markBounds(at), "mark", "Exile's Augury equip");
    mark.on("closed", () => (mark = null));
  } else {
    mark.setBounds(markBounds(at));
    mark.webContents.setZoomFactor(overlayScale());
    mark.showInactive();
  }
  clearTimeout(markTimer);
  markTimer = setTimeout(() => mark?.hide(), MARK_MS);
}

function applyOverlayScale() {
  if (!overlay) return;
  overlay.setBounds(overlayBounds());
  overlay.webContents.setZoomFactor(overlayScale());
}

function syncOverlay() {
  if (!engine.p.settings.overlay.enabled) {
    pill?.hide();
    mark?.hide();
    return overlay?.hide();
  }
  if (!overlay) return createOverlay();
  if (!overlay.isVisible()) overlay.showInactive();
}

function saveOverlayPosition() {
  if (!overlay) return;
  const b = overlay.getBounds();
  const id = String(screen.getDisplayMatching(b).id);
  const o = engine.p.settings.overlay;
  const old = o.positions[id];
  const spot = { ...old, x: b.x, y: b.y, b: b.y + b.height, w: b.width, ...(o.card ? { h: b.height } : {}) };
  engine.command({ type: "settings:update", settings: { overlay: { ...o, display: id, positions: { ...o.positions, [id]: spot } } } });
}

let resizeFrom: { cx: number; cy: number; b: Electron.Rectangle } | undefined;
/** Resize follows the real cursor: the renderer only says start, move and end. */
function resizeOverlay(phase: "start" | "move" | "end") {
  if (!overlay) return;
  if (phase === "start") {
    const c = screen.getCursorScreenPoint();
    resizeFrom = { cx: c.x, cy: c.y, b: overlay.getBounds() };
    return;
  }
  if (!resizeFrom) return;
  const c = screen.getCursorScreenPoint();
  const { b } = resizeFrom;
  const wa = screen.getDisplayMatching(b).workArea;
  const sc = overlayScale();
  const card = engine.p.settings.overlay.card;
  const width = Math.round(clamp(b.width + c.x - resizeFrom.cx, minW(), wa.x + wa.width - b.x));
  const height = card ? Math.round(clamp(b.height + c.y - resizeFrom.cy, minH(), wa.y + wa.height - b.y)) : b.height;
  overlay.setBounds({ x: b.x, y: b.y, width, height });
  if (phase === "end") {
    resizeFrom = undefined;
    saveOverlayPosition();
  }
}

// ---- Inventory frames: a click-through window over the marked inventory grid, shown on a hotkey.
// It never reads the screen; the frames come from items copied with Ctrl+C over the grid.
let framesWin: BrowserWindow | null = null;
function framesBounds(g: { x0: number; y0: number; x1: number; y1: number }) {
  const { left, top, width, height } = gridGeometry(g);
  return { x: Math.round(left - 4), y: Math.round(top - 4), width: Math.round(width + 8), height: Math.round(height + 8) };
}
let clicksWatched = false;

/** Frame spots and full cells for the diagnostics log (item names and cells only). */
function framesDiag() {
  const f = engine.view().frames;
  const unchecked = new Set(f.unchecked.map((c) => c.row * 12 + c.col));
  const map = [0, 1, 2, 3, 4].map((r) => Array.from({ length: 12 }, (_, c) => (unchecked.has(r * 12 + c) ? "?" : f.items.some((x) => c >= x.col && c < x.col + x.w && r >= x.row && r < x.row + x.h) ? "#" : ".")).join("")).join("/");
  return `frames ${f.items.map((x) => `${x.label} @${x.col},${x.row} ${x.w}x${x.h}`).join("; ") || "none"}; cells ${map}`;
}

/**
 * One picture of the inventory grid, taken after a key press that opened the inventory frames (GGG: one
 * screen read per manual key press). Only the grid's cell colours are used; the picture is never saved.
 */
async function pictureInventory() {
  const g = engine.p.settings.inventory;
  if (!g || !engine.p.settings.readInventory) return;
  const d = screen.getDisplayNearestPoint({ x: Math.round((g.x0 + g.x1) / 2), y: Math.round((g.y0 + g.y1) / 2) });
  const ours = [framesWin, overlay].filter((w): w is BrowserWindow => !!w && w.isVisible());
  try {
    ours.forEach((w) => w.setOpacity(0)); // our own frames and panel are not the inventory
    await new Promise((r) => setTimeout(r, 60));
    const size = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) };
    const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: size });
    const img = (sources.find((x) => x.display_id === String(d.id)) ?? sources[0])?.thumbnail;
    if (!img || img.isEmpty()) return diag("inventory picture: no screen image");
    const px = img.getSize();
    const k = px.width / d.bounds.width; // DIP -> picture pixels
    const prints = cellPrints(
      { data: new Uint8Array(img.toBitmap()), width: px.width, height: px.height },
      { x: (g.x0 - d.bounds.x) * k, y: (g.y0 - d.bounds.y) * k, w: (g.x1 - g.x0) * k, h: (g.y1 - g.y0) * k },
    );
    engine.onInventoryPicture(prints);
    diag(`inventory picture: ${engine.view().frames.unchecked.length} items not checked; ${framesDiag()}`);
  } catch (e) {
    diag(`inventory picture failed: ${(e as Error).message}`);
  } finally {
    ours.forEach((w) => !w.isDestroyed() && w.setOpacity(1));
  }
}

/** Which window is in front: frames and keys only count while PoE2 is (unknown: assume it is, as before). */
const gameWin = new GameWindow((info, before) => {
  if (before) diag(`game window ${info.gameInFront ? "in front again" : "no longer in front"}`);
  syncFrames(engine.view());
});
const gameInFront = () => gameWin.last?.gameInFront ?? true;

function syncFrames(s: ViewState) {
  const f = s.frames;
  const want = f.shown && !!f.grid && gameInFront() && (f.items.length > 0 || f.unchecked.length > 0);
  if (!want || !f.grid) return framesWin?.hide();
  if (!framesWin) {
    framesWin = new BrowserWindow({
      ...framesBounds(f.grid),
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      hasShadow: false,
      resizable: false,
      skipTaskbar: true,
      focusable: false,
      alwaysOnTop: true,
      show: false,
      title: "Exile's Augury frames",
      webPreferences: { preload: join(__dirname, "../preload/preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    framesWin.setAlwaysOnTop(true, "screen-saver");
    framesWin.setIgnoreMouseEvents(true); // every click goes to the game
    framesWin.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    framesWin.webContents.on("will-navigate", (e) => e.preventDefault());
    framesWin.webContents.on("console-message", (details: any, ...legacy: any[]) => {
      const level = details?.level ?? legacy[0];
      if (level === "error" || level === 3) consoleErrors++;
    });
    framesWin.once("ready-to-show", () => framesWin?.showInactive());
    framesWin.on("closed", () => (framesWin = null));
    void framesWin.loadFile(join(__dirname, "../renderer/frames.html"));
    return;
  }
  framesWin.setBounds(framesBounds(f.grid));
  framesWin.webContents.send("sherpa:state", s);
  if (!framesWin.isVisible()) framesWin.showInactive();
}

function startLogTail() {
  tail?.stop();
  tail = undefined;
  engine.resetLog();
  const path = resolveLogPath(engine.p.settings.clientTxtPath);
  engine.setLogInfo({ path: path ?? (engine.p.settings.clientTxtPath || undefined), found: !!path });
  if (!path) return;
  try {
    tail = new LogTail(path, (ev, live) => engine.onLogEvents(ev, live));
    tail.start();
  } catch (e) {
    engine.setLogInfo({ found: false });
    console.error("Client.txt tail failed", e);
  }
}

async function refreshPrices() {
  ninja = new NinjaClient({
    fetch: (url, init) => fetch(url, init) as any,
    cache: ninjaCache,
    userAgent: `ExilesAugury/${APP_VERSION} (+https://github.com/Luke-JB-92/Exiles-Augury)`,
    offline: engine.p.settings.offline,
  });
  const p = await ninja.prices(engine.p.settings.league);
  writeJsonAtomic(cachePath(), ninjaCache.toJSON());
  engine.setPrices(p);
}

// Electron 45's clipboard API is promise-based (W3C style).
async function readClipboard(): Promise<string> {
  try {
    return String((await clipboard.readText()) ?? "");
  } catch {
    return "";
  }
}
/** Reads the clipboard once and hands it to the engine (one read per Ctrl+C or button press, GGG's overlay rule). */
async function readCopied(at?: { x: number; y: number }) {
  const text = await readClipboard();
  const errorsBefore = engine.view().errors.join("|");
  const kind = engine.onClipboard(text, at);
  const errorsAfter = engine.view().errors;
  diag(
    `clipboard read: ${text.length} chars, ${kind}` +
      (kind === "item" ? `, starts "${text.split(/\r?\n/).slice(0, 3).join(" / ").slice(0, 120)}"` : `, starts with "Item Class:": ${text.trimStart().startsWith("Item Class:")}`) +
      (errorsAfter.join("|") !== errorsBefore ? `, error: ${errorsAfter.at(-1)}` : ""),
  );
  if (kind === "item" && at && engine.p.settings.inventory) diag(`after Ctrl+C at ${Math.round(at.x)},${Math.round(at.y)}: ${framesDiag()}`);
  // Copied while playing: the overlay shows the verdict; without it, bring the main window up (no focus).
  if (kind !== "ignored" && win && !win.isVisible() && !engine.p.settings.overlay.enabled) win.showInactive();
}

/**
 * Listens (never sends) for the user's own Ctrl+C anywhere, then reads the clipboard once,
 * after the game has had time to put the item text there. Text that is not an item or PoB code is dropped.
 */
/**
 * Windows hides key presses aimed at an admin window from normal programs. If PoE2 is set to
 * "Run as administrator" (compatibility flag), Ctrl+C in game can't be seen: say so.
 */
function checkGameAdminFlag() {
  if (process.platform !== "win32") return;
  execFile("reg", ["query", "HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\AppCompatFlags\\Layers"], { windowsHide: true }, (err, out) => {
    if (err) return;
    const line = String(out)
      .split(/\r?\n/)
      .find((l) => /PathOfExile[^\\]*\.exe/i.test(l) && /RUNASADMIN/i.test(l));
    if (!line) return;
    diag("PoE2 has the 'Run as administrator' compatibility flag");
    engine.keyListenError =
      "PoE2 is set to run as administrator, so Augury can't see Ctrl+C in game. Fix: right-click PathOfExileSteam.exe → Properties → Compatibility → untick \"Run this program as an administrator\".";
    engine.emit();
  });
}

let keys: UtilityProcess | undefined;
let keyRestarts = 0;
let quitting = false;
/** The key helper watches the game's inventory key (Settings), to show and hide the inventory frames. */
function sendInventoryKey() {
  keys?.postMessage({ type: "inventory-key", key: engine.p.settings.inventoryKey });
  keys?.postMessage({ type: "tree-key", key: engine.p.settings.treeKey });
}
function startKeyListener() {
  keys = utilityProcess.fork(join(__dirname, "keys.cjs"), [], { serviceName: "Exile's Augury key listener" });
  sendInventoryKey();
  clicksWatched = false;
  keys.on("message", (m: { type: string; message?: string; keys?: number; ctrlCombos?: string[]; key?: string; x?: number; y?: number; ctrl?: boolean }) => {
    if (m.type === "bad-inventory-key" || m.type === "bad-tree-key") {
      engine.keyListenError = `${m.type === "bad-tree-key" ? "Passive tree" : "Inventory"} key "${m.key}" is not a key Augury knows. Use a letter, a digit or F1-F12.`;
      engine.emit();
    } else if (m.type === "stats") diag(`keys in the last 30 s: ${(m.keys ?? 1) - 1}, Ctrl shortcuts (key codes; C = ${46}): ${m.ctrlCombos?.join(", ") || "none"}`);
    else if (m.type === "started") diag(`key listener started (Augury ${APP_VERSION}, helper process)`);
    else if (m.type === "first-key") diag("key listener: first key press received");
    else if (m.type === "error") {
      diag(`key listener failed: ${m.message}`);
      engine.keyListenError = `Ctrl+C detection is not available (${m.message}). Copy the item in game, then use Guide → Paste from clipboard.`;
      engine.emit();
    } else if (m.type === "click" && typeof m.x === "number" && typeof m.y === "number") {
      if (gameInFront()) engine.onInventoryClick(screen.screenToDipPoint({ x: m.x, y: m.y }), !!m.ctrl);
    } else if (m.type === "ui-key" && (m.key === "inventory" || m.key === "tree" || m.key === "escape" || m.key === "enter")) {
      // handleCommand, so the overlay resizes when the passive map opens or closes
      if (gameInFront()) void handleCommand({ type: "frames:key", key: m.key }); // typing C elsewhere is not the inventory
    } else if (m.type === "ctrl-c") {
      const inGame = gameInFront();
      const seq = gameWin.last?.clipSeq;
      diag(`Ctrl+C seen (watch ${engine.p.settings.clipboardWatch ? "on" : "off"}, game ${inGame ? "in front" : "not in front"})`);
      const at = inGame ? screen.getCursorScreenPoint() : undefined; // where the item is, for the inventory frames
      copyAt = at;
      setTimeout(async () => {
        const now = await gameWin.ask();
        if (seq !== undefined && now && now.clipSeq === seq) {
          // Nothing copied (no item under the cursor): the game took it as its C key and toggled the inventory.
          diag("Ctrl+C copied nothing");
          if (inGame && engine.p.settings.inventoryKey === "C") engine.command({ type: "frames:key", key: "inventory" });
          return;
        }
        if (engine.p.settings.clipboardWatch) void readCopied(at);
      }, 250);
    }
  });
  keys.on("exit", (code) => {
    keys = undefined;
    if (quitting) return;
    diag(`key listener stopped (code ${code})`);
    if (++keyRestarts <= 3) setTimeout(startKeyListener, 2000);
    else {
      engine.keyListenError = "Ctrl+C detection stopped. Restart Exile's Augury, or copy the item and use Guide → Paste from clipboard.";
      engine.emit();
    }
  });
}

/** Set once the update check runs (only in a packaged app). */
let checkAppUpdate: () => void = () => undefined;

/** Checks GitHub Releases on start, every 6 h and on "Check for updates". Only the installer copy downloads and installs (on restart or quit). */
function checkUpdates() {
  // Self-test: show the update banner as if this version were downloaded (no network).
  if (process.env.SHERPA_SELFTEST_UPDATE) return void (engine.update = { version: process.env.SHERPA_SELFTEST_UPDATE, ready: true, installed: true });
  if (!app.isPackaged || SCREENSHOT || DEMO) return;
  // Only the installer puts an uninstaller next to the exe ("Uninstall Exiles Augury.exe" since 0.14, "Uninstall Exile Sherpa.exe" before).
  const installed = readdirSync(dirname(process.execPath)).some((f) => /^Uninstall .+\.exe$/i.test(f));
  autoUpdater.autoDownload = installed;
  autoUpdater.autoInstallOnAppQuit = installed;
  const show = (version: string, ready: boolean) => {
    engine.update = { version, ready, installed };
    engine.emit();
  };
  autoUpdater.on("update-available", (i) => show(i.version, false));
  autoUpdater.on("update-downloaded", (i) => show(i.version, true));
  const checked = (r: ViewState["updateCheck"]) => {
    engine.updateCheck = r;
    engine.emit();
  };
  autoUpdater.on("update-not-available", () => checked("latest"));
  autoUpdater.on("error", (e) => {
    diag(`update check failed: ${e.message}`);
    checked("failed");
  });
  checkAppUpdate = () => {
    checked("checking");
    void autoUpdater.checkForUpdates().catch(() => undefined); // errors go to the "error" event
  };
  checkAppUpdate();
  setInterval(checkAppUpdate, 6 * 3_600_000);
}

async function handleCommand(cmd: SherpaCommand) {
  const before = { ...engine.p.settings };
  switch (cmd.type) {
    case "update:install":
      if (engine.update?.ready) autoUpdater.quitAndInstall();
      return;
    case "update:check":
      checkAppUpdate();
      return;
    case "filter:check":
      await checkNeverSink();
      return;
    case "filter:update":
      installNeverSink();
      return;
    case "filter:bundled":
      bundledNeverSink();
      return;
    case "demo:load":
      loadDemo();
      return;
    case "clipboard:paste":
      await readCopied();
      return;
    case "prices:refresh":
      await refreshPrices();
      return;
    case "window:hide":
      win?.hide();
      return;
    case "card:toggle": {
      const o = engine.p.settings.overlay;
      // From the game: always show the overlay with the card open, or close the card.
      engine.command({ type: "settings:update", settings: { overlay: { ...o, enabled: true, card: !(o.enabled && o.card) } } });
      break;
    }
    case "pob:browse": {
      const r = await dialog.showOpenDialog(win!, {
        title: "Select your character's saved Path of Building build",
        defaultPath: pobFolder(),
        filters: [{ name: "Path of Building build", extensions: ["xml"] }],
        properties: ["openFile"],
      });
      if (!r.canceled && r.filePaths[0]) engine.command({ type: "settings:update", settings: { pobBuildFile: r.filePaths[0] } });
      break;
    }
    case "pob:show": {
      overlay?.setIgnoreMouseEvents(true, { forward: true }); // the pointer may leave the button without the overlay noticing
      const found = await gameWin.showPob();
      if (found) return;
      const exe = join(app.getPath("appData"), "Path of Building Community (PoE2)", "Path of Building-PoE2.exe");
      if (found === false && existsSync(exe)) void shell.openPath(exe);
      else engine.setHint(found === false ? "Path of Building isn't open. Start it, then import your character there." : "Couldn't switch to Path of Building. Open it from the taskbar.");
      return;
    }
    case "mark:close":
      mark?.hide();
      return;
    case "verdict:equip":
      mark?.hide();
      engine.command(cmd);
      return;
    case "overlay:toggle":
      engine.command({ type: "settings:update", settings: { overlay: { ...engine.p.settings.overlay, enabled: !engine.p.settings.overlay.enabled } } });
      break;
    case "overlay:hover":
      overlay?.setIgnoreMouseEvents(!cmd.over, { forward: true });
      return;
    case "overlay:move":
      // setBounds with the fixed size, not setPosition: at 150% Windows scaling setPosition grows the window on every call
      if (overlay && Number.isFinite(cmd.x) && Number.isFinite(cmd.y)) {
        const { width, height } = overlayBounds();
        overlay.setBounds({ x: Math.round(cmd.x), y: Math.round(cmd.y), width, height });
      }
      return;
    case "overlay:moved":
      saveOverlayPosition();
      break;
    case "overlay:resize":
      resizeOverlay(cmd.phase);
      if (cmd.phase !== "end") return;
      break;
    case "overlay:reset": {
      const o = engine.p.settings.overlay;
      const { [String(overlayDisplay().id)]: _drop, ...rest } = o.positions;
      engine.command({ type: "settings:update", settings: { overlay: { ...o, positions: rest } } });
      overlay?.setBounds(overlayBounds());
      break;
    }
    case "logpath:browse": {
      const r = await dialog.showOpenDialog(win!, { title: "Select Client.txt", filters: [{ name: "Client.txt", extensions: ["txt"] }], properties: ["openFile"] });
      if (!r.canceled && r.filePaths[0]) engine.command({ type: "settings:update", settings: { clientTxtPath: r.filePaths[0] } });
      break;
    }
    default:
      engine.command(cmd);
  }
  const after = engine.p.settings;
  if (after.hotkey !== before.hotkey || after.cardHotkey !== before.cardHotkey || after.gearHotkey !== before.gearHotkey || after.framesHotkey !== before.framesHotkey)
    registerHotkeys();
  if (after.inventoryKey !== before.inventoryKey || after.treeKey !== before.treeKey) sendInventoryKey();
  if (after.pobBuildFile !== before.pobBuildFile) watchPob();
  if (after.overlay.scale !== before.overlay.scale || after.overlay.card !== before.overlay.card || after.overlay.tree !== before.overlay.tree) applyOverlayScale();
  if (after.alwaysOnTop !== before.alwaysOnTop) applyWindowSettings();
  if (after.overlay.enabled !== before.overlay.enabled) syncOverlay();
  if (after.clientTxtPath !== before.clientTxtPath) startLogTail();
  if (after.league !== before.league || after.offline !== before.offline) void refreshPrices();
  engine.emit();
}

function loadDemo() {
  // SHERPA_DEMO_TREE=1: a synthetic Maxroll-style stage and a character partway along it, for the Tree tab and passive map.
  if (process.env.SHERPA_DEMO_TREE) {
    engine.importBuilds([{ name: "Demo passive path.build", text: demoTreeStage }]);
    engine.useCode(demoTreeChar, "character");
    return;
  }
  engine.command({ type: "guide:clear" });
  engine.command({ type: "guide:rename", name: "Demo: Lightning Arrow Deadeye (synthetic)" });
  engine.useCode(demoStage1, "stage", "Act 1-3 leveling");
  engine.useCode(demoStage2, "stage", "Campaign end / early maps");
  engine.useCode(demoStage3, "stage", "Endgame");
  engine.useCode(demoChar, "character");
  engine.checkItem(process.env.SHERPA_DEMO_ITEM ? readFileSync(process.env.SHERPA_DEMO_ITEM, "utf8") : demoItem);
  // overlay screenshot: also show the town reminder
  if (process.env.SHERPA_TAB === "overlay") engine.onLogEvents([{ type: "zone", zoneId: "G1_town", areaLevel: 15, isTown: true, isHideout: false }], true);
}

function createWindow() {
  // SHERPA_SIZE=1900x1000: window size for screenshots (SHERPA_TAB=overlay with 440x320 shows the overlay at its passive-map minimum).
  const [sw, sh] = (process.env.SHERPA_SIZE ?? "").split("x").map(Number);
  win = new BrowserWindow({
    width: sw || 1040,
    height: sh || 860,
    minWidth: sw ? 200 : 720,
    minHeight: sh ? 120 : 600,
    title: "Exile's Augury",
    backgroundColor: "#0c0b09",
    useContentSize: true,
    alwaysOnTop: engine.p.settings.alwaysOnTop,
    autoHideMenuBar: true,
    // Window and taskbar icon. The .exe file icon itself stays Electron's default (no executable editing).
    icon: join(__dirname, "../icons", process.platform === "win32" ? "icon.ico" : "icon-256.png"),
    show: true,
    webPreferences: {
      preload: join(__dirname, "../preload/preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setMenu(null);
  win.on("closed", () => {
    win = null;
    app.quit(); // the overlay alone must not keep the app running
  });
  applyWindowSettings();
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) engine.command({ type: "open:url", url });
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.on("console-message", (details: any, ...legacy: any[]) => {
    // Electron 35+: details object; older: (event, level, message)
    const level = details?.level ?? legacy[0];
    const message = details?.message ?? legacy[1];
    const isError = level === "error" || level === 3;
    if (isError) consoleErrors++;
    console.log(`[renderer:${level}] ${message}`);
  });
  win.webContents.on("preload-error", (_e, p, err) => {
    consoleErrors++;
    console.log(`[preload-error] ${p} ${err}`);
  });
  win.webContents.on("render-process-gone", (_e, d) => {
    consoleErrors++;
    console.log(`[render-process-gone] ${d.reason}`);
  });
  // SHERPA_TAB=overlay (with SHERPA_SCREENSHOT): draw the overlay panel in the main window, to check it without the game.
  if (process.env.SHERPA_TAB === "overlay") void win.loadFile(join(__dirname, "../renderer/overlay.html"));
  else if (process.env.SHERPA_TAB === "pill" || process.env.SHERPA_TAB === "mark") void win.loadFile(join(__dirname, "../renderer/overlay.html"), { hash: process.env.SHERPA_TAB });
  else {
    // SHERPA_TAB=filter:maps opens the Loot filter tab at that lever position (early, late, maps, lateMaps)
    const [tab, stop] = (process.env.SHERPA_TAB ?? "").split(":");
    void win.loadFile(join(__dirname, "../renderer/index.html"), tab ? { query: { tab, ...(stop ? { stop } : {}) } } : undefined);
  }

  if (SCREENSHOT) {
    win.webContents.once("did-finish-load", () => {
      setTimeout(async () => {
        // SHERPA_SCROLL=<px>: scroll the page first, to check what is below the first screen
        if (process.env.SHERPA_SCROLL) await win!.webContents.executeJavaScript(`document.querySelector("main").scrollTop = ${Number(process.env.SHERPA_SCROLL)}`);
        // Fonts load lazily: wait for them, so the brand name isn't caught in the fallback face.
        const fonts = await win!.webContents.executeJavaScript(`document.fonts.load("18px Marcellus").then(() => document.fonts.ready).then(() => [...document.fonts].filter((f) => f.status === "error").map((f) => f.family + ":" + f.status).join(", "))`);
        if (fonts) console.log(`[screenshot] fonts failed: ${fonts}`);
        await new Promise((r) => setTimeout(r, 200));
        const img = await win!.webContents.capturePage();
        writeFileSync(SCREENSHOT, img.toPNG());
        console.log(`[screenshot] saved ${SCREENSHOT}; console errors: ${consoleErrors}`);
        app.exit(consoleErrors > 0 ? 2 : 0);
      }, Number(process.env.SHERPA_SCREENSHOT_DELAY ?? 2500));
    });
  }
}

const gotLock = SCREENSHOT ? true : app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on("second-instance", () => {
  win?.show();
  win?.focus();
});

if (process.platform === "win32") app.setAppUserModelId("app.exilesherpa.desktop");

/** 0.14 renamed Exile Sherpa to Exile's Augury, which moved the data folder: bring the old state and price cache along once. */
function moveOldData() {
  if (process.env.SHERPA_USER_DATA || existsSync(statePath())) return;
  const old = join(app.getPath("appData"), "Exile Sherpa");
  if (!existsSync(join(old, "exile-sherpa-state.json"))) return;
  try {
    mkdirSync(dataDir(), { recursive: true });
    for (const f of ["exile-sherpa-state.json", "prices-cache.json"]) if (existsSync(join(old, f))) copyFileSync(join(old, f), join(dataDir(), f));
    diag(`moved state from ${old}`);
  } catch (e) {
    diag(`could not move state from ${old}: ${String(e)}`);
  }
}

app.whenReady().then(() => {
  moveOldData();
  engine = new Engine(sanitizePersisted(readJson(statePath())), {
    save,
    emit: (s) => {
      // Every window that stays open needs each update: the Equip? marker keeps its first item otherwise.
      for (const w of [win, overlay, pill, mark]) w?.webContents.send("sherpa:state", s);
      const at = s.verdict?.at ?? 0;
      if (at !== pillAt) {
        pillAt = at;
        if (at && s.settings.overlay.enabled && !SCREENSHOT) showPill();
        if (at && (s.verdict?.equipSlot || s.verdict?.priceUrl) && copyAt && s.settings.overlay.enabled && !SCREENSHOT) showMark(copyAt);
        else mark?.hide();
      }
      syncFrames(s);
      syncFilter(s);
      if (s.frames.shown !== clicksWatched) {
        clicksWatched = s.frames.shown; // clicks are only passed on while the inventory is open
        keys?.postMessage({ type: "watch-clicks", on: clicksWatched });
      }
      if (engine.wantPicture) {
        engine.wantPicture = false;
        setTimeout(() => void pictureInventory(), 300); // after the inventory panel has opened
      }
    },
    openUrl: (url) => void shell.openExternal(url),
    defaultLogPaths: defaultLogPaths(),
  });
  ninjaCache = MemoryCache.from(readJson(cachePath()) as Record<string, CacheEntry> | undefined);
  ipcMain.handle("sherpa:state", () => engine.view());
  ipcMain.handle("sherpa:cmd", (_e, cmd: SherpaCommand) => handleCommand(cmd));
  createWindow();
  if (!SCREENSHOT) syncOverlay();
  registerHotkeys();
  listPobBuilds();
  setInterval(listPobBuilds, 30_000);
  engine.setFilterInfo({ folder: filterFolder(), ...listFilters() });
  engine.readFilterBase = readFilterBase;
  // a downloaded update wins until an app update brings a newer version
  const downloaded = loadDownloadedSet();
  useNeverSink(downloaded && compareVersions(downloaded.version, bundledSet.version) >= 0 ? downloaded : bundledSet);
  setInterval(() => engine.setFilterInfo(listFilters()), 30_000);
  watchPob();
  startLogTail();
  if (DEMO) loadDemo();
  startKeyListener();
  gameWin.start();
  setInterval(() => void gameWin.ask(), 250);
  checkGameAdminFlag();
  if (process.env.SHERPA_SELFTEST_PICTURE) {
    // Self-test: one picture of a 12 x 5 grid in the middle of the primary display, result in the diagnostics log.
    const b = screen.getPrimaryDisplay().bounds;
    engine.p.settings.inventory = { x0: b.x + b.width / 4, y0: b.y + b.height / 3, x1: b.x + (b.width * 3) / 4, y1: b.y + b.height / 3 + (b.width / 2 / 12) * 5 };
    setTimeout(() => void pictureInventory().then(() => diag(`picture self-test: ${JSON.stringify(engine.view().frames.unchecked.length)} full cells`)), 1500);
  }
  if (process.env.SHERPA_SELFTEST_CLIPBOARD) {
    // Self-test: put a PoB code, then an item on the real clipboard and read each once, as after a Ctrl+C.
    setTimeout(() => void clipboard.writeText(demoStage2).then(() => readCopied()), 800);
    setTimeout(() => void engine.command({ type: "pob:use", as: "stage", label: "From clipboard" }), 1400);
    setTimeout(() => void clipboard.writeText(demoChar).then(() => readCopied()), 1600);
    setTimeout(() => void engine.command({ type: "pob:use", as: "character" }), 2200);
    setTimeout(() => void clipboard.writeText(demoItem).then(() => readCopied()), 2400);
  }
  void refreshPrices();
  checkUpdates();
  setInterval(() => void refreshPrices(), 10 * 60 * 1000 + 5000);
});

app.on("will-quit", () => {
  globalShortcut.unregisterAll();
  quitting = true;
  keys?.kill();
  gameWin.stop();
  tail?.stop();
  if (saveTimer) {
    clearTimeout(saveTimer);
    writeJsonAtomic(statePath(), engine.p);
  }
});
app.on("window-all-closed", () => app.quit());
