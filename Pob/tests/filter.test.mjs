import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {decode,encode,storageKey} from '../src/plans.ts'
import {emptyLoadout,skills,link} from '../src/gems.ts'
import {bases,blank,pool,rollFor,saveDraft} from '../src/craft.ts'
import {parseItem} from '../src/parser.ts'
import {filterBases,filterBuild,byEnglish,identifyBase} from '../src/filterBuild.ts'
import {generateFilter,baseDrop,inspectDrop,samples,settings,replayItem,rarities} from '../src/itemFilter.ts'
import {marketItems} from '../src/filterPrices.ts'
import {dropBands,dropStyle,presentation} from '../src/filterPresentation.ts'
import {hour,rateLeague as league} from '../src/tradeRates.ts'
import reference from '../data/filterReference.json' with {type:'json'}
import {weaponMasterNode} from '../src/passiveRules.ts'

const example=()=>decode(readFileSync('examples/双持测试.json','utf8'))
const gem=name=>link([...skills.values()].find(s=>s.name===name))
const item=(category,base,mods='')=>parseItem(['物品类别: '+category,'稀有度: 普通',base,'--------','物品等级: 12','--------',mods].join('\n'))
const result=(f,en,rarity='稀有',level=10)=>inspectDrop(f,baseDrop(byEnglish.get(en),rarity,level))
const group=(name,level=22)=>({gear:{},name,skills:{...emptyLoadout(),level,groups:[gem(name)]}})
const targets=build=>build.suggestions.map(s=>s.base.en)

test('双传奇与双手传奇自动免换，混搭逐手检查，同类武器在其他组仍可推荐',()=>{
  const lib=example(),p=lib.plans[lib.active]
  p.route.asc='Duelist1'
  p.route.ids.push(weaponMasterNode)
  p.skills.level=90
  for(const g of p.skills.groups)g.weaponSet=1
  const x=lib.items.push({...item('单手剑','庇护之剑'),rarity:'传奇',name:'翠绿獠牙',base:'庇护之剑'})-1
  const y=lib.items.push({...item('魔符','易形魔符'),rarity:'传奇',name:'爱神曼陀罗',base:'易形魔符'})-1
  p.weapon2={主手:x,副手:x}
  p.weapon3={主手:y}
  const snapshot=JSON.stringify(lib)
  const build=filterBuild(lib),f=generateFilter(build,{replaceMaps:true})
  assert.deepEqual(build.sets.map(s=>s.needed),[['单手剑'],[],[]])
  assert.deepEqual(build.sets.map(s=>s.fixed.length),[0,2,1])
  assert.ok(build.lockedBases.every(b=>b.category==='魔符'))
  assert.ok(!f.targets.some(t=>t.base.category==='魔符'))
  assert.equal(result(f,'Maji Talisman','普通',85).rule.hide,true)
  assert.equal(result(f,'Changeling Talisman','传奇').rule.name,'BD 在用传奇')
  assert.equal(result(generateFilter(build,{replaceMaps:true,watch:['Maji Talisman']}),'Maji Talisman','普通',85).rule.name,'手动关注')
  const value=generateFilter(build)
  assert.equal(value.plan.replace,false)
  assert.deepEqual(value.targets,[])
  assert.equal(result(value,'Maji Talisman','普通',85).rule.name,'热门做装白底')
  assert.doesNotMatch(value.text,/BD 在用|武器与副手|属性与抗性|防具基底|目标基底/)
  assert.equal(generateFilter(build,{preset:'开荒'}).plan.replace,true)
  assert.equal(generateFilter(build,{preset:'开荒',replaceCampaign:false}).targets.length,0)
  const force=filterBuild(lib,undefined,undefined,0,{1:'不换',3:'找替换'})
  assert.deepEqual(force.sets.map(s=>s.needed),[[],[],['魔符']])
  assert.ok(force.suggestions.some(s=>s.base.category==='魔符'))
  assert.equal(JSON.stringify(lib),snapshot)
  p.weapon2.副手=1
  const mixed=filterBuild(lib,undefined,undefined,0,{1:'不换'})
  assert.deepEqual(mixed.sets[1].needed,['单手剑'])
  assert.ok(mixed.suggestions.some(s=>s.topic==='weapon'&&s.reason.includes('Ⅱ')))
})

test('宝石与门票独立控制门槛、透明样式和静音，手动门票优先于行情',()=>{
  const b=filterBuild(example())
  const opts={minSkill:20,minSpirit:17,highlights:{
    skill:{sound:0,tone:'mint'},spirit:{sound:15},support:{hide:true},barya:{min:80,sound:4},
    ultimatum:{hide:true},logbook:{hide:true},breach:{hide:false,tone:'rose',sound:0}
  }}
  const f=generateFilter(b,opts),run=compile(f.text)
  function hit(en,level=80,cls){
    const d={en,level,gemLevel:level,cls,rarity:'普通'}
    const h=inspectDrop(f,d)
    assert.equal(run(d),h.index)
    return h.rule
  }
  assert.ok(hit('Uncut Skill Gem',19).hide)
  assert.equal(hit('Uncut Skill Gem',20).style.sound,undefined)
  assert.equal(hit('Uncut Skill Gem',20).style.text,'108 255 192')
  assert.ok(hit('Uncut Spirit Gem',16).hide)
  assert.equal(hit('Uncut Spirit Gem',17).style.sound,15)
  assert.ok(hit('Uncut Support Gem').hide)
  assert.ok(hit('Example',1,'Support Gems').hide)
  assert.ok(hit('Djinn Barya',79).hide)
  assert.equal(hit('Djinn Barya',80).style.sound,4)
  assert.equal(hit('Djinn Barya',80).style.bg,'0 0 0 0')
  assert.ok(hit('Inscribed Ultimatum').hide)
  assert.ok(hit('Expedition Logbook').hide)
  assert.equal(hit('Breachstone').style.text,'255 136 207')
  assert.ok(!hit('Djinn Barya',20,'Quest Items').hide)
  assert.doesNotMatch(generateFilter(b,{...opts,sound:false}).text,/PlayAlertSound/)
  assert.ok(inspectDrop(generateFilter(b),{en:'Breachstone',rarity:'普通'}).rule.style.unpriced)
})

