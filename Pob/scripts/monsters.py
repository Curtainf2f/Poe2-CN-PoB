"""Extract enemy stats and selected forms from PoE2DB CN. No network at runtime."""
import argparse
import hashlib
from html import unescape
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT.parent / '.tmp' / 'monsters'
DEST = ROOT / 'data' / 'monsters.json'
# Page, Metadata, scenario, form. Ignore spectre overrides and standalone clones.
FORMS = [
    ('The_Devourer', 'MudBurrowerHeadBoss', '剧情', ''),
    ('Lachlann_of_Endless_Lament', 'BitterGuyBoss', '剧情', ''),
    ('The_King_in_the_Mists', 'VoodooKingBoss2', '剧情', '人形'),
    ('The_King_in_the_Mists', 'VoodooKingBoss3', '剧情', '恶魔'),
    ('The_Executioner', 'GuillotineExecutioner', '剧情', ''),
    ('Count_Geonor', 'BaronBossHumanForm', '剧情', '人形'),
    ('Count_Geonor', 'BaronBossHumanFormWolf', '剧情', '狼形'),
    ('Jamanra%2C_the_Abomination', 'PerennialKing', '剧情', ''),
    ('Doryani%2C_Royal_Thaumaturge', 'DoryaniPast', '剧情', ''),
    ('Count_Geonor', 'BaronBossHumanFormMap', '地图', '人形'),
    ('Count_Geonor', 'BaronBossHumanFormWolfMap', '地图', '狼形'),
    ('Jamanra%2C_the_Abomination', 'PerennialKingMap', '地图', ''),
    ('Doryani%2C_Royal_Thaumaturge', 'DoryaniPastMap', '地图', ''),
    ('The_King_in_the_Mists', 'VoodooKingBoss2MAP', '地图', '人形'),
    ('The_King_in_the_Mists', 'VoodooKingBoss3MAP', '地图', '恶魔'),
    ('The_Arbiter_of_Ash', 'DemonClawBoss', '巅峰', ''),
    ('Xesht%2C_We_That_Are_One', 'ItThatReturned', '巅峰', ''),
]


def build(fetch):
    hashes = {}
    pages = {}
    for key in dict.fromkeys(['Monster'] + [f[0] for f in FORMS]):
        file = CACHE / ('MonsterCN' if key == 'Monster' else key)
        if fetch and not file.exists():
            CACHE.mkdir(parents=True, exist_ok=True)
            file.write_bytes(subprocess.check_output(['curl', '-fsSL', '--compressed', '--max-time', '30',
                                                      'https://poe2db.tw/cn/' + key]))
        raw = file.read_bytes()
        hashes[key] = hashlib.sha256(raw).hexdigest()
        pages[key] = ' '.join(unescape(re.sub('<.*?>', ' ', raw.decode(), flags=re.S)).split())
    table = pages['Monster']
    def modifiers(key):
        rows = re.findall(' ' + re.escape(key) + r' (-?\d+) (-?\d+) ', table)
        assert len(rows) == 3 and all(lo == hi for lo, hi in rows)
        return [0] + [int(lo) for lo, _ in rows]

    levels = table.split('召唤物生命 召唤物伤害 ')[1].split()[:900]
    assert list(map(int, levels[::9])) == list(range(1, 101))
    life = list(map(int, levels[4::9]))
    assert life[15] == 158 and life[79] == 31065
    bosses = []
    for page, key, stage, form in FORMS:
        text = pages[page]
        name = re.search(r'([^ ]+) - 流亡2编年史', text)[1]
        # Read the monster's own resistances before the reservation (spectre) blocks.
        section = next(t for t in re.split(r' Spectre (?=Area |Tags |Spectre Override )', text)
                       if ' Metadata ' + key + ' ' in t[:900])
        block = re.search(r'生命 (\d+)% (.*?)抗性 (.*?) 伤害 ', section)
        res = list(map(int, re.findall(r'(-?\d+) ?%', block[3])))
        assert len(res) == 4
        def bonus(label):
            m = re.search(label + r' \+?(\d+)%', block[2])
            return int(m[1]) if m else 0
        level = re.search(r'等级 (\d+) 生命 ', section[:1200])
        if not level:
            # The wolf form shares the area of the human form.
            assert 'Wolf' in key and bosses[-1]['stage'] == stage and bosses[-1]['page'] == page
        bosses.append(dict(page=page, key=key, name=name, form=form, stage=stage,
                           level=int(level[1]) if level else bosses[-1]['level'],
                           life=int(block[1]), shield=bonus('Energy Shield From Life'),
                           armour=bonus('护甲'), evasion=bonus('闪避'), res=res))
    return dict(life=life, lifeMore=modifiers('monster_life_+%_final_from_rarity'),
                shieldMore=modifiers('monster_energy_shield_+%_final_from_rarity'),
                poiseMore=modifiers('poise_threshold_+%_final_from_rarity'),
                exposureMore=modifiers('exposure_effect_on_self_+%_final_from_rarity'),
                bosses=bosses, hashes=hashes)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--fetch', action='store_true')
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    data = build(args.fetch)
    if args.check:
        original = json.loads(DEST.read_text(encoding='utf8'))
        # Changes to adverts and other page decoration do not affect stats.
        assert {**data, 'hashes': None} == {**original, 'hashes': None}
    else:
        DEST.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print('Verified', len(data['life']), 'levels and', len(data['bosses']), 'boss forms')
