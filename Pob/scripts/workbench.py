"""Build the offline editor catalogue from PoB Lua and PoE2DB's normal pool."""
import argparse
import json
from collections import defaultdict
from pathlib import Path
import re
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT.parent / ".tmp" / "craft"
DATA = ROOT / "data"
SHA = json.loads((DATA / "manifest.json").read_text(encoding="utf8"))["commit"]
UPSTREAM = f"https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/{SHA}/src/Data/"
DB = "https://poe2db.tw/cn/"
POOLS = {
    "Gloves_str_int": ("gloves", "手套", r"FourGlovesStrInt\d+"),
    "Rings": ("ring", "戒指", "FourRing[2-69]"),
    "Amulets": ("amulet", "项链", "FourAmulet[1-5]"),
    "Boots_dex_int": ("boots", "鞋子", r"FourBootsDexInt\d+"),
    "Body_Armours_str_dex": ("body", "护甲", "FourBodyStrDex[1-8]"),
    "Helmets_str": ("helmet", "头盔", r"FourHelmetStr\d+"),
    "One_Hand_Swords": ("sword", "单手剑", "FourOneHandSword1"),
}
# Map only descriptions also understood by the item parser.
STATS = {
    "Strength": ("strength", "力量"),
    "Dexterity": ("dexterity", "敏捷"),
    "Intelligence": ("intelligence", "智慧"),
    "AllAttributes": ("all_attributes", "全属性"),
    "AllResistances": ("all_elemental_resistances", "所有元素抗性"),
    "FireResistance": ("fire_resistance", "火焰抗性"),
    "ColdResistance": ("cold_resistance", "冰霜抗性"),
    "LightningResistance": ("lightning_resistance", "闪电抗性"),
    "ChaosResistance": ("chaos_resistance", "混沌抗性"),
    "IncreasedLife": ("maximum_life", "生命上限"),
    "IncreasedMana": ("maximum_mana", "魔力上限"),
    "LifeGainedFromEnemyDeath": ("life_on_kill", "击败获得生命"),
    "ManaGainedFromEnemyDeath": ("mana_on_kill", "击败获得魔力"),
    "LifeRegeneration": ("life_regeneration_per_second", "每秒生命再生"),
    "IncreasedAttackSpeed": ("attack_speed_increased", "攻击速度提高"),
    "MovementVelocity": ("movement_speed_increased", "移动速度提高"),
    "ManaRegeneration": ("mana_regeneration_increased", "魔力再生率"),
    "LightRadiusAndManaRegeneration": ("light_radius_increased", "照亮范围"),
    "ThornsPhysicalDamage": ("physical_thorns_damage", "物理荆棘伤害"),
    "LocalPhysicalDamage": ("added_physical_damage", "附加物理伤害"),
    "PhysicalDamage": ("attack_physical_damage", "攻击附加物理伤害"),
}
IMPLICIT = {
    "FourRing2": ("IncreasedMana", "+(20—30) 魔力上限"),
    "FourRing3": ("FireResistance", "火焰抗性 +(20—30)%"),
    "FourRing4": ("ColdResistance", "冰霜抗性 +(20—30)%"),
    "FourRing5": ("LightningResistance", "闪电抗性 +(20—30)%"),
    "FourRing6": ("ChaosResistance", "混沌抗性 +(7—13)%"),
    "FourRing9": ("AllResistances", "所有元素抗性 +(7—10)%"),
    "FourAmulet1": ("LifeRegeneration", "生命每秒再生 (2—4)"),
    "FourAmulet2": ("ManaRegeneration", "魔力再生率提高 (20—30)%"),
    "FourAmulet3": ("Strength", "+(10—15) 力量"),
    "FourAmulet4": ("Dexterity", "+(10—15) 敏捷"),
    "FourAmulet5": ("Intelligence", "+(10—15) 智慧"),
}
PANEL = {"Armour": "护甲", "Evasion": "闪避值", "EnergyShield": "能量护盾"}


def plain(value):
    return re.sub("<[^>]*>", "", value).strip()


def components(group, description):
    if group == "LightRadiusAndManaRegeneration":
        first, second = description.split("照亮范围")
        return components("ManaRegeneration", first) + [component(group, "照亮范围" + second)]
    return [component(group, description)]


def component(group, text):
    values = []

    def token(m):
        a, b = float(m[1]), float(m[2] or m[1])
        values.append(dict(min=a, max=b, step=0.1 if group == "LifeRegeneration" else 1))
        return "{" + str(len(values) - 1) + "}"

    template = re.sub(r"\(?(\d+(?:\.\d+)?)(?:—(\d+(?:\.\d+)?))?\)?", token, text)
    stat, label = STATS[group]
    return dict(statId=stat, label=label, scope="local" if group == "LocalPhysicalDamage" else "global",
                unit="percent" if "%" in text else "range" if len(values) == 2 else "flat",
                template=template, values=values)


def numbers(text):
    return list(map(float, re.findall(r"\d+(?:\.\d+)?", text)))