test('未切割技能与精魂分开，忽略禁用组，手动门槛和七档首条命中独立回读',()=>{
  const p=group('电弧',90)
  p.skills.groups[0].level=17
  p.skills.groups.push({...gem('灰烬之捷'),level:15},{...gem('战旗'),level:4,enabled:false})
  const b=filterBuild({active:0,plans:[p],items:[]}),f=generateFilter(b,{replaceMaps:true})
  assert.equal(f.plan.skill,18)
  assert.equal(f.plan.spirit,16)
  const gemDrop=(en,gemLevel)=>({rarity:'普通',en,gemLevel,level:89})
  for(const [en,n] of [['Uncut Skill Gem',18],['Uncut Spirit Gem',16]]){
    assert.ok(inspectDrop(f,gemDrop(en,n-1)).rule.hide)
    assert.ok(!inspectDrop(f,gemDrop(en,n)).rule.hide)
    assert.ok(!inspectDrop(f,gemDrop(en,undefined)).rule.hide)
  }
  assert.equal(generateFilter(b,{preset:'开荒'}).plan.skill,1)
  for(let profile=0;profile<=6;profile++){
    const filter=generateFilter(b,{profile,minSkill:19,minSpirit:1,minGold:100,minWaystone:13,sound:false})
    const run=compile(filter.text)
    assert.ok(!filter.text.includes('PlayAlertSound'))
    for(const d of samples(filter,90))assert.equal(run(d),inspectDrop(filter,d).index)
    const map={cls:'Waystones',rarity:'普通',area:80,waystone:12},gold={en:'Gold',rarity:'普通',stack:99}
    const base=baseDrop(byEnglish.get('Shortsword'),'稀有',1)
    for(const [d,hide] of [[map,true],[{...map,waystone:13},false],[{...map,enchanted:true},false],
      [{...map,corrupted:true},false],[{...map,rarity:'传奇'},false],[gold,true],[{...gold,stack:100},false],
      [gemDrop('Uncut Support Gem',1),false],[gemDrop('Uncut Skill Gem',18),true],[gemDrop('Uncut Spirit Gem',1),false],
      [{...base,quality:21},false],[{...base,sockets:2},false],[{...base,tier:5},false],[{...base,always:true},false]]){
      assert.equal(run(d),inspectDrop(filter,d).index)
      assert.equal(!!filter.rules[run(d)].hide,hide)
    }
    for(const g of reference.materials)for(const en of g.bases){
      if(g.tier==='supplieslow')continue
      const d={en,rarity:'普通'}
      assert.equal(run(d),inspectDrop(filter,d).index)
      assert.ok(!filter.rules[run(d)].hide)
    }
  }
})

test('同类武器按白装总秒伤推荐，等级仍限制候选，护甲沿用实装类型',()=>{
  const plan=group('沙暴斩',78)
  const items=[item('单手剑','帝国长剑'),item('戒指','红玉戒指','+200 力量\n+200 敏捷'),item('鞋子','粗制胫甲')]
  plan.gear={主手:0,左戒:1,鞋子:2}
  const build=()=>filterBuild({plans:[plan],active:0,items})
  const swords=b=>b.suggestions.filter(s=>s.base.category==='单手剑').map(s=>s.base.en)
  const first=build()
  assert.deepEqual(swords(first),['Machete','Messer'])
  assert.match(first.suggestions.find(s=>s.base.en==='Machete').reason,/基础秒伤 97.88/)
  assert.match(first.suggestions.find(s=>s.base.category==='鞋子').reason,/基础护甲 268/)
  plan.skills.level=79
  const next=build()
  assert.deepEqual(swords(next),['Molten Shortsword','Machete'])
  assert.match(next.suggestions.find(s=>s.base.en==='Molten Shortsword').reason,/火焰 18–34/)
  const f=generateFilter(next,{preset:'开荒'})
  assert.match(f.text,/"Molten Shortsword"/)
  assert.doesNotMatch(f.text,/"Imperial Sword"/)
})

test('连招、武器组、主手、属性与等级共同筛选，切方案不污染原存档',()=>{
  const lib=example()
  lib.plans.push(group('电弧'),group('闪电箭矢'))
  const original=encode(lib),build=filterBuild(lib)
  assert.equal(build.source,'沙暴斩 + 充能挥砍')
  assert.deepEqual(build.types,['单手剑'])
  assert.ok(build.suggestions.some(s=>s.reason.includes('双持')))
  for(const s of build.suggestions){
    const b=s.base
    assert.ok(b.level<=build.level&&b.str<=build.attrs.str&&b.dex<=build.attrs.dex&&b.int<=build.attrs.int)
  }
  const spell=filterBuild({...lib,active:1})
  assert.deepEqual(spell.types,['法杖','长杖'])
  assert.ok(spell.suggestions.some(s=>s.base.category==='法杖'))
  const bow=filterBuild({...lib,active:2})
  assert.deepEqual(bow.types,['弓类','箭袋'])
  assert.ok(targets(bow).includes('Crude Bow'))
  assert.equal(encode(lib),original)
  const plan=lib.plans[2]
  plan.skills.mode=2
  plan.gear.主手=lib.items.push(item('弓','粗制弓','+90 敏捷'))-1
  const own=filterBuild({...lib,active:2})
  assert.equal(own.mode,2)
  assert.ok(own.attrs.dex>=90)
  assert.ok(!targets(own).includes('Composite Bow'),'换下的弓不能提供新弓的需求')
  plan.skills.groups[0].enabled=false
  delete plan.gear.主手
  assert.deepEqual(filterBuild({...lib,active:2}).types,[])
})

test('章节惩罚影响抗性推荐，等级、手动预设和缺省角色处理',()=>{
  const plan=group('电弧',70),lib={plans:[plan],active:0,items:[item('戒指','红玉戒指','火焰抗性 +80%')]}
  plan.gear.左戒=0
  assert.ok(!targets(filterBuild(lib)).includes('Ruby Ring'))
  assert.equal(generateFilter(filterBuild(lib)).preset,'成型')
  plan.campaign={stage:2}
  const build=filterBuild(lib)
  assert.ok(targets(build).includes('Ruby Ring'))
  assert.equal(build.resistances[0].gap,5)
  assert.equal(generateFilter(build).preset,'开荒')
  plan.campaign.stage=7
  const maps=generateFilter(filterBuild(lib),{replaceMaps:true})
  assert.equal(maps.minLevel,80)
  assert.equal(maps.thresholds.get('Withered Wand').minLevel,80)
  assert.equal(maps.thresholds.get('Ruby Ring').minLevel,82)
  assert.equal(generateFilter(filterBuild(lib),{preset:'开荒'}).minLevel,1)
  const old=filterBuild(decode(JSON.stringify({raw:[lib.items[0].raw],gear:plan.gear}),true))
  assert.deepEqual(targets(old),['Ruby Ring'])
  assert.match(old.notes.join(''),/未设角色等级/)
  const empty=filterBuild({items:[],plans:[{name:'空',gear:{}}],active:0})
  assert.equal(empty.suggestions.length,0)
  assert.equal(result(generateFilter(empty),'Shortsword','普通').rule.name,'原样显示')
})

