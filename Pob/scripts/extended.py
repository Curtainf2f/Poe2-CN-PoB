"""Supplement the existing CN/PoB snapshots without expanding crafting eligibility."""
import argparse
import hashlib
import json
import re
import subprocess
from collections import Counter

import gems
import references as ref

CACHE = ref.CACHE.parent / 'extended'
EXTRA = dict(Helmets='头盔', Gloves='手套', Boots='鞋子', Body_Armours='护甲', Jewels='珠宝')
CARDS = ['Charged_Slash', 'Earthrend', 'Sand_Scour', 'Bloodied_Blade', 'War_Banner',
         'Intimidate', 'Lightning_Attunement', 'Brutality_I', 'Elemental_Armament_I']


def fetch():
    CACHE.mkdir(exist_ok=True, parents=True)
    if not (CACHE/'shield.lua').exists():
        (CACHE/'shield.lua').write_bytes(subprocess.check_output(
            ['curl', '-fsSL', '--compressed', '--max-time', '30', gems.BASE+'Bases/shield.lua']))
    if not (gems.CACHE/'Misc.lua').exists():
        (gems.CACHE/'Misc.lua').write_bytes(subprocess.check_output(
            ['curl', '-fsSL', '--compressed', '--max-time', '30', gems.BASE+'Misc.lua']))
    for key in [*EXTRA, *CARDS]:
        if not (CACHE/key).exists():
            content = subprocess.check_output(['curl', '-fsSL', '--max-time', '30', ref.DB+key])
            (CACHE/key).write_bytes(content)


def clean(s):
    return ref.plain(re.sub(r'<br\s*/?>', '\n', s)).strip()


def special_mods():
    groups = {}
    counts = Counter()

    def add(page, kind, name, text, level=0, family=''):
        if not text:
            return
        row = (kind, name, text, level, family)
        groups.setdefault(row, set()).add(page)
        counts[kind] += 1

    for key in [*ref.pages(), *EXTRA]:
        html = (CACHE/key).read_text(encoding='utf8') if key in EXTRA else ref.read(key)
        if key not in EXTRA:
            table = json.JSONDecoder().raw_decode(html.split('new ModsView(', 1)[1])[0]
            for k, items in table.items():
                if k in ('normal', 'ids') or not items or not isinstance(items, list):
                    continue
                title = clean(table['config'][k]['title'])
                for item in items:
                    add(key, title, clean(item.get('Name', '')), clean(item['str']),
                        int(item['Level']), ', '.join(item.get('ModFamilyList', [])))
        # Only take item cards, never passive, skill, or "related" sections.
        for tab in re.split(r'<div id="[^"]*(?:物品|传奇)" class="tab-pane', html)[1:]:
            pane = re.split(r'<div id="[^"]+" class="tab-pane', tab)[0]
            for card in pane.split('class="flex-grow-1 ms-2">')[1:]:
                match = re.match(r'(?:<div>)?<a class="(UniqueItem|whiteitem[^"]*)" [^>]*>(.*?)</a>', card, re.S)
                if not match:
                    continue
                name = clean(match[2])
                for group, line in re.findall(r"""<div class=["'](implicit|explicit|utility)Mod["']>(.*?)</div>""", card, re.S):
                    kind = {'explicit':'传奇', 'implicit':'固有', 'utility':'使用效果'}[group]
                    add(key, kind, name, clean(line))
    result = []
    for row, pages in groups.items():
        uid = hashlib.sha256('|'.join(map(str, row)).encode()).hexdigest()[:14]
        result.append([uid, *row, sorted(pages)])
    assert len({row[0] for row in result}) == len(result)
    print('Additional items', len(result), 'before deduplication', sum(counts.values()), counts)
    return dict(version='2026-12-14', parts=EXTRA, mods=result,
                hashes={p: hashlib.sha256((CACHE/p).read_bytes()).hexdigest() for p in EXTRA})


