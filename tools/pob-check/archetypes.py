"""Writes one Path of Building file per class and archetype, so `pnpm pob:check` measures the mod weights on more than one build.

Usage: python tools/pob-check/archetypes.py <empty folder>   then: POB_BUILDS=<folder> pnpm pob:check
Level 60, rare gear with middling rolls, and a tree that walks from the class start to the nearest fitting notables.
"""
import collections, json, os, re, sys

out = sys.argv[1]
os.makedirs(out, exist_ok=True)
pob = os.environ.get("POB_DIR") or os.path.join(os.environ["APPDATA"], "Path of Building Community (PoE2)")
tree = open(os.path.join(pob, "TreeData", "1_0", "tree.lua"), encoding="utf-8").read()
here = os.path.dirname(os.path.abspath(__file__))
bases = json.load(open(os.path.join(here, "../../packages/data/generated/bases.json"), encoding="utf-8"))["bases"]

classes = {}
part = tree[tree.index("\tclasses={"):tree.index("\tconnectionArt={")]
for i, body in re.findall(r"\n\t\t\[(\d+)\]=\{(.*?)\n\t\t\}", part, re.S):
    m = re.search(r'\n\t\t\tname="([^"]+)"', body)
    n = re.search(r"\n\t\t\tintegerId=(\d+)", body)
    if m:
        classes[m[1]] = int(n[1]) if n else int(i)

nodes, edges, starts = {}, collections.defaultdict(set), {}
chunks = re.split(r"\n\t\t\[(\d+)\]=\{", tree[tree.index("\n\tnodes={"):])
for i, body in zip(chunks[1::2], chunks[2::2]):
    i = int(i)
    st = re.search(r"\n\t\t\tstats=\{(.*?)\n\t\t\t\}", body, re.S)
    nodes[i] = {"asc": "ascendancyName=" in body, "notable": "isNotable=true" in body, "stats": st[1] if st else ""}
    con = re.search(r"\n\t\t\tconnections=\{(.*?)\n\t\t\t\}", body, re.S)
    for j in re.findall(r"\bid=(\d+)", con[1] if con else ""):
        edges[i].add(int(j)); edges[int(j)].add(i)
    cs = re.search(r"\n\t\t\tclassesStart=\{(.*?)\n\t\t\t\}", body, re.S)
    for c in re.findall(r'"([^"]+)"', cs[1] if cs else ""):
        starts[c] = i


def grow(cls, want, points=75):
    """From the class start to the nearest notable that fits, again and again."""
    have = {starts[cls]}
    while True:
        prev, queue, goal = {n: None for n in have}, collections.deque(have), None
        while queue and goal is None:
            n = queue.popleft()
            for m in edges[n]:
                if m in prev or m not in nodes or nodes[m]["asc"] or m in starts.values():
                    continue
                prev[m] = n
                if nodes[m]["notable"] and re.search(want, nodes[m]["stats"]):
                    goal = m
                    break
                queue.append(m)
        path = []
        while goal is not None and goal not in have:
            path.append(goal); goal = prev[goal]
        if not path or len(have) + len(path) > points:
            return sorted(have)
        have.update(path)


def base(typ, sub=None):
    fit = [(b.get("level", 0), n) for n, b in bases.items() if b["type"] == typ and (sub is None or b.get("subType") == sub) and b.get("level", 0) <= 55 and not n.startswith("Runeforged")]
    return max(fit)[1]


