"""Normalize passive tree data for the offline planner. Do not execute upstream Lua."""
import argparse
import ctypes
from collections import Counter, defaultdict
from functools import cache
from html import unescape
import hashlib
import json
from pathlib import Path
import re
import sys
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
CACHE = ROOT.parent / ".tmp" / "tree"
SHA = json.loads((DATA / "manifest.json").read_text(encoding="utf8"))["commit"]
TREE = "https://poe2db.tw/data/passive-skill-tree/1.0/data_"
FILES = {
    "tree.lua": f"https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/{SHA}/src/TreeData/1_0/tree.lua",
    "cn.json": TREE + "cn.json?25", "tw": TREE + "tw.json?25",
    "asc": "https://poe2db.tw/cn/Ascendancy_class",
    "ps2": "https://poe2db.tw/cn/Notable", "key": "https://poe2db.tw/cn/Keystone",
}
if sys.platform != "win32":
    from opencc import OpenCC
    converter = OpenCC("t2s")


def read(name):
    return (CACHE / name).read_text(encoding="utf8")


def clean(text):
    text = re.sub(r"\[([^\]]+)\]", lambda m: m[1].split("|")[-1], text)
    return unescape(re.sub("<[^>]*>|[{}]", "", text)).strip()


@cache
def simplified(text):
    plain = clean(text)
    if not plain:
        return ""
    if sys.platform == "win32":
        buf = ctypes.create_unicode_buffer(len(plain) * 2 + 2)
        if not ctypes.windll.kernel32.LCMapStringW(0x0804, 0x02000000, plain, -1, buf, len(buf)):
            raise ctypes.WinError()
        plain = buf.value
    else:
        plain = converter.convert(plain)
    for tw, cn in [("能力值", "属性"), ("冰冷", "冰霜"), ("召唤物", "召唤生物"),
                   ("机率", "几率"), ("护甲值", "护甲"), ("最大能量护盾", "能量护盾上限"),
                   ("魔力回复率", "魔力再生率"), ("公尺", "米")]:
        plain = plain.replace(tw, cn)
    return plain


def slug(value):
    return re.sub("[^a-z0-9]", "", value.lower())


def numbers(stats):
    return sorted(re.findall(r"\d+(?:\.\d+)?", " ".join(stats)))

# Manual renderings for upstream descriptions that are untranslated or use
# spelled-out quantities in only one locale. Keep English in the snapshot.
REFERENCE = {
    "4% increased Block chance": "格挡几率提高 4%",
    "Brinerot Arc Chains an additional time": "布琳洛特电弧额外连锁一次",
    "15% increased Projectile Damage": "投射物伤害提高 15%",
    "Consume all Rage when Shapeshifting to Human form to recover 1% of maximum life per Rage Consumed": "变回人形时消耗全部怒火，每消耗 1 点怒火回复 1% 生命上限",
    "Warcries Empower an additional Attack": "战吼额外强化一次攻击",
    "Channelling Skills deal 20% increased Damage": "引导技能伤害提高 20%",
    "Remove a Curse after Channelling for 2 seconds": "引导 2 秒后移除一个诅咒",
    "15% reduced Spell Damage": "法术伤害降低 15%",
    "20% of Damage is taken from Mana before Life": "受到的伤害有 20% 优先从魔力扣除",
    "20% increased Effect of Arcane Surge on you per ten percent missing Mana": "每损失 10% 魔力，你身上的秘术增强效果提高 20%",
    "Strikes deal Splash Damage": "打击造成溅射伤害",
    "Generate 1 Glory when you kill an enemy": "击杀敌人时生成 1 点荣耀",
    "+0.4 metres to Melee Strike Range if you've dealt a Projectile Attack Hit in the past eight seconds": "过去 8 秒内曾以投射物攻击击中时，近战打击范围 +0.4 米",
    "Projectiles have 25% chance to Fork if you've dealt a Melee Hit in the past eight seconds": "过去 8 秒内曾以近战击中时，投射物有 25% 几率分裂",
    "Projectiles deal 5% increased Damage with Hits for each time they have Pierced": "投射物每穿透一次，击中伤害提高 5%",
    "Projectiles have 25% chance for an additional Projectile when Forking": "投射物分裂时有 25% 几率额外产生一个投射物",
    "Arrows Pierce an additional Target": "箭矢额外穿透一个目标",
    "Quarterstaff Skills that consume Power Charges count as consuming an additional Power Charge": "消耗暴击球的长杖技能视为额外消耗一个暴击球",
    "Gain 1 Killstreak per Power of slain enemies": "击杀敌人时，敌人每有 1 点威力便获得 1 层连杀",
    "10% increased Critical Damage Bonus for each Enemy you've Pinned in the past 8 seconds, up to 50%": "过去 8 秒内每定身一个敌人，暴击伤害加成提高 10%，最多 50%",
    "Conduit of the Stormy Seas also Triggers Brinerot Arc when you use a Strike within its radius": "在怒海导体范围内使用打击时，怒海导体还会触发布琳洛特电弧",
    "Conduit of the Stormy Seas creates two Conduits": "怒海导体会生成两个导体",
    "+15% Surpassing chance to Pierce a target": "穿透目标的超越几率 +15%",
}
for value in [4, 6]:
    REFERENCE[f"{value}% increased Cast Speed for each different Spell you've Cast in the last eight seconds"] = f"过去 8 秒内每施放一种不同的法术，施法速度提高 {value}%"
