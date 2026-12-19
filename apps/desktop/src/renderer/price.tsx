import { useRef } from "react";
import { CURRENCIES, type SeenView } from "../shared/types";

/** The cheapest price the user saw on trade, in the currency it was listed in; the engine keeps it under k. Empty: forget it. Enter: still right, so its age starts over. */
export function PriceInput({ label, k, seen, after }: { label: string; k: string; seen?: SeenView; after?: boolean }) {
  const amount = useRef<HTMLInputElement>(null);
  const currency = useRef<HTMLSelectElement>(null);
  const stale = seen?.age === "stale";
  const save = (confirm = false) => {
    const n = Number(amount.current!.value.trim().replace(",", ".")) || 0;
    const cur = currency.current!.value;
    if (n > 0 ? confirm || stale || n !== seen?.n || cur !== seen.cur : seen && !stale) void window.sherpa.send({ type: "price:seen", key: k, price: n > 0 ? { n, cur } : undefined });
  };
  const input = (
    <span className="inp" key={`${k}${stale}`}>
      <input ref={amount} inputMode="decimal" placeholder="?" aria-label={`${label}, amount`} defaultValue={stale ? "" : (seen?.n ?? "")} onKeyDown={(e) => e.key === "Enter" && save(true)} onBlur={() => save()} />
      <select ref={currency} aria-label={`${label}, currency`} defaultValue={seen?.cur ?? "Exalted Orb"} onChange={() => save()}>
        {Object.entries(CURRENCIES).map(([name, short]) => (
          <option key={name} value={name} title={name}>
            {short}
          </option>
        ))}
      </select>
    </span>
  );
  // What it is worth now, unless that is what was typed.
  const worth = seen && !stale && seen.text !== `${seen.n} ${CURRENCIES[seen.cur]}` && <span className="worth">= {seen.text}</span>;
  const note = seen?.note && <span title={stale ? "Look it up again" : "Still right? Press Enter in the field"}>{seen.note}{!after && !stale && ". Still right? Press Enter."}</span>;
  return (
    <label>
      {after ? input : label}
      {after ? worth || (!note && label) : input}
      {!after && worth}
      {note}
    </label>
  );
}