test('首条命中优先，关注、静音、物等边界与稀有度只影响指定层',()=>{
  const build=filterBuild(example())
  const weapon=build.suggestions.find(s=>s.topic==='weapon').base.en
  const armour=build.suggestions.find(s=>s.topic==='armour').base.en
  const f=generateFilter(build,{replaceMaps:true,strategy:'基底优先',preset:'成型',minLevel:30,sound:false,watch:['Ruby Ring','Ruby Ring'],skip:['Topaz Ring']})
  assert.equal(result(f,weapon,'魔法',81).rule.name,'原样显示')
  assert.equal(result(f,weapon,'魔法',82).rule.name,'武器与副手')
  assert.equal(result(f,armour,'魔法',82).rule.name,'防具基底')
  assert.equal(result(f,armour,'稀有',81).rule.name,'原样显示')
  assert.equal(result(f,armour,'稀有',82).rule.name,'防具基底')
  assert.equal(result(f,'Topaz Ring','稀有',85).rule.name,'原样显示')
  assert.equal(result(f,'Ruby Ring','普通',81).rule.name,'原样显示')
  assert.equal(result(f,'Ruby Ring','普通',82).rule.name,'手动关注')
  const unique=result(f,'Ruby Ring','传奇',1)
  assert.equal(unique.rule.name,'传奇优先')
  assert.deepEqual(unique.also,[])
  assert.equal(f.watched.length,1)
  assert.ok(!f.text.includes('PlayAlertSound'))
  assert.equal(inspectDrop(f,{en:'Divine Orb',cls:'Stackable Currency',rarity:'普通'}).rule.name,'行情物品 S')
  assert.equal(inspectDrop(f,{en:'Exalted Orb',cls:'Stackable Currency',rarity:'普通'}).rule.name,'行情物品 C')
  const early=generateFilter(build,{strategy:'基底优先',minLevel:30})
  assert.equal(result(generateFilter(build,{preset:'开荒',minLevel:30,watch:['Ruby Ring']}),'Ruby Ring','普通',1).rule.name,'手动关注')
  assert.equal(result(early,weapon,'稀有',29).rule.name,'其他稀有装备')
  assert.equal(result(early,weapon,'普通',29).misses.length,1)
  const replay=replayItem(parseItem('物品类别: 戒指\n稀有度: 魔法\n精巧的 黄玉戒指\n--------\n未鉴定'))
  assert.equal(replay.en,'Topaz Ring')
  assert.match(inspectDrop(early,replay).misses.join(),/缺少物等/)
  assert.equal(identifyBase(item('单手锤','战镐')),undefined)
  assert.equal(replayItem(item('戒指','未收录')),undefined)
})

test('只跟踪当前方案已穿戴的模拟目标，不推断未鉴定词缀',()=>{
  const plan=group('电弧')
  const make=name=>saveDraft({...blank(bases.find(b=>b.name===name)),rarity:'普通'})
  const lib={items:[make('琥珀项链'),make('海玉项链')],plans:[plan],active:0}
  plan.gear.项链=0
  const filter=generateFilter(filterBuild(lib),{preset:'成型',replaceMaps:true})
  assert.equal(result(filter,'Amber Amulet','普通',30).rule.name,'隐藏普通装备')
  assert.equal(result(filter,'Amber Amulet','普通',82).rule.name,'目标基底')
  assert.equal(result(filter,'Lapis Amulet','普通',82).rule.name,'隐藏普通装备')
  const base=bases.find(b=>b.name==='琥珀项链')
  const low=pool(base).find(m=>m.group==='Strength'&&m.minLevel===1)
  lib.items[0]=saveDraft({...blank(base),level:90,rolls:[rollFor(base,low)]})
  const goal=generateFilter(filterBuild(lib),{preset:'成型',replaceMaps:true})
  assert.equal(result(goal,'Amber Amulet','普通',73).rule.name,'隐藏普通装备')
  assert.equal(result(goal,'Amber Amulet','普通',74).rule.name,'隐藏普通装备')
  assert.equal(result(goal,'Amber Amulet','普通',82).rule.name,'目标基底')
  const hit=result(goal,'Amber Amulet','魔法',74)
  assert.equal(hit.rule.name,'目标基底')
  assert.equal(hit.threshold.tier.source,'做装目标')
  assert.match(hit.threshold.tier.affixes.join(),/力量/)
})

test('终局按各基底最高阶有效词缀取门槛，零权重、手填下限及手动关注都按同一物等导出',()=>{
  const lib=example()
  lib.plans[lib.active].campaign={stage:7}
  const normal=generateFilter(filterBuild(lib),{strategy:'基底优先',replaceMaps:true})
  assert.equal(normal.minLevel,82)
  assert.match(normal.thresholds.get('Scimitar').tier.affixes.join(),/物理伤害提高 .*179/)
  const boots=normal.targets.find(t=>t.base.cls==='Boots').base.en
  assert.ok(normal.thresholds.get(boots).tier.affixes.includes('移动速度提高 35%'))
  lib.weights={...lib.weights,affixWeights:{'mod:物理伤害提高#%':0}}
  const build=filterBuild(lib),opts={strategy:'基底优先',replaceMaps:true,watch:['Scimitar','Ruby Ring']}
  const filter=generateFilter(build,{...opts,minLevel:1})
  assert.equal(filter.thresholds.get('Scimitar').minLevel,81)
  assert.match(filter.thresholds.get('Scimitar').tier.affixes.join(),/近战技能等级/)
  assert.equal(filter.thresholds.get('Ruby Ring').minLevel,82)
  const run=compile(filter.text)
  assert.equal(result(filter,'Scimitar','魔法',81).rule.name,'手动关注')
  for(const [en,n] of [['Scimitar',82],['Ruby Ring',82]]){
    for(const level of [n-1,n]){
      const d=baseDrop(byEnglish.get(en),'普通',level)
      assert.equal(filter.rules[run(d)].name,level===n?'手动关注':'原样显示')
      assert.equal(inspectDrop(filter,d).index,run(d))
    }
    assert.ok(samples(filter,25).some(d=>d.en===en&&d.level===n))
  }
  const stricter=generateFilter(build,{...opts,minLevel:85})
  assert.equal(result(stricter,'Scimitar','普通',84).rule.name,'原样显示')
  assert.equal(result(stricter,'Scimitar','普通',85).rule.name,'手动关注')
  assert.equal(result(stricter,'Scimitar','传奇',1).rule.name,'传奇优先')
  const missing=inspectDrop(filter,{en:'Scimitar',rarity:'稀有'})
  assert.equal(missing.rule.name,'原样显示')
  assert.match(missing.misses.join(''),/缺少物等/)
})

