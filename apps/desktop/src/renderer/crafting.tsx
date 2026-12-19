import { useState } from "react";
import type { CraftSlot } from "@exile-sherpa/core";
import type { CraftView, SherpaCommand, ViewState } from "../shared/types";
import { SlotPic } from "./art";
import { PANEL, box, onTarget } from "./panel";
import { PriceInput } from "./price";

const send = (cmd: SherpaCommand) => window.sherpa.send(cmd);
const RISK = { safe: "no risk", gamble: "random", risky: "can remove a good mod" } as const;
const BUDGET = {
  cheap: ["Cheap", "Campaign currency only: no Greater essences, no omens."],
  safe: ["Safe", "Essences where they exist, no omens."],
  best: ["Best", "Adds omens that steer the Exalted and Chaos Orbs."],
} as const;

export function CraftingTab({ s }: { s: ViewState }) {
  const c = s.craft;
  const more = (
    <div className="more">
      <PickWorn s={s} />
      <Stash c={c} />
    </div>
  );
  return (
    <>
      <div className="craft">
        <div className="col">
          {c ? (
            <>
              <ItemCard c={c} />
              {more}
            </>
          ) : (
            <section className="item empty">
              <h1>Copy an item in game with Ctrl+C</h1>
              <p className="sub">Its prefixes, suffixes and tiers show here, with what it is worth and the orbs that get it to what your guide wants.</p>
            </section>
          )}
        </div>
        <div className="col">
          {c ? (
            <>
              <PriceCheck c={c} />
              <Steps c={c} />
            </>
          ) : (
            more
          )}
        </div>
      </div>
      <CraftTutorial level={s.character?.liveLevel ?? s.character?.codeLevel ?? 1} />
    </>
  );
}

/** The item as the game's Ctrl+Alt+C tooltip lists it (own CSS, no game art), with the planned and open slots added. */
function ItemCard({ c }: { c: CraftView }) {
  const it = c.item;
  const row = (side: string, s: CraftSlot, i: number) => {
    const low = s.state === "have" && !!s.step;
    return (
      <li key={side + i} className={low ? "low" : s.state === "planned" ? "plan" : s.state === "open" ? "open" : undefined}>
        <span className="side">{side}</span>
        <span className="t" title={s.best && s.tier && s.best < s.tier ? `Item level ${it.itemLevel} allows up to T${s.best}` : s.name}>
          {s.state === "have" && s.tier ? `T${s.tier}` : ""}
        </span>
        <span className="m">
          {s.state === "open" ? "open" : s.text}
          {s.kind && <span className="side"> {s.kind}</span>}
        </span>
        <span className="st">{low || s.state === "planned" ? `step ${s.step ?? "?"}` : s.state === "have" && c.plan.steps.length ? "keep" : ""}</span>
      </li>
    );
  };
  const groups = [c.plan.prefixes.map((s, i) => row("Prefix", s, i)), c.plan.suffixes.map((s, i) => row("Suffix", s, i))];
  return (
    <section className="item">
      <div className={`ihead r-${it.rarity.toLowerCase()}`}>
        <h1>{it.name ?? it.baseType}</h1>
        {it.name && <span>{it.baseType}</span>}
      </div>
      <div className="ibody">
        {it.implicits.map((t) => (
          <p key={t} className="impl">
            {t}
          </p>
        ))}
        {!!it.uniqueMods?.length && (
          <>
            {it.implicits.length > 0 && <hr />}
            {it.uniqueMods.map((m, i) => (
              <p key={m.text + i} className="impl">
                {m.text}
                {m.roll !== undefined && (
                  <span className="side" title="Where it rolled in its range (Ctrl+Alt+C)">
                    {" "}
                    {Math.round(m.roll * 100)}%
                  </span>
                )}
              </p>
            ))}
          </>
        )}
        {groups.map(
          (g, i) =>
            g.length > 0 && (
              <div key={i}>
                {(i > 0 || it.implicits.length > 0) && <hr />}
                <ul className="rolls">{g}</ul>
              </div>
            ),
        )}
        <p className="sub foot">
          Item level {it.itemLevel ?? "?"}
          {it.quality ? `, quality +${it.quality}%` : ""}
          {it.corrupted && <span className="bad">, corrupted</span>}.{it.rarity !== "Unique" && " T1 is the best roll."}
        </p>
      </div>
    </section>
  );
}

