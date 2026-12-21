import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { SherpaCommand, Settings, ViewState } from "../shared/types";
import type { LootFilterRules, Recommendation, Strictness } from "@exile-sherpa/core";
import logoUrl from "../../branding/logo.svg";
import { Gradients, Mark, SlotPic, Sun } from "./art";
import { CraftingTab } from "./crafting";
import { KIND, SLOT_NAME, gearTitle, keyLabel } from "./overlayText";
import { PANEL, box, onTarget, type Doll } from "./panel";
import { PriceInput } from "./price";
import { TreeTab } from "./tree";

type Tab = "coach" | "craft" | "tree" | "guide" | "filter" | "settings";
const TABS: Tab[] = ["coach", "craft", "tree", "guide", "filter", "settings"];
const TAB_NAME: Record<Tab, string> = { coach: "Augury", craft: "Crafting", tree: "Tree", guide: "Guide", filter: "Loot filter", settings: "Settings" };
const send = (cmd: SherpaCommand) => window.sherpa.send(cmd);

/** Reads Maxroll .build files picked or dropped by the user and hands them to the engine. */
async function importBuildFiles(list: FileList | null | undefined) {
  const picked = Array.from(list ?? []).filter((f) => /\.(build|json)$/i.test(f.name));
  if (picked.length) void send({ type: "guide:import", files: await Promise.all(picked.map(async (f) => ({ name: f.name, text: await f.text() }))) });
}

export function App() {
  const [state, setState] = useState<ViewState | null>(null);
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(location.search).get("tab") as Tab) || "coach");
  const [laterFor, setLaterFor] = useState<string>(); // update banner hidden for this version until the next start
  useEffect(() => {
    void window.sherpa.getState().then(setState);
    return window.sherpa.onState(setState);
  }, []);
  // Ctrl+1..6 switch tabs inside this window (Augury and Crafting get switched a lot).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = TABS[Number(e.key) - 1];
      if (e.ctrlKey && !e.shiftKey && !e.altKey && t) {
        e.preventDefault();
        setTab(t);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (!state) return <div className="app loading">Loading…</div>;
  const s = state;
  const tabButton = (t: Tab) => (
    <button key={t} className={tab === t ? "on" : undefined} aria-current={tab === t ? "page" : undefined} title={`Ctrl+${TABS.indexOf(t) + 1}`} onClick={() => setTab(t)}>
      {TAB_NAME[t]}
    </button>
  );
  return (
    <div
      className="app"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void importBuildFiles(e.dataTransfer.files);
      }}
    >
      <Gradients />
      <header>
        <div className="brand">
          <img src={logoUrl} alt="" />
          Exile's Augury
        </div>
        <span
          className="char"
          title={
            [
              s.character?.summary,
              s.character?.liveLevel && `Level from Client.txt. Your Path of Building build says level ${s.character.codeLevel}.`,
              s.character?.livePassives && `${s.character.livePassives} passive change(s) from Client.txt since your last Path of Building save are counted.`,
            ]
              .filter(Boolean)
              .join("\n") || undefined
          }
        >
          {whoLine(s)}
        </span>
        <nav>
          <div className="main3">{TABS.slice(0, 3).map(tabButton)}</div>
          {TABS.slice(3).map(tabButton)}
        </nav>
      </header>
      {s.update && (s.update.ready || !s.update.installed) && laterFor !== s.update.version && (
        <div className="banner update-bar" role="status">
          <span>{s.update.ready ? `Exile's Augury ${s.update.version} is ready to install.` : `Exile's Augury ${s.update.version} is out.`}</span>
          <UpdateButton u={s.update} />
          <button className="btn" onClick={() => send({ type: "open:url", url: releaseNotes(s.update!.version) })}>
            Release notes
          </button>
          <button className="btn quiet" onClick={() => setLaterFor(s.update!.version)}>
            Later
          </button>
        </div>
      )}
      <main className={tab === "craft" ? "craftmain" : undefined}>
        {s.pendingPob && <PobPrompt summary={s.pendingPob.summary} />}
        {s.errors.length > 0 && (
          <div className="banner error">
            <div>
              {s.errors.map((e, i) => (
                <div key={i}>{e}</div>
              ))}
            </div>
          </div>
        )}
        {TABS.indexOf(tab) < 3 && s.guide.stages.length > 0 && <Band s={s} />}
        {tab === "coach" && <Coach s={s} goGuide={() => setTab("guide")} goCraft={() => setTab("craft")} />}
        {tab === "craft" && <CraftingTab s={s} />}
        {tab === "tree" && <TreeTab s={s} />}
        {tab === "guide" && <GuideTab s={s} />}
        {tab === "filter" && <LootFilterTab s={s} />}
        {tab === "settings" && <SettingsTab s={s} />}
      </main>
      <footer>
        <span>
          Version {s.version} ·{" "}
          <button className="link" onClick={() => send({ type: "open:url", url: releaseNotes(s.version) })}>
            Release notes
          </button>{" "}
          · From a player, for players. Read-only. Not affiliated with or endorsed by Grinding Gear Games.
        </span>
        <span>
          {!s.log.found && <span className="warn">Client.txt not found. </span>}
          {s.hotkeyError && <span className="warn">{s.hotkeyError} </span>}
          {s.keyListenError && <span className="warn">{s.keyListenError} </span>}
          {priceLabel(s)}
        </span>
      </footer>
    </div>
  );
}

const releaseNotes = (version: string) => `https://github.com/Luke-JB-92/Exiles-Augury/releases/tag/v${version}`;

const UpdateButton = ({ u }: { u: NonNullable<ViewState["update"]> }) =>
  u.ready ? (
    <button className="btn main" onClick={() => send({ type: "update:install" })}>
      Restart now
    </button>
  ) : (
    <button className="btn main" onClick={() => send({ type: "open:url", url: "https://github.com/Luke-JB-92/Exiles-Augury/releases/latest" })}>
      Download
    </button>
  );

/** "Level 58 Deadeye", with the live level from Client.txt when it is higher than PoB's. */
function whoLine(s: ViewState): string {
  const c = s.character;
  if (!c) return "No character yet";
  return c.summary.replace(/^Level \d+/, `Level ${c.liveLevel ?? c.codeLevel}`).replace(/ \(.*\)$/, "");
}

/** "poe.ninja prices, 2 min old. 1 div = 250 ex" */
function priceLabel(s: ViewState): string {
  const p = s.prices;
  if (p.status === "offline") return "Live prices are off";
  if (p.status === "none") return "No prices yet";
  const age = p.fetchedAt ? Math.round((Date.now() - p.fetchedAt) / 60000) : undefined;
  const old = age === undefined ? "" : age < 120 ? `, ${age} min old` : `, ${Math.round(age / 60)} h old`;
  return `poe.ninja prices${old}.${p.exPerDivine ? ` 1 div = ${Math.round(p.exPerDivine)} ex` : ""}`;
}