def series(values):
    return values[0] if len(set(values)) == 1 else values


def fields(rows, attrs):
    out = {}
    for name in attrs:
        values = [gems.number(line, name) for line in rows]
        # PoB omits the default 100% at individual levels.
        if name == 'baseMultiplier' and any(values):
            values = [v if 'baseMultiplier =' in line else 1 for v, line in zip(values, rows)]
        if any(values):
            out[name] = series([int(n) if n.is_integer() else n for n in map(float, values)])
    return out


def levels(body):
    block = body.split('\n\tlevels = {', 1)[-1].split('\n\t},', 1)[0]
    return re.findall(r'^\s*\[\d+\] = \{ (.*)', block, re.M)[:40]


def stat_sets(body):
    result = []
    for block in re.split(r'\n\t\t\[\d+\] = \{\n\t\t\t(?=label = )', body)[1:]:
        name = gems.string(block, 'label')
        constants = re.search(r'constantStats = \{(.*?)\n\s*\},', block, re.S)
        stats = {}
        if constants:
            for k, v in re.findall(r'\{ "([^"]+)", ([-.\d]+) \}', constants[1]):
                stats[k] = stats.get(k, 0) + float(v)
        keys = re.search(r'\n\t\t\tstats = \{(.*?)\n\t\t\t\},', block, re.S)
        keys = re.findall(r'"([^"]+)"', keys[1]) if keys else []
        rows = levels(block.replace('\n\t\t\t', '\n\t'))
        cols = []
        for row in rows:
            # PoB's type 1 columns hold the actual per-level stat, not an effectiveness factor.
            values = re.match(r'((?:[-\d.]+,\s*)+)', row)
            interp = re.search(r'statInterpolation = \{ (.*?)\}', row)
            if values and interp:
                columns = [float(v) for v in re.findall(r'[-\d.]+', values[1])]
                cols.append([v if mode == '1' else None for v, mode in zip(columns, re.findall(r'\d+', interp[1]))])
            else:
                cols.append([])
        flags = keys
        if any(cols):
            # A trailing stat may be omitted at levels where the value is zero.
            width = max(map(len, cols))
            for col in cols:
                col.extend([0] * (width - len(col)))
            for key, values in zip(keys, zip(*cols)):
                if None not in values:
                    stats[key] = series([int(n) if n.is_integer() else n for n in values])
            flags = keys[len(cols[0]):]
        result.append(dict(label=name, stats=stats, flags=flags, **fields(rows, ['baseMultiplier'])))
    return result


def movement_penalties():
    paths = [CACHE.parent/'craft'/'body.lua', CACHE/'shield.lua']
    lookup = {}
    for path in paths:
        for block in path.read_text(encoding='utf8').split('itemBases["')[1:]:
            name = re.search(r'\n\s*name = "([^"]+)"', block)
            if not name:
                continue
            penalty = re.search(r'MovementPenalty = ([\d.]+)', block)
            lookup[gems.slug(name[1])] = float(penalty[1])*100 if penalty else 0
    result = {}
    for page in ('Body_Armours', 'Tower_Shields', 'Targes', 'Crest_Shields', 'Bucklers'):
        html = (CACHE/page).read_text(encoding='utf8') if page == 'Body_Armours' else ref.read(page)
        for link, name in re.findall(r'Poe_Data_BaseItemTypes_hover/[^>]+href="([^"]+)"[^>]*>([^<]+)</a>', html):
            key = gems.slug(link.rsplit('/', 1)[-1])
            if key in lookup:
                result[name] = lookup[key]
    assert result['覆皮之铠'] == 5 and 3 in result.values() and 1.5 in result.values()
    print('Movement penalties',len(result))
    return result