/** What the item is worth, what a finished one costs, and what crafting it takes. */
function PriceCheck({ c }: { c: CraftView }) {
  const { now, finished, craft, advice } = c.check;
  const search = (label: string, url: string) => (
    <button className="btn" onClick={() => void send({ type: "open:url", url })}>
      {label}
    </button>
  );
  const unique = c.item.rarity === "Unique";
  return (
    <section className="card">
      <h2>Price check</h2>
      <div className="rows">
        <div className="r">
          <div>
            <h3>Worth now</h3>
            <p>{unique ? (now.live ? "Live from poe.ninja" : "No price on poe.ninja yet") : `${c.item.rarity === "Normal" ? "Bases" : `${c.item.rarity}s`} have no public price feed. Look up ${c.item.itemClass?.toLowerCase() ?? "items"} about as good or better. The cheapest ones show what it can sell for.`}</p>
          </div>
          {now.live ? <strong>{now.live}</strong> : now.key && <PriceInput after label="you saw" k={now.key} seen={now.seen} />}
          {search("Search similar", now.url)}
        </div>
        {finished && (
          <div className="r">
            <div>
              <h3>Finished one</h3>
              <p>{finished.text}</p>
            </div>
            {finished.live ? <strong>{finished.live}</strong> : finished.key && <PriceInput after label="you saw" k={finished.key} seen={finished.seen} />}
            {search("Search finished", finished.url)}
          </div>
        )}
        {craft && (
          <div className="r">
            <div>
              <h3>Craft it yourself</h3>
              <p>{craft.text}</p>
            </div>
            <strong>{craft.title}</strong>
          </div>
        )}
      </div>
      {advice && (
        <p className="verdict">
          <b>{advice.head}</b> {advice.text}
        </p>
      )}
    </section>
  );
}

/** The orbs in the order to use them: rough odds, price of one try, and whether your counted stacks cover it. */
function Steps({ c }: { c: CraftView }) {
  const { steps, notes, blocked } = c.plan;
  const used: Record<string, number> = {};
  return (
    <section className="card steps">
      <h2>{c.check.advice?.pick === "buy" && steps.length ? "Steps, if you craft anyway" : "Steps"}</h2>
      {blocked && <p className="sub">{blocked}</p>}
      {!blocked && !steps.length && <p className="sub">Nothing left to craft: it has what your guide asks for.</p>}
      <ol>
        {steps.map((st, i) => {
          const p = c.path[i];
          const need = (used[st.currency] = (used[st.currency] ?? 0) + st.count);
          return (
            <li key={i}>
              <em>{i + 1}</em>
              <span className="orb">{p?.icon && <img src={p.icon} alt="" onError={(e) => (e.currentTarget.style.display = "none")} />}</span>
              <div>
                <b>
                  {st.currency}
                  {st.count > 1 ? ` ×${st.count}` : ""}
                </b>
                <span className="risk">{RISK[st.risk]}</span>
                <p>{st.text}</p>
              </div>
              <div className="odds">
                <strong>{st.risk === "safe" ? "sure" : st.oneIn ? `1 in ${Math.round(st.oneIn).toLocaleString("en-US")}` : ""}</strong>
                {p?.price && <span>{p.price}</span>}
                {p?.have !== undefined && <span className={p.have < need ? "bad" : undefined}>{p.have < need ? `have ${p.have}, need ${need}` : `have ${p.have}`}</span>}
              </div>
            </li>
          );
        })}
      </ol>
      {steps.some((st) => st.oneIn) && <p className="note">Rough odds: the game hides how common each mod is, so every mod counts the same here.</p>}
      {notes.map((n) => (
        <p key={n} className="note">
          {n}
        </p>
      ))}
    </section>
  );
}

/** The worn gear as a small grid: pick an item to plan. */
function PickWorn({ s }: { s: ViewState }) {
  const c = s.craft;
  const doll = s.doll ?? [];
  return (
    <section className="card">
      <h2>Plan an item you wear</h2>
      {doll.some((d) => d.item) ? (
        <div className="equip mini">
          {doll.map((d) => {
            const at = PANEL[d.slot];
            if (!at) return null;
            const on = c?.source === "equipped" && c.slot === d.slot;
            return (
              <button
                key={d.slot}
                className={["slot", d.state, onTarget(d) && "hit", at[2] < 150 && "small", on && "on"].filter(Boolean).join(" ")}
                style={box(at)}
                title={d.slot}
                aria-label={d.slot}
                aria-pressed={on}
                disabled={!d.item || d.item === "Empty"}
                onClick={() => void send({ type: "craft:pick", slot: d.slot })}
              >
                <span className="well" />
                <SlotPic d={d} doll={doll} />
                <span className="rim" />
              </button>
            );
          })}
        </div>
      ) : (
        <p className="sub">Load your character first.</p>
      )}
    </section>
  );
}

