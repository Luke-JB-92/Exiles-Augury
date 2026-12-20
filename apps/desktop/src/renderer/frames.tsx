import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { ViewState } from "../shared/types";

/** Coloured frames over the inventory cells of items copied with Ctrl+C. Click-through; reads nothing. */
function Frames() {
  const [s, setS] = useState<ViewState | null>(null);
  useEffect(() => {
    void window.sherpa.getState().then(setS);
    return window.sherpa.onState(setS);
  }, []);
  const g = s?.frames.grid;
  if (!s || !g) return null;
  const cw = (g.x1 - g.x0) / 12; // 12 x 5 cells between the outer corners, as core's gridGeometry
  const ch = (g.y1 - g.y0) / 5;
  return (
    <>
      {s.frames.unchecked.map((c) => (
        <div key={`u${c.col},${c.row}`} className="u" title="Not checked yet: Ctrl+C it" style={{ left: 4 + c.col * cw + cw / 2 - 5, top: 4 + c.row * ch + 6, width: 10, height: 10 }} />
      ))}
      {s.frames.items.map((f) => (
        <div
          key={`${f.col},${f.row}`}
          className={`f ${f.tone}`}
          title={f.label}
          style={{ left: 4 + f.col * cw + 2, top: 4 + f.row * ch + 2, width: f.w * cw - 4, height: f.h * ch - 4 }}
        />
      ))}
    </>
  );
}

const css = document.createElement("style");
css.textContent = `html, body, #root { margin: 0; background: transparent; overflow: hidden; }
.f { position: absolute; box-sizing: border-box; border: 2px solid; border-radius: 3px; box-shadow: 0 0 0 1px rgba(0,0,0,.6), inset 0 0 0 1px rgba(0,0,0,.6); }
.green { border-color: #7ccf80; background: rgba(124,207,128,.10); }
.yellow { border-color: #e2be55; background: rgba(226,190,85,.10); }
.blue { border-color: #6fb3dc; background: rgba(111,179,220,.10); }
.red { border-color: #f58d79; background: rgba(245,141,121,.10); }
.salvage { border-color: #8a8d94; border-style: dashed; }
.u { position: absolute; transform: rotate(45deg); background: #9a9ca3; opacity: .8; box-shadow: 0 0 0 1px rgba(0,0,0,.7); }`;
document.head.appendChild(css);
createRoot(document.getElementById("root")!).render(<Frames />);
