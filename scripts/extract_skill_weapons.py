# Active skill name -> weapon types it needs, its damage at each level and how much physical damage it converts, from Path of Building PoE2 (MIT), src/Data/Skills/act_*.lua and the player's skills in other.lua
# (from ascendancies, weapons and shapeshifting).
# Usage: python scripts/extract_skill_weapons.py "<PoB PoE2 Data folder>" packages/data/generated/skill-weapons.json
# Weapon type names match PoB base "type" values (Bow, Crossbow, One Hand Mace, Staff, ...).
import re, sys, json, os, glob
src, out = sys.argv[1], sys.argv[2]
skills, levels, convert, shield = {}, {}, {}, {}

def damage(block):
    """Damage per gem level, relative: the attack's damage multiplier, else the spell's average base damage."""
    head = block.split('\n\tstatSets = {')[0]
    mult = [float(x) for x in re.findall(r'\n\t\t\[\d+\] = \{[^\n]*?baseMultiplier = ([\d.]+)', head)]
    if len(mult) >= 20:
        return mult
    for part in re.split(r'\n\t\t\[\d+\] = \{\n', block)[1:]:
        st = re.search(r'\n\t\t\tstats = \{(.*?)\n\t\t\t\}', part, re.S)
        names = re.findall(r'"([^"]+)"', st.group(1)) if st else []
        at = [i for i, n in enumerate(names) if re.fullmatch(r'spell_(minimum|maximum)_base_\w+_damage|base_\w+_damage_to_deal_per_minute', n)]
        rows = [[float(x) for x in re.findall(r'(?<![\w.])-?[\d.]+(?=, )', r.split('statInterpolation')[0])] for r in re.findall(r'\n\t\t\t\t\[\d+\] = \{ ([^\n]*)', part)]
        if at and len(rows) >= 20 and all(len(r) > max(at) for r in rows):
            return [sum(r[i] for i in at) / len(at) for r in rows]

def shield_hit(block):
    """Skills that hit with the shield: base damage per level, and what each point of the shield's armour / evasion adds."""
    part = re.split(r'\n\t\t\[\d+\] = \{\n', block)[1:2]
    st = part and re.search(r'\n\t\t\tstats = \{(.*?)\n\t\t\t\}', part[0], re.S)
    names = re.findall(r'"([^"]+)"', st.group(1)) if st else []
    if 'off_hand_weapon_minimum_physical_damage' not in names:
        return None
    rows = [[float(x) for x in re.findall(r'(?<![\w.])-?[\d.]+(?=, )', r.split('statInterpolation')[0])] for r in re.findall(r'\n\t\t\t\t\[\d+\] = \{ ([^\n]*)', part[0])][:40]
    flat = [i for i, n in enumerate(names) if re.fullmatch(r'off_hand_weapon_(minimum|maximum)_physical_damage', n)]
    per = [0, 0]
    for i, n in enumerate(names):
        m = re.fullmatch(r'off_hand_(?:minimum|maximum)_added_physical_damage_per_(\d+)_shield_(armour|evasion|armour_and_evasion)(?:_rating)?', n)
        if m:
            assert len({r[i] for r in rows}) == 1, n  # the same at every gem level
            for k, w in enumerate(("armour", "evasion")):
                if w in m.group(2):
                    per[k] += rows[0][i] / 2 / int(m.group(1))
    return {"base": [sum(r[i] for i in flat) / 2 for r in rows], "per": [round(x, 4) for x in per]}

gated_by_gem, anywhere = set(), set()
for path in sorted(glob.glob(os.path.join(src, "Skills", "act_*.lua"))) + [os.path.join(src, "Skills", "other.lua")]:
    text = open(path, encoding="utf-8").read()
    other = path.endswith("other.lua")
    for block in re.split(r'\nskills\["', text)[1:]:
        if other and not re.match(r'\w+Player"', block):
            continue
        name = re.search(r'\n\tname = "([^"]+)"', block)
        wt = re.search(r'\n\tweaponTypes = \{(.*?)\n\t\}', block, re.S)
        if name and not other:
            gated_by_gem.add(name.group(1))
        elif name and name.group(1) in gated_by_gem:
            continue  # the gem decides, not a variant another source grants
        elif name and not wt:
            anywhere.add(name.group(1))  # one variant works with any weapon (Parry)
        if name and wt:
            types = sorted(set(re.findall(r'\["([^"]+)"\] = true', wt.group(1))))
            prev = skills.get(name.group(1), [])
            skills[name.group(1)] = sorted(set(prev) | set(types))
        if not name or name.group(1) in levels:
            continue
        d = damage(block)
        if d and d[0] > 0:
            levels[name.group(1)] = [float(f"{x:.4g}") for x in d[:40]]
            sh = None if other else shield_hit(block)
            if sh:
                shield[name.group(1)] = sh
            conv = sum(int(x) for x in re.findall(r'"active_skill_base_physical_damage_%_to_convert_to_\w+", (\d+)', block.split('\n\t\t[2] = {\n')[0]))
            if conv:
                convert[name.group(1)] = min(100, conv)
for n in anywhere:
    skills.pop(n, None)
assert skills.get("Maul") == ["Talisman"] and skills.get("Explosive Concoction") == ["None"] and "Parry" not in skills
assert skills.get("Lightning Arrow") == ["Bow"], skills.get("Lightning Arrow")
assert levels["Ice Shot"][10] == 1.99 and convert["Ice Shot"] == 80, (levels["Ice Shot"], convert.get("Ice Shot"))
assert shield["Shield Wall"]["base"][11] == 63.5 and shield["Shield Wall"]["per"] == [0.4, 0], shield.get("Shield Wall")
with open(out, "w", encoding="utf-8") as f:
    json.dump({"source": "Path of Building Community (PoE2), MIT licence", "skills": skills}, f, indent=0, sort_keys=True)
with open(os.path.join(os.path.dirname(out), "skill-levels.json"), "w", encoding="utf-8") as f:
    json.dump({"source": "Path of Building Community (PoE2), MIT licence", "levels": levels, "convert": convert, "shield": shield}, f, separators=(",", ":"), sort_keys=True)
print(len(skills), "skills with weapon types", len(levels), "with damage per level", len(convert), "converting", len(shield), "with the shield")