def combat_data():
    body = gems.read('Misc.lua')

    def table(key):
        row = re.search(r'data\.'+key+r' = \{([^}]+)\}', body)[1]
        values = [round(float(n), 2) if '.' in n else int(n) for n in re.findall(r'\d+(?:\.\d+)?', row)]
        assert len(values) == 100 and (min(values) >= 0 if key == 'monsterLeechResistanceTable' else min(values) > 0)
        return values

    def constant(key):
        return json.loads(re.search(r'\["'+re.escape(key)+r'"\] = (-?[\d.]+),', body)[1])

    return dict(evasion=table('monsterEvasionTable'), threshold=table('monsterAilmentThresholdTable'),
                monsterAccuracy=table('monsterAccuracyTable'), monsterDamage=table('monsterDamageTable'),
                leechResistance=table('monsterLeechResistanceTable'), leechCap=constant('EffectiveMaxDamageForLeech'),
                playerPhysicalCap=constant('maximum_physical_damage_reduction_%'),
                playerBlockCap=constant('object_inherent_base_maximum_block_%_from_ot'),
                playerResistanceCap=constant('base_maximum_all_resistances_%'),
                movementPenalties=movement_penalties(),
                armour=table('monsterArmourTable'), poise=table('monsterPoiseThresholdTable'),
                stunScale=constant('HeavyStunDamageScale'), freezeScale=constant('FreezeDamageScale'),
                electrocuteScale=constant('ElectrocuteDamageScale'), electrocuteSeconds=constant('ElectrocuteDuration') / 1000,
                parryMs=constant('ParryBaseDurationMS'), parryMore=constant('ParryBaseDamageTakenPluspercentFinalMagnitude'),
                shockChance=constant('ShockChanceMultiplier'), shockEffect=constant('BaseShockMagnitude'),
                shockSeconds=constant('BaseShockDuration'), flammableSeconds=constant('BaseFlammabilityDuration'),
                bleedSeconds=constant('BaseBleedingDuration'), bleedPercentPerMinute=constant('BleedingHitDamagePercentPerMinute'),
                movingBleed=constant('BloodstainedMultiplierWhenMovingOrBleedingAggravated'),
                manaPercentPerMinute=constant('character_inherent_mana_regeneration_rate_per_minute_%'),
                accuracyPerLevel=constant('accuracy_rating_per_level'),
                maxDistancePenalty=constant('accuracy_rating_+%_final_at_max_distance_scaled'),
                igniteSeconds=constant('BaseIgniteDuration'), igniteChance=constant('IgniteChanceMultiplier'),
                ignitePercentPerMinute=constant('IgniteHitDamagePercentPerMinute'))


def shot_fields(info, sub):
    # Ammunition switches the clip. Cost and normal projectile quality live
    # on the granted attack, not on the instant ammunition selector.
    info.update(fields(levels(sub), ['Mana', 'ManaPerMinute', 'Life']))
    if 'qualityStats = {' in sub:
        quality = sub.split('qualityStats = {', 1)[1].split('\n\t},', 1)[0]
        info['quality'].update({k:float(n) for k,n in re.findall(r'\{ "([^"]+)", ([-.\d]+),', quality)})


