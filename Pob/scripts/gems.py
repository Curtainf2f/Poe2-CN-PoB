"""Build the local gem catalogue from pinned Lua data and Chinese lookup tables."""
import argparse
from collections import Counter
import hashlib
from html import unescape
import json
from pathlib import Path
import re
from urllib.parse import unquote
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'data'
CACHE = ROOT.parent / '.tmp' / 'skills'
SHA = json.loads((DATA / 'manifest.json').read_text(encoding='utf-8'))['commit']
BASE = f'https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/{SHA}/src/Data/'
FILES = {f'{k}_{c}.lua': BASE + f'Skills/{k}_{c}.lua' for k in ('act', 'sup') for c in ('str', 'int', 'dex')}
FILES['Gems.lua'] = BASE + 'Gems.lua'
for k in ('Skill_Gems', 'Support_Gems', 'Spirit_Gems'):
    FILES[k] = 'https://poe2db.tw/cn/' + k

def read(file):
    return (CACHE / file).read_text(encoding='utf-8')

def slug(name):
    return re.sub('[^a-z0-9]', '', unquote(unescape(name)).lower())

def clean(t):
    return unescape(re.sub('<[^>]*>', '', t)).strip()

def names():
    result = {}
    for f in ('Spirit_Gems', 'Skill_Gems', 'Support_Gems'):
        text = read(f)
        for path, name in re.findall(r'<a class="gem[^"]*" [^>]*?href="/cn/([^"]+)">([^<>]+)</a>', text):
            result.setdefault(slug(path), (clean(name), [], path))
        for path, name, tags in re.findall(r'<div class="flex-grow-1 ms-2"><div><a [^>]*?href="/cn/([^"]+)">([^<>]+)</a></div><div class="default">(.*?)</div>', text):
            result[slug(path)] = (clean(name), clean(tags).split(', '), path)
    return result

def string(body, key):
    result = re.search(r'^\s*' + key + r' = "(.*?)",', body, re.M)
    return result[1] if result else ''

def number(line, key):
    result = re.search(r'\b' + key + r' = (-?[\d.]+)', line)
    return float(result[1]) if result else 0

def seq(body, key):
    result = re.search(r'^\s*' + key + r' = \{(.*?)\}', body, re.M)
    return re.findall(r'SkillType\.(\w+)', result[1]) if result else []

def effects():
    return {i:b for f in FILES if '_' in f and f.endswith('.lua')
            for i,b in re.findall(r'^skills\["(.+?)"\] = \{(.*?)^\}', read(f), re.S | re.M)}

def gems():
    for body in re.findall(r'^\t\["[^"]+"\] = \{(.*?)^\t\},', read('Gems.lua'), re.S | re.M):
        yield string(body, 'grantedEffectId'), string(body, 'name'), body


SPELLS = {'Arc':'闪电', 'Spark':'闪电', 'Fireball':'火焰', 'Ice_Nova':'冰霜', 'Frostbolt':'冰霜', 'Essence_Drain':'混沌'}
for spell in SPELLS:
    FILES[spell] = 'https://poe2db.tw/cn/' + spell

def hits(path, tier, rows):
    # First hit of the base form only. Assert column names and cross-check mana per level.
    table = next(t for t in re.findall(r'<table.*?</table>', read(path), re.S) if 'Requires' in t)
    header = [clean(th) for th in re.findall(r'<th>(.*?)</th>', table, re.S)]
    assert header[2:4] == ['智慧', '魔力'] and SPELLS[path]+'伤害' in header[4]
    values = []
    for row in re.findall(r'<tr>(.*?)</tr>', table, re.S)[1:]:
        col = [clean(t) for t in re.findall(r'<td>(.*?)</td>', row)]
        level = int(col[0])
        if level > 20:
            break
        assert level == tier + len(values)
        assert number(rows[level], 'Mana') == int(col[3]), (path, col)
        values.append([*map(int, col[4].split(',')), int(col[2])])
    assert len(values) == 21-tier
    return {'element':SPELLS[path], 'hits':values}

