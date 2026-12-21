import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "./theme.css";
import "./overlay.css";
import type { SherpaCommand, ViewState } from "../shared/types";
import { SLOT_NAME, keyLabel, overlayText } from "./overlayText";
import { TreeMap } from "./tree";
import { Gradients } from "./art";

const send = (cmd: SherpaCommand) => window.sherpa.send(cmd);

/** In-game panel: the window is the panel. Move it by the grip, size it by the corner handle. */
function Overlay() {
  const s = useView();
  const drag = useRef<{ sx: number; sy: number; wx: number; wy: number } | null>(null);
  const [busy, setBusy] = useState<"" | "move" | "size">("");
  if (!s) return null;
  const t = overlayText(s);
  const o = s.settings.overlay;
  // Only the grip, the handle and the buttons take the mouse; everything else passes through to the game.
  const hot = {
    onPointerEnter: () => !busy && void send({ type: "overlay:hover", over: true }),
    onPointerLeave: () => !busy && void send({ type: "overlay:hover", over: false }),
  };
  const toggle = () => send({ type: "settings:update", settings: { overlay: { ...o, card: !o.card } } });
  // "Passive" opens the card on the passive map, or goes back to the steps.
  const treeOn = o.card && !!o.tree;
  const passive = (
    <button className="link" title={treeOn ? "Back to the steps" : "Where is the next passive node?"} {...hot} onClick={() => send({ type: "settings:update", settings: { overlay: { ...o, card: true, tree: !treeOn } } })}>
      {treeOn ? "Steps" : "Passive"}
    </button>
  );
  const grip = (
    <span
      className="grip"
      title="Drag to move"
      {...hot}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { sx: e.screenX, sy: e.screenY, wx: window.screenX, wy: window.screenY };
        setBusy("move");
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d) void send({ type: "overlay:move", x: d.wx + e.screenX - d.sx, y: d.wy + e.screenY - d.sy });
      }}
      onPointerUp={() => {
        drag.current = null;
        setBusy("");
        void send({ type: "overlay:moved" });
      }}
    />
  );
  // The size follows the mouse in the main process (it knows the real cursor and window bounds).
  const handle = (
    <span
      className={`handle${o.card ? "" : " x"}`}
      title={o.card ? "Drag to resize" : "Drag to set the width"}
      {...hot}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setBusy("size");
        void send({ type: "overlay:resize", phase: "start" });
      }}
      onPointerMove={() => busy === "size" && void send({ type: "overlay:resize", phase: "move" })}
      onPointerUp={() => {
        setBusy("");
        void send({ type: "overlay:resize", phase: "end" });
      }}
    />
  );
  const gaps = t.gaps > 0 && (
    <span className="gaps" title="Gear slots that need work">
      <em />
      {t.gaps}
      {o.card && (t.gaps === 1 ? " gap" : " gaps")}
    </span>
  );
  const openPob = t.town && !t.notice && (
    <button className="link" title="Bring Path of Building to the front" {...hot} onClick={() => send({ type: "pob:show" })}>
      Open PoB
    </button>
  );
  const strip = t.notice ? { text: `${t.notice.title}: ${t.notice.text}`, more: t.notice.more } : t.town;
  return (
    <div className={`ov${busy ? " busy" : ""}${o.card ? " open" : ""}${(o.opacity ?? 100) < 100 ? " see" : ""}`} style={{ "--bg-a": `${o.opacity ?? 100}%` } as CSSProperties}>
      <Gradients />
      <div className="ovin">
        <div className="bar">
          {grip}
          {o.card ? (
            <span className="who">{t.who || "Exile's Augury"}</span>
          ) : (
            <>
              {t.notice && <span className="gold">{t.notice.title}</span>}
              {openPob}
              <button className="who main" title="Show more" {...hot} onClick={toggle}>
                {t.next.text}
              </button>
              {t.next.price && <b className="p">{t.next.price}</b>}
            </>
          )}
          {gaps}
          {o.card && s.settings.cardHotkey && <kbd>{keyLabel(s.settings.cardHotkey)}</kbd>}
          <span className="acts">
            {passive}
            {o.card && (
              <button className="link" title="Show one line" {...hot} onClick={toggle}>
                Less
              </button>
            )}
          </span>
        </div>
        {o.card && (
          <div className="body">
            {strip && !treeOn && (
              <div className="strip">
                <p>
                  {strip.text}
                  {strip.more && <span>, {strip.more}</span>}
                </p>
                {openPob}
              </div>
            )}
            {treeOn ? (
              <FindIt s={s} />
            ) : t.rows.length ? (
              <dl>
                {t.rows.slice(0, strip ? 2 : 3).map((r) => (
                  <Fragment key={r.label}>
                    <dt>{r.label}</dt>
                    <dd title={r.text}>
                      {r.text}
                      {(r.sub || r.price) && (
                        <small>
                          {r.sub} {r.price && <b>{r.price}</b>}
                        </small>
                      )}
                    </dd>
                  </Fragment>
                ))}
              </dl>
            ) : (
              <p className="none">{t.next.text}</p>
            )}
          </div>
        )}
      </div>
      {handle}
    </div>
  );
}