def get_bases(pool, html, lua):
    _, category, pattern = POOLS[pool]
    for key, block in re.findall(r'itemBases\["(.*?)"\] = \{(.*?)\n\}', lua, re.S):
        short = key.split("/")[-1]
        if not re.fullmatch(pattern, short):
            continue
        english = re.search(r'name = "(.*?)"', block)[1]
        link = 'href="' + english.replace(" ", "_") + '">'
        card = plain(html.split(link)[2].split('<a class="whiteitem')[0])
        name = html.split(link)[2].split("<")[0]
        req = {k: int(v) for k, v in re.findall(r"(level|str|dex|int) = (\d+)", block)}
        panel = {PANEL[k]: int(v) for k, v in re.findall(r"(Armour|Evasion|EnergyShield) = (\d+)", block)}
        for label, val in panel.items():
            assert f"{label}: {val}" in card, (name, label, val, card[:80])
        base = dict(id=key, name=name, english=english, category=category, pool=pool, requirements=req,
                    defences=panel, tags=re.findall(r"(\w+) = true", block))
        if short in IMPLICIT:
            group, text = IMPLICIT[short]
            assert text in card and numbers(text) == numbers(re.search('implicit = "(.*?)"', block)[1])
            base["implicit"] = component(group, text)
        elif category == "单手剑":
            assert "PhysicalMin = 6, PhysicalMax = 9, CritChanceBase = 5, AttackRateBase = 1.55" in block
            base["weapon"] = dict(min=6, max=9, criticalChance=5, attacksPerSecond=1.55, skill="招架")
        else:
            assert 'implicit = "' not in block
        yield base


def raw_mods(text):
    mods = defaultdict(list)
    for line in text.splitlines():
        group = re.search(r'group = "(\w+)"', line)
        if not group or group[1] not in STATS:
            continue
        keys = re.findall(r'"(\w+)"', re.search(r"weightKey = \{([^}]+)", line)[1])
        weights = re.findall(r"\d+", re.search(r"weightVal = \{([^}]+)", line)[1])
        kind = re.search(r'type = "(\w+)"', line)[1].lower()
        level = int(re.search(r"level = (\d+)", line)[1])
        stats = line.split('affix = "')[1].split('", ', 1)[1].split('statOrder')[0]
        mods[group[1], level, kind].append((re.search(r'\["(\w+)"', line)[1], numbers(stats),
                                             list(zip(keys, map(int, weights), strict=True))))
    return mods


def build():
    read = lambda name: (CACHE / name).read_text(encoding="utf8")
    source = raw_mods(read("ModItem.lua"))
    bases, mods, pools, skipped = [], {}, {}, []
    for pool, (file, category, _) in POOLS.items():
        html = read(pool)
        subset = list(get_bases(pool, html, read(file + ".lua")))
        bases.extend(subset)
        rows = json.JSONDecoder().raw_decode(html.split("new ModsView(")[1])[0]["normal"]
        groups = defaultdict(list)
        for row in rows:
            group = row["ModFamilyList"][0]
            if group == "Thorns":
                group = "ThornsPhysicalDamage"
            if category == "单手剑":
                if group == "PhysicalDamage":
                    group = "LocalPhysicalDamage"
                elif group == "IncreasedAttackSpeed":
                    continue  # Local attack speed needs independent panel verification.
            if group in STATS and int(row["DropChance"]) > 0:
                groups[group].append(row)
        pools[pool] = {}
        for group, members in groups.items():
            for tier, row in enumerate(sorted(members, key=lambda r: -int(r["Level"])), 1):
                kind = {"1": "prefix", "2": "suffix"}[row["ModGenerationTypeID"]]
                level, text = int(row["Level"]), plain(row["str"])
                candidates = [key for key, nums, weights in source[group, level, kind]
                              if nums == numbers(text) and all(next((w for tag, w in weights
                                  if tag in b["tags"]), 0) > 0 for b in subset)]
                if len(candidates) != 1:
                    skipped.append([pool, group, level, text])
                    continue
                key = candidates[0]
                mod = dict(id=key, group=group, type=kind, name=row["Name"], minLevel=level,
                           tags=list(map(plain, row["mod_no"])), components=components(group, text))
                assert mods.setdefault(key, mod) == mod
                pools[pool][key] = tier
    return dict(version="0.2.8", commit=SHA, snapshot="2026-12-13", bases=bases, mods=list(mods.values()),
                pools=pools, skipped=skipped)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--fetch", action="store_true", help="Download pinned PoB and current DB pages to .tmp")
    parser.add_argument("--check", action="store_true", help="Compare local cached sources with output")
    args = parser.parse_args()
    if args.fetch:
        CACHE.mkdir(parents=True, exist_ok=True)
        files = {"ModItem.lua": UPSTREAM + "ModItem.lua"}
        for pool, (file, _, _) in POOLS.items():
            files[pool] = DB + pool
            files[file + ".lua"] = UPSTREAM + "Bases/" + file + ".lua"
        for file, url in files.items():
            with urlopen(url, timeout=30) as response:
                (CACHE / file).write_bytes(response.read())
    result = build()
    print(len(result["bases"]), len(result["mods"]), "skipped", result["skipped"])
    path = DATA / "workbench.json"
    if args.check:
        if json.loads(path.read_text(encoding="utf8")) != result:
            raise SystemExit("数据已变化")
    else:
        path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf8", newline="\n")
