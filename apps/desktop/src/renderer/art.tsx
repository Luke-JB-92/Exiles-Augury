// Own drawings: item silhouettes for slots without a picture, the price marks, the stage path's sun. No game art.
import { useState, type ReactNode } from "react";
import type { DollSlot } from "@exile-sherpa/core";

const ICON: Record<string, [viewBox: string, paths: ReactNode]> = {
  bow: ["0 0 60 150", <><path d="M18 4c30 20 38 48 34 71 4 23-4 51-34 71 14-22 20-44 21-60l-5-11 5-11C38 48 32 26 18 4Z" /><path className="s" d="M18 6 14 75l4 69M4 75h44M4 75l8-5M4 75l8 5" /><path className="l" d="M37 64l10 2M37 86l10-2" /></>],
  sword: ["0 0 60 150", <><path d="M30 4 39 18V98H21V18ZM10 98h40v9H10ZM25 107h10v26H25ZM30 130a8 8 0 1 0 .1 0Z" /><path className="l" d="M30 14v84M14 102h32M25 114h10M25 121h10" /></>],
  quiver: ["0 0 60 150", <><path d="M20 44 15 12l8 6 5 24ZM31 42 30 6l8 8-1 27ZM40 41l7-29 6 9-6 20Z" /><path d="M15 42l32-5 4 88c-6 14-22 16-27 5L15 42Z" /><path className="l" d="M16 56l32-5M22 112l28-4M28 42l8 92" /></>],
  shield: ["0 0 100 130", <><path d="M50 6c14 8 28 11 40 10 2 50-8 86-40 108C18 102 8 66 10 16c12 1 26-2 40-10Z" /><path className="l" d="M50 6v118M14 50h72M50 18c10 6 20 8 30 8 1 38-7 66-30 84-23-18-31-46-30-84 10 0 20-2 30-8Z" /></>],
  helm: ["0 0 100 100", <><path d="M50 8c25 2 36 20 35 45l-5 33-18 8 2-30-14-8-14 8 2 30-18-8-5-33C14 28 25 10 50 8Z" /><path className="l" d="M50 8v48M18 46c18-7 46-7 64 0M28 22c12-8 32-8 44 0" /><path className="h" d="M27 54l17 4-2 8-14-4ZM73 54l-17 4 2 8 14-4Z" /></>],
  body: ["0 0 100 150", <><path d="M34 8c6 9 26 9 32 0l24 12 6 34-15 5-3 34 7 46c-22 10-48 10-70 0l7-46-3-34-15-5 6-34L34 8Z" /><path className="l" d="M50 18v122M20 60c18 10 42 10 60 0M24 92c16 7 36 7 52 0M10 24l12 34M90 24 78 58M34 10l16 34 16-34M22 118c18 7 38 7 56 0" /></>],
  gloves: ["0 0 100 100", <><path d="M12 40c0-8 8-8 8 0V18c0-7 8-7 8 0v-6c0-7 8-7 8 0v7c0-6 8-6 8 0v37l-5 32H15L12 40Z" /><path d="M88 46c0-8-8-8-8 0V26c0-7-8-7-8 0v-6c0-7-8-7-8 0v7c0-6-8-6-8 0v34l5 33h24l3-48Z" /><path className="l" d="M14 70h27M15 79h25M60 76h26M61 85h25M28 18v28M36 19v27M72 26v28M64 27v27" /></>],
  boots: ["0 0 100 100", <><path d="M10 10h28l2 46c8 8 12 14 12 24H8l4-30L10 10Z" /><path d="M56 18h27l2 42c7 7 11 14 11 26H53l4-28-1-40Z" /><path className="l" d="M10 22h28M11 34h28M12 50h27M8 74h44M56 30h28M57 42h27M57 60h28M53 80h43" /></>],
  belt: ["0 0 150 80", <><path d="M6 26c44 14 94 14 138 0l-4 30c-40 13-90 13-130 0L6 26Z" /><path className="h" d="M58 24h34v38H58z" /><path className="l" d="M58 24h34v38H58zM66 32h18v22H66zM12 34c14 5 30 8 44 9M94 43c14-1 30-4 44-9M24 40v16M40 43v16M110 43v16M126 40v16" /></>],
  ring: ["0 0 100 100", <><path fillRule="evenodd" d="M50 34a30 30 0 1 0 .1 0ZM50 43a21 21 0 1 1-.1 0Z" /><path d="M32 26 42 10h16l10 16-18 18Z" /><path className="l" d="M32 26h36M42 10l8 34 8-34" /></>],
  amulet: ["0 0 100 100", <><path className="s" d="M50 56C22 44 16 24 22 8M50 56c28-12 34-32 28-48" /><path d="M50 50l20 16-8 24H38l-8-24Z" /><path className="h" d="M50 60l9 8-4 12H45l-4-12Z" /><path className="l" d="M50 50v10M30 66l11 2M70 66l-11 2" /></>],
  flask: ["0 0 60 130", <><path d="M22 6h16v20l8 10c8 12 8 76 0 88H14c-8-12-8-76 0-88l8-10V6Z" /><path className="j" d="M13 58c10 5 24-5 34 0 3 20 2 46-3 60H16c-5-14-6-40-3-60Z" /><path className="l" d="M20 14h20M20 26h20M18 44c-2 16-2 50 0 66" /></>],
  charm: ["0 0 100 100", <><path className="s" d="M50 24V8M40 8h20" /><path d="M50 22c20 10 28 28 22 48L50 92 28 70c-6-20 2-38 22-48Z" /><path className="h" d="M50 40c9 5 12 14 9 22l-9 11-9-11c-3-8 0-17 9-22Z" /><path className="l" d="M50 22v18M50 73v19M28 70l13-8M72 70l-13-8" /></>],
};
const BY_SLOT: Record<string, string> = { Helmet: "helm", "Body Armour": "body", Gloves: "gloves", Boots: "boots", Belt: "belt", Amulet: "amulet", "Ring 1": "ring", "Ring 2": "ring", "Ring 3": "ring" };

