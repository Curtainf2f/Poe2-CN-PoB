import {test} from 'node:test'
import assert from 'node:assert/strict'
import {character,extraArmour,selfBlind} from '../src/character.ts'
import {defaults,mod,row,withPassives} from '../src/battleRules.ts'
import {survival} from '../src/survival.ts'
import {mitigatedPhysical} from '../src/battle.ts'
import {baseline} from '../src/assessment.ts'
import {measures} from '../src/rating.ts'
import {emptyRoute} from '../src/passives.ts'
import {emptyLoadout,link,skills} from '../src/gems.ts'
import {parseItem} from '../src/parser.ts'
import {manaRegeneration,readConditions,windDancerId} from '../src/battleRules.ts'
import {panelDefences} from '../src/survival.ts'
import {ratingDefaults} from '../src/rating.ts'
const gem=id=>({...link(skills.get(id)),level:18})
const gear=(category,panel,...mods)=>parseItem(['物品类别: '+category,'稀有度: 稀有','测试','测试基底','--------',...panel,'--------','物品等级: 80','--------',...(mods.length?['{ 显式词缀 }',...mods]:[])].join('\n'))
// Minimal defence fixture. The amulet consolidates unrelated increases from the tree and campaign.
function example(){
  const items=[
    gear('头盔',['护甲: 556','闪避值: 507'],'获得 26 (15-30)%的闪避值作为额外护甲','你处于致盲 — 数值不可调整','致盲对你的效果反转 — 数值不可调整'),
    gear('护甲',['闪避值: 2201']),gear('手套',['护甲: 215']),gear('鞋子',['护甲: 676']),
    gear('腰带',[],'+278 护甲'),
    gear('项链',[],'护甲提高 400%','闪避值提高 283%','获得相当于闪避值 84% 的偏转值',
      '+90% 的护甲同样作用于元素伤害','+20% 的护甲同样作用于混沌伤害','火焰抗性 +75%')]
  const route={...emptyRoute(),ids:[17150,51446]}
  const group=gem(windDancerId)
  const skills={...emptyLoadout(),level:91,spirit:100,groups:[group]}
  const plan={name:'防御',gear:{头盔:0,胸甲:1,手套:2,鞋子:3,腰带:4,项链:5},route,skills}
  return {items,plans:[plan],active:0}
}
const snapshot=p=>['护甲','闪避值','偏转值'].map(k=>row(p,k))

test('91 级面板 · 敏锐法令与将军的铁壁合计 34%，风舞者只放大闪避和偏转',()=>{
  const p=character(example())
  assert.equal(p.excluded.some(e=>e.slot==='头盔'),false)
  assert.equal(selfBlind(p.skillStats),20)
  assert.equal(mod(p,'闪避提供护甲%'),34)
  assert.equal(extraArmour(p.rows.find(r=>r.name==='护甲'),p.skillStats),4979)
  assert.deepEqual(snapshot(p),[13604,13466,11311])
  let q=p
  for(const [stages,ev,def] of [[3,17506,14705],[1,14812,12442],[2,16159,13573],[0,13466,11311],[3,17506,14705]]){
    const c={...defaults,windDancerStages:stages}
    q=withPassives(q,c)
    assert.deepEqual(snapshot(q),[13604,ev,def])
    assert.equal(mod(q,'风舞者层数'),stages)
    assert.deepEqual(snapshot(withPassives(q,{...c})),snapshot(q))
  }
  const off=panelDefences(p),full=panelDefences(q)
  assert.deepEqual([off.level,off.itemArmour,off.itemEvasion,off.evade,off.deflect],[82,1447,2708,58,58])
  assert.deepEqual([full.evade,full.deflect,full.prevented],[64,68,40])
  assert.deepEqual(full.applied.map(x=>x.armour),[13604,12243,12243,12243,2720])
  assert.deepEqual(full.applied,off.applied)
  assert.equal(row(withPassives(q,{...defaults,maimed:true}),'护甲'),13604)
})

test('风舞者按武器组、精魂和启用状态生效，旧存档默认满层，清晰跟随其宿主',()=>{
  const lib=example(),s=lib.plans[0].skills,wind=s.groups[0]
  assert.equal(readConditions({}).windDancerStages,3)
  assert.equal(readConditions({windDancerStages:9}).windDancerStages,3)
  assert.equal(readConditions({windDancerStages:-1}).windDancerStages,0)
  const stages=()=>mod(withPassives(character(lib),defaults),'风舞者层数')
  wind.weaponSet=2
  assert.equal(stages(),0)
  assert.equal(mod(withPassives(character(lib).alternate(2),defaults),'风舞者层数'),3)
  delete wind.weaponSet
  s.spirit=29
  assert.equal(stages(),0)
  s.spirit=100
  assert.equal(stages(),3)
  s.groups.push({...gem('BerserkPlayer'),supports:['SupportClarityPlayer']})
  const regen=()=>manaRegeneration(withPassives(character(lib),defaults))
  const full=regen()
  wind.enabled=false
  assert.equal(stages(),0)
  assert.equal(regen(),full)
  s.groups[1].enabled=false
  assert.ok(Math.abs(regen()*1.3-full)<1e-8)
})

test('战斗生存收益使用所选层数和目标等级，风舞者不改变一击线',()=>{
  const lib=example()
  const defence=(stages,avoid=true)=>{
    const start=baseline(lib.items,lib.plans[0],{...defaults,level:85,windDancerStages:stages})
    const p=start.before
    return measures(p,p.gear,lib.items,start,{...ratingDefaults,avoid}).survival
  }
  const off=defence(0),full=defence(3)
  assert.deepEqual([full.accuracy,full.evade,full.deflect],[2357,62,64])
  assert.ok(full.evade>off.evade&&full.deflect>off.deflect&&full.mean>off.mean)
  assert.equal(full.weakest.limit,off.weakest.limit)
  assert.equal(defence(0,false).mean,defence(3,false).mean)
})

test('元素护甲按抗性前击中计算，直接承伤与转伤都能反解一击线',()=>{
  const p=character(example())
  const line=type=>survival(p,undefined,82,{...ratingDefaults,hit:1000}).lines.find(x=>x.type===type)
  const fire=line('火焰')
  assert.equal(fire.applied,12243)
  assert.equal(fire.taken,mitigatedPhysical(1000,12243,0,0.9)*0.25)
  assert.ok(Math.abs(mitigatedPhysical(fire.limit,12243,0,0.9)*0.25-fire.pool)<1e-6)
  p.skillStats.set('承伤转移',1)
  p.skillStats.set('承受物理转火焰%',100)
  const phys=line('物理')
  assert.equal(phys.taken,fire.taken)
  assert.ok(Math.abs(phys.limit-fire.limit)<1e-6)
})
