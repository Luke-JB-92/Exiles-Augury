import re,sys,json,os
pob=sys.argv[1]; out=sys.argv[2]
src=os.path.join(pob,'src') if os.path.isdir(os.path.join(pob,'src')) else pob  # source checkout or installed PoB
tree=open(os.path.join(src,'TreeData/1_0/tree.lua'),encoding='utf-8').read().split('\n')
# nodes section
start=next(i for i,l in enumerate(tree) if l=='\tnodes={')
nodes={}
cur=None
for l in tree[start+1:]:
    if l=='\t},' or l=='\t}': break
    m=re.match(r'^\t\t\[(\d+)\]=\{$',l)
    if m: cur={'id':int(m.group(1))}; continue
    if re.match(r'^\t\t\},?$',l):
        if cur: nodes[cur['id']]=cur
        cur=None; continue
    if cur is None: continue
    m=re.match(r'^\t\t\t(\w+)=(.*?),?$',l)
    if m:
        k,v=m.groups()
        if k in('ascendancyName','name','stringId'): cur[k]=json.loads(v) if v.startswith('"') else v
        elif k in('isAscendancyStart','isNotable','isKeystone','isJewelSocket','isMastery','isAttribute'): cur[k]=(v=='true')
        elif k=='classesStart': cur['classStart']=True
asc={}; named={}
for n in nodes.values():
    if 'ascendancyName' in n:
        a=asc.setdefault(n['ascendancyName'],{'start':None,'nodes':[], 'notables':[]})
        if n.get('isAscendancyStart'): a['start']=n['id']
        else:
            a['nodes'].append(n['id'])
            if n.get('isNotable'): a['notables'].append(n['id'])
    if n.get('isNotable') or n.get('isKeystone'):
        named[n['id']]=n.get('name')
starts=[n['id'] for n in nodes.values() if n.get('classStart')]
# string ids (Client.txt "allocated passive skill id: auras1", Maxroll .build passives) -> PoB node ids
strids={n['stringId']:n['id'] for n in nodes.values() if n.get('stringId')}
# classes
classes={}
txt='\n'.join(tree)
cs=txt[txt.index('\tclasses={'):txt.index('\tconnectionArt={')]
for cm in re.finditer(r'\n\t\t\[\d+\]=\{\n\t\t\tascendancies=\{(.*?)\n\t\t\t\},(.*?)\n\t\t\}',cs,re.S):
    body,rest=cm.groups()
    nm=re.search(r'\n\t\t\tname="([^"]+)"',rest)
    ids=re.findall(r'\n\t\t\t\t\tid="([^"]+)"',body)
    if nm: classes[nm.group(1)]=ids
# bases
bases={}
bd=os.path.join(src,'Data/Bases')
for f in sorted(os.listdir(bd)):
    s=open(os.path.join(bd,f),encoding='utf-8').read()
    for m in re.finditer(r'itemBases\["[^"]+"\] = \{(.*?)\n\}',s,re.S):
        b=m.group(1)
        name=re.search(r'\n\tname = "([^"]+)"',b); typ=re.search(r'\n\ttype = "([^"]+)"',b)
        if not name or not typ: continue
        sub=re.search(r'\n\tsubType = "([^"]+)"',b)
        lvl=re.search(r'req = \{[^}]*level = (\d+)',b)
        hidden='hidden = true' in b
        imp=re.search(r'\n\timplicit = "((?:[^"\\]|\\.)*)"',b)
        if hidden: continue
        e={'type':typ.group(1)}
        if sub: e['subType']=sub.group(1)
        if lvl: e['level']=int(lvl.group(1))
        if imp: e['implicit']=imp.group(1).replace('\\n','\n')
        wp=re.search(r'\n\tweapon = \{([^}]*)\}',b)
        if wp:
            # attack weapons only: [phys min, phys max, elemental+chaos min, max, attacks per second, crit chance %]
            g=lambda k: float((re.search(k+r' = ([\d.]+)',wp.group(1)) or [0,0])[1])
            ele=['Fire','Cold','Lightning','Chaos']
            e['w']=[g('PhysicalMin'),g('PhysicalMax'),sum(g(x+'Min') for x in ele),sum(g(x+'Max') for x in ele),g('AttackRateBase'),g('CritChanceBase')]
        ar=re.search(r'\n\tarmour = \{([^}]*)\}',b)
        if ar:
            # base defences: [armour, evasion, energy shield] and, on runeforged bases, runic ward
            g=lambda k: float((re.search(r'\b'+k+r' = ([\d.]+)',ar.group(1)) or [0,0])[1])
            dv=[g('Armour'),g('Evasion'),g('EnergyShield')]
            if g('Ward'): dv.append(g('Ward'))
            if any(dv): e['d']=dv
            # [block chance %, movement speed penalty %]
            x=[g('BlockChance'),round(g('MovementPenalty')*100,1)]
            if any(x): e['x']=x
        fl=re.search(r'\n\t(flask|charm) = \{([^}]*)\}',b)
        if fl:
            # flasks: [life or mana recovered, seconds, charges per use, max charges]; charms: [0, seconds, charges per use, max charges]
            g=lambda k: float((re.search(r'\b'+k+r' = ([\d.]+)',fl.group(2)) or [0,0])[1])
            e['f']=[g('life') or g('mana'),g('duration'),g('chargesUsed'),g('chargesMax')]
        bases.setdefault(name.group(1),e)
json.dump({'source':'Path of Building Community (PoE2), MIT licence; tree 1_0; item data (c) Grinding Gear Games','ascendancies':asc,'classes':classes,'notables':named,'classStarts':starts,'ids':strids},open(os.path.join(out,'tree.json'),'w'),separators=(',',':'))
json.dump({'source':'Path of Building Community (PoE2), MIT licence; item data (c) Grinding Gear Games','bases':bases},open(os.path.join(out,'bases.json'),'w'),separators=(',',':'))
print(len(nodes),len(asc),{k:len(v['nodes']) for k,v in list(asc.items())[:5]},classes,len(bases), sorted(set(b['type'] for b in bases.values())))
