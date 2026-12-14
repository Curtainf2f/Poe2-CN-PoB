"""Convert the pinned Rope Cuffs excerpts. No network or Lua runtime required."""
import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
SHA = "868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9"
# Explicit mapping for the sampled tiers only. statOrder is a display order.
MAPPING = {
    "IncreasedLife1": ("maximum_life", "生命上限", "生命"),
    "LifeGainedFromEnemyDeath1": ("life_on_kill", "击败获得生命", "生命"),
    "IncreasedAttackSpeed1": ("attack_speed_increased", "攻击速度提高", "攻击, 速度"),
    "FireResist1": ("fire_resistance", "火焰抗性", "元素, 火焰, 抗性"),
}


def source(name):
    return (DATA / "source" / name).read_text(encoding="utf-8")


def field(pattern, text):
    match = re.search(pattern, text)
    if not match:
        raise ValueError(f"缺少字段 {pattern} in {text[:70]}")
    return match[1]


def convert(sample, db):
    lua = source("gloves.lua")
    base_id = field(r'itemBases\["([^"]+)"', lua)
    tags = re.findall(r"(\w+) = true", lua)
    req = {k: int(v) for k, v in re.findall(r"(level|str|int) = (\d+)", lua)}
    panel = {k: int(v) for k, v in re.findall(r"(Armour|EnergyShield) = (\d+)", lua)}
    if (sample.splitlines()[3] != "绳索袖带" or not sample.startswith("物品类别: 手套\n")
            or 'name = "Rope Cuffs"' not in lua or 'type = "Gloves"' not in lua
            or req != dict(level=5, str=6, int=6) or panel != dict(Armour=13, EnergyShield=6)
            or "implicitModTypes = { }" not in lua):
        raise ValueError("基底与 PoE2DB 绳索袖带快照不符，请重新核对")
    base = dict(id=base_id, name="绳索袖带", english="Rope Cuffs", category="手套",
                slot="手套", tags=tags, requirements=req, implicits=[],
                defences={k: dict(min=v, max=v) for k, v in panel.items()})
    records = {}
    for line in source("ModItem.lua").splitlines():
        key = field(r'\["(\w+)"', line)
        records[key] = line
    mods, issues, tiers = [], [], []
    families = {field(r'group = "(\w+)"', records[key]): mapping for key, mapping in MAPPING.items()}
    templates = {group: next((r["text"] for r in db if r["group"] == group and r["level"] == 1), "") for group in families}
    for key, line in records.items():
        group = field(r'group = "(\w+)"', line)
        level = int(field(r"level = (\d+)", line))
        kind = field(r'type = "(\w+)"', line)
        keys = re.findall(r'"(\w+)"', field(r"weightKey = \{([^}]+)", line))
        weights = list(map(int, re.findall(r"\d+", field(r"weightVal = \{([^}]+)", line))))
        weight = next((w for k, w in zip(keys, weights, strict=True) if k in tags), 0)
        lo, hi = map(int, re.search(r"\((\d+)-(\d+)\)", line).groups())
        candidates = [d for d in db if d["group"] == group and d["level"] == level]
        if len(candidates) != 1 or weight <= 0:
            issues.append([key, "数据库匹配不唯一或基底权重无效"])
            continue
        row = candidates[0]
        prefix = kind == "Prefix"
        stat, label, tags_cn = families[group]
        interval = f"({lo}—{hi})"
        expected = re.sub(r"\(\d+—\d+\)", interval, templates[group])
        if row["type"] != (1 if prefix else 2) or interval not in row["text"] or row["text"] != expected:
            issues.append([key, "数据源前后缀或区间冲突"])
            continue
        unit = "percent" if "%" in row["text"] else "flat"
        component = dict(statId=stat, scope="global", unit=unit, label=label,
                         template=row["text"].replace(interval, "{0}"),
                         values=[dict(min=lo, max=hi, step=1)])
        tiers.append(dict(id=key, baseId=base_id, group=group, name=row["name"],
                          type=kind.lower(), tags=tags_cn.split(", "), minLevel=level,
                          rules=[dict(tag=k, allowed=w > 0) for k, w in zip(keys, weights, strict=True)],
                          components=[component], source="PoB + PoE2DB"))
        if key not in MAPPING:
            continue
        header = "前缀" if prefix else "后缀"
        matches = re.findall(r'\{ ' + header + r'属性 "' + re.escape(row["name"]) +
                             r'" \(等阶：(\d+)\) — ([^}]+) \}\n([^\n]+)', sample)
        if len(matches) != 1 or row["type"] != (1 if prefix else 2):
            issues.append([key, "样本名称或前后缀不匹配"])
            continue
        tier, observed_tags, text = matches[0]
        roll = re.search(r"(\d+) \((\d+)-(\d+)\)", text)
        if (not roll or not lo <= int(roll[1]) <= hi or (int(roll[2]), int(roll[3])) != (lo, hi)
                or observed_tags != tags_cn or re.sub(r"\d+ \(", "(", text).replace("-", "—") != row["text"]):
            issues.append([key, "标签、属性描述或数值不符"])
            continue
        mods.append(dict(id=key, baseId=base_id, name=row["name"], group=group,
                         type=kind.lower(), statId=stat, label=label, tags=tags_cn.split(", "),
                         sampleTier=int(tier), sourceLevel=level, min=lo, max=hi,
                         unit="percent" if "%" in text else "flat", description=row["text"]))
    for name in re.findall(r'属性 "([^"]+)"', sample):
        if not any(m["name"] == name for m in mods):
            issues.append([name, "样本未匹配"])
    verified = {m["id"]: m["sampleTier"] for m in mods}
    for group in families:
        ordered = sorted((t for t in tiers if t["group"] == group), key=lambda t: -t["minLevel"])
        for number, t in enumerate(ordered, 1):
            t["tier"] = number
            t["sampleVerified"] = t["id"] in verified
            if t["sampleVerified"] and verified[t["id"]] != number:
                issues.append([t["id"], "样本等阶与目录排序冲突"])
                t["sampleVerified"] = False
    return {"tiers": tiers, "bases": [base], "mods": mods, "report": dict(matched=len(mods), unmatched=issues),
            "manifest": dict(version="0.2.2", snapshot="2026-12-13", commit=SHA,
                             upstream=f"https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/tree/{SHA}/src/Data",
                             db="https://poe2db.tw/cn/Gloves_str_int", base="https://poe2db.tw/cn/Rope_Cuffs",
                             region="国服", clientVersion=None, gameVersion=None,
                             coverage="仅收录绳索袖带的四组词缀。最低物等参考社区数据，未核对的等阶按物等推算。国服规则待确认。",
                             license="Item data (c) Grinding Gear Games\n" + source("LICENSE.txt"))}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    output = convert((ROOT / "src/gloves.txt").read_text(encoding="utf-8"), json.loads(source("poe2db.json")))
    for name, obj in output.items():
        path = DATA / (name + ".json")
        content = json.dumps(obj, ensure_ascii=False, indent=2) + "\n"
        if args.check:
            if path.read_text(encoding="utf-8") != content:
                raise SystemExit(f"数据已变化 {path}")
        else:
            path.write_text(content, encoding="utf-8", newline="\n")
    print(output["report"])
    if output["report"]["unmatched"]:
        raise SystemExit(1)