function Stash({ c }: { c?: CraftView }) {
  const budget = c?.budget ?? "safe";
  return (
    <section className="card">
      <h2>Live from your stash</h2>
      <p className="sub">
        Put the item in the middle slot of your Currency tab. After each orb, hover it and press Ctrl+C: this page follows. Ctrl+C a stack of orbs to count it.
      </p>
      {c?.change && <p className="good">{c.change}</p>}
      {c?.copiedAt && <p className="sub">Last copy {new Date(c.copiedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>}
      <div className="seg" role="group" aria-label="Budget">
        {(["cheap", "safe", "best"] as const).map((b) => (
          <button key={b} className={budget === b ? "on" : undefined} aria-pressed={budget === b} onClick={() => void send({ type: "craft:budget", budget: b })}>
            {BUDGET[b][0]}
          </button>
        ))}
      </div>
      <p className="sub">{BUDGET[budget][1]}</p>
    </section>
  );
}

const STAGES = [
  {
    id: "campaign",
    name: "Campaign",
    text: "Don't spend much. Transmute and Augment good bases, then a Lesser or normal Essence for the stat you need (life, a resistance, weapon damage) instead of a Regal. Whetstones and Scraps to 20%.",
    keep: "Keep: Exalted, Chaos and Divine Orbs. No Greater or Perfect orbs on low item level bases.",
  },
  {
    id: "maps",
    name: "Early maps",
    text: "Craft on item level 65+ bases. Greater Essence for a sure third mod, Exalted Orbs with Sinistral or Dextral omens, a bone in the last open slot.",
    keep: "New: Greater essences, Exaltation omens, Preserved bones, catalysts.",
  },
  {
    id: "endgame",
    name: "Endgame",
    text: "Perfect orbs on item level 82 bases, Regal first when a Perfect Essence is planned, Whittling or Erasure Chaos to fix one mod, Fracturing Orb on exactly 4 mods.",
    keep: "Big spends: check trade first. Vaal Orb only as the very last step.",
  },
];

const LOOKUP: Record<string, { cols: string[]; rows: string[][]; note?: string }> = {
  Orbs: {
    cols: ["Currency", "Works on", "Does"],
    rows: [
      ["Scroll of Wisdom", "Unidentified", "Identifies the item"],
      ["Orb of Transmutation", "Normal", "Magic with 1 mod (Greater / Perfect: only higher mod levels)"],
      ["Orb of Augmentation", "Magic, 1 mod", "Adds a 2nd mod"],
      ["Regal Orb", "Magic", "Rare, keeps the mods, adds 1"],
      ["Orb of Alchemy", "Normal or magic", "Rare with 4 random mods; old mods are lost"],
      ["Exalted Orb", "Rare with room", "Adds 1 random mod"],
      ["Chaos Orb", "Rare", "Removes 1 random mod, adds 1 random mod"],
      ["Orb of Annulment", "Magic or rare", "Removes 1 random mod"],
      ["Divine Orb", "Any, also uniques", "Rerolls the numbers inside each tier"],
      ["Fracturing Orb", "Rare, 4+ mods it can fracture", "Locks 1 random mod for good"],
      ["Artificer's Orb", "Weapons, armour", "Adds a rune socket (10 shards = 1 orb)"],
      ["Orb of Chance", "Normal", "Random unique of that base, or destroys it"],
      ["Vaal Orb", "Most items", "Corrupts: random result, no more crafting after"],
      ["Hinekora's Lock", "Any craftable", "Shows the next currency's result before you commit"],
    ],
  },
  Essences: {
    cols: ["Essence", "Adds", "On"],
    rows: [
      ["the Body", "Maximum Life", "Armour, belts, jewellery"],
      ["the Mind", "Maximum Mana", "Belt, boots, gloves, helmet, jewellery"],
      ["Enhancement", "% Armour / Evasion / Energy Shield", "Armour"],
      ["Insulation / Thawing / Grounding", "Fire / Cold / Lightning resistance", "Armour, belts, jewellery"],
      ["Ruin", "Chaos resistance", "Armour, belts, jewellery"],
      ["Abrasion / Flames / Ice / Electricity", "Added physical / fire / cold / lightning damage", "Martial weapons"],
      ["Haste", "Attack speed", "Weapons"],
      ["Battle", "Accuracy", "Martial weapons (Greater: gloves, quivers too)"],
      ["Sorcery / Alacrity", "Spell damage / cast speed", "Wands, foci, staves"],
      ["Seeking", "Critical hit chance", "Weapons, foci"],
      ["the Infinite", "Strength, Dexterity or Intelligence", "Equipment"],
      ["Opulence", "Item rarity", "Boots, gloves, helmet, jewellery"],
      ["Command", "Allies' damage", "Sceptres"],
    ],
    note: "Lesser, normal and Greater work on magic items: rare plus the essence's mod for sure. Perfect and corrupted essences work on rares: they remove a random mod first. Only one essence mod (crafted mod) per item.",
  },
  Omens: {
    cols: ["Omen", "Changes", "Effect"],
    rows: [
      ["Sinistral / Dextral Exaltation", "Exalted Orb", "Adds only a prefix / only a suffix"],
      ["Greater Exaltation", "Exalted Orb", "Adds two mods"],
      ["Whittling", "Chaos Orb", "Removes the lowest-level mod"],
      ["Sinistral / Dextral Erasure", "Chaos Orb", "Removes only a prefix / suffix"],
      ["Sinistral / Dextral Annulment", "Orb of Annulment", "Removes only a prefix / suffix"],
      ["Sinistral / Dextral Crystallisation", "Perfect Essence, Alloy", "Removes only a prefix / suffix first"],
      ["Light", "Orb of Annulment", "Removes only the desecrated mod"],
      ["Abyssal Echoes", "Well of Souls", "Rerolls the 3 desecrated options once"],
      ["Sinistral / Dextral Necromancy", "Bones", "Desecrates only a prefix / suffix"],
      ["Putrefaction", "Bones", "Replaces all mods with up to 6 hidden desecrated mods and corrupts: a big gamble"],
    ],
    note: "Right-click an omen in your inventory before the orb. The next matching orb uses it up.",
  },
  Abyss: {
    cols: ["Bone", "Works on", "Note"],
    rows: [
      ["Gnawed Jawbone / Rib / Collarbone", "Rare weapon or quiver / armour / jewellery and belts", "Item level 64 or lower"],
      ["Preserved Jawbone / Rib / Collarbone", "Same", "Any item level"],
      ["Ancient Jawbone / Rib / Collarbone", "Same", "Only mods of level 40+"],
      ["Preserved Cranium", "Rare jewel", ""],
    ],
    note: "A bone adds a hidden desecrated mod in an open slot (on a full item it removes a random mod first). Reveal it at the Well of Souls: pick 1 of 3. One desecrated mod per item, and it can't be fractured.",
  },
  Rules: {
    cols: ["Rule", "Detail"],
    rows: [
      ["Room", "Magic: 1 prefix + 1 suffix. Rare: 3 + 3. Rare jewels: 2 + 2. Hybrid mods take one slot."],
      ["Item level", "A tier can roll only if its mod level is at or below the item level. T1 is the best."],
      ["Crafted mod", "One per item (essences, alloys). A Greater Essence blocks a later Perfect one."],
      ["Quality", "Class currency to 20%: Whetstone (martial weapons), Etcher (caster weapons), Scrap (armour). Catalysts on jewellery."],
      ["Corrupted", "No more orbs. Runes can still go into empty sockets."],
      ["Fractured", "Can't be removed or rerolled."],
    ],
  },
  Mistakes: {
    cols: ["Don't", "Because"],
    rows: [
      ["Regal a magic item with 1 mod", "It ends as a rare with only 2 mods: Augment first"],
      ["Alchemy a good magic item", "It deletes the mods: use a Regal or Essence"],
      ["Greater Essence when a Perfect one is planned", "It takes the one crafted slot"],
      ["Greater / Perfect orbs on low item level", "Few or no mods can roll"],
      ["A bone on a full item expecting an add", "It removes a random mod first"],
      ["Vaal before quality and sockets", "The item is locked after"],
    ],
  },
};

function CraftTutorial({ level }: { level: number }) {
  const [tab, setTab] = useState<keyof typeof LOOKUP>("Orbs");
  const here = level >= 80 ? "endgame" : level >= 65 ? "maps" : "campaign";
  const t = LOOKUP[tab];
  return (
    <section className="card">
      <h2>How to craft at your stage</h2>
      <div className="ages">
        {STAGES.map((st) => (
          <div key={st.id} className={st.id === here ? "now" : undefined}>
            <h3>
              {st.name}
              {st.id === here && <span className="sub gold"> you are here</span>}
            </h3>
            <p>{st.text}</p>
            <p className="sub">{st.keep}</p>
          </div>
        ))}
      </div>
      <div className="seg" role="group" aria-label="Look up">
        {Object.keys(LOOKUP).map((k) => (
          <button key={k} className={k === tab ? "on" : undefined} aria-pressed={k === tab} onClick={() => setTab(k)}>
            {k}
          </button>
        ))}
      </div>
      <table className="lookup">
        <thead>
          <tr>
            {t.cols.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {t.rows.map((r) => (
            <tr key={r[0]}>{r.map((v, i) => (i === 0 ? <th key={i} scope="row">{v}</th> : <td key={i}>{v}</td>))}</tr>
          ))}
        </tbody>
      </table>
      {t.note && <p className="note">{t.note}</p>}
      <p className="note">PoE2 1.0 rules, checked against patch notes, poe2db and 1.0 guides (December 2026). Mod tiers from Path of Building's game data.</p>
    </section>
  );
}