/** The silhouette for a slot. bow: the build uses a bow, so the weapon slots show a bow and a quiver. */
function Silhouette({ slot, bow }: { slot: string; bow?: boolean }) {
  const kind = BY_SLOT[slot] ?? (slot === "Weapon 1" ? (bow ? "bow" : "sword") : slot === "Weapon 2" ? (bow ? "quiver" : "shield") : slot.startsWith("Flask") ? "flask" : "charm");
  return (
    <svg className={slot === "Flask 2" ? "ico mana" : "ico"} viewBox={ICON[kind][0]} aria-hidden="true">
      {ICON[kind][1]}
    </svg>
  );
}

/** What a gear slot shows: the item's picture, else (no picture, or offline) the slot's silhouette. doll: to see whether the build uses a bow. */
export function SlotPic({ d, doll }: { d: DollSlot; doll: DollSlot[] }) {
  const [failed, setFailed] = useState<string>();
  if (d.icon && failed !== d.icon.url) return <img className={d.icon.target ? "ico target" : "ico"} src={d.icon.url} alt="" onError={() => setFailed(d.icon!.url)} />;
  const weapon = doll.find((x) => x.slot === "Weapon 1");
  return <Silhouette slot={d.slot} bow={/ bow/i.test(`${weapon?.item} ${weapon?.target}`)} />;
}

const MARK = {
  /** A craft that works every time. */
  craft: "M2 5.5 6.5 2l3 2.2-1.3 1.6 6 6.2-2 2-6-6.2L4.4 9Z",
  /** Rough chance per orb. */
  chance: "M3 1h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2zm1.8 2.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zM8 6.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8zm3.2 3a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8z",
  /** Price to buy. */
  buy: "M8 1.5a6.5 6.5 0 1 0 .01 0ZM8 4.2 11.4 8 8 11.8 4.6 8Z",
};
export const Mark = ({ how }: { how: keyof typeof MARK }) => (
  <svg className="pi" viewBox="0 0 16 16" aria-hidden="true">
    <path fillRule="evenodd" d={MARK[how]} />
  </svg>
);

/** n rays around (x, y) from radius r: every second one (or every `every`th) out to long, the others to short. */
export const rays = (x: number, y: number, n: number, r: number, long: number, short: number, every = 2) =>
  Array.from({ length: n }, (_, i) => {
    const t = (i / n) * 2 * Math.PI;
    const q = i % every ? short : long;
    return `M${(x + r * Math.cos(t)).toFixed(1)} ${(y + r * Math.sin(t)).toFixed(1)}L${(x + q * Math.cos(t)).toFixed(1)} ${(y + q * Math.sin(t)).toFixed(1)}`;
  }).join("");

export const Sun = () => (
  <svg viewBox="0 0 44 44" aria-hidden="true">
    <path className="ray" d={rays(22, 22, 16, 14, 21, 17)} />
    <circle className="disc" cx="22" cy="22" r="11" />
  </svg>
);

/** Gradients the drawings share: #ig fills the silhouettes, #leaf is the gold leaf. Once per window. */
export const Gradients = () => (
  <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
    <defs>
      <linearGradient id="ig" x1="0" y1="0" x2=".5" y2="1">
        <stop offset="0" stopColor="#57472c" />
        <stop offset="1" stopColor="#231b10" />
      </linearGradient>
      <linearGradient id="leaf" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#f7e4a6" />
        <stop offset="1" stopColor="#b9893b" />
      </linearGradient>
    </defs>
  </svg>
);