def extract():
    result = []
    local, skills = names(), effects()
    for i, title, b in gems():
        tier = int(number(b, 'Tier'))
        if not tier:
            continue
        body = skills[i]
        name, tags, path = local[slug(title)]
        assert tags and ('辅助' in tags) == (string(b, 'gemType') == 'Support')
        item = dict(id=i, en=title, name=name, tags=tags, tier=tier, path=path, color=int(number(body, 'color')))
        levels = body.split('\n\tlevels = {', 1)[1].split('\n\t},', 1)[0]
        rows = {int(k):v for k,v in re.findall(r'\[(\d+)\] = \{ (.*)', levels)}
        if '辅助' in tags:
            families = re.search(r'gemFamily = \{(.*?)\}', body)
            groups = re.findall(r'"([^"]+)"', families[1]) if families else []
            item.update(support=True, family=groups or [string(b, 'gemFamily') or i],
                        need=seq(body,'requireSkillTypes'), ban=seq(body,'excludeSkillTypes'),
                        add=seq(body,'addSkillTypes'), ignore='ignoreMinionTypes = true' in body,
                        extra=int(number(rows[1],'spiritReservationFlat')),
                        reserve=int(number(rows[1],'reservationMultiplier')),
                        cost=int(number(rows[1],'manaMultiplier')))
            if title in ('Rapid Casting I','Rapid Casting II','Controlled Destruction','Considered Casting'):
                stats = {k:float(v) for k,v in re.findall(r'\{ "([^"]+)", ([-\d.]+) \}', body)}
                item['spell'] = dict(speed=stats.get('base_cast_speed_+%', 0),
                    speedMore=stats.get('support_slow_cast_cast_speed_+%_final',0),
                    damageMore=stats.get('support_slow_cast_spell_damage_+%_final',0) +
                        stats.get('support_controlled_destruction_spell_damage_+%_final',0),
                    noCrit='"global_cannot_crit"' in body)
        else:
            quality = body.split('\n\tqualityStats = {', 1)[1].split('\n\t},', 1)[0]
            rates = {k:float(v) for k,v in re.findall(r'\{ "([^"]+)", ([-\d.]+),',quality)}
            item.update(types=seq(body,'skillTypes'), minions=seq(body,'minionSkillTypes'),
                        weapon=string(b,'weaponRequirements'), time=number(body,'castTime'),
                        attributes=[int(number(b, 'req'+key)) for key in ('Str','Dex','Int')],
                        efficiency=rates.get('base_reservation_efficiency_+%',0))
            for field, attr in [('levelRequirement','req'),('spiritReservationFlat','spirit'),('Mana','mana'),('critChance','crit')]:
                values = [number(rows[k],field) for k in range(1,21)]
                if any(values):
                    item[attr] = [int(v) if v==int(v) else v for v in values]
            if path in SPELLS:
                item.update(hits(path,tier,rows))
            assert item['types'] and len(item['req'])==20 and sum(item['attributes'])==100
        result.append(item)
    assert len({g['id'] for g in result}) == len(result)
    assert len([g for g in result if 'hits' in g]) == 6
    assert Counter('support' in g for g in result) == {False:290,True:484}
    print('Gems', len(result), 'spirit', sum('spirit' in g for g in result))
    return {'version':'1.0-20261213', 'commit':SHA,
            'sources':{k:{'url':url,'sha256':hashlib.sha256((CACHE/k).read_bytes()).hexdigest()}
                       for k,url in FILES.items()}, 'gems':result}

if __name__=='__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--fetch',action='store_true')
    parser.add_argument('--check',action='store_true')
    args = parser.parse_args()
    if args.fetch:
        CACHE.mkdir(parents=True,exist_ok=True)
        for name,url in FILES.items():
            with urlopen(url, timeout=30) as response:
                (CACHE/name).write_bytes(response.read())
    data = extract()
    target = DATA/'gems.json'
    if args.check:
        current = json.loads(target.read_text(encoding='utf-8'))
        assert current['gems']==data['gems'] and current['version']==data['version'] and current['commit']==SHA
    else:
        target.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')), encoding='utf-8')