test('终局达标的推荐白蓝底材优先于自动隐藏，直接换装和取消推荐仍可隐藏',()=>{
  const lib=example()
  lib.plans[lib.active].campaign={stage:7}
  const build={...filterBuild(lib),ready:['武器与副手','鞋子']}
  const auto=generateFilter(build,{replaceMaps:true}),strict=generateFilter(build,{replaceMaps:true,strategy:'直接换装优先'})
  const weapon='Scimitar',boots=auto.targets.find(t=>t.base.cls==='Boots').base.en
  const skip=generateFilter(build,{replaceMaps:true,skip:[weapon,boots]})
  for(const en of [weapon,boots])for(const rarity of ['普通','魔法']){
    assert.ok(result(auto,en,rarity,81).rule.hide)
    assert.ok(result(auto,en,rarity,82).rule.style)
    assert.ok(result(strict,en,rarity,82).rule.hide)
    assert.ok(result(skip,en,rarity,82).rule.hide)
    assert.ok(result(auto,en,'稀有',81).rule.hide)
    assert.ok(result(auto,en,'稀有',82).rule.style)
  }
})

test('畸变项链按基底词条保留，预览和导出均不受物等和阶级限制',()=>{
  const build=filterBuild(example())
  for(const preset of ['开荒','成型']){
    const f=generateFilter(build,{preset,strategy:'只留好底',minLevel:100,minGearTier:5,profile:6})
    const run=compile(f.text)
    for(const rarity of ['普通','魔法','稀有'])for(const level of [1,82,100]){
      const drop=baseDrop(byEnglish.get('Twisted Amulet'),rarity,level)
      assert.match(inspectDrop(f,drop).reason,/基底词条/)
      assert.match(f.blocks[run(drop)],/\nShow/)
    }
    assert.ok(result(f,'Amber Amulet','普通',1).rule.hide)
  }
})

test('成型空槽也过滤非目标白蓝黄装，标准放行黄装，宽松全显',()=>{
  const build={...filterBuild(example()),ready:[],suggestions:[],endgame:true}
  for(const strategy of ['自动','只留好底','保留黄装','基底优先']){
    const f=generateFilter(build,{strategy})
    const run=compile(f.text)
    for(const b of filterBases)for(const rarity of rarities){
      const strict=strategy==='自动'||strategy==='只留好底'
      const exception=reference.exotic.includes(b.en)||rarity==='普通'&&
        (reference.chance.includes(b.en)||reference.craft.some(row=>row.bases.includes(b.en)))
      const hide=!exception&&rarity!=='传奇'&&(strict||b.cls.endsWith(' Flasks')||
        (b.cls!=='Charms'&&strategy==='保留黄装'&&rarity!=='稀有'))
      assert.equal(f.blocks[run(baseDrop(b,rarity,100))].includes('\nHide'),hide,b.en+' '+rarity+' '+strategy)
    }
  }
})

test('异界自动隐藏卷轴与基础碎片，开荒保留，完整通货和其他碎片不受影响',()=>{
  const lib=example()
  lib.plans[lib.active].campaign={stage:7}
  const build=filterBuild(lib),maps=generateFilter(build),early=generateFilter(build,{preset:'开荒'})
  for(const en of ['Scroll of Wisdom','Transmutation Shard','Regal Shard','Alchemy Shard',"Artificer's Shard"]){
    const drop=samples(maps,70).find(d=>d.en===en)
    assert.ok(drop)
    assert.equal(inspectDrop(maps,drop).rule.hide,true)
    assert.equal(inspectDrop(early,drop).rule.name,'常规通货')
  }
  for(const en of ['Chance Shard','Orb of Transmutation','Orb of Augmentation','Regal Orb','Orb of Alchemy',"Artificer's Orb"]){
    assert.equal(inspectDrop(maps,{en,cls:'Stackable Currency',rarity:'普通'}).rule.name,en==='Chance Shard'?'常规通货':'行情物品')
  }
})

test('不信任存档、装备词缀和浏览器设置中的任意文本',()=>{
  const lib=example(),bad='攻击"\r\nHide\r\n  Rarity Unique'
  lib.plans[0].name=bad
  const before=generateFilter(filterBuild(lib),{strategy:'基底优先'})
  lib.items.push(item('手套',bad,'移动速度提高 35%'))
  assert.equal(generateFilter(filterBuild(lib),{strategy:'基底优先',watch:[bad],minLevel:bad}).text,before.text)
  assert.deepEqual(settings({sound:3,preset:3,watch:123,skip:[null],minLevel:101}),settings())
  assert.ok(before.rules.filter(r=>r.hide).every(r=>r.name==='隐藏过时药剂'))
  assert.doesNotMatch(before.text,/HasExplicitMod|Identified|SetFontSize 0/)
  assert.match(before.text,/\r\nShow\r\n$/)
})

test('装备最低等阶在关注和回收前筛未鉴定蓝黄装，保留特殊掉落',()=>{
  const build=filterBuild(example())
  for(const minGearTier of [0,6,2.5,'3'])assert.equal(settings({minGearTier}).minGearTier,undefined)
  const base=baseDrop(byEnglish.get('Shortsword'),'稀有',85)
  assert.ok(!generateFilter(build).text.includes('Identified False'))
  for(const minGearTier of [1,3,4,5]){
    const f=generateFilter(build,{minGearTier,profile:6,strategy:'只留好底',preset:'开荒',watch:[base.en],salvage:true})
    const run=compile(f.text)
    function check(d,hidden){
      const hit=inspectDrop(f,d)
      assert.equal(run(d),hit.index)
      assert.equal(!!hit.rule.hide,hidden,JSON.stringify([d,hit.rule.name]))
    }
    for(const rarity of ['稀有','魔法']){
      for(const tier of [undefined,1,2,3,4,5])
        check({...base,rarity,tier,quality:10},!tier||tier<minGearTier)
    }
    for(const patch of [{identified:true},{quality:21},{twice:true},{rarity:'普通'},{rarity:'传奇'}])
      check({...base,...patch},false)
    for(const cls of ['Waystones','Jewels','Life Flasks','Charms'])
      assert.notEqual(inspectDrop(f,{cls,rarity:'稀有',tier:1}).rule.name,'隐藏低阶未鉴定装备')
  }
})