for value in [15, 30]:
    REFERENCE[f"{value}% increased Projectile Damage if you've dealt a Melee Hit in the past eight seconds"] = f"过去 8 秒内曾以近战击中时，投射物伤害提高 {value}%"
    REFERENCE[f"{value}% increased Melee Damage if you've dealt a Projectile Attack Hit in the past eight seconds"] = f"过去 8 秒内曾以投射物攻击击中时，近战伤害提高 {value}%"
for value in [5, 10]:
    REFERENCE[f"{value}% reduced Movement Speed Penalty while Blocking"] = f"格挡时的移动速度惩罚降低 {value}%"

def translations():
    pages = defaultdict(set)
    for file in ["ps2", "key", "asc"]:
        for row in read(file).split('<div class="col">'):
            m = re.search(r'<a class="PassiveSkills"[^>]*href="([^"]+)">([^<]+)</a>', row)
            if m:
                lines = re.findall('<div class="implicitMod">(.*?)</div>', row, re.S)
                if lines:
                    parts = [clean(t) for line in lines for t in re.split(r"<br\s*/?>", line) if clean(t)]
                    pages[slug(m[1])].add((m[2], tuple(parts)))
    return pages


def lines(stats, convert):
    return [convert(line) for stat in stats for line in stat.splitlines() if line.strip()]


def localize(en, tw, pages):
    assert en["skill"] == tw["skill"] and en["id"] == tw["id"]
    name = clean(en["name"])
    stats = lines(en["stats"], clean)
    localized = dict(en=name, name=simplified(tw["name"]), stats=lines(tw["stats"], simplified))
    if en.get("isGenericAttribute"):
        localized.update(name="属性", stats=["选择力量、敏捷或智慧 +5"])
    if en.get("isJewelSocket"):
        localized.update(name="珠宝插槽")
    if en.get("isNotable") or en.get("isKeystone"):
        pairs = [(title, desc) for title, desc in pages[slug(name)] if numbers(desc) == numbers(stats)]
        if len(pairs) == 1:
            localized.update(name=pairs[0][0], stats=list(pairs[0][1]), cn=True)
    if numbers(localized["stats"]) != numbers(stats) or any(s in REFERENCE for s in localized["stats"]):
        localized.update(stats=[REFERENCE.get(s, s) for s in stats], fallback=True, cn=False)
    localized["stats"] = [line for line in localized["stats"] if line != "carried_spectral_bell"]
    if not localized["name"]:
        localized["name"] = name
    if stats:
        localized["englishStats"] = stats
    if en.get("variantEffects"):
        choices = []
        for e, t in zip(en["variantEffects"], tw["variantEffects"], strict=True):
            assert e["effect"] == t["effect"]
            labels = [line.replace("竞技场之血", "斗场之血").replace("沙丘之沙", "大漠之沙")
                      for line in lines(t["stats"], simplified)]
            choices.append(dict(id=t["effect"], stats=labels,
                                englishStats=lines(e["stats"], clean)))
        localized["options"] = choices
    return localized


