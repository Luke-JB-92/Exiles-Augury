import type { Item, Mod, ModKind, Rarity } from "./types.js";
import { makeMod } from "./mods.js";

const SEP = /^-{4,}$/;

export function looksLikeItemText(text: string): boolean {
  const t = text.trimStart();
  return /^Item Class: /.test(t) || (/^Rarity: /m.test(t.slice(0, 200)) && /\n-{4,}\r?\n/.test(t));
}

export interface ItemTextOptions {
  /**
   * Resolves the base type from a magic or normal item's single name line
   * (for example "Crackling Temple Maul of the Brute" -> "Temple Maul").
   */
  resolveBase?: (nameLine: string, itemClass?: string) => string | undefined;
}

const RARITIES: Record<string, Rarity> = {
  Normal: "Normal",
  Magic: "Magic",
  Rare: "Rare",
  Unique: "Unique",
  Currency: "Currency",
  Gem: "Gem",
};

const FLAG_LINES = new Set(["Corrupted", "Unidentified", "Mirrored", "Fractured Item", "Split", "Unmodifiable", "Sanctified"]);

const TAG_KIND: Record<string, ModKind> = {
  implicit: "implicit",
  rune: "rune",
  enchant: "enchant",
  crafted: "crafted",
  fractured: "fractured",
  desecrated: "desecrated",
};

function stripAnnotations(v: string): string {
  return v.replace(/\s*\((augmented|unmet|fire|cold|lightning|chaos|physical)\)/g, "").trim();
}