// Read back the actual emitted DSL independently of the UI's matching code.
function compile(text){
  const rules=[]
  for(const raw of text.split(/\r?\n/)){
    const line=raw.trim()
    if(!line||line.startsWith('#'))continue
    if(line==='Show'||line==='Hide'){
      const prev=rules.at(-1),rule=[]
      rule.index=prev?.next?prev.index:(prev?.index??-1)+1
      rule.actions={}
      rule.hide=line==='Hide'
      rules.push(rule)
      continue
    }
    const rule=rules.at(-1)
    if(line==='Continue'){assert.ok(!rule.hide);rule.next=true;continue}
    const [,key,tail]=line.match(/^(\w+) (.+)$/)
    if(/^(Set|Play|Minimap)/.test(key))rule.actions[key]=tail
    if(key==='Class'||key==='BaseType'){
      assert.match(tail,/^(== )?"[\p{L}0-9 '()-]+"( "[\p{L}0-9 '()-]+")*$/u)
      const values=[...tail.matchAll(/"([^"]+)"/g)].map(m=>m[1])
      rule.push(d=>values.some(v=>tail.startsWith('== ')?d[key]===v:d[key]?.includes(v)))
    }else if(['ItemLevel','GemLevel','StackSize','AreaLevel','WaystoneTier','Quality','Sockets','UnidentifiedItemTier'].includes(key)){
      const property={ItemLevel:'level',GemLevel:'gemLevel',StackSize:'stack',AreaLevel:'area',WaystoneTier:'waystone',
        Quality:'quality',Sockets:'sockets',UnidentifiedItemTier:'tier'}[key]
      assert.match(tail,/^(?:>=|<) [1-9]\d{0,4}$/)
      const [op,n]=tail.split(' ')
      rule.push(d=>op==='<'?d[property]<+n:d[property]>=+n)
    }else if(['Identified','Corrupted','Mirrored','AnyEnchantment','TwiceCorrupted','AlwaysShow','HasVaalUniqueMod','IsVaalUnique'].includes(key)){
      const property={Identified:'identified',Corrupted:'corrupted',Mirrored:'mirrored',AnyEnchantment:'enchanted',TwiceCorrupted:'twice',
        AlwaysShow:'always',HasVaalUniqueMod:'vaal',IsVaalUnique:'vaalUnique'}[key]
      assert.match(tail,/^(True|False)$/)
      rule.push(d=>!!d[property]===(tail==='True'))
    }else if(key==='Rarity'){
      const labels={Unique:'传奇',Rare:'稀有',Normal:'普通',Magic:'魔法'}
      assert.ok(labels[tail])
      rule.push(d=>d.rarity===labels[tail])
    }else if(/^Set(Text|Border|Background)Color$/.test(key)){
      assert.match(tail,key==='SetBackgroundColor'?/^\d+ \d+ \d+( 0)?$/:/^\d+ \d+ \d+$/)
      assert.ok(tail.split(' ').every(n=>+n<=255))
    }else if(key==='SetFontSize')assert.ok(+tail>=1&&+tail<=45)
    else if(key==='PlayAlertSound')assert.match(tail,/^([1-9]|1[0-6]) 180$/)
    else if(key==='PlayEffect')assert.match(tail,/^(Orange|Red|Purple|Cyan|Blue|Yellow|Pink)( Temp)?$/)
    else if(key==='MinimapIcon')assert.match(tail,/^[012] (Orange|Red|Purple|Cyan|Blue|White|Green|Pink|Yellow) (Star|Diamond|Circle|Triangle|Hexagon|Square|Cross)$/)
    else assert.fail(line)
  }
  return (d,output)=>{
    const input={stack:1,...d,BaseType:d.en,Class:d.cls}
    let pending
    for(const tests of rules){
      if(!tests.every(fn=>fn(input)))continue
      if(pending!=null)assert.equal(tests.index,pending,'Continue 越过了配对的类别规则')
      if(output)Object.assign(output,tests.actions)
      if(!tests.next)return tests.index
      pending=tests.index
    }
    assert.fail('没有最终匹配规则')
  }
}

test('过期行情只换橙框，实际导出按堆叠保留各档地图标、光柱与音效',()=>{
  const now=Date.now(),b=filterBuild(example()),at=now-80*hour
  const feed={league,fetchedAt:now,nextUpdate:now+hour}
  const rates={...feed,divine:{buy:900,at:now},chaos:{buy:68,at:now}}
  const prices={},history={}
  for(const [en,raw,unit] of [['Preserved Vertebrae',54,'e'],['Iron Rune',.5,'e'],['Omen of Abyssal Echoes',8,'d']]){
    history[en]={unit,at,raw}
    prices[en]={...marketItems.get(en),unit,raw,buy:unit==='d'?raw*900:raw,at:now,active:true}
  }
  const build=(prices,history,minStack)=>generateFilter(b,{minStack},{league,now,rates,quotes:{},materials:{...feed,prices,history}})
  const current=build(prices,{},0),old=build({},history,10000)
  const normal=compile(current.text),expired=compile(old.text)
  for(const [en,stack,band] of [['Iron Rune',1,'D'],['Preserved Vertebrae',1,'C'],['Preserved Vertebrae',2,'B'],
    ['Preserved Vertebrae',9,'A'],['Preserved Vertebrae',20,'S'],['Omen of Abyssal Echoes',1,'SS']]){
    const drop={en,stack,rarity:'普通'},a={},z={}
    normal(drop,a)
    expired(drop,z)
    assert.equal(inspectDrop(old,drop).rule.style.band,band)
    assert.deepEqual(z,{...a,SetBorderColor:'255 128 32'})
  }
})