def detail():
    cards = {}
    for key in CARDS:
        html = (CACHE/key).read_text(encoding='utf8').split('Show hidden stats')[0]
        lines = []
        for section in html.split('class="hybridHeader gemTabs"'):
            title = re.search(r'class="ItemType align-middle">([^<]+)', section)
            values = [clean(t) for t in re.findall(r'<div class="explicitMod">(.*?)</div>', section, re.S)
                      if 'secondary collapse' not in t]
            if values:
                lines.append([title[1] if title else '', values])
        cards[key] = lines
    result = {}
    snapshot = json.loads((ref.DATA/'gems.json').read_text(encoding='utf8'))
    effects = gems.effects()
    bodies = {i:b for i, _, b in gems.gems() if gems.number(b, 'Tier')}
    for gem in snapshot['gems']:
        key = gem['id']
        source = bodies[key]
        body = effects[key]
        info = fields(levels(body), ['Mana', 'ManaPerMinute', 'Life', 'Rage', 'RagePerMinute', 'cooldown',
                                     'storedUses', 'attackTime', 'attackSpeedMultiplier', 'baseMultiplier', 'critChance'])
        info['sets'] = stat_sets(body)
        if key == 'WolfPouncePlayer':
            # https://poe2db.tw/us/Pounce — added before attack speed.
            next(s for s in info['sets'] if s['label'] == 'Pounce')['addedAttackTimeMs'] = 350
        if key == 'ChannelledSandScourPlayer':
            # https://poe2db.tw/us/Sand_Scour — added before attack speed, strike only.
            strike = next(s for s in info['sets'] if s['label'] == 'Strike')
            strike['addedAttackTimeMs'] = 250
        if key == 'ChannelledBloodiedBladePlayer':
            # The demo tooltip lists +0.50 s (https://lockit.gg/poe2/1-0/duelist/).
            # CN client timing matches this addition before speed modifiers.
            strikes = next(s for s in info['sets'] if s['label'] == 'Strikes')
            strikes['addedAttackTimeMs'] = 500
        info['quality'] = {k:float(n) for k,n in re.findall(r'\{ "([^"]+)", ([-.\d]+),',
                           body.split('qualityStats = {')[-1].split('\n\t},')[0])} if 'qualityStats = {' in body else {}
        info['extra'] = []
        for extra in re.findall(r'additionalGrantedEffectId\d+ = "([^"]+)"', source):
            if extra not in effects:
                continue
            sub = effects[extra]
            if 'CrossbowAmmoSkill' in gem.get('types', []):
                shot_fields(info, sub)
            info['extra'].append(dict(id=extra, sets=stat_sets(sub),
                **fields(levels(sub), ['baseMultiplier', 'attackSpeedMultiplier', 'critChance', 'cooldown'])))
        if gem['path'] in cards:
            info['lines'] = cards[gem['path']]
        result[key] = info
    assert len(result) == 774 and all(x['sets'] for x in result.values())
    slash = result['ChargedSlashPlayer']
    assert slash['baseMultiplier'][5] == 1
    assert slash['sets'][0]['stats']['active_skill_damage_+%_final_while_dual_wielding'] == -30
    assert result['ChannelledBloodiedBladePlayer']['sets'][0]['stats']['stun_threshold_+%_while_channelling'][:2] == [42, 36]
    for gem in snapshot['gems']:
        if 'hits' not in gem:
            continue
        stats = result[gem['id']]['sets'][0]['stats']
        for bound, idx in [('minimum', 0), ('maximum', 1)]:
            col = next(v for k,v in stats.items() if k.startswith('spell_'+bound+'_base_'))
            assert col[gem['tier']-1:20] == [row[idx] for row in gem['hits']], gem['id']
    print('Gem data',len(result), 'primary attack tables', sum('baseMultiplier' in item for item in result.values()))
    hashes = {p: hashlib.sha256((CACHE/p).read_bytes()).hexdigest() for p in CARDS}
    hashes['Misc.lua'] = hashlib.sha256((gems.CACHE/'Misc.lua').read_bytes()).hexdigest()
    hashes['body.lua'] = hashlib.sha256((CACHE.parent/'craft'/'body.lua').read_bytes()).hexdigest()
    hashes['shield.lua'] = hashlib.sha256((CACHE/'shield.lua').read_bytes()).hexdigest()
    return dict(commit=snapshot['commit'], gems=result, combat=combat_data(), hashes=hashes)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--fetch', action='store_true')
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    if args.fetch:
        fetch()
    for filename, build in [('mechanics', detail), ('special', special_mods)]:
        data = build()
        path = ref.DATA/(filename+'.json')
        if args.check:
            current = json.loads(path.read_text(encoding='utf8'))
            assert all(current[k] == v for k, v in data.items() if k != 'hashes')
        else:
            path.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