/** Stage path and core build: the same band on Augury, Crafting and Tree. Click a stage to pin it. */
function Band({ s }: { s: ViewState }) {
  const stages = s.guide.stages;
  const cur = stages.findIndex((st) => st.id === s.stage?.id);
  const lvl = s.character ? (s.character.liveLevel ?? s.character.codeLevel) : undefined;
  const pin = (stageOverride: string | null) => void send({ type: "settings:update", settings: { stageOverride } });
  return (
    <div className="band">
      <ol className="path" aria-label="Build stages">
        {stages.map((st, i) => {
          const here = i === cur;
          const until = st.source === "maxroll" ? stages[i + 1]?.level : st.level;
          const sub = here && lvl !== undefined ? `You: Lv ${lvl}${until && until > lvl ? ` of ${until}` : ""}` : `Lv ${st.level}${i < cur ? ", done" : ""}`;
          return (
            <li key={st.id} className={here ? "here" : i < cur ? "done" : undefined} aria-current={here ? "step" : undefined}>
              <button className="node" aria-label={`${st.label}, ${sub}`} title={here ? "Current stage" : "Use this stage"} onClick={() => !here && pin(st.id)}>
                {here && <Sun />}
                <b>{i < cur ? "✓" : i + 1}</b>
              </button>
              <span className="pn" title={st.label}>
                {st.label}
              </span>
              <small>
                {sub}
                {here && s.settings.stageOverride && (
                  <>
                    {", "}
                    <button className="link" title="You picked this stage. Follow your level again" onClick={() => pin(null)}>
                      auto
                    </button>
                  </>
                )}
              </small>
            </li>
          );
        })}
      </ol>
      {!!s.core?.length && (
        <section className="core" aria-label="Core build">
          {s.core.map((c) => (
            <div key={c.label}>
              <span title={c.label}>{c.label}</span>
              <b>
                {c.have} of {c.want}
              </b>
              <i>
                <u style={{ width: `${Math.min(100, (c.have / c.want) * 100)}%` }} />
              </i>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function PobPrompt({ summary }: { summary: string }) {
  const [label, setLabel] = useState("");
  return (
    <div className="banner">
      <div>
        <b className="gold">Path of Building code copied</b>
        <p className="sub">{summary}</p>
      </div>
      <button className="btn main" onClick={() => send({ type: "pob:use", as: "character" })}>
        Use as character
      </button>
      <input placeholder="Stage label (optional)" aria-label="Stage label" value={label} onChange={(e) => setLabel(e.target.value)} />
      <button className="btn" onClick={() => send({ type: "pob:use", as: "stage", label })}>
        Add as stage
      </button>
      <button className="x" onClick={() => send({ type: "pob:dismiss" })} aria-label="Ignore">
        ✕
      </button>
    </div>
  );
}

const STATE_TEXT = { survival: "survival gap", mods: "guide mods missing", ok: "nothing needed" } as const;
const stateText = (d: Doll) => (onTarget(d) ? "on target" : STATE_TEXT[d.state]);
type V = ViewState["recentVerdicts"][number];
type Slot = NonNullable<ViewState["doll"]>[number];

function Coach({ s, goGuide, goCraft }: { s: ViewState; goGuide: () => void; goCraft: () => void }) {
  const doll = s.doll;
  const firstGap = (doll?.find((d) => d.state === "survival") ?? doll?.find((d) => d.state !== "ok"))?.slot ?? "Helmet";
  const [slot, setSlot] = useState<string>();
  const [picked, setPicked] = useState(0);
  const newest = s.recentVerdicts[0];
  useEffect(() => {
    // A newly copied item: show it and select its slot on the doll.
    setPicked(0);
    if (newest?.slot && doll?.some((d) => d.slot === newest.slot)) setSlot(newest.slot);
  }, [newest?.at]);
  const cur = doll?.find((d) => d.slot === (slot ?? firstGap));
  const ready = !!(s.character && s.guide.stages.length && doll && cur);
  const inventory = (
    <Inventory
      verdicts={s.recentVerdicts}
      picked={Math.min(picked, Math.max(0, s.recentVerdicts.length - 1))}
      pick={(i) => {
        setPicked(i);
        const v = s.recentVerdicts[i];
        if (v?.slot && doll?.some((d) => d.slot === v.slot)) setSlot(v.slot);
      }}
      goCraft={goCraft}
    />
  );
  return (
    <>
      {s.hint && (
        <div className="banner">
          <span>{s.hint}</span>
          {s.hintPob && (
            <button className="btn main" onClick={() => send({ type: "pob:show" })}>
              Open Path of Building
            </button>
          )}
          <button className="x" aria-label="Close" onClick={() => send({ type: "hint:dismiss" })}>
            ✕
          </button>
        </div>
      )}
      {(!ready || !s.settings.onboardingDone) && <GettingStarted s={s} goGuide={goGuide} canHide={ready} />}
      {ready ? (
        <div className="board">
          <div className="gridwrap">
            <EquipPanel s={s} cur={cur!.slot} pick={setSlot} />
            <div className="legend">
              <span><em className="k" />survival gap</span>
              <span><em className="k mods" />guide mods missing</span>
              <span><em className="k ok" />on target</span>
              <span><Mark how="craft" />sure craft</span>
              <span><Mark how="chance" />rough chance per orb</span>
              <span><Mark how="buy" />price to buy</span>
            </div>
            <GearCheckBar s={s} />
            {inventory}
          </div>
          <aside>
            <Todo s={s} pickSlot={setSlot} />
            <SlotDetail
              d={cur!}
              onCraft={() => {
                void send({ type: "craft:pick", slot: cur!.slot });
                goCraft();
              }}
            />
            <VendorSearch v={s.vendor} />
          </aside>
        </div>
      ) : (
        inventory
      )}
    </>
  );
}

/** The equipment panel as in game: each slot in its place, framed by what the guide still wants, with what closing the gap costs. */
function EquipPanel({ s, cur, pick }: { s: ViewState; cur: string; pick: (slot: string) => void }) {
  return (
    <div className="equip">
      {s.doll!.map((d) => {
        const at = PANEL[d.slot];
        if (!at) return null;
        const name = SLOT_NAME[d.slot] ?? d.slot;
        const n = d.missing?.length ?? 0;
        const miss = d.state === "ok" ? undefined : n > 1 ? `${n} missing` : (d.missing?.[0] ?? d.short);
        const cls = ["slot", d.state, onTarget(d) && "hit", at[2] < 150 && "small", d.slot === "Belt" && "belt", d.slot === cur && "on", at[0] > 600 && "tip-left", at[1] > 450 && "tip-up"];
        return (
          <button
            key={d.slot}
            className={cls.filter(Boolean).join(" ")}
            style={box(at)}
            aria-pressed={d.slot === cur}
            aria-label={[`${name}: ${stateText(d)}`, miss, d.price && `${d.price.how} ${d.price.text}`].filter(Boolean).join(", ")}
            onClick={() => pick(d.slot)}
          >
            <span className="well" />
            <SlotPic d={d} doll={s.doll!} />
            <span className="rim" />
            {onTarget(d) && <em className="k ok" />}
            {miss && <span className="miss">{miss}</span>}
            {d.price && (
              <span className={d.price.how === "buy" && d.price.seen?.age === "aging" ? "price aging" : "price"}>
                <Mark how={d.price.how} />
                <b>{d.price.text}</b>
              </span>
            )}
            {s.gearCheck.equipped.includes(d.slot) && <span className="flag" title="From your gear check (Ctrl+C), not from Path of Building" />}
            {d.tooltip && <ItemTooltip t={d.tooltip} />}
          </button>
        );
      })}
    </div>
  );
}

/** Vendor search: what this stage still misses, as a search for vendor windows; two versions. */
function VendorSearch({ v }: { v?: ViewState["vendor"] }) {
  const [mode, setMode] = useState<"levelling" | "key">("levelling");
  const [copied, setCopied] = useState(false);
  const text = v?.[mode] ?? "";
  return (
    <section className="card">
      <h2>Vendor search</h2>
      <p className="sub">{mode === "levelling" ? "Any useful stat for levelling." : "Only what this stage's guide asks for."} Paste it into a vendor's search box: matching items light up.</p>
      {text ? <code className="vendor-str">{text}</code> : <p className="sub">Nothing missing for this stage.</p>}
      <div className="rowb">
        <div className="seg" role="group" aria-label="Search version">
          {(["levelling", "key"] as const).map((m) => (
            <button key={m} className={mode === m ? "on" : undefined} aria-pressed={mode === m} onClick={() => setMode(m)}>
              {m === "key" ? "Key upgrades" : "Levelling"}
            </button>
          ))}
        </div>
        <button
          className="btn"
          disabled={!text}
          onClick={() =>
            void navigator.clipboard.writeText(text).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            })
          }
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </section>
  );
}

/** The equipped item as the game shows it, on hover. */
function ItemTooltip({ t }: { t: NonNullable<Slot["tooltip"]> }) {
  const kinds = ["enchant", "rune", "implicit", "explicit", "crafted"];
  const groups = [...kinds.map((k) => t.lines.filter((l) => l.kind === k)), t.lines.filter((l) => !kinds.includes(l.kind))].filter((g) => g.length);
  return (
    <span className="tip" role="tooltip">
      <b className={`r-${t.rarity.toLowerCase()}`}>{t.name}</b>
      {groups.map((g, i) => (
        <span key={i} className="g">
          {g.map((l, j) => (
            <span key={j}>{l.text}</span>
          ))}
        </span>
      ))}
      {!t.lines.length && <span className="sub">No mods</span>}
    </span>
  );
}

function GearCheckBar({ s }: { s: ViewState }) {
  const gc = s.gearCheck;
  return (
    <div className="gearcheck">
      {gc.active ? (
        <span className="gold">Gear check on: hover each equipped item in game and press Ctrl+C{gc.captured.length ? ` (${gc.captured.length} so far)` : ""}.</span>
      ) : (
        <span>
          Changed gear? Press {keyLabel(s.settings.gearHotkey)} in game, then Ctrl+C each equipped item.
          {gc.equipped.length > 0 && ` ${gc.equipped.length} slot${gc.equipped.length === 1 ? "" : "s"} from Ctrl+C.`}
        </span>
      )}
      <button className="link" onClick={() => send({ type: "gear:toggle" })}>
        {gc.active ? "Finish gear check" : "Start gear check"}
      </button>
      {!gc.active && gc.equipped.length > 0 && (
        <button className="link" title="Go back to the items from Path of Building" onClick={() => send({ type: "gear:clear" })}>
          Undo
        </button>
      )}
    </div>
  );
}

const TIER = ["", "Survival", "Permanent", "Core build", "Gear", "Next stage"];

/** Activities and gear upgrades in one list, most urgent first. A gear line opens its slot, the others open how to do it. */
function Todo({ s, pickSlot }: { s: ViewState; pickSlot: (slot: string) => void }) {
  const [open, setOpen] = useState<string>();
  const items = [...(s.ranking?.activities ?? []).slice(0, 4), ...(s.ranking?.gear ?? [])].sort((a, b) => a.tier - b.tier || b.score - a.score).slice(0, 6);
  const next = s.guide.stages[s.guide.stages.findIndex((st) => st.id === s.stage?.id) + 1];
  const line = (a: Recommendation) => {
    const p = a.slot ? s.doll?.find((d) => d.slot === a.slot)?.price : undefined;
    // the orb or essence that closes it, out of "per Exalted Orb (1 ex), ..." or "Greater Essence of ... (0.9 ex), ..."
    const orb = p && p.how !== "buy" ? p.craft?.text.replace(/^per /, "").split(/ \(|, | brings /)[0] : undefined;
    return { price: p?.text, small: [TIER[a.tier], a.slot ? orb : a.note].filter(Boolean).join(", ") };
  };
  return (
    <section className="card todo">
      <h2>{next ? `Before ${next.label}, do` : "Still to do"}</h2>
      <ol>
        {items.map((a) => {
          const { price, small } = line(a);
          const key = a.slot ?? a.title;
          const isOpen = open === key || !!a.checklist;
          return (
            <li key={key} className={`t${a.tier}`}>
              <em />
              <button aria-expanded={a.slot ? undefined : isOpen} onClick={() => (a.slot ? pickSlot(a.slot) : setOpen(open === key ? undefined : key))}>
                {a.slot ? gearTitle(a, s.doll) : a.title}
                <small>{small}</small>
              </button>
              <b>{price}</b>
              {!a.slot && isOpen && (a.how || a.checklist) && (
                <div className="how">
                  {a.how}
                  {a.checklist?.map((l) => (
                    <label key={l} className="check">
                      <input type="checkbox" onChange={() => send({ type: "bonus:toggle", label: l })} />
                      <span>{l}</span>
                    </label>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {!items.length && <p className="sub">Nothing left to do for this stage.</p>}
    </section>
  );
}

const POB_RELEASES = "https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases";

/** First-run checklist; each step ticks itself off from the app state. */
function GettingStarted({ s, goGuide, canHide }: { s: ViewState; goGuide: () => void; canHide: boolean }) {
  const steps: { done: boolean; title: string; body: ReactNode }[] = [
    {
      done: s.guide.stages.length > 0,
      title: "Import your guide",
      body: (
        <>
          In Maxroll's build planner, export each stage as a <code>.build</code> file and drop them all on this window (or use the <a onClick={goGuide}>Guide</a> page).
        </>
      ),
    },
    {
      done: s.pob.builds.length > 0,
      title: "Save your character in Path of Building (PoE2)",
      body: (
        <>
          <a onClick={() => send({ type: "open:url", url: POB_RELEASES })}>Install Path of Building PoE2</a>. Open Import/Export, enter your account as <code>Name#1234</code>, pick
          your character and import tree and items. In the top bar, switch the level from Auto to your level. Under Configuration, set the Elemental Resistance penalty
          to your act. Save with Ctrl+S.
        </>
      ),
    },
    {
      done: !!s.settings.pobBuildFile && !s.pob.error && !s.pob.warning,
      title: "Let Augury follow that build",
      body: <PobPicker s={s} />,
    },
    {
      done: !!s.character,
      title: "Character loaded",
      body: s.character ? (
        s.character.summary
      ) : (
        <>
          Appears after step 3. Or in PoB: Generate, Copy, then <a onClick={() => send({ type: "clipboard:paste" })}>paste the code here</a>.
        </>
      ),
    },
    {
      done: s.log.found,
      title: "Client.txt found (live level and zones)",
      body: s.log.found ? s.log.path : "Set the path in Settings: your PoE2 install folder, then logs, then Client.txt.",
    },
    {
      done: false,
      title: "In game",
      body: `${keyLabel(s.settings.cardHotkey)} opens the overlay card, ${keyLabel(s.settings.gearHotkey)} starts a gear check, ${keyLabel(s.settings.hotkey)} hides the overlay. After a re-import in PoB, Ctrl+S is enough: Augury updates by itself.`,
    },
  ];
  return (
    <section className="card">
      <div className="dh">
        <h2 className="grow">Getting started</h2>
        {!canHide && (
          <button className="btn" onClick={() => send({ type: "demo:load" })}>
            Load demo data
          </button>
        )}
        <button className="btn quiet" onClick={() => send({ type: "onboarding:dismiss" })}>
          Hide
        </button>
      </div>
      <ol className="start">
        {steps.map((st, i) => (
          <li key={i} className={st.done ? "done" : undefined}>
            <em>{st.done ? "✓" : i + 1}</em>
            <div>
              <b>{st.title}</b>
              <div className="sub">{st.body}</div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Choose the saved PoB build to follow: from PoB's Builds folder, or any file. */
function PobPicker({ s }: { s: ViewState }) {
  const cur = s.settings.pobBuildFile;
  const inList = s.pob.builds.includes(cur);
  const [tone, text] = s.pob.error
    ? ["warn", s.pob.error]
    : cur && s.pob.warning
      ? ["warn", s.pob.warning]
      : cur && s.pob.lastRead
        ? ["good", `Read at ${clock(s.pob.lastRead)}. Save in PoB (Ctrl+S) to update.`]
        : !s.pob.builds.length
          ? ["sub", `No saved builds found${s.pob.folder ? ` in ${s.pob.folder}` : ""}.`]
          : ["", ""];
  return (
    <>
      <span className="fr">
        <select aria-label="Path of Building build to follow" value={inList ? cur : cur ? "__other" : ""} onChange={(e) => e.target.value !== "__other" && send({ type: "settings:update", settings: { pobBuildFile: e.target.value } })}>
          <option value="">Off (copy codes by hand)</option>
          {s.pob.builds.map((b) => (
            <option key={b} value={b}>
              {b.replace(/\.xml$/i, "")}
            </option>
          ))}
          {cur && !inList && <option value="__other">{cur}</option>}
        </select>
        <button className="btn" onClick={() => send({ type: "pob:browse" })}>
          Browse
        </button>
      </span>
      {text && <span className={`state-line ${tone}`}>{text}</span>}
    </>
  );
}

/** The picked slot: how far off it is, and what buying or crafting the fix costs. */
function SlotDetail({ d, onCraft }: { d: Slot; onCraft: () => void }) {
  const p = d.price;
  const url = d.buy?.url;
  const search = url && (
    <button className="btn" onClick={() => send({ type: "open:url", url })}>
      Trade search
    </button>
  );
  const short = (label: string) => d.missing?.includes(label.toLowerCase().replace(/, total$/, "")) ?? d.state !== "ok";
  return (
    <section className="card">
      <div className="dh">
        <h2>{SLOT_NAME[d.slot] ?? d.slot}</h2>
        <span className={`state ${onTarget(d) ? "hit" : d.state}`}>{stateText(d)}</span>
      </div>
      <p className="sub">
        {d.item}
        {d.target && d.target !== d.item.split(", ").at(-1) ? `. Guide: ${d.target}` : ""}
      </p>
      {(d.bars.length > 0 || d.checks.length > 0) && (
        <ul className={`needs ${d.state}`}>
          {d.bars.map((b, i) => (
            <li key={i} className={short(b.label) ? undefined : "met"}>
              <span>{b.label}</span>
              <i>
                <u style={{ width: `${b.pct}%` }} />
              </i>
              <b>{b.vals}</b>
            </li>
          ))}
          {d.checks.map((c, i) => (
            <li key={`c${i}`} className="chk">
              <span>{c.text}</span>
              <b className={c.met ? "good" : c.optional ? undefined : "bad"}>{c.met ? "has it" : c.optional ? "optional" : "missing"}</b>
            </li>
          ))}
        </ul>
      )}
      {p ? (
        <div className="ways">
          <div className={p.advice.pick === "craft" ? "way" : "way best"}>
            <h3>Buy it</h3>
            {p.key ? <PriceInput label="Cheapest you saw" k={p.key} seen={p.seen} /> : <strong>{p.live ?? "?"}</strong>}
            {!p.key && <p className="sub">{p.live ? "live from poe.ninja" : "no price on poe.ninja yet"}</p>}
            {search}
          </div>
          <div className={p.advice.pick === "craft" ? "way best" : "way"}>
            <h3>Craft it</h3>
            {p.craft && <strong>{p.craft.title}</strong>}
            <p className="sub">{p.craft ? p.craft.text : p.key ? "Orbs can't bring what is missing." : "A unique can't be crafted."}</p>
            {p.key && !!d.craftSteps?.length && (
              <button className="btn" onClick={onCraft}>
                See the steps
              </button>
            )}
          </div>
        </div>
      ) : (
        d.state !== "ok" && search
      )}
      {p && (
        <p className="note">
          <b className="say">{p.advice.head}</b> {p.advice.text}
        </p>
      )}
      {d.notes && <p className="notes">{d.notes}</p>}
      {d.state === "ok" && !d.bars.length && !d.checks.length && <p className="note">{d.target ? "Matches the guide for this stage." : "The guide names nothing for this slot."}</p>}
    </section>
  );
}

function Inventory({ verdicts, picked, pick, goCraft }: { verdicts: V[]; picked: number; pick: (i: number) => void; goCraft: () => void }) {
  const v = verdicts[picked];
  const [kind, tone] = v ? KIND[v.verdict] : ["", ""];
  return (
    <section className="card inv">
      <h2>From your inventory</h2>
      {!v && <p className="sub">Copy an item in game with Ctrl+C. Its verdict shows here: equip, sell, craft, salvage, disenchant or vendor.</p>}
      {verdicts.length > 1 && (
        <div className="rowb">
          {verdicts.map((x, i) => (
            <button key={x.at} className={`pick${i === picked ? " on" : ""}`} aria-pressed={i === picked} onClick={() => pick(i)} title={x.itemName}>
              {x.itemName}
            </button>
          ))}
        </div>
      )}
      {v && (
        <div className="verdict-card">
          <span className={`kind ${tone}`}>{kind}</span>
          <div>
            <h3>
              {v.itemName}
              {v.slot && <span className="sub"> {v.verdict === "Equip" ? `for ${v.slot}` : v.verdict === "Equipped" ? `in ${v.slot}` : `against your ${v.slot}`}</span>}
            </h3>
            {v.verdict !== "Equip" && v.verdict !== "Equipped" && <p className="sub">{v.headline}</p>}
            <ul>
              {v.reasons.map((r, i) => (
                <li key={i} className={r.startsWith("+") ? "plus" : r.startsWith("-") ? "minus" : undefined}>
                  {r.replace(/^- /, "− ")}
                </li>
              ))}
            </ul>
            {v.priceUrl && (
              <p className="note">
                <button className="btn" onClick={() => send({ type: "open:url", url: v.priceUrl! })}>
                  Price check
                </button>{" "}
                Opens this item's search on the trade site in your browser.
              </p>
            )}
            {!!v.craft?.length && (
              <p className="note">
                Craft next: {v.craft[0]}{" "}
                <button className="link" onClick={goCraft}>
                  All steps
                </button>
              </p>
            )}
          </div>
          <button className="x" aria-label="Clear" onClick={() => send({ type: "verdict:dismiss" })}>
            ✕
          </button>
        </div>
      )}
    </section>
  );
}

function GuideTab({ s }: { s: ViewState }) {
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const cur = s.guide.stages.findIndex((st) => st.id === s.stage?.id);
  return (
    <div className="two wide">
      <section className="card">
        <h2>Your guide</h2>
        {s.guide.stages.length ? (
          <>
            <Field label="Name">
              <input key={s.guide.name} defaultValue={s.guide.name} onBlur={(e) => send({ type: "guide:rename", name: e.target.value })} />
            </Field>
            <ol className="stages">
              {s.guide.stages.map((st, i) => (
                <li key={st.id} className={i === cur ? "here" : i < cur ? "done" : undefined}>
                  <span className="node" aria-hidden="true">
                    {i === cur && <Sun />}
                    <b>{i < cur ? "✓" : i + 1}</b>
                  </span>
                  <div className="stg">
                    <input className="nm" aria-label="Stage name" defaultValue={st.label} onBlur={(e) => send({ type: "stage:update", id: st.id, label: e.target.value })} />
                    <span className="lv">
                      {st.source === "maxroll" ? "from" : "until"} level
                      <input type="number" aria-label="Level" defaultValue={st.level} onBlur={(e) => send({ type: "stage:update", id: st.id, level: Number(e.target.value) })} />
                    </span>
                    <button className="x" aria-label={`Remove ${st.label}`} onClick={() => send({ type: "stage:remove", id: st.id })}>
                      ✕
                    </button>
                    <small>
                      {st.summary}
                      {i === cur && ", you are here"}
                    </small>
                    <input
                      className="ct"
                      aria-label="Content"
                      placeholder="What you do here"
                      defaultValue={st.content ?? ""}
                      onBlur={(e) => send({ type: "stage:update", id: st.id, content: e.target.value })}
                    />
                  </div>
                </li>
              ))}
            </ol>
            <button className="btn clear" onClick={() => send({ type: "guide:clear" })}>
              Clear guide
            </button>
          </>
        ) : (
          <p className="sub">No stages yet. Import .build files, or paste a PoB code for each guide stage.</p>
        )}
      </section>
      <div className="col">
        <section className="card">
          <h2>Import a Maxroll guide</h2>
          <p className="sub">Export each stage from Maxroll's build planner as a .build file. Files from the same guide update its stages.</p>
          <div className="drop-zone">
            <svg viewBox="0 0 40 40" aria-hidden="true">
              <path d="M20 6v20M12 18l8 8 8-8M6 28v6h28v-6" />
            </svg>
            <p>Drop all .build files here</p>
            <label className="btn main">
              Choose files
              <input type="file" accept=".build,.json" multiple hidden onChange={(e) => void importBuildFiles(e.target.files).then(() => (e.target.value = ""))} />
            </label>
          </div>
        </section>
        <section className="card">
          <h2>Paste a PoB code</h2>
          <div className="rowb">
            <button className="btn" onClick={() => send({ type: "clipboard:paste" })}>
              Paste from clipboard
            </button>
            <p className="sub">Reads the clipboard once. Codes you copy with Ctrl+C are picked up too.</p>
          </div>
          <textarea rows={4} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Path of Building build code" aria-label="Path of Building build code" />
          <div className="rowb">
            <button
              className="btn main"
              onClick={() => {
                void send({ type: "pob:use", as: "character", code });
                setCode("");
              }}
              disabled={!code.trim()}
            >
              Use as character
            </button>
            <input className="grow" placeholder="Stage label" aria-label="Stage label" value={label} onChange={(e) => setLabel(e.target.value)} />
            <button
              className="btn"
              onClick={() => {
                void send({ type: "pob:use", as: "stage", code, label });
                setCode("");
                setLabel("");
              }}
              disabled={!code.trim()}
            >
              Add as stage
            </button>
          </div>
          {s.character && (
            <div className="rowb">
              <p>Character: {s.character.summary}</p>
              <button className="btn clear" onClick={() => send({ type: "character:clear" })}>
                Remove
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

const UPDATE_TEXT = { off: "This copy doesn't look for updates.", checking: "Checking GitHub...", latest: "You have the newest version.", failed: "The update check failed. Try again later." };

function SettingsTab({ s }: { s: ViewState }) {
  const st = s.settings;
  const set = (settings: Partial<Settings>) => send({ type: "settings:update", settings });
  const setOv = (v: Partial<Settings["overlay"]>) => set({ overlay: { ...st.overlay, ...v } });
  const th = (k: keyof Settings["thresholds"], v: string) => {
    const n = v.trim() === "" ? null : Number(v);
    if (n !== null && !Number.isFinite(n)) return;
    void set({ thresholds: { ...st.thresholds, [k]: k === "lifeEsGapFraction" && n !== null ? n / 100 : n } as Settings["thresholds"] });
  };
  const framesKey = keyLabel(st.framesHotkey);
  return (
    <div className="two">
      <div className="col">
        <section className="card">
          <h2>General</h2>
          <Field label="League">
            <input list="leagues" defaultValue={st.league} onBlur={(e) => set({ league: e.target.value.trim() || st.league })} />
          </Field>
          <datalist id="leagues">
            {s.knownLeagues.map((l) => (
              <option key={l} value={l} />
            ))}
          </datalist>
          <Field label="Client.txt" below={!s.log.found && <span className="state-line warn">Not found. Set the path to logs\Client.txt in your PoE2 folder.</span>}>
            <input
              key={st.clientTxtPath}
              defaultValue={st.clientTxtPath}
              title={s.log.path}
              placeholder={s.log.found ? "Found automatically" : "Path to Client.txt"}
              onBlur={(e) => set({ clientTxtPath: e.target.value })}
            />
            <button className="btn" onClick={() => send({ type: "logpath:browse" })}>
              Browse
            </button>
          </Field>
          <div className="field">
            <span>Path of Building build to follow</span>
            <PobPicker s={s} />
          </div>
          <Check on={st.clipboardWatch} set={(clipboardWatch) => set({ clipboardWatch })}>
            Read the clipboard once when I press Ctrl+C (item text and PoB codes only)
          </Check>
          <Check on={st.alwaysOnTop} set={(alwaysOnTop) => set({ alwaysOnTop })}>
            Always on top
          </Check>
        </section>
        <section className="card">
          <h2>Prices</h2>
          <Check on={!st.offline} set={(on) => set({ offline: !on })}>
            Get live prices from poe.ninja (off: no item pictures either)
          </Check>
          <div className="rowb">
            <p className="sub">{priceLabel(s)}</p>
            <button className="btn" disabled={st.offline} onClick={() => send({ type: "prices:refresh" })}>
              Refresh now
            </button>
          </div>
          <Num label="Exalted Orbs on hand (empty: unknown)" value={st.thresholds.currencyOnHandEx} onChange={(v) => th("currencyOnHandEx", v)} />
          <Num label="Sell items worth at least (ex)" value={st.thresholds.sellMinEx} onChange={(v) => th("sellMinEx", v)} />
          <Num label="Rough price of a rare upgrade (ex, empty: skip)" value={st.thresholds.rareUpgradeEstimateEx} onChange={(v) => th("rareUpgradeEstimateEx", v)} />
        </section>
        <section className="card">
          <h2>About</h2>
          <p>Exile's Augury {s.version}. Free and open source, AGPL-3.0.</p>
          <p className="sub">Not affiliated with or endorsed by Grinding Gear Games. Path of Exile is a trademark of Grinding Gear Games.</p>
          <p className="sub">
            Read-only: it reads Client.txt, your saved Path of Building build, and the clipboard once each time you press Ctrl+C. No game memory, no automated input, no
            GGG API. The only files it writes in the game's folder are its loot filters (ExilesAugury - your guide's name), and only when you turn on the loot filter.
          </p>
          <p className="sub">
            Uses data from Path of Building Community (PoE2, MIT), trade stat ids from Exiled Exchange 2 (MIT), NeverSink's loot filter (MIT) and prices from poe.ninja.
            See THIRD_PARTY_NOTICES.md in the install folder.
          </p>
          <div className="rowb">
            <p className="sub">
              {s.update ? `Version ${s.update.version} is ${s.update.ready ? "ready to install" : s.update.installed ? "downloading" : "out"}.` : UPDATE_TEXT[s.updateCheck ?? "off"]}
            </p>
            {s.update && (s.update.ready || !s.update.installed) ? (
              <UpdateButton u={s.update} />
            ) : (
              <button className="btn" disabled={!s.updateCheck || s.updateCheck === "checking"} onClick={() => send({ type: "update:check" })}>
                Check for updates
              </button>
            )}
          </div>
        </section>
      </div>
      <div className="col">
        <section className="card">
          <h2>In-game overlay</h2>
          <Check on={st.overlay.enabled} set={(enabled) => setOv({ enabled })}>
            Show the overlay
          </Check>
          <Check on={st.overlay.card} set={(card) => setOv({ card })}>
            Expanded: next step, upgrade and skill
          </Check>
          <label className="num">
            <span>Size {st.overlay.scale}%</span>
            <input type="range" min={75} max={200} step={5} defaultValue={st.overlay.scale} onChange={(e) => setOv({ scale: Number(e.target.value) })} />
          </label>
          <label className="num">
            <span>Background {st.overlay.opacity === 100 ? "solid" : `${st.overlay.opacity}%`}</span>
            <input type="range" min={30} max={100} step={5} defaultValue={st.overlay.opacity} onChange={(e) => setOv({ opacity: Number(e.target.value) })} />
          </label>
          <Check on={st.framesEnabled} set={(framesEnabled) => set({ framesEnabled })}>
            Inventory frames (experimental)
          </Check>
          {st.framesEnabled && (
            <>
              <p className="note">
                Items you Ctrl+C in your inventory get a coloured frame: green equip, yellow sell, blue craft, grey the rest. They show while your inventory is open, follow
                the items you move with the mouse, and clear in a new area. Frames are often misplaced when the inventory is nearly full.{" "}
                {s.frames.calibrating
                  ? `Now: open your inventory, point at the ${s.frames.calibrating === 1 ? "top-left" : "bottom-right"} corner of the grid and press ${framesKey}.`
                  : s.frames.grid
                    ? `Inventory marked; ${s.frames.items.length} framed.`
                    : "First mark your inventory once."}
              </p>
              <Check on={st.readInventory} set={(readInventory) => set({ readInventory })}>
                Take one picture of the inventory grid when I open it, to see which cells hold items. It stays in memory and is never saved. Items not checked yet get a
                small grey mark.
              </Check>
            </>
          )}
          <div className="rowb">
            <button className="btn" onClick={() => send({ type: "overlay:reset" })}>
              Reset position and size
            </button>
            {st.framesEnabled && (
              <button className="btn" onClick={() => send({ type: "frames:calibrate" })}>
                {s.frames.grid ? "Mark inventory again" : "Mark inventory"}
              </button>
            )}
            {st.framesEnabled && s.frames.items.length > 0 && (
              <button className="btn" onClick={() => send({ type: "frames:clear" })}>
                Clear frames
              </button>
            )}
            {st.onboardingDone && (
              <button className="btn" onClick={() => set({ onboardingDone: false })}>
                Show the first steps
              </button>
            )}
          </div>
          <p className="note">Move the overlay by its grip, size it by its corner. Clicks go through to the game everywhere else. Use windowed fullscreen in game.</p>
        </section>
        <section className="card">
          <h2>Shortcuts</h2>
          <Keys label="Show or hide the overlay" value={st.hotkey} save={(v) => set({ hotkey: v || st.hotkey })} />
          <Keys label="Open or close the card" value={st.cardHotkey} save={(cardHotkey) => set({ cardHotkey })} />
          <Keys label="Start or finish a gear check" value={st.gearHotkey} save={(gearHotkey) => set({ gearHotkey })} />
          <Keys label="Show or hide inventory frames" value={st.framesHotkey} save={(framesHotkey) => set({ framesHotkey })} />
          <Keys label="Your passive tree key in game" value={st.treeKey} save={(treeKey) => set({ treeKey })} />
          <Keys label="Your inventory key in game" value={st.inventoryKey} save={(inventoryKey) => set({ inventoryKey })} />
          {s.hotkeyError && <p className="note warn">{s.hotkeyError}</p>}
        </section>
        <section className="card">
          <h2>What counts as a gap</h2>
          <Num label="Resistance cap (%)" value={st.thresholds.resCap} onChange={(v) => th("resCap", v)} />
          <Num label="Life or energy shield behind by (%)" value={Math.round(st.thresholds.lifeEsGapFraction * 100)} onChange={(v) => th("lifeEsGapFraction", v)} />
          <Num label="Gem levels behind by" value={st.thresholds.gemLevelGap} onChange={(v) => th("gemLevelGap", v)} />
          <Num label="Item level a craft base needs" value={st.thresholds.craftBaseMinItemLevel} onChange={(v) => th("craftBaseMinItemLevel", v)} />
        </section>
      </div>
    </div>
  );
}

const Field = ({ label, children, below }: { label: string; children: ReactNode; below?: ReactNode }) => (
  <label className="field">
    <span>{label}</span>
    <span className="fr">{children}</span>
    {below}
  </label>
);

const Check = ({ on, set, children, disabled }: { on: boolean; set: (on: boolean) => void; children: ReactNode; disabled?: boolean }) => (
  <label className="check">
    <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => set(e.target.checked)} />
    <span>{children}</span>
  </label>
);

const Num = ({ label, value, onChange }: { label: string; value: number | null; onChange: (v: string) => void }) => (
  <label className="num">
    <span>{label}</span>
    <input type="number" defaultValue={value ?? ""} onBlur={(e) => onChange(e.target.value)} />
  </label>
);

/** A shortcut as key caps; click to type another one ("Ctrl+Shift+S"). */
function Keys({ label, value, save }: { label: string; value: string; save: (v: string) => void }) {
  const [edit, setEdit] = useState(false);
  const text = keyLabel(value);
  if (edit)
    return (
      <div className="num">
        <span>{label}</span>
        <input
          className="keyedit"
          aria-label={label}
          autoFocus
          defaultValue={text}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setEdit(false);
          }}
          onBlur={(e) => {
            const v = e.target.value.trim().replace(/^Ctrl\b/i, "CommandOrControl");
            setEdit(false);
            if (v !== value) save(v);
          }}
        />
      </div>
    );
  return (
    <div className="num">
      <span>{label}</span>
      <button className="keys" title="Click to change" aria-label={`${label}: ${text || "none"}. Change`} onClick={() => setEdit(true)}>
        {(text || "none").split("+").map((k) => (
          <kbd key={k}>{k}</kbd>
        ))}
      </button>
    </div>
  );
}

const FILTER_RULES: [keyof LootFilterRules, string][] = [
  ["guideBases", "Your guide's bases"],
  ["craftBases", "The best tier of those bases, before yours drops and once it's outgrown"],
  ["jewels", "Jewels in your colour"],
  ["uniques", "Bases of your guide's uniques (filters can't tell uniques apart by name)"],
  ["flasks", "Your guide's flasks and charms"],
  ["gems", "Uncut skill gems at your main skill's gem level or higher"],
  ["runes", "Runes that suit your guide's gear"],
];

// NeverSink's strictness levels (the renderer takes only types from core, so the names live here too).
const STRICTNESS_NAME: Record<Strictness, string> = { regular: "Regular", semistrict: "Semi-Strict", strict: "Strict", verystrict: "Very Strict" };

// The game's own label look when no filter block sets one: text colour by rarity or kind, a dark see-through background.
const DROP_COLOUR: Record<string, string> = { Normal: "#c8c8c8", Magic: "#8888ff", Rare: "#ffff77", Unique: "#af6025", Gem: "#1ba29b", Currency: "#aa9e82" };
const DEFAULT_BG = "rgba(0, 0, 0, 0.75)";
// Minimap icon and light beam colour names, as the game draws them.
const GAME_COLOUR: Record<string, string> = {
  Red: "#ff4a3d", Green: "#5bd85b", Blue: "#4f7cff", Brown: "#b0753a", White: "#f2f2f2", Yellow: "#ffe14a",
  Cyan: "#3fe3e3", Grey: "#a0a0a0", Orange: "#ff9b2f", Pink: "#ff70c8", Purple: "#a868ff",
};
const ICON_SHAPE: Record<string, string> = {
  Circle: "M8 2a6 6 0 1 0 0 12A6 6 0 1 0 8 2z",
  Diamond: "M8 1l7 7-7 7-7-7z",
  Hexagon: "M8 1l6 3.5v7L8 15l-6-3.5v-7z",
  Square: "M2 2h12v12H2z",
  Star: "M8 1l2.1 4.5 4.9.6-3.6 3.4.9 4.9L8 12l-4.3 2.4.9-4.9L1 6.1l4.9-.6z",
  Triangle: "M8 1.5L15 14H1z",
  Cross: "M6 1h4v5h5v4h-5v5H6v-5H1V6h5z",
  Moon: "M10 1.5a6.5 6.5 0 1 0 4.5 11A5.5 5.5 0 0 1 10 1.5z",
  Raindrop: "M8 1C8 1 3 7 3 10a5 5 0 0 0 10 0C13 7 8 1 8 1z",
  Kite: "M8 1l5 5-5 9-5-9z",
  Pentagon: "M8 1l7 5-2.7 8.5H3.7L1 6z",
  UpsideDownHouse: "M2 2h12v7l-6 6-6-6z",
};
const rgba = (c?: readonly number[]) => c && `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${((c[3] ?? 255) / 255).toFixed(2)})`;
// The game's font sizes run 18-45 (32 is its default); they scale with the scene.
const labelSize = (size: number) => `max(10px, ${(size * 0.053).toFixed(2)}cqw)`;
// Where drops lie on the ground, as parts of its width and height.
const GROUND = { x: 0.06, w: 0.88, y: 0.34, h: 0.6 };
const LEVER_HINT: Record<string, string> = { early: "area 12", late: "area 52", maps: "tier 5 map", lateMaps: "tier 15 map" };
type Drop = ViewState["lootFilter"]["preview"][number]["drops"][number];

/** NeverSink tags blocks "$type->currency->leveling $tier->magic": shown as "currency › leveling, tier magic". */
function blockName(d: Pick<Drop, "by" | "block">): string {
  if (d.by === "you") return d.block.startsWith("You hid") ? "you hid it" : "your look";
  if (d.by === "augury") return d.block.replace(/^Exile's Augury: /, "").replace(/, [^,]*\(area [^)]*\)$/, "");
  const type = /\$type->(\S+)/.exec(d.block)?.[1];
  const tier = /\$tier->(\S+)/.exec(d.block)?.[1];
  return type ? `${type.replace(/->/g, " › ")}${tier ? `, tier ${tier}` : ""}` : d.block || "untitled block";
}

function MinimapIcon({ icon }: { icon: NonNullable<Drop["style"]["icon"]> }) {
  const px = [16, 13, 10][icon.size] ?? 10;
  return (
    <svg className="drop-icon" width={px} height={px} viewBox="0 0 16 16" aria-label={`Minimap: ${icon.colour} ${icon.shape}`}>
      <path d={ICON_SHAPE[icon.shape] ?? ICON_SHAPE.Circle} fill={GAME_COLOUR[icon.colour] ?? "#ccc"} stroke="#000" strokeWidth="1" />
    </svg>
  );
}

/** A number in [0, 1) from a name: drops lie in the same place every time. */
const hash01 = (s: string, salt: number) => {
  let h = (salt * 2654435761) >>> 0;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 2246822519) >>> 0;
  return (((h ^ (h >>> 15)) >>> 0) % 10007) / 10007;
};

type Spot = { x: number; y: number; lx: number; ly: number };

/** Where the labels go: each drop lies on a spot of the ground and its label sits above it. A label that would cover
 *  another moves up or down, a little sideways if it must, the way the game stacks them. Nearest drops are placed first. */
function layoutDrops(drops: Drop[], size: (name: string) => { w: number; h: number }, W: number, H: number): Record<string, Spot> {
  const out: Record<string, Spot> = {};
  const placed = [{ l: 0.8 * W, t: 0, r: W, b: 0.165 * W }]; // the minimap
  const spots = drops.map((d) => ({ d, x: (GROUND.x + GROUND.w * hash01(d.name, 1)) * W, y: (GROUND.y + GROUND.h * hash01(d.name, 2)) * H }));
  spots.sort((a, b) => b.y - a.y);
  for (const { d, x, y } of spots) {
    const { w, h } = size(d.name);
    const free = (l: number, t: number) =>
      l >= 4 && t >= 4 && l + w <= W - 4 && t + h <= H - 4 && !placed.some((p) => l < p.r + 4 && l + w + 4 > p.l && t < p.b + 2 && t + h + 2 > p.t);
    const l0 = Math.min(Math.max(x - w / 2, 4), W - w - 4);
    const t0 = y - h - 4;
    let at: [number, number] = [l0, t0];
    search: for (let k = 0; k < 30; k++) {
      for (const dy of k ? [-k, k] : [0]) {
        for (const dx of [0, -0.5, 0.5]) {
          const c: [number, number] = [l0 + dx * w, t0 + (dy * (h + 3)) / 2];
          if (free(...c)) {
            at = c;
            break search;
          }
        }
      }
    }
    placed.push({ l: at[0], t: at[1], r: at[0] + w, b: at[1] + h });
    out[d.name] = { x, y, lx: at[0], ly: at[1] };
  }
  return out;
}

/** The ground with the drops as the game would show them: labels, light beams from where each item lies (a temporary beam
 *  fades after the drop), sound marks, and the minimap icons on a small minimap. Changing the point or the filter drops
 *  everything again. */
function DropScene({ drops, focus, select }: { drops: Drop[]; focus?: Drop; select: (name?: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const labels = useRef(new Map<string, HTMLElement>());
  const [spots, setSpots] = useState<Record<string, Spot>>({});
  const [dim, setDim] = useState({ w: 0, h: 0 });
  const replay = JSON.stringify(drops.map((d) => [d.name, d.shown, d.style]));
  const gen = hash01(replay, 3); // a new key drops everything again
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setDim({ w: el.clientWidth, h: el.clientHeight });
    measure(); // a covered window gets no observer call until it is drawn
    void document.fonts.ready.then(measure); // labels are wider in the real font
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!dim.w) return;
    setSpots(layoutDrops(drops, (n) => ({ w: labels.current.get(n)?.offsetWidth ?? 80, h: labels.current.get(n)?.offsetHeight ?? 20 }), dim.w, dim.h));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replay, dim]);
  return (
    <div className="ground" ref={box} onMouseLeave={() => select(undefined)}>
      {drops.map((d) => {
        const p = spots[d.name];
        const st = d.style;
        const border = st.border && st.border[3] > 0 ? rgba(st.border) : undefined;
        return (
          <Fragment key={`${d.name}|${gen}`}>
            {p && st.beam && d.shown && (
              <span
                className={st.beam.temp ? "beam temp" : "beam"}
                style={{ left: p.x, height: p.y, "--beam": GAME_COLOUR[st.beam.colour] ?? "#fff" } as CSSProperties}
              />
            )}
            {p && <span className="spot" style={{ left: p.x, top: p.y }} />}
            <span
              ref={(el) => void (el ? labels.current.set(d.name, el) : labels.current.delete(d.name))}
              className={`drop${d.shown ? "" : " hidden"}${d === focus ? " on" : ""}`}
              style={p ? { left: p.lx, top: p.ly } : { visibility: "hidden" }}
            >
              <button
                className="drop-label"
                onMouseEnter={() => select(d.name)}
                onFocus={() => select(d.name)}
                onClick={() => select(d.name)}
                style={{
                  fontSize: labelSize(d.shown ? st.fontSize : 18),
                  color: rgba(st.text) ?? DROP_COLOUR[d.kind],
                  background: rgba(st.background) ?? DEFAULT_BG,
                  borderColor: border ?? "transparent",
                }}
              >
                {d.name}
              </button>
              {st.sound && d.shown && (
                <svg className="drop-sound" width="12" height="12" viewBox="0 0 16 16" aria-label={`Sound ${st.sound.id}`}>
                  <path d="M2 6h3l4-3v10l-4-3H2z" fill="currentColor" />
                  <path d="M11 5.5a3.5 3.5 0 0 1 0 5M12.5 3.5a6 6 0 0 1 0 9" fill="none" stroke="currentColor" strokeWidth="1.4" />
                </svg>
              )}
            </span>
          </Fragment>
        );
      })}
      <div className="minimap">
        <small>Minimap</small>
        {dim.w > 0 &&
          drops.map((d) => {
            const p = spots[d.name];
            return p && d.shown && d.style.icon ? (
              // the ground's drop area fills the minimap below its caption
              <span key={d.name} style={{ left: `${8 + ((p.x / dim.w - GROUND.x) / GROUND.w) * 84}%`, top: `${26 + ((p.y / dim.h - GROUND.y) / GROUND.h) * 62}%` }}>
                <MinimapIcon icon={d.style.icon} />
              </span>
            ) : null;
          })}
      </div>
    </div>
  );
}

/** Why a drop looks the way it does, in one line. */
function DropWhy({ d }: { d: Drop }) {
  const title = d.line ? `Line ${d.line} of the filter` : undefined;
  const name = <b>{d.name}</b>;
  const ilvl = d.itemLevel ? `, item level ${d.itemLevel}` : "";
  if (d.by === "you") return <p title={title}>{name}{ilvl}: {d.shown ? "your own look" : "you hid it"}. Change it under Item looks.</p>;
  if (d.by === "augury") return <p title={title}>{name}{ilvl}: Augury's rule "{blockName(d)}"</p>;
  const why = d.rule ? " Augury's rule doesn't reach it." : "";
  return (
    <p title={title}>
      {name}
      {ilvl}: {d.by === "none" ? "no rule matches, so the game's own look" : `${d.shown ? "" : "hidden by "}the base filter's "${blockName(d)}"`}.{why}
    </p>
  );
}

function LootFilterTab({ s }: { s: ViewState }) {
  const stops = s.lootFilter.preview;
  const level = s.character?.liveLevel ?? s.character?.codeLevel ?? 1;
  const [pick, setPick] = useState<number | undefined>(() => {
    const i = stops.findIndex((st) => st.id === new URLSearchParams(location.search).get("stop"));
    return i >= 0 ? i : undefined;
  });
  const [showHidden, setShowHidden] = useState(false);
  const [sel, setSel] = useState<string>();
  const at = Math.min(pick ?? (level < 30 ? 0 : level < 65 ? 1 : level < 75 ? 2 : 3), stops.length - 1);
  const stop = stops[at];
  const drops = stop?.drops ?? [];
  const shown = drops.filter((d) => d.shown);
  const hidden = drops.length - shown.length;
  const focus = drops.find((d) => d.name === sel) ?? drops.find((d) => d.by === "augury") ?? drops[0];
  return (
    <div className="two filt">
      <section className="card">
        <h2>How drops look</h2>
        {!s.settings.lootFilter.enabled && <p className="sub">The loot filter is off, so the game uses your own. This is what Augury's filter would show.</p>}
        <p className="note">Preview only: pick a point in the game to see its drops. In game, the filter follows the level of the area you're in by itself.</p>
        {stop ? (
          <>
            <ol className="path lever" aria-label="Point in the game">
              {stops.map((st, i) => (
                <li key={st.id} className={i === at ? "here" : i < at ? "done" : undefined}>
                  <button className="node" aria-label={`${st.label}, ${LEVER_HINT[st.id]}`} aria-pressed={i === at} onClick={() => setPick(i)}>
                    {i === at && <Sun />}
                  </button>
                  <span className="pn">{st.label}</span>
                  <small>{LEVER_HINT[st.id]}</small>
                </li>
              ))}
            </ol>
            <DropScene drops={showHidden ? drops : shown} focus={focus} select={setSel} />
            {focus && <DropWhy d={focus} />}
            <Check on={showHidden} set={setShowHidden} disabled={!hidden}>
              {hidden ? `Show what the filter hides: ${hidden} of these ${drops.length} example drops` : `The filter hides none of these ${drops.length} example drops here`}
            </Check>
            <p className="note">
              Gold border, star and beam: what your guide names. Green border: the best tier of a guide base that drops there (before your guide's own does, or once it's outgrown), and gems, runes and jewels for your build. Everything else comes from the base filter. Hover a drop to see which
              rule decides its look.
            </p>
          </>
        ) : (
          <p className="sub">Load a guide to see what the filter highlights.</p>
        )}
      </section>
      <div className="col">
        <LootFilterPanel s={s} />
        {stop && s.lootFilter.items && <LooksPanel s={s} at={at} />}
      </div>
    </div>
  );
}

// ---- Item looks: the user's own look for any item, written first in the filter ----

type FilterStyle = Drop["style"];
type ItemLook = Settings["lootFilter"]["looks"][string];
type Row = NonNullable<ViewState["lootFilter"]["items"]>["items"][number];
const FILTER_COLOURS = Object.keys(GAME_COLOUR);
const SHAPES = Object.keys(ICON_SHAPE);
const RARITY_OPTIONS = ["Normal", "Magic", "Rare", "Unique"] as const;
const WORD_COLOURS: [string, number[]][] = [
  ["red", [230, 30, 30]], ["orange", [255, 140, 20]], ["yellow", [250, 225, 40]], ["green", [40, 190, 60]], ["cyan", [40, 215, 215]],
  ["blue", [50, 90, 250]], ["purple", [150, 70, 240]], ["pink", [255, 110, 200]], ["brown", [140, 85, 40]], ["white", [245, 245, 245]],
  ["grey", [128, 128, 128]], ["black", [0, 0, 0]],
];
const colourWord = (c: readonly number[]) => {
  const dist = (w: number[]) => w.reduce((d, v, i) => d + (v - c[i]) ** 2, 0);
  return WORD_COLOURS.reduce((best, w) => (dist(w[1]) < dist(best[1]) ? w : best))[0];
};
const toHex = (c?: readonly number[]) => (c ? `#${c.slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join("")}` : "#000000");
const fromHex = (h: string, alpha = 255): [number, number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(alpha) as [number, number, number, number];

/** What NeverSink's PoE2 filter (v1.0.1a) plays sounds 1-6 for, read from its blocks' type and tier, so a sound means
 *  something without hearing it. */
const NEVERSINK_SOUND = ["valuable", "worth a look", "uniques and good rares", "waystones", "high waystones", "top drops"];

/** A look in words, for the effects list and its search: "red text on white, red border, huge, red star icon, red beam, sound 6". */
function lookWords(st: FilterStyle): string {
  const w: string[] = [];
  if (st.text) w.push(`${colourWord(st.text)} text${st.background && st.background[3] > 120 ? ` on ${colourWord(st.background)}` : ""}`);
  if (st.border && st.border[3] > 0) w.push(`${colourWord(st.border)} border`);
  w.push(st.fontSize >= 42 ? "huge" : st.fontSize >= 38 ? "big" : st.fontSize <= 28 ? "small" : "normal size");
  if (st.icon) w.push(`${st.icon.colour.toLowerCase()} ${st.icon.shape.toLowerCase()} icon`);
  if (st.beam) w.push(`${st.beam.colour.toLowerCase()} beam${st.beam.temp ? " on drop" : ""}`);
  if (st.sound) w.push(/^\d+$/.test(st.sound.id) ? `sound ${st.sound.id}` : "own sound");
  return w.join(", ");
}

/** The item's name in its look. With onClick: a button that picks it. */
function Look({ name, st, kind, hidden, on, title, onClick }: { name: string; st?: FilterStyle; kind: string; hidden?: boolean; on?: boolean; title?: string; onClick?: () => void }) {
  const Tag = onClick ? "button" : "span";
  return (
    <Tag
      className={`lk${hidden ? " hidden" : ""}${on ? " on" : ""}`}
      title={title}
      aria-pressed={onClick && on}
      onClick={onClick}
      style={{ color: rgba(st?.text) ?? DROP_COLOUR[kind], background: rgba(st?.background) ?? DEFAULT_BG, borderColor: (st?.border && st.border[3] > 0 && rgba(st.border)) || "transparent" }}
    >
      {name}
    </Tag>
  );
}

const rowKind = (r: Row, rarity?: string): Drop["kind"] => ((r.group === "Gear bases" ? (rarity ?? "Normal") : r.group === "Gems" ? "Gem" : "Currency") as Drop["kind"]);

/** Item looks: pick any item (searchable), see how it drops at the lever's point, and give it your own look: one of the
 *  looks the filter already uses (searchable) or colours, size, minimap icon, beam and sound by hand. Your looks go first
 *  in the file. Edits are saved once you stop changing them for a moment. */
function LooksPanel({ s, at }: { s: ViewState; at: number }) {
  const lf = s.settings.lootFilter;
  const data = s.lootFilter.items!;
  const stop = s.lootFilter.preview[at];
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("All");
  const [sel, setSel] = useState("Divine Orb");
  const [eq, setEq] = useState("");
  const [draft, setDraft] = useState<{ name: string; look?: ItemLook }>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pending = useRef<{ name: string; look?: ItemLook }>(undefined);
  const latest = useRef(s.settings.lootFilter); // the timer and unmount fire after newer state came in
  latest.current = s.settings.lootFilter;
  const flush = () => {
    clearTimeout(timer.current);
    const p = pending.current;
    pending.current = undefined;
    if (!p) return;
    const looks = { ...latest.current.looks };
    if (p.look) looks[p.name] = p.look;
    else delete looks[p.name];
    send({ type: "settings:update", settings: { lootFilter: { ...latest.current, looks } } });
  };
  const put = (name: string, look?: ItemLook) => {
    setDraft({ name, look });
    pending.current = { name, look };
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 450);
  };
  useEffect(() => () => flush(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = ["All", ...new Set(data.items.map((r) => r.group)), "Changed"];
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = data.items.filter(
    (r) => (group === "All" || (group === "Changed" ? r.name in lf.looks : r.group === group)) && words.every((w) => r.name.toLowerCase().includes(w)),
  );
  const row = data.items.find((r) => r.name === sel) ?? data.items[0];
  const saved = lf.looks[row.name];
  const look = draft?.name === row.name ? draft.look : saved;
  const idx = row.at[at];
  const fromFilter = idx >= 0 ? data.looks[idx] : undefined;
  // hidden here: start from the look the filter gives it where it still shows (the nearest earlier point first)
  const shownAt = [...row.at.slice(0, at + 1)].reverse().concat(row.at.slice(at + 1)).find((i) => i >= 0);
  const st: FilterStyle = look?.style ?? (shownAt !== undefined ? data.looks[shownAt].style : { fontSize: 32, dropSound: true });
  const shown = look ? !look.hide : idx >= 0;
  const kind = rowKind(row, look?.rarity);
  const change = (v: Partial<FilterStyle>) => put(row.name, { ...look, hide: false, style: { ...st, ...v } });
  const pick = (name: string) => {
    flush();
    setDraft(undefined);
    setSel(name);
  };

  // the looks the filter already gives items, once each, best first: more effects, bigger text
  const effects = [...new Map(data.looks.map((l) => [JSON.stringify(l.style), l])).values()]
    .map((l) => ({ ...l, words: lookWords(l.style), from: blockName(l) }))
    .sort((a, b) => b.words.split(", ").length - a.words.split(", ").length || b.style.fontSize - a.style.fontSize);
  // "red beam, star": each part between commas is a phrase, so "pink beam" doesn't find a pink border with a yellow beam
  const phrases = eq.toLowerCase().split(",").map((p) => p.trim().replace(/\s+/g, " ")).filter(Boolean);
  const found = effects.filter((e) => phrases.every((p) => `${e.words}, ${e.from}`.toLowerCase().includes(p)));
  const status = look
    ? look.hide
      ? `You hid it${look.rarity ? ` (${look.rarity.toLowerCase()} only)` : ""}.`
      : `Your look${look.rarity ? ` (${look.rarity.toLowerCase()} only)` : ""}.`
    : idx < 0
      ? `Hidden here by the base filter.`
      : fromFilter?.by === "none"
        ? "No block matches: the game's default look."
        : `${fromFilter?.by === "augury" ? "Augury's" : "The base filter's"} look "${blockName(fromFilter!)}".`;

  const own = st.sound && !/^\d+$/.test(st.sound.id);
  return (
    <section className="card">
      <h2>Item looks</h2>
      <p className="sub">Give any item your own look, or hide it. Your looks win over Augury and NeverSink at every point of the game.</p>
      <div className="rowb">
        <input type="search" className="grow" placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search items" />
        <select aria-label="Item group" value={group} onChange={(e) => setGroup(e.target.value)}>
          {groups.map((g) => (
            <option key={g} value={g}>
              {g === "Changed" ? `Changed by you (${Object.keys(lf.looks).length})` : g === "All" ? "All items" : g}
            </option>
          ))}
        </select>
      </div>
      <div className="looks">
        <div className="lks" aria-label="Items">
          {list.slice(0, 150).map((r) => {
            const i = r.at[at];
            return (
              <Look
                key={r.name}
                name={r.name}
                st={i >= 0 ? data.looks[i].style : undefined}
                kind={rowKind(r, lf.looks[r.name]?.rarity)}
                hidden={i < 0}
                on={r === row}
                title={r.name in lf.looks ? "Your look" : i < 0 ? "Hidden here" : undefined}
                onClick={() => pick(r.name)}
              />
            );
          })}
          {list.length > 150 && <p className="sub">{list.length - 150} more: search to narrow the list</p>}
          {!list.length && <p className="sub">Nothing matches.</p>}
        </div>
        <div className="edit">
          <h3>{row.name}</h3>
          <div className="pv">
            {st.beam && shown && <span className="beam" style={{ "--beam": GAME_COLOUR[st.beam.colour] ?? "#fff" } as CSSProperties} />}
            <Look name={row.name} st={st} kind={kind} hidden={!shown} />
            {st.icon && shown && <MinimapIcon icon={st.icon} />}
          </div>
          <div className="seg" role="group" aria-label="Show or hide">
            <button className={shown ? "on" : undefined} aria-pressed={shown} onClick={() => put(row.name, { ...look, hide: false, style: st })}>
              Show
            </button>
            <button className={shown ? undefined : "on"} aria-pressed={!shown} onClick={() => put(row.name, { ...look, hide: true, style: st })}>
              Hide
            </button>
          </div>
          <fieldset disabled={!shown}>
            <div className="sw3">
              <label>
                Text
                <input type="color" value={toHex(st.text ?? [200, 200, 200])} onChange={(e) => change({ text: fromHex(e.target.value) })} />
              </label>
              <label>
                Border
                <input type="color" value={toHex(st.border)} onChange={(e) => change({ border: fromHex(e.target.value) })} />
              </label>
              <label>
                Fill
                <input type="color" value={toHex(st.background ?? [0, 0, 0])} onChange={(e) => change({ background: fromHex(e.target.value, st.background?.[3] ?? 240) })} />
              </label>
            </div>
            <label className="num">
              <span>Size {st.fontSize}</span>
              <input type="range" min={18} max={45} step={1} value={st.fontSize} onChange={(e) => change({ fontSize: Number(e.target.value) })} />
            </label>
            <div className="num">
              <span>Minimap icon</span>
              <span className="opts">
                <select aria-label="Icon size" value={st.icon ? String(st.icon.size) : ""} onChange={(e) => change({ icon: e.target.value === "" ? undefined : { colour: st.icon?.colour ?? "White", shape: st.icon?.shape ?? "Circle", size: Number(e.target.value) } })}>
                  <option value="">none</option>
                  <option value="0">large</option>
                  <option value="1">medium</option>
                  <option value="2">small</option>
                </select>
                {st.icon && (
                  <>
                    <select value={st.icon.colour} onChange={(e) => change({ icon: { ...st.icon!, colour: e.target.value } })} aria-label="Icon colour">
                      {FILTER_COLOURS.map((c) => <option key={c}>{c}</option>)}
                    </select>
                    <select value={st.icon.shape} onChange={(e) => change({ icon: { ...st.icon!, shape: e.target.value } })} aria-label="Icon shape">
                      {SHAPES.map((c) => <option key={c} value={c}>{c === "UpsideDownHouse" ? "Upside-down house" : c}</option>)}
                    </select>
                  </>
                )}
              </span>
            </div>
            <div className="num">
              <span>Beam</span>
              <span className="opts">
                <select aria-label="Beam colour" value={st.beam?.colour ?? ""} onChange={(e) => change({ beam: e.target.value ? { colour: e.target.value, temp: st.beam?.temp ?? false } : undefined })}>
                  <option value="">none</option>
                  {FILTER_COLOURS.map((c) => <option key={c}>{c}</option>)}
                </select>
                {st.beam && (
                  <Check on={st.beam.temp} set={(temp) => change({ beam: { ...st.beam!, temp } })}>
                    only while it drops
                  </Check>
                )}
              </span>
            </div>
            <div className="num">
              <span>Sound</span>
              <select
                aria-label="Sound"
                value={own ? "own" : (st.sound?.id ?? "")}
                onChange={(e) => change({ sound: e.target.value ? { id: e.target.value, volume: st.sound?.volume ?? 300, via: "PlayAlertSound" } : undefined })}
              >
                <option value="">none</option>
                {own && <option value="own" disabled>{st.sound!.id}</option>}
                {Array.from({ length: 16 }, (_, i) => <option key={i} value={String(i + 1)}>sound {i + 1}{NEVERSINK_SOUND[i] ? ` (${NEVERSINK_SOUND[i]})` : ""}</option>)}
              </select>
            </div>
            {st.sound && (
              <label className="num">
                <span>Volume {st.sound.volume}</span>
                <input type="range" min={0} max={300} step={10} value={st.sound.volume} onChange={(e) => change({ sound: { ...st.sound!, volume: Number(e.target.value) } })} />
              </label>
            )}
            <label className="check">
              <input type="checkbox" checked={!st.border || st.border[3] === 0} onChange={(e) => change({ border: e.target.checked ? undefined : [200, 200, 200, 255] })} />
              <span>No border</span>
            </label>
          </fieldset>
          {row.group === "Gear bases" && (
            <label className="num">
              <span>For</span>
              <select value={look?.rarity ?? ""} onChange={(e) => put(row.name, { hide: !shown, style: st, rarity: (e.target.value || undefined) as ItemLook["rarity"] })}>
                <option value="">every rarity</option>
                {RARITY_OPTIONS.map((r) => (
                  <option key={r} value={r}>
                    {r.toLowerCase()} only
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="note">{status}</p>
          {saved && (
            <button className="link" onClick={() => put(row.name, undefined)}>
              Back to the filter's look
            </button>
          )}
        </div>
      </div>
      <details>
        <summary>Copy a look the filter already uses ({effects.length})</summary>
        <div className="effects">
          <input type="search" placeholder="red beam, star, currency" value={eq} onChange={(e) => setEq(e.target.value)} aria-label="Search looks" />
          <ul>
            {found.slice(0, 6).map((e) => (
              <li key={JSON.stringify(e.style)}>
                <button onClick={() => put(row.name, { ...look, hide: false, style: e.style })} title="Use this look">
                  <Look name={row.name} st={e.style} kind={kind} />
                  <span>{e.words}</span>
                  <span className="sub">used for {e.from}</span>
                </button>
              </li>
            ))}
          </ul>
          {!found.length && <p className="sub">No look matches.</p>}
        </div>
      </details>
      <p className="note">
        Filters see an item's base, not its unique name. The game's sounds can't play here: to hear one, give it to a common drop such as Gold, press the filter's reload
        button under Options &gt; Game in game, and kill a few monsters.
      </p>
    </section>
  );
}

const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** NeverSink's version in use, the update check and the way back to the app's own copy. */
function NeverSinkVersion({ ns }: { ns: NonNullable<ViewState["lootFilter"]["neverSink"]> }) {
  const from = ns.downloaded ? `downloaded ${new Date(ns.downloaded).toLocaleDateString([], { day: "numeric", month: "short" })}` : "comes with the app";
  const news = ns.checking ? "Checking GitHub..." : (ns.error ?? (ns.latest ? `Version ${ns.latest} is out.` : ns.checked ? `Up to date, checked at ${clock(ns.checked)}.` : ""));
  return (
    <div className="rowb">
      <p className={ns.error ? "sub bad" : "sub"}>
        NeverSink {ns.version}, {from}. {news}
      </p>
      {ns.latest && !ns.checking ? (
        <button className="btn main" onClick={() => send({ type: "filter:update" })}>
          Update to {ns.latest}
        </button>
      ) : (
        <button className="btn" disabled={ns.checking} onClick={() => send({ type: "filter:check" })}>
          Check for updates
        </button>
      )}
      {ns.downloaded && (
        <button className="link" onClick={() => send({ type: "filter:bundled" })}>
          Use the app's version ({ns.bundled})
        </button>
      )}
    </div>
  );
}

function LootFilterPanel({ s }: { s: ViewState }) {
  const lf = s.settings.lootFilter;
  const f = s.lootFilter;
  const set = (v: Partial<Settings["lootFilter"]>) => send({ type: "settings:update", settings: { lootFilter: { ...lf, ...v } } });
  return (
    <section className="card">
      <h2>Loot filter</h2>
      <Check on={lf.enabled} set={(enabled) => set({ enabled })}>
        Write a filter for this guide to the game's filter folder
      </Check>
      {!lf.enabled && (
        <p className="note">
          It highlights what your guide needs, on top of a normal loot filter: one set of rules per campaign stage, so the file stays the same while you level. It never hides
          anything: the base filter decides that.
        </p>
      )}
      {lf.enabled && (
        <>
          <Field label="Base filter">
            <select value={lf.base} onChange={(e) => set({ base: e.target.value })}>
              <option value="">NeverSink, shipped with the app</option>
              {[...new Set([...f.bases, ...(lf.base ? [lf.base] : [])])].map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </Field>
          {lf.base ? (
            <p className="note">Your own filter is used unchanged in the campaign and in maps.</p>
          ) : (
            <div className="pair">
              {(
                [
                  ["campaign", "Campaign, area level 1 to 64"],
                  ["mapsEarly", "Maps, tier 1 to 10 (area 65 to 74)"],
                  ["mapsLate", "Maps, tier 11 and up (area 75+)"],
                ] as const
              ).map(([k, label]) => (
                <Field key={k} label={label}>
                  <select value={lf[k]} onChange={(e) => set({ [k]: e.target.value as Strictness })}>
                    {Object.entries(STRICTNESS_NAME).map(([v, name]) => (
                      <option key={v} value={v}>
                        {name}
                      </option>
                    ))}
                  </select>
                </Field>
              ))}
            </div>
          )}
          {!lf.base && <p className="note">In the campaign, only Very Strict hides much: most white and blue gear. What your guide names still shows.</p>}
          {!lf.base && f.neverSink && <NeverSinkVersion ns={f.neverSink} />}
          <details>
            <summary>
              What Augury highlights ({FILTER_RULES.filter(([k]) => lf[k]).length} of {FILTER_RULES.length})
            </summary>
            {FILTER_RULES.map(([k, label]) => (
              <Check key={k} on={!!lf[k]} set={(on) => set({ [k]: on })}>
                {label}
              </Check>
            ))}
          </details>
          <p className={f.error ? "note bad" : "note"}>
            {f.error
              ? f.error
              : f.written
                ? `Written at ${clock(f.written)} for ${f.stages} stage${f.stages === 1 ? "" : "s"}. In game, pick "${f.file.replace(/\.filter$/, "")}" once under Options > Game (scroll down to the item filter). After a change here, press the reload button next to it.`
                : s.guide.stages.length
                  ? "Writing..."
                  : "Load a guide first."}
          </p>
          {f.others?.includes("ExilesAugury.filter") && (
            <p className="note">Each guide now has its own filter. ExilesAugury, without a guide's name, is from an older version and no longer updated: pick the new one in game, then you can delete the old file.</p>
          )}
        </>
      )}
    </section>
  );
}