test('门票强制显示仅越过低价隐藏，叠加不改价值层的地图、光柱和静音',()=>{
  const now=Date.now(),en='Breachstone',b=filterBuild(example())
  const feed={league,fetchedAt:now,nextUpdate:now+hour}
  const rates={...feed,divine:{buy:400,at:now},chaos:{buy:20,at:now}}
  const prices={[en]:{...marketItems.get(en),at:now,buy:30,raw:30,unit:'e',active:true}}
  const market={league,now,rates,quotes:{},materials:{...feed,prices}}
  for(const sound of [0,14]){
    const f=generateFilter(b,{minStack:10000,unique:presentation({sounds:{B:sound}}),
      highlights:{breach:{hide:false,sound:7,tone:'mint'}}},market)
    const actual={},d={en,rarity:'普通'},i=compile(f.text)(d,actual)
    assert.equal(i,inspectDrop(f,d).index)
    assert.equal(actual.PlayAlertSound,sound?'14 180':undefined)
    assert.equal(actual.MinimapIcon,'1 Blue Triangle')
    assert.equal(actual.PlayEffect,'Blue Temp')
    assert.equal(actual.SetBorderColor,'255 212 50')
    const parts=f.blocks[i].split('Continue')
    assert.equal(parts.length,2)
    assert.match(parts[0],/SetBackgroundColor/)
    assert.doesNotMatch(parts[0],/SetBorderColor|SetTextColor/)
    assert.match(parts[1],/SetBorderColor.*\s+SetTextColor/)
    assert.doesNotMatch(parts[1],/Play|MinimapIcon|SetBackgroundColor|SetFontSize/)
  }
})

test('回读每种堆叠数量的两层规则，同价共用背景与提醒，类别决定字框',()=>{
  const now=Date.now(),feed={league,fetchedAt:now,nextUpdate:now+hour}
  const rates={...feed,divine:{buy:400,at:now},chaos:{buy:20,at:now}}
  const config=presentation({sounds:{SS:9,S:7,A:5,B:4,C:3,D:2}})
  const scale=dropBands(config,400,20)
  const prices={}
  let i=0
  for(const [en,{category,name}] of marketItems){
    const unit={'Chaos Orb':20,'Divine Orb':400,'Exalted Orb':1,'Regal Orb':.25,'Adept Rune':25}[en]
    const buy=unit??[.03,.3,1.7,20,79,200,400,5000][i++%8]
    prices[en]={category,name,at:now,buy,unit:'e',raw:buy,active:true}
  }
  const offers=[1,2,3].map(seller=>({name:'寒冬噬咬',unit:'exalted',amount:50,seller}))
  const f=generateFilter(filterBuild(example()),{unique:{...config,enabled:true},sound:true},
    {league,now,rates,quotes:{'Glass Shank':{league,at:now,base:'玻璃利片',identifiedFloor:true,complete:true,offers}},materials:{...feed,prices}})
  const run=compile(f.text)
  for(const [en,{cap}] of marketItems){
    const {buy}=prices[en]
    for(let stack=1;stack<=cap;stack++){
      const drop={en,stack,rarity:'普通'}
      const output={},index=run(drop,output),rule=f.rules[index]
      assert.equal(index,inspectDrop(f,drop).index,en+' × '+stack)
      if(buy*cap<5){assert.ok(rule.hide);continue}
      const tier=scale.tier(buy*stack)
      const value=dropStyle(tier,config,scale.step(tier,buy*stack))
      const {text,border,category,...rest}=rule.style
      assert.ok(category)
      assert.deepEqual({...value,text,border},{...rest,text,border},en+' × '+stack)
      assert.equal(output.SetBackgroundColor,value.bg)
      assert.equal(output.SetTextColor,text)
      assert.equal(output.SetBorderColor,border)
      assert.equal(output.MinimapIcon,value.icon)
      assert.equal(output.PlayEffect,value.beam)
      assert.equal(output.PlayAlertSound,config.sounds[tier]+' 180')
      assert.ok(f.blocks[index].includes('PlayAlertSound '+config.sounds[tier]+' 180'))
    }
  }
  const rune=f.rules[run({en:'Adept Rune',stack:2})].style,unique=f.rules[run({en:'Glass Shank',rarity:'传奇'})].style
  assert.equal(rune.bg,unique.bg)
  assert.notEqual(rune.border,unique.border)
})

test('导出文本独立回读，两个预设对所有目录基底的首条命中与预览一致',()=>{
  const build=filterBuild(example())
  assert.equal(filterBases.length,960)
  assert.equal(byEnglish.size,filterBases.length)
  for(const preset of ['开荒','成型'])for(const strategy of ['自动','直接换装优先','基底优先','保留黄装','只留好底']){
    const filter=generateFilter(build,{preset,strategy,minLevel:28,watch:filterBases.slice(0,28).map(b=>b.en)})
    const run=compile(filter.text)
    const rows=samples(filter,22)
    for(const b of filterBases)for(const r of rarities)for(const n of preset==='开荒'?[27,28]:[79,80,81,82])rows.push(baseDrop(b,r,n))
    for(const d of rows)assert.equal(run(d),inspectDrop(filter,d).index,JSON.stringify(d))
  }
})

test('分槽比较实装药剂，关注和高物等不能放行同阶，传奇总是显示',()=>{
  const plan=group('电弧',73)
  plan.gear={生命药剂:0,魔力药剂:1}
  const lib={plans:[plan],active:0,items:[item('生命药剂','终极生命药剂'),item('魔力药剂','恢弘魔力药剂')]}
  for(const preset of ['开荒','成型']){
    const f=generateFilter(filterBuild(lib),{preset,watch:['Ultimate Life Flask','Gargantuan Mana Flask']})
    const run=compile(f.text)
    for(const b of filterBases.filter(b=>b.cls.endsWith(' Flasks')))for(const r of rarities){
      const d=baseDrop(b,r,85),hit=inspectDrop(f,d)
      assert.equal(run(d),hit.index)
      assert.equal(!!hit.rule.hide,r!=='传奇'&&(preset==='成型'||b.cls==='Life Flasks'||b.level<=40),b.en)
    }
  }
  delete plan.gear.魔力药剂
  const f=generateFilter(filterBuild(lib))
  assert.ok(result(f,'Lesser Mana Flask','普通').rule.hide)
  assert.ok(result(f,'Ultimate Life Flask','魔法').rule.hide)
})

