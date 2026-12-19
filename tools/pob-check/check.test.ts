// PoB check: every craftable mod at its top roll goes through the user's installed Path of Building (PoE2), on their
// own saved builds; PoB's DPS and effective-HP change is turned into a weight and compared with modRules.ts.
// Run: pnpm pob:check   (Windows with PoB PoE2 installed; POB_BUILDS=<folder> to pick other builds)
// Not part of pnpm test: it needs PoB and takes a few seconds per build.
import { it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { buildKeywords, hasModRule, makeMod, modRuleWeight, parsePobXml, type CraftData } from "../../packages/core/src/index.js";
import { baseClass, craftData, defenceBase, skillTags, skillWeapons } from "../../packages/data/src/index.js";

const here = import.meta.dirname;
const user = join(here, ".user");
const builds = process.env.POB_BUILDS ?? join(process.env.USERPROFILE ?? "", "OneDrive", "Dokumente", "Path of Building (PoE2)", "Builds");
const altBuilds = join(process.env.USERPROFILE ?? "", "Documents", "Path of Building (PoE2)", "Builds");
/** Weight the verdict gives a top life roll in rule units (itemValue: about 18 points, RULE_UNIT 6). */
const LIFE_WEIGHT = 3;
/** On a ring these work on the whole character; on armour, where they roll, the verdict counts the item's own defences. */
const LOCAL = /^#% increased (Armour|Evasion Rating|Energy Shield|Armour and Evasion|Armour and Energy Shield|Evasion and Energy Shield|Armour, Evasion and Energy Shield)$/;
/** PoB effect below this (in weight units) counts as "PoB doesn't model it". */
const SEEN = 0.3;

/** Top roll of each craftable mod template, as PoB's own mod text. */
function topRolls(data: CraftData): Map<string, string> {
  const best = new Map<string, [number, string]>();
  // Every line, like modMaxima(): a weight is the value of the highest roll the app knows.
  for (const line of data.mods.flatMap((m) => m[4])) {
    const text = line.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, (_, a, b) => (Math.abs(+b) >= Math.abs(+a) ? b : a));
    const t = makeMod(text, "explicit").template;
    const v = Math.abs(+(/-?[\d.]+/.exec(text)?.[0] ?? 0));
    if (!best.has(t) || v > best.get(t)![0]) best.set(t, [v, text]);
  }
  return new Map([...best].map(([t, [, text]]) => [t, text]));
}

it("mod weights agree with Path of Building", () => {
  const dir = existsSync(builds) ? builds : altBuilds;
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".xml")) : [];
  expect(files.length, `no PoB builds in ${dir}`).toBeGreaterThan(0);
  mkdirSync(user, { recursive: true });
  const rolls = topRolls(craftData as CraftData);
  const modsFile = join(user, "mods.tsv");
  writeFileSync(modsFile, [...rolls].map(([t, text]) => `${t}\t${text}`).join("\n") + "\n");
  const report: string[] = ["# PoB check", "", `PoB weight = 10·ln(1 + DPS change) + effective-HP change scaled so a top life roll = ${LIFE_WEIGHT}.`, ""];
  let mismatches = 0;
  for (const f of files) {
    const out = join(user, f.replace(/\.xml$/, ".tsv"));
    execFileSync("python", [join(here, "run.py"), join(here, "mods.lua"), `BUILD_FILE=${join(dir, f)}`, `MODS_FILE=${modsFile}`, `OUT_FILE=${out}`], { stdio: "inherit" });
    const rows = readFileSync(out, "utf8").trim().split("\n").map((l) => l.split("\t"));
    const res = new Map(rows.filter((r) => r[0] !== "#base" && r.length === 4).map((r) => [r[0], { dps: +r[1], ehp: +r[2] }]));
    const build = parsePobXml(readFileSync(join(dir, f), "utf8"));
    const k = buildKeywords(build, { skillTags, skillWeapons, defenceBase, classOf: baseClass });
    const life = res.get("# to maximum Life")?.ehp;
    const ehpScale = life ? LIFE_WEIGHT / life : 0;
    const lines: string[] = [];
    for (const [t, r] of res) {
      if (!hasModRule(t) || LOCAL.test(t)) continue;
      const pob = 10 * Math.log(1 + r.dps) + ehpScale * r.ehp;
      const ours = modRuleWeight(t, k);
      const seen = Math.abs(pob) >= SEEN;
      const off = seen && Math.abs(ours - pob) > Math.max(1, Math.abs(pob) / 2);
      if (off) mismatches++;
      if (seen) lines.push(`| ${off ? "**off**" : ""} | ${t} | ${ours} | ${pob.toFixed(2)} | ${(r.dps * 100).toFixed(1)}% | ${(r.ehp * 100).toFixed(1)}% |`);
    }
    const unseen = [...res].filter(([t, r]) => hasModRule(t) && modRuleWeight(t, k) > 0 && Math.abs(10 * Math.log(1 + r.dps) + ehpScale * r.ehp) < SEEN).map(([t]) => t);
    report.push(`## ${f}: ${build.mainSkill} (${k.join(", ")})`, "", "| | Mod | Our weight | PoB weight | DPS | EHP |", "|---|---|---|---|---|---|", ...lines.sort(), "",
      `Weighted by us but no DPS or EHP change in PoB (PoB doesn't model it, or not for this build): ${unseen.length}`, "", ...unseen.map((t) => `- ${t}`), "");
  }
  writeFileSync(join(user, "report.md"), report.join("\n"));
  console.log(`PoB check: ${mismatches} mods off; report in ${join(user, "report.md")}`);
  expect(mismatches).toBe(0);
}, 600_000);
