"""Build the read-only reference catalogue separately from the validated crafting pool."""
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import argparse
from html import unescape
import json
import hashlib
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT.parent / '.tmp' / 'codexlib'
DATA = ROOT / 'data'
DB = 'https://poe2db.tw/cn/'
SOURCE = 'Modifiers'

def read(name):
    return (CACHE/name).read_text(encoding='utf8')

def pages():
    return dict(re.findall(r'href="/cn/(\w+)#ModifiersCalc"[^>]*>([^<]+)',read(SOURCE)))

def fetch(key):
    if not re.fullmatch(r'[a-zA-Z_]+',key):
        raise ValueError(key)
    try:
        html=subprocess.check_output(['curl','-fsSL','--max-time','25',DB+key])
        if key!=SOURCE and b'new ModsView(' not in html:
            print('no data',key)
            return
        (CACHE/key).write_bytes(html)
    except (OSError,subprocess.CalledProcessError) as e:
        print('failed',key,str(e))

def download():
    CACHE.mkdir(exist_ok=True,parents=True)
    if not (CACHE/SOURCE).exists():
        fetch(SOURCE)
    keys=[]
    for name in pages():
        if not (CACHE/name).exists():
            saved=CACHE.parent/'craft'/name
            if saved.exists():
                (CACHE/name).write_bytes(saved.read_bytes())
            else:
                keys.append(name)
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(fetch,keys))
    print('Downloaded',sum((CACHE/k).exists() for k in pages()),'/',len(pages()))

def plain(text):
    value=unescape(re.sub('<[^>]*>', '', text.replace('<br>', '\n')).strip())
    return re.sub(r'\[[A-Za-z_ ]+\|','',value).replace(']','').replace('[','')

def fingerprint(key):
    return hashlib.sha256((CACHE/key).read_bytes()).hexdigest()

def description_index():
    # Use the same CN cards as the skill planner. Reject cross-version name mismatches.
    import gems
    source=json.loads((DATA/'gems.json').read_text(encoding='utf8'))
    cards={}
    for name in ['Skill_Gems','Support_Gems']:
        text=gems.read(name)
        for path,cn,body in re.findall(r'<div class="flex-grow-1 ms-2"><div><a [^>]*?href="/cn/([^"]+)">([^<>]+)</a></div><div class="default">.*?</div>(.*?)</div></div></div>',text,re.S):
            effect=plain(re.sub('^<div>等阶: [^<>]+(?:</div>|$)', '',body))
            if effect:
                cards[path,plain(cn)]=effect
    # The CN list has no text for these two skills. Translate the pinned English effects.
    fallback={
        'SupportBurningRunesPlayer':'辅助施放时生成符文铭刻的技能。铭刻消失时触发燃烧铭文，根据魔力上限生成点燃地面。',
        'SupportBoneShrapnelPlayer':'辅助会击中的技能。被辅助技能击杀被钉刺的敌人时，触发钙质碎片爆炸。'
    }
    result={}
    for gem in source['gems']:
        text=cards.get((gem['path'],gem['name'])) or fallback[gem['id']]
        assert text and '等阶:' not in text and '<' not in text and len(text)<600, (gem['name'],text[:80])
        result[gem['id']]=text
    return result

def numbers(line):
    return re.findall(r'\d+(?:\.\d+)?',line)

# Translate only explicit constant stats. This is a lookup, not a combat calculation.
BONUSES={
    'attack_speed_+%':'攻击速度|%',
    'number_of_additional_projectiles':'投射物数量|',
    'base_projectile_speed_+%':'投射物速度|%',
    'base_skill_area_of_effect_+%':'效果范围|%',
    'base_critical_strike_multiplier_+':'暴击伤害加成|%',
    'number_of_chains':'连锁次数|',
    'shock_duration_+%':'感电持续时间|%',
    'gain_x_rage_on_melee_hit':'近战击中获得怒火|',
    'support_double_barrel_number_of_crossbow_bolts_+':'装填弹药数量|',
    'support_precision_accuracy_rating_+%':'命中值|%',
    'support_clarity_mana_regeneration_rate_+%':'魔力再生率|%',
    'support_%_chance_to_shock_nearby_enemy_on_shock':'感电时使附近敌人感电的几率|%',
    'crossbow_attack_%_chance_to_not_consume_ammo':'不消耗弹药的几率|%',
    'faster_burn_%':'点燃伤害生效速度|%',
    'minion_command_skill_cooldown_speed_+%':'召唤生物指令技能冷却回复速度|%'
}
MULTIPLIERS={
    'support_chain_hit_damage_+%_final_after_chaining':'连锁后的击中伤害',
    'support_multiple_damage_+%_final':'伤害',
    'support_scattershot_skill_speed_+%_final':'技能速度',
    'support_inspiration_cost_+%_final':'技能消耗',
    'support_attack_skills_elemental_damage_+%_final':'攻击技能的元素伤害',
    'support_additional_accurary_rating_+%_final':'命中值',
    'support_critical_damage_critical_strike_chance_+%_final':'暴击率',
    'base_cooldown_speed_+%_final':'冷却回复速度',
    'support_slower_projectiles_projectile_speed_+%_final':'投射物速度',
    'support_deceleration_projectile_damage_+%_final':'投射物伤害',
    'support_lasting_shock_chance_to_shock_+%_final':'感电几率',
    'support_ignition_chance_to_ignite_+%_final':'点燃几率',
    'support_stronger_ignites_hit_damage_+%_final':'击中伤害',
    'support_stronger_ignites_ignite_effect_+%_final':'点燃效果',
    'support_overpower_hit_damage_stun_multiplier_+%_final':'击中眩晕积累',
    'support_executioner_damage_vs_enemies_on_low_life_+%_final':'对低血敌人伤害',
    'support_cold_and_fire_damage_+%_final':'冰霜与火焰伤害',
    'support_fire_and_lightning_damage_+%_final':'火焰与闪电伤害',
    'support_cold_and_lightning_damage_+%_final':'冰霜与闪电伤害',
    'support_steel_infusion_elemental_damage_+%_final':'元素伤害',
    'feeding_frenzy_minion_damage_taken_+%_final':'召唤生物受到的伤害',
    'feeding_frenzy_minion_damage_+%_final':'召唤生物伤害',
    'support_minion_defensive_stance_minion_damage_taken_+%_final':'召唤生物受到的伤害',
    'support_meat_shield_minion_damage_+%_final':'召唤生物伤害'
}