/** Parses item text copied with Ctrl+C (or Ctrl+Alt+C) in Path of Exile 2. */
export function parseItemText(text: string, opts: ItemTextOptions = {}): Item {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.trim());
  const sections: string[][] = [[]];
  for (const l of lines) {
    if (SEP.test(l)) sections.push([]);
    else if (l.length) sections[sections.length - 1].push(l);
  }
  const nonEmpty = sections.filter((s) => s.length > 0);
  if (!nonEmpty.length) throw new Error("Empty item text");

  const item: Item = { rarity: "Other", baseType: "", properties: {}, mods: [], corrupted: false, unidentified: false };
  const unknown: string[] = [];

  // Header section
  const header = nonEmpty[0];
  const names: string[] = [];
  for (const l of header) {
    const m = /^(Item Class|Rarity):\s*(.+)$/.exec(l);
    if (m) {
      if (m[1] === "Item Class") item.itemClass = m[2];
      else item.rarity = RARITIES[m[2]] ?? "Other";
    } else names.push(l);
  }
  if (names.length >= 2) {
    item.name = names[0];
    item.baseType = names[1];
  } else if (names.length === 1) {
    const line = names[0].replace(/^Superior\s+/, "");
    if (item.rarity === "Magic" || item.rarity === "Normal") {
      item.baseType = opts.resolveBase?.(line, item.itemClass) ?? line;
      if (item.rarity === "Magic" && item.baseType !== line) item.name = line;
    } else {
      item.baseType = line;
      if (item.rarity === "Unique") item.name = line;
    }
  }

  let modKind: ModKind | null = null; // set by advanced "{ ... Modifier ... }" headers
  let head: Pick<Mod, "affix" | "tier" | "header"> = {};
  let heads = 0;
  let seenItemLevel = false;
  let seenMods = false;
  const isUnique = item.rarity === "Unique";
  const rest = nonEmpty.slice(1);
  rest.forEach((section) => {
    // Flavour text on uniques: last section, after mods, no digits, no colons, no mod tags.
    if (
      isUnique &&
      seenMods &&
      section.every((l) => !/\d/.test(l) && !/[{}]/.test(l) && !FLAG_LINES.has(l) && !/\((implicit|rune|enchant|crafted)\)$/.test(l))
    ) {
      return;
    }
    for (const l of section) {
      if (FLAG_LINES.has(l)) {
        if (l === "Corrupted") item.corrupted = true;
        else if (l === "Unidentified") item.unidentified = true;
        else if (l === "Mirrored") item.mirrored = true;
        continue;
      }
      if (/^Unidentified \(Tier \d+\)$/.test(l)) {
        item.unidentified = true;
        continue;
      }
      if (l.startsWith("{")) {
        const h = l.toLowerCase();
        if (h.includes("implicit")) modKind = "implicit";
        else if (h.includes("unique")) modKind = "unique";
        else if (h.includes("fractured")) modKind = "fractured";
        else if (h.includes("desecrated")) modKind = "desecrated";
        else if (h.includes("crafted")) modKind = "crafted";
        else if (h.includes("enchant")) modKind = "enchant";
        else if (h.includes("rune")) modKind = "rune";
        else modKind = "explicit";
        const af = /\b(prefix|suffix) modifier/.exec(h);
        const tier = /\(tier: (\d+)\)/.exec(h);
        head = { affix: af?.[1] as Mod["affix"], tier: tier ? parseInt(tier[1], 10) : undefined, header: ++heads };
        continue;
      }
      const kv = /^([A-Za-z][A-Za-z' ]*?):\s*(.+)$/.exec(l);
      if (kv && !seenMods) {
        const [, k, rawV] = kv;
        const v = stripAnnotations(rawV);
        if (k === "Item Level") {
          item.itemLevel = parseInt(v, 10);
          seenItemLevel = true;
          continue;
        }
        if (k === "Quality") {
          item.quality = parseInt(v.replace(/[+%]/g, ""), 10);
          continue;
        }
        if (k === "Sockets") {
          item.sockets = v;
          continue;
        }
        if (k === "Requires" || k === "Requirements") {
          const lvl = /Level (\d+)/.exec(v);
          if (lvl) item.requiredLevel = parseInt(lvl[1], 10);
          for (const [, n, a] of v.matchAll(/(\d+)(?: \(\w+\))? (Str|Dex|Int)\b/g))
            (item.requires ??= {})[a === "Str" ? "strength" : a === "Dex" ? "dexterity" : "intelligence"] = parseInt(n, 10);
          continue;
        }
        if (k === "Note") continue;
        if (!/\d+%?\s+(to|increased|reduced|more|less)\b/.test(l)) {
          item.properties[k] = v;
          continue;
        }
      }
      if (l === "Requirements:") continue;
      if (/^(Level|Str|Dex|Int|Strength|Dexterity|Intelligence): /.test(l)) continue; // older requirement block
      if (/^(Place into|Right click|Right-click|Can be used|Travel to|Shift click|Ctrl click|Select a|Use on|Can only|Used automatically)/.test(l)) continue;

      // A mod line.
      let kind: ModKind | null = modKind;
      let body = l;
      const tag = /\s\((implicit|rune|enchant|crafted|fractured|desecrated)\)$/.exec(l);
      if (tag) {
        kind = TAG_KIND[tag[1]];
        body = l.slice(0, tag.index);
      }
      // A charm's trigger ("Used when you become Frozen") belongs to its base; a plain Ctrl+C doesn't tag it.
      if (!kind) kind = /^Used when /.test(body) ? "implicit" : isUnique ? "unique" : "explicit";
      if (!/\d|^[A-Z]/.test(body)) {
        unknown.push(l);
        continue;
      }
      if (!seenItemLevel && !tag && !modKind) {
        // Before item level and untagged: not a mod (for example a gem description line).
        unknown.push(l);
        continue;
      }
      const mod = makeMod(body, kind);
      if (!tag && modKind) Object.assign(mod, Object.fromEntries(Object.entries(head).filter(([, v]) => v !== undefined)));
      item.mods.push(mod);
      seenMods = true;
    }
  });
  if (unknown.length) item.unknownLines = unknown;
  return item;
}

export function explicitMods(item: Item): Mod[] {
  return item.mods.filter((m) => m.kind !== "implicit" && m.kind !== "rune" && m.kind !== "enchant");
}
