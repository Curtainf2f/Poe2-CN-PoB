import {test} from 'node:test'
import assert from 'node:assert/strict'
import {character,equipmentRequirement} from '../src/character.ts'
import {tryEquip,targets} from '../src/equipment.ts'
import {emptyLoadout,skills,link,skillRequirements} from '../src/gems.ts'
import {baseline,assessSwap} from '../src/assessment.ts'
import {defaults} from '../src/battleRules.ts'
import {previewHit} from '../src/damage.ts'
import {parseItem} from '../src/parser.ts'
import {allocate,emptyRoute} from '../src/passives.ts'
import {decode,encode} from '../src/plans.ts'

const sword=()=>parseItem(['物品类别: 双手剑','稀有度: 普通','双手巨剑','--------','物理伤害: 10-20','每秒攻击次数: 1.2','暴击率: 5%','力量: 10'].join('\n'))
const build=()=>({items:[sword(),sword()],active:0,plans:[{name:'双剑',gear:{主手:0,副手:1},
  route:allocate(emptyRoute(),32349),skills:{...emptyLoadout(),level:76,groups:[link(skills.get('EvisceratePlayer'))]}}]})

test('国服高级复制的已调整需求与市集基底一致，换组时从基底重算',()=>{
  const make=(...lines)=>parseItem(['物品类别: 双手剑','稀有度: 稀有','样本','神祝长剑','--------',...lines].join('\n'))
  const client=make('需求： 等级 75, 205 (augmented) 力量, 145 (已增强) 敏捷')
  const market=make('等级: 75','力量: 95','敏捷: 67')
  const profile={giant:true,skillStats:new Map([['装备与技能宝石属性需求降低%',8],['战斗武器属性需求降低%',20]])}
  for(const item of [client,market]){
    assert.equal(equipmentRequirement(item,'力量',profile),205)
    assert.equal(equipmentRequirement(item,'敏捷',profile),145)
    assert.equal(equipmentRequirement(item,'敏捷',{giant:false,skillStats:new Map()}),67)
  }
  assert.deepEqual(client.requirements,{力量:205,敏捷:145})
  const local=make('需求：等级 75, 67 (augmented) 力量','{ 后缀属性 }','属性需求降低 30%')
  assert.equal(equipmentRequirement(local,'力量',{giant:false,skillStats:new Map()}),67)
})

test('亵渎与打造词缀的抗性和攻击元素伤害随实物导入',()=>{
  const lib=build(false)
  lib.items.push(parseItem(['物品类别: 腰带','稀有度: 稀有','样本','重革腰带','--------',
    '{ 亵渎的 后缀属性 "独角鲸之" (等阶：6) — 元素, 冰霜, 抗性 }','冰霜抗性 +16 (16-20)%',
    '{ 打造的 后缀属性 }','火焰抗性 +15%'].join('\n')))
  lib.plans[0].gear.腰带=2
  lib.items[0]=parseItem(sword().raw+'\n{ 亵渎的 前缀属性 "毁灭的" (等阶：1) — 伤害, 元素 }\n攻击技能的元素伤害提高 120 (120-139)%')
  const p=character(lib)
  assert.equal(p.equipment.totals.cold_resistance,16)
  assert.equal(p.equipment.totals.fire_resistance,15)
  assert.equal(p.skillStats.get('攻击元素伤害%'),120)
})

test('巨人之血允许双手剑斧锤进副手，双剑读档后剔骨两手命中',()=>{
  const lib=build()
  for(const category of ['双手剑','双手斧','双手锤','弓','战弩','节杖']){
    const item={...sword(),category}
    assert.equal(targets(item,true).includes('副手'),['双手剑','双手斧','双手锤'].includes(category))
    assert.ok(!targets(item).includes('副手'))
  }
  assert.ok(tryEquip({主手:0},lib.items,'副手',1).blocked)
  assert.deepEqual(tryEquip({主手:0},lib.items,'副手',1,true).next,lib.plans[0].gear)
  const p=character(decode(encode(lib)))
  assert.equal(p.hands.dual,true)
  assert.equal(p.hands.twoHand,true)
  assert.equal(p.hands.oneHand,false)
  const hit=previewHit(p.loadout.groups[0],p)
  assert.equal(hit.withBoth,true)
  assert.equal(hit.hands.length,2)
  lib.plans[0].route=emptyRoute()
  assert.throws(()=>decode(encode(lib)))
})

test('巨人之血按组判断，战斗武器属性需求三倍、力量生命减半',()=>{
  const lib=build(),plan=lib.plans[0]
  plan.weapon2={主手:0}
  plan.route2={...plan.route,ids:plan.route.ids.filter(id=>id!==32349)}
  lib.items[0].requirements.力量=80
  const a=character(lib,0,1),b=character(lib,0,2)
  assert.ok(a.failures.some(f=>f.message.includes('力量 240')))
  assert.equal(b.giant,false)
  const row=(p,name)=>p.rows.find(r=>r.name===name)
  assert.equal(row(b,'生命上限').base-row(a,'生命上限').base,row(a,'力量').value)
})

test('多面大师与减少属性需求叠加，博闻广记作用于三项属性，等级不打折',()=>{
  const lib=build(),plan=lib.plans[0]
  plan.route.asc='Duelist1'
  plan.route.ids=[32349,50042,45278,57047,45272,42280,21205,44176]
  Object.assign(lib.items[0],{requirements:{力量:100,敏捷:71},requiredLevel:77})
  lib.items[1].requirements={力量:114,敏捷:41}
  lib.items.push({...sword(),category:'头盔',requirements:{智慧:100}})
  plan.gear.头盔=2
  const p=character(lib)
  for(const key of ['力量','敏捷','智慧']){
    const r=p.rows.find(r=>r.name===key)
    assert.equal(r.inc,7)
    assert.equal(r.value,Math.round((r.base+r.flat)*1.07))
  }
  for(const prefix of ['主手需要等级 77','主手需要力量 228','主手需要敏捷 161','副手需要力量 259','副手需要敏捷 93','头盔需要智慧 96']){
    assert.ok(p.failures.some(f=>f.message.startsWith(prefix)),prefix)
  }
  const gem=skills.get('EvisceratePlayer')
  assert.deepEqual(skillRequirements(gem,14).map(r=>r.value),[57,57])
  assert.deepEqual(skillRequirements(gem,14,p.skillStats).map(r=>r.value),[54,54])
  plan.skills.groups[0].level=14
  const result=assessSwap(baseline(lib.items,plan,defaults),plan.gear)
  assert.ok(result.issues.some(s=>s.includes('剔骨需要敏捷 54')))
})