def support_values():
    import gems
    result={}
    names={'lightning':'闪电','fire':'火焰','cold':'冰霜','physical':'物理','chaos':'混沌','minion':'召唤生物'}
    source=json.loads((DATA/'gems.json').read_text(encoding='utf8'))
    bodies=gems.effects()
    for item in source['gems']:
        if not item.get('support'):
            continue
        block=re.search(r'constantStats = \{(.*?)\n\s*\},',bodies[item['id']],re.S)
        if not block:
            continue
        values=[]
        for key,n in re.findall(r'\{ "([^"]+)", ([-.\d]+) \}',block[1]):
            number=float(n)
            if number==0:
                continue
            gain=re.fullmatch(r'non_skill_base_all_damage_%_to_gain_as_(\w+)',key)
            mastery=re.fullmatch(r'supported_(\w+)_skill_gem_level_\+',key)
            if key in BONUSES:
                label,unit=BONUSES[key].split('|')
                values.append(f'{label} {number:+g}{unit}')
            elif key in MULTIPLIERS:
                word='总增' if number>0 else '总降'
                values.append(f'{MULTIPLIERS[key]}{word} {abs(number):g}%')
            elif gain and gain[1] in names:
                values.append(f'获得等同于伤害 {n}% 的额外{names[gain[1]]}伤害')
            elif mastery and mastery[1] in names:
                values.append(f'{names[mastery[1]]}技能宝石等级 +{n}')
            elif key=='support_vitality_life_regeneration_rate_per_minute_%':
                values.append(f'每秒再生 {number/60:g}% 生命')
        if values:
            result[item['id']]=values
    return result

def build():
    editor=json.loads((DATA/'workbench.json').read_text(encoding='utf8'))
    names=pages()
    known=defaultdict(list)
    for mod in editor['mods']:
        for page,pool in editor['pools'].items():
            if mod['id'] not in pool:
                continue
            nums=[]
            for c in mod['components']:
                for value in c['values']:
                    nums.extend([value['min']] if value['min']==value['max'] else [value['min'],value['max']])
            known[page,mod['name'],mod['minLevel'],mod['type'],tuple(nums)].append(mod['id'])
    groupings={}
    excluded=Counter()
    coverage=set()
    unweighted=[]
    for page in names:
        table=json.JSONDecoder().raw_decode(read(page).split('new ModsView(',1)[1])[0]['normal']
        if all(int(row['DropChance'])==0 for row in table):
            unweighted.append(page)
        for row in table:
            if int(row['DropChance'])<=0 and page not in unweighted:
                excluded[page]+=1
                continue
            kind={'1':'prefix','2':'suffix'}[row['ModGenerationTypeID']]
            family,=row['ModFamilyList']
            level=int(row['Level'])
            text=plain(row['str'])
            title=plain(row['Name'])
            tags=[plain(t) for t in row['mod_no']]
            template=re.sub(r'\([+-]?[\d.]+—[\d.]+\)|[\d.]+','#',text)
            code=kind+'/'+family+'/'+template
            uid=hashlib.sha256(code.encode()).hexdigest()[:14]
            group=groupings.setdefault(uid,dict(id=uid,type=kind,group=family,template=template,tags=[],tables=defaultdict(list)))
            group['tags'].extend(t for t in tags if t not in group['tags'])
            item=dict(level=level,name=title,text=text)
            candidates=known[page,title,level,kind,tuple(map(float,numbers(text)))]
            if len(candidates)==1:
                item['editor']=candidates[0]
                coverage.add(candidates[0])
            group['tables'][page].append(item)
    result=[]
    for group in groupings.values():
        series={}
        for page,rows in group['tables'].items():
            rows.sort(key=lambda t:-t['level'])
            key=json.dumps(rows,ensure_ascii=False)
            series.setdefault(key,dict(pools=[],rows=rows))['pools'].append(page)
        group['tables']=list(series.values())
        result.append(group)
    assert len(coverage)==len(editor['mods']),len(coverage)
    assert sum(len(t['pools']) for g in result for t in g['tables'] for row in t['rows'] if 'editor' in row)==sum(map(len,editor['pools'].values()))
    effects=description_index()
    print('Groups',len(result),'pool entries',sum(len(t['pools'])*len(t['rows']) for g in result for t in g['tables']),
          'editor',len(coverage),'descriptions',len(effects),'unweighted',unweighted)
    return dict(version='2026-12-13',source=DB,hashes={k:fingerprint(k) for k in [SOURCE,*names]},
                pools=names,unweighted=unweighted,mods=result,effects=effects,values=support_values())

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--fetch', action='store_true')
    parser.add_argument('--check', action='store_true')
    args=parser.parse_args()
    if args.fetch:
        download()
    data=build()
    path=DATA/'references.json'
    if args.check:
        current=json.loads(path.read_text(encoding='utf8'))
        assert all(current[k]==v for k,v in data.items() if k!='hashes')
    else:
        path.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf8')
