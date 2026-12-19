import type { ViewState } from "../shared/types";

/** Gear doll slot positions (x, y, w, h) on the 1263 x 967 equipment panel, as in game. */
export const PANEL: Record<string, [number, number, number, number]> = {
  "Weapon 1": [100, 42, 225, 436],
  Helmet: [515, 18, 222, 222],
  "Weapon 2": [928, 42, 222, 436],
  Amulet: [773, 228, 119, 117],
  "Ring 1": [360, 357, 118, 120],
  "Ring 3": [360, 228, 118, 120],
  "Body Armour": [515, 253, 222, 327],
  "Ring 2": [773, 357, 119, 120],
  Gloves: [255, 490, 223, 223],
  Belt: [515, 597, 222, 116],
  Boots: [773, 490, 222, 223],
  "Flask 1": [312, 727, 112, 213],
  "Charm 1": [463, 778, 108, 110],
  "Charm 2": [571, 778, 109, 110],
  "Charm 3": [680, 778, 108, 110],
  "Flask 2": [830, 727, 113, 213],
};
export const box = ([x, y, w, h]: number[]) => ({ left: `${(x / 1263) * 100}%`, top: `${(y / 967) * 100}%`, width: `${(w / 1263) * 100}%`, height: `${(h / 967) * 100}%` });

export type Doll = NonNullable<ViewState["doll"]>[number];
/** "ok" also covers empty slots and slots the guide says nothing about: on target means a worn item that meets the guide. */
export const onTarget = (d: Doll) => d.state === "ok" && !!d.target && !!d.tooltip;