test('空槽成型没有药剂升级，手动关注可放行，严格档未关注的药剂与咒符全部隐藏',()=>{
  const build=filterBuild({plans:[group('电弧',81)],active:0,items:[]})
  const watch=['Ultimate Mana Flask','Golden Charm']
  for(const strategy of ['自动','只留好底','基底优先','保留黄装','直接换装优先']){
    const f=generateFilter(build,{preset:'成型',strategy})
    assert.doesNotMatch(f.rules.filter(r=>r.rarity!=='传奇').map(r=>r.name+' '+r.bases).join('\n'),/药剂升级|Ultimate (Life|Mana) Flask/)
    assert.ok(!f.suggestions.some(s=>s.topic==='flask'))
    for(const b of filterBases.filter(b=>b.cls.endsWith(' Flasks')))for(const r of rarities)
      assert.equal(!!result(f,b.en,r,100).rule.hide,r!=='传奇',b.name)
    const pinned=generateFilter(build,{preset:'成型',strategy,watch})
    for(const en of watch)assert.equal(result(pinned,en,'魔法',85).rule.name,'手动关注')
    assert.ok(result(pinned,'Transcendent Mana Flask','魔法',85).rule.hide)
    for(const cls of ['Waystones','Jewels','Stackable Currency','Augment','Quest Items','Unclassified'])
      assert.ok(!inspectDrop(f,{name:cls,cls,rarity:'普通'}).rule.hide)
  }
  const early=generateFilter(build,{preset:'开荒'})
  assert.ok(!result(early,'Transcendent Mana Flask','普通').rule.hide)
  assert.match(early.text,/药剂升级/)
})

test('自动拾取以章节优先，缺剧情才按等级，双戒均达标才隐藏，手动策略可覆盖',()=>{
  const plan=group('电弧',24)
  const ring={...item('戒指','黄玉戒指'),rarity:'稀有'}
  const lib={items:[ring,{...ring,rarity:'传奇'}],plans:[plan],active:0}
  const auto=()=>generateFilter(filterBuild(lib))
  plan.gear={左戒:0,右戒:1}
  plan.campaign={stage:1}
  assert.equal(auto().strategy,'基底优先')
  plan.campaign.stage=2
  plan.skills.level=18
  assert.deepEqual(auto().hiddenGroups,['戒指'])
  assert.match(auto().text,/Hide\r\n    Class == "Rings"\r\n    Rarity Magic/)
  delete plan.campaign
  assert.equal(auto().strategy,'基底优先')
  plan.skills.level=20
  assert.ok(result(auto(),'Ruby Ring','魔法').rule.hide)
  lib.items[1].rarity='魔法'
  assert.equal(auto().strategy,'基底优先')
  const strict=generateFilter(filterBuild(lib),{strategy:'直接换装优先',watch:['Topaz Ring']})
  assert.equal(result(strict,'Topaz Ring','普通').rule.name,'手动关注')
  for(const b of filterBases)for(const r of rarities){
    const hide=['普通','魔法'].includes(r)&&!['Charms','Life Flasks','Mana Flasks'].includes(b.cls)&&b.en!=='Topaz Ring'&&
      b.en!=='Twisted Amulet'&&!(r==='魔法'&&reference.exotic.includes(b.en))&&!(r==='普通'&&reference.chance.includes(b.en))
    assert.equal(!!result(strict,b.en,r).rule.hide,hide,b.en)
  }
})