const KIND = ["small node", "notable", "keystone", "jewel socket", "class start"];

/** Find-it card: the next passive node on a small map, with the word for the game's tree search. */
function FindIt({ s }: { s: ViewState }) {
  const t = s.trail;
  const step = t?.steps[t.focus];
  if (!t || !step) return <p className="none">{t ? "Every node of this stage's path is taken." : "Load a Maxroll guide in the app to see the passive path."}</p>;
  return (
    <div className="find">
      <p>
        <b>{step.name}</b> {KIND[step.kind]}
        {t.unspent ? `, ${t.unspent} to spend` : ""}
      </p>
      {t.map && <TreeMap map={t.map} small />}
      <p>Type "{step.name}" into the passive tree's search box</p>
    </div>
  );
}

function useView() {
  const [s, setS] = useState<ViewState | null>(null);
  useEffect(() => {
    void window.sherpa.getState().then(setS);
    return window.sherpa.onState(setS);
  }, []);
  return s;
}

/** Item pill: its own small window, shown by the main process for a while after each Ctrl+C. */
function Pill() {
  const s = useView();
  const item = s && overlayText(s).item;
  if (!item) return null;
  return (
    <div className={`pill ${item.tone}`}>
      <b>{item.kind}</b>
      <span>{item.name}</span>
      {item.why && <small>{item.why}</small>}
    </div>
  );
}

/** Equip? marker: next to a copied upgrade, the gain and Yes / No to save it as equipped. For an item worth selling: Price check. */
function Mark() {
  const v = useView()?.verdict;
  if (!v?.equipSlot && v?.priceUrl) {
    const url = v.priceUrl;
    return (
      <div className="mark">
        <p>{v.reasons[0]?.replace(/^[+-]\s*/, "")}</p>
        <div>
          <span>Sell?</span>
          <button className="yes" onClick={() => void send({ type: "open:url", url }).then(() => send({ type: "mark:close" }))}>
            Price check
          </button>
          <button onClick={() => void send({ type: "mark:close" })}>No</button>
        </div>
      </div>
    );
  }
  if (!v?.equipSlot) return null;
  const gain = v.reasons.find((r) => r.startsWith("+"))?.replace(/^\+\s*/, "");
  return (
    <div className="mark">
      {gain && <p>{gain}</p>}
      <div>
        <span>
          Equip? <small>{SLOT_NAME[v.equipSlot] ?? v.equipSlot}</small>
        </span>
        <button className="yes" onClick={() => void send({ type: "verdict:equip", at: v.at })}>
          Yes
        </button>
        <button onClick={() => void send({ type: "mark:close" })}>No</button>
      </div>
    </div>
  );
}

const VIEWS: Record<string, () => ReactNode> = { "#pill": Pill, "#mark": Mark };
const View = VIEWS[location.hash] ?? Overlay;
createRoot(document.getElementById("root")!).render(<View />);