def build():
    en, tw = json.loads(read("cn.json")), json.loads(read("tw"))
    nodes = en["nodes"]
    lua = {k: v for k, v in re.findall(r'^\t\t\[(\d+)\]=\{\n(.*?)^\t\t\},?$', read("tree.lua"), re.M | re.S)
           if 'stringId=' in v}
    pages = translations()
    labels = dict(re.findall(r'<a class="[^"]+"[^>]*?href="/cn/(\w+)"[^>]*>([^<]+)</a>', read("asc")))
    classes, roots = [], {}
    starts = {n["ascendancyName"]: n["skill"] for n in nodes.values() if n.get("isAscendancyStart")}
    for i, c in enumerate(en["classes"]):
        if not c["ascendancies"]:
            continue
        start, = [n["skill"] for n in nodes.values() if i in n.get("classStartIndex", [])]
        char = dict(id=c["name"], name=labels[c["name"]], start=start,
                    attributes=[c["base_str"], c["base_dex"], c["base_int"]], asc=[])
        roots.setdefault(start, []).append(char["name"])
        for a in c["ascendancies"]:
            if not a["name"]:
                continue
            key = a["id"]
            branch = "Witch3" if key == "Witch3b" else key
            title = labels[a["name"].replace(" ", "_")]
            char["asc"].append(dict(id=key, name=title, en=a["name"], branch=branch, start=starts[branch]))
            roots.setdefault(starts[branch], []).append(title)
        classes.append(char)
    skipped = Counter()
    output = {}
    for k, n in nodes.items():
        if not n.get("id"):
            skipped["placeholder"] += 1
            continue
        assert 'stringId="' + n["id"] + '"' in lua[k], k
        if n.get("isMastery") or n.get("isBlighted"):
            skipped["artOrAnoint"] += 1
            continue
        variant = re.search(r"variantRequirement=\{([^}]+)", lua[k])
        if variant and "effectId" not in variant[1]:
            skipped["variantPlaceholder"] += 1
            continue
        t = tw["nodes"][k]
        assert n["out"] == t["out"] and n["in"] == t["in"]
        kind = next((label for flag, label in [("classStartIndex", "start"), ("isAscendancyStart", "start"),
                    ("isJewelSocket", "socket"), ("isGenericAttribute", "attribute"), ("isKeystone", "key"),
                    ("isNotable", "notable")] if n.get(flag)), "small")
        item = dict(id=n["skill"], x=round(n["x"]), y=round(n["y"]), kind=kind,
                    **localize(n, t, pages))
        if n["skill"] in roots:
            item["name"] = " / ".join(roots[n["skill"]])
        if "ascendancyName" in n:
            item["branch"] = n["ascendancyName"]
        if variant:
            item["variant"] = [int(re.search(key + r"=(\d+)", variant[1])[1]) for key in ("nodeId", "effectId")]
        elif n.get("unlockConstraint"):
            item["requires"] = n["unlockConstraint"]["nodes"]
        if n.get("multipleChoiceParent"):
            item["parent"] = n["multipleChoiceParent"]
        if n.get("grantedPassivePoints"):
            item["grants"] = n["grantedPassivePoints"]
        if item["en"].startswith("Weapon Mastery: ") and item.get("branch") == "Duelist1":
            item["parent"] = 50042
        elif n.get("isFree"):
            item["specialCost"] = True
        output[k] = item
    for k, item in output.items():
        n = nodes[k]
        item["links"] = sorted({int(other) for other in n["out"] + n["in"] if other in output
                                and output[other].get("branch") == item.get("branch")})
        assert all(str(i) in output for i in item.get("requires", []))
        assert item["name"]
    overrides = {}
    for c in en["classes"]:
        for source in [c, *c["ascendancies"]]:
            if not source.get("overridePairs"):
                continue
            group = overrides[source.get("id", source["name"])] = {}
            for k, v in source["overridePairs"].items():
                if k in output:
                    group[k] = localize(en["skillOverrides"][str(v)], tw["skillOverrides"][str(v)], pages)
    return dict(version="1.0-20261213", commit=SHA, classes=classes, nodes=list(output.values()),
                overrides=overrides, skipped=dict(skipped),
                sources={f: hashlib.sha256((CACHE / f).read_bytes()).hexdigest() for f in FILES})


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--fetch", action="store_true")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    if args.fetch:
        CACHE.mkdir(exist_ok=True, parents=True)
        for name, url in FILES.items():
            with urlopen(url, timeout=30) as res:
                (CACHE / name).write_bytes(res.read())
    result = build()
    print(Counter(n["kind"] for n in result["nodes"]), result["skipped"],
          "cn", sum(bool(n.get("cn")) for n in result["nodes"]))
    # Preserve the game's exported adjacency, not a distance recomputed
    # from rounded map coordinates.
    export = json.loads(read("cn.json"))
    radius = {str(n["skill"]): n["keystonesInRadius"] for n in export["nodes"].values() if n.get("keystonesInRadius")}
    radius_path = DATA / "passiveRadius.json"
    if not args.check:
        radius_path.write_text(json.dumps(radius, separators=(",", ":")) + "\n", encoding="utf8")
    elif json.loads(radius_path.read_text(encoding="utf8")) != radius:
        raise SystemExit("基石范围数据不一致")
    path = DATA / "passives.json"
    if args.check:
        if json.loads(path.read_text(encoding="utf8")) != result:
            raise SystemExit("目录与源文件不一致")
    else:
        path.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf8")