test('单文件入口按方案记住关注项，测试稀有度、回放与导出，无需网络且不修改角色',async t=>{
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'http://127.0.0.1:18742/#filter',runScripts:'outside-only'})
  t.after(()=>w.close())
  const lib=example()
  lib.items.push(item('戒指','黄玉戒指'))
  lib.plans.push(group('电弧'))
  const raw=encode(decode(encode(lib)))
  w.localStorage.setItem(storageKey,raw)
  let downloaded,blob
  w.URL.createObjectURL=b=>{blob=b;return 'blob:test'}
  w.URL.revokeObjectURL=()=>{}
  w.HTMLAnchorElement.prototype.click=function(){downloaded=this.download}
  const el=s=>w.document.querySelector(s)
  const click=txt=>[...w.document.querySelectorAll('button')].find(b=>b.textContent===txt).click()
  const wait=async fn=>{
    for(let i=0;i<150;i++){
      if(fn())return
      await new Promise(resolve=>setTimeout(resolve,20))
    }
    assert.fail('界面超时 '+fn)
  }
  const change=(selector,value)=>{
    const field=el(selector)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field),'value').set.call(field,value)
    field.dispatchEvent(new w.Event(field.tagName==='SELECT'?'change':'input',{bubbles:true}))
  }
  w.eval(el('script').textContent)
  await wait(()=>el('.filterProfile'))
  assert.match(el('.filterProfile').textContent,/沙暴斩/)
  change('.filterSearch input','黄玉戒指')
  await wait(()=>el('.filterMatches button'))
  el('.filterMatches button:last-child').click()
  await wait(()=>el('.filterPins'))
  change('.filterStrategy select','直接换装优先')
  await wait(()=>el('.dropField').textContent.includes('隐藏 · '))
  click('成型')
  await wait(()=>el('.filterToolbar').textContent.includes('成型只标记'))
  const master=()=>el('[aria-label="自动换装"]')
  assert.equal(master().checked,false)
  assert.equal(el('.lootWeapons'),null)
  el('.quoteTabs button:nth-child(3)').click()
  change('[aria-label="搜索白底行情"]','握扣权杖')
  await wait(()=>el('.craftPrices .craftSearchRow button'))
  assert.match(el('.craftPrices .craftSearchRow').textContent,/握扣权杖 · 物等 ≥ 82/)
  el('.craftPrices .craftSearchRow button').click()
  await wait(()=>el('.dropInspect select')?.value==='普通'&&el('.dropInspect').textContent.includes('握扣权杖'))
  change('.dropInspect input','80')
  await wait(()=>el('.dropInspect').textContent.includes('做装还差 2 级'))
  change('[aria-label="搜索白底行情"]','巨型护手 79')
  await wait(()=>el('.craftPrices .floorQuote button')?.textContent.includes('巨型护手 · 物等 ≥ 79'))
  el('.craftPrices .floorQuote button').click()
  await wait(()=>el('.dropInspect input').value==='79'&&el('.dropInspect').textContent.includes('巨型护手'))
  assert.ok(!el('.craftPrices .uniqueRows').textContent.includes('物等 ≥ 82'))
  click('白装基底')
  change('[aria-label="搜索价值候选"]','握扣权杖')
  const results=()=>el('.filterTargets .filterList').textContent
  await wait(()=>results().includes('握扣权杖')&&results().includes('物等 ≥ 82'))
  click('机会石白装')
  change('[aria-label="搜索价值候选"]','重革腰带')
  await wait(()=>results().includes('重革腰带')&&results().includes('机会石'))
  click('传奇')
  await wait(()=>results().includes('重革腰带')&&!results().includes('机会石'))
  master().click()
  await wait(()=>el('.lootWeapons'))
  assert.equal(master().checked,true)
  assert.match(el('.dropField').textContent,/隐藏 · 知识卷轴/)
  assert.match(el('.filterPins').textContent,/物等 ≥ 82/)
  click('装备库回放')
  await wait(()=>el('.dropInspect').textContent.includes('物等低于 82'))
  assert.match(el('.dropInspect').textContent,/火焰抗性/)
  change('.dropInspect input','82')
  await wait(()=>el('.dropResult').textContent.includes('手动关注'))
  change('.dropInspect select','传奇')
  await wait(()=>el('.dropResult').textContent.includes('传奇优先'))
  assert.match(el('.dropResult').textContent,/暂无估价/)
  assert.match(el('.dropInspect pre').textContent,/MinimapIcon 1 White Diamond/)
  el('.utilityLegend summary').click()
  const layered=[...el('.layerPreview').querySelectorAll('.dropLabel')]
  assert.equal(new Set(layered.map(l=>l.style.backgroundColor)).size,1)
  assert.equal(new Set(layered.map(l=>l.style.borderColor)).size,9)
  change('[aria-label="叠加预览档位"]','A')
  await wait(()=>layered[0].style.backgroundColor==='rgb(87, 15, 138)')
  change('[aria-label="技能宝石最低等级"]','20')
  change('[aria-label="技能宝石提示音"]','0')
  change('[aria-label="辅助宝石显示方式"]','hide')
  await wait(()=>el('.highlightSettings summary').textContent.includes('辅助隐藏'))
  assert.match(el('.highlightSamples').textContent,/20 级 · 静音/)
  click('恢复宝石默认设置')
  await wait(()=>el('.highlightSettings summary').textContent.includes('辅助显示'))
  const labels=[...el('.utilityGrid').querySelectorAll('.dropLabel')]
  assert.equal(labels.length,11)
  assert.equal(new Set(labels.map(l=>l.style.color)).size,labels.length)
  assert.match(el('.utilityGrid [data-style="weapon"]').textContent,/粉色中十字 · 粉色短光柱/)
  assert.ok(el('.utilityLegend').open)
  assert.match(el('.utilityGrid [data-style="top"]').textContent,/重点材料.*青色大十字 · 青色短光柱/)
  assert.match(el('.utilityGrid [data-style="pin"]').textContent,/手动关注.*黄色大方块/)
  assert.match(el('.utilityGrid [data-style="subdued"]').textContent,/回收.*无地图标记/)
  assert.equal(el('.utilityGrid [data-style="top"] .dropLabel').style.backgroundColor,'transparent')
  click('规则文件')
  await wait(()=>el('.filterCode'))
  const text=el('.filterCode').textContent
  assert.match(text,/Hide/)
  for(const [choice,grade,count] of [['自动','严格',3],['基底优先','宽松',0],['保留黄装','标准',2],['只留好底','严格',3],['直接换装优先','直接换装优先',2]]){
    change('.filterStrategy select',choice)
    const label='导出'+grade+' .filter'
    await wait(()=>el('.filterToolbar .primary')?.textContent===label)
    click(label)
    assert.ok(downloaded.startsWith('PoB-CN-成型-'+grade+'-'))
    assert.match(downloaded,/\d+\.filter$/)
    const reader=new w.FileReader()
    const exported=await new Promise(resolve=>{reader.onload=()=>resolve(reader.result);reader.readAsText(blob)})
    assert.equal(exported,el('.filterCode').textContent)
    assert.doesNotMatch(exported,/药剂升级/)
    const blocks=exported.split(/\r?\n\r?\n(?=# \d+ )/).slice(1)
    const run=compile(exported)
    for(const en of ['Transcendent Mana Flask','Ultimate Life Flask','Ultimate Mana Flask','Golden Charm']){
      const d=baseDrop(byEnglish.get(en),'魔法',85)
      assert.equal(blocks[run(d)].includes('\nHide'),en!=='Golden Charm'||grade==='严格',grade+en)
      assert.match(blocks[run({...d,rarity:'传奇'})],/传奇优先|重点传奇候选|稀有传奇候选/)
    }
    assert.equal(exported.match(/隐藏(?:普通|魔法|稀有)装备/g)?.length??0,count)
    assert.match(exported,/手动关注[\s\S]*"Topaz Ring"\s+ItemLevel >= 82/)
  }
  assert.equal(w.localStorage.getItem(storageKey),raw)
  const gearTier='[aria-label="装备最低等阶"]'
  const gold=el('[aria-label="金币堆叠"]')
  gold.focus();gold.value='4';gold.blur()
  await wait(()=>el('.lootLimits summary').textContent.includes('金币 ≥ 4 枚　装备等阶筛选关闭'))
  change(gearTier,'4')
  await wait(()=>el('.filterCode').textContent.includes('UnidentifiedItemTier >= 4'))
  assert.match(el('.lootLimits summary').textContent,/金币 ≥ 4 枚　装备 ≥ 4 阶/)
  change(gearTier,'5')
  await wait(()=>el('.filterCode').textContent.includes('UnidentifiedItemTier >= 5'))
  assert.match(el('.filterCode').textContent,/Identified False/)
  const full=()=>el('[aria-label="行情满堆门槛"]')
  assert.equal(full().value,'5')
  full().focus();full().value='2.5';full().blur()
  await wait(()=>el('.filterCode').textContent.includes('行情物品满堆门槛 2.5 E'))
  const common=()=>el('[aria-label="通用低价门槛"]')
  common().focus()
  common().value='7.5'
  common().blur()
  await wait(()=>el('.filterCode').textContent.includes('通用低价门槛 7.5 E'))
  change('#plan','1')
  await wait(()=>el('.filterProfile').textContent.includes('电弧'))
  assert.equal(el(gearTier).value,'')
  assert.equal(common().value,'7.5')
  assert.equal(full().value,'2.5')
  full().focus();full().value='5';full().blur()
  await wait(()=>full().defaultValue==='5')
  assert.equal(el('.filterPins'),null)
  common().focus()
  common().value='10'
  common().blur()
  await wait(()=>common().defaultValue==='10')
  change('#plan','0')
  await wait(()=>el('.filterPins'))
  click('规则文件')
  await wait(()=>el('.filterCode'))
  assert.equal(el(gearTier).value,'5')
  click('门槛恢复自动')
  await wait(()=>el(gearTier).value==='')
  assert.equal(el('.filterCode').textContent,text)
  click('恢复默认')
  await wait(()=>!el('.filterPins'))
  assert.equal(w.localStorage.getItem(storageKey),raw)
})