RES = ["+25% to Fire Resistance", "+25% to Cold Resistance", "+25% to Lightning Resistance"]
PHYS = ["100% increased Physical Damage", "Adds 12 to 24 Physical Damage", "12% increased Attack Speed"]
CAST = ["70% increased Spell Damage", "15% increased Cast Speed", "+2 to Level of all Spell Skills"]
MINION = ["Minions deal 50% increased Damage", "+2 to Level of all Minion Skills"]
ES = ["60% increased Energy Shield", "+40 to maximum Energy Shield"]
AR = ["60% increased Armour", "+70 to maximum Life"]
EV = ["60% increased Evasion Rating", "+70 to maximum Life"]
# name, class, skill, weapon type, weapon mods, off-hand (type, sub type, mods), armour sub type and its mods, what the tree looks for
BUILDS = [
    ("sorceress-fireball-es", "Sorceress", "Fireball", ("Staff", None), CAST, None, ("Energy Shield", ES), r"Spell Damage|Fire Damage|Elemental Damage|maximum Energy Shield"),
    ("witch-minions-es", "Witch", "Raise Zombie", ("Sceptre", None), MINION, ("Shield", "Armour/Energy Shield", ES), ("Energy Shield", ES), r"Minions|maximum Energy Shield"),
    ("witch-essence-drain-ci", "Witch", "Essence Drain", ("Wand", None), CAST, ("Focus", None, ES), ("Energy Shield", ES), r"Chaos Damage|Spell Damage|maximum Energy Shield"),
    ("warrior-earthquake", "Warrior", "Earthquake", ("Two Hand Mace", None), PHYS, None, ("Armour", AR), r"Melee|Attack Damage|Mace|Armour\b|maximum Life"),
    ("warrior-shield-wall", "Warrior", "Shield Wall", ("One Hand Mace", None), PHYS, ("Shield", "Armour", AR), ("Armour", AR), r"Melee|Attack Damage|Block|Armour\b"),
    ("monk-ice-strike", "Monk", "Ice Strike", ("Staff", "Warstaff"), PHYS, None, ("Evasion/Energy Shield", EV[:1] + ES[1:]), r"Quarterstaves|Cold Damage|Elemental Damage|Melee|Evasion"),
    ("mercenary-crossbow", "Mercenary", "Armour Piercing Rounds", ("Crossbow", None), PHYS, None, ("Armour/Evasion", EV), r"Crossbow|Projectile|Attack Damage|Evasion"),
    ("huntress-lightning-spear", "Huntress", "Lightning Spear", ("Spear", None), PHYS, ("Shield", "Evasion", EV), ("Evasion", EV), r"Spear|Projectile|Lightning Damage|Elemental Damage|Evasion"),
    ("druid-maul", "Druid", "Maul", ("Talisman", None), PHYS, None, ("Armour/Energy Shield", AR), r"Shapeshift|Melee|Attack Damage|Armour\b"),
    ("shadow-fire-trap", "Shadow", "Fire Trap", ("Trap", None), PHYS, None, ("Evasion/Energy Shield", EV[:1] + ES[1:]), r"Trap|Fire Damage|Elemental Damage|Evasion"),
    ("duelist-dual-swords", "Duelist", "Siege of Sands", ("One Hand Sword", None), PHYS, ("One Hand Sword", None, PHYS), ("Armour/Evasion", EV), r"Sword|Melee|Attack Damage|Dual Wield"),
]
for name, cls, skill, (wt, ws), wm, off, (sub, am), want in BUILDS:
    items = [("Weapon 1", base(wt, ws), wm)]
    if off:
        items.append(("Weapon 2", base(off[0], off[1]), off[2]))
    items += [(slot, base(slot, sub), am + [RES[k % 3]]) for k, slot in enumerate(("Helmet", "Body Armour", "Gloves", "Boots"))]
    items += [("Ring 1", "Iron Ring", []), ("Ring 2", "Iron Ring", RES[:2] + ["+60 to maximum Life"]), ("Amulet", base("Amulet"), ["+60 to maximum Life", "+30 to Spirit"]), ("Belt", base("Belt"), ["+60 to maximum Life", RES[2]])]
    path = grow(cls, want)
    if name.endswith("-ci"):
        path.append(56349)  # Chaos Inoculation
    xml = "".join(f"<Item id=\"{i}\">\nRarity: RARE\nTest {i}\n{b}\nImplicits: 0\n" + "\n".join(m) + "\n</Item>" for i, (_, b, m) in enumerate(items, 1))
    slots = "".join(f'<Slot name="{s}" itemId="{i}"/>' for i, (s, _, _) in enumerate(items, 1))
    with open(os.path.join(out, name + ".xml"), "w", encoding="utf-8") as f:
        f.write(f"""<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2><Build level="60" targetVersion="0_1" className="{cls}" ascendClassName="None" mainSocketGroup="1" characterLevelAutoMode="false"></Build>
<Tree activeSpec="1"><Spec title="t" treeVersion="1_0" classId="{classes[cls]}" ascendClassId="0" nodes="{','.join(map(str, path))}"></Spec></Tree>
<Skills activeSkillSet="1"><SkillSet id="1"><Skill enabled="true" slot="" label="m" mainActiveSkill="1"><Gem nameSpec="{skill}" level="14" quality="0" enabled="true" count="1" enableGlobal1="true" enableGlobal2="true"/></Skill></SkillSet></Skills>
<Items activeItemSet="1">{xml}<ItemSet id="1">{slots}</ItemSet></Items></PathOfBuilding2>
""")
    print(name, cls, classes[cls], len(path), "passives")
