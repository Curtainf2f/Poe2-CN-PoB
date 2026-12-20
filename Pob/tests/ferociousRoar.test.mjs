import {test} from 'node:test'
import assert from 'node:assert/strict'
import {character} from '../src/character.ts'
import {defaults,mappingDefaults,warcry} from '../src/battleRules.ts'
import {simulateCombo} from '../src/combo.ts'
import {defaultCombo,ferociousRoar,makeStep,selectable} from '../src/comboSteps.ts'
import {previewHit} from '../src/damage.ts'
import {emptyLoadout,link,skills} from '../src/gems.ts'
import {parseItem} from '../src/parser.ts'
import {allocate,emptyRoute} from '../src/passives.ts'
import {splitTrees} from '../src/weaponTrees.ts'
import {decode,encode} from '../src/plans.ts'

function setup(){
  const route=allocate(allocate({...emptyRoute(),asc:'Duelist1'},50042),32976)
  const items=['单手剑','单手剑','魔符'].map(type=>parseItem(['物品类别: '+type,'稀有度: 普通',
    '测试'+type,'--------','物理伤害: 30-60','每秒攻击次数: 1.25','暴击率: 5%'].join('\n')))
  const gem=(id,weaponSet,supports=[])=>({...link(skills.get(id)),level:14,weaponSet,supports})
  const groups=[gem(ferociousRoar,3,['SupportCooldownRecoveryPlayerTwo','SupportEfficiencyPlayerTwo']),gem('WolfPouncePlayer',3),
    gem('EngagePlayer',2),gem('EvisceratePlayer',1)]
  const step=(i,every=1)=>({...makeStep(groups,groups[i]),every})
  const combo={enabled:true,steps:[step(1,4),step(0,4),step(2),step(3)]}
  const plan={name:'魔符',gear:{主手:0},weapon2:{主手:1},weapon3:{主手:2},...splitTrees({route}),
    skills:{...emptyLoadout(),level:76,groups},combat:{boss:{combo},mapping:{combo}}}
  const library=decode(encode({active:0,items,plans:[plan]}))
  const p=character(library)
  return {p,library,combat:library.plans[0].combat,step}
}

test('简化刷图和首领战均按魔符组施放猛扑与咆哮，回到两组剑继续输出',()=>{
  const {p,combat}=setup()
  const [roar,pounce]=p.loadout.groups
  assert.ok(selectable(roar))
  assert.equal(defaultCombo([roar]).steps.length,0)
  assert.equal(previewHit(pounce,p).addedTime,0.35)
  for(const scene of ['mapping','boss']){
    const c={...(scene==='mapping'?mappingDefaults:defaults),simple:scene==='mapping',rounds:10,swapSeconds:0.1}
    const r=simulateCombo(p,c,combat[scene].combo)
    assert.equal(r.error,'')
    assert.deepEqual(r.timeline.slice(0,6).map(e=>e.mode),[3,3,2,1,2,1])
    assert.deepEqual(r.rows.map(x=>x.casts),[3,3,10,10])
    assert.equal(r.rows[1].damage,0)
    assert.equal(r.rows[1].cooldown,8/1.4)
    assert.ok(Math.abs(r.rows[1].elapsed-3*1.1)<1e-6)
    assert.equal(r.swaps,23)
  }
})

test('冷却中的咆哮不切组，不产生额外击中，动态怒火与耗蓝按施放组计算',()=>{
  const {p,step}=setup()
  const c={...defaults,simple:true,dynamicRage:true,rageEnabled:true,rage:0,power:5,targets:1,rounds:2}
  const play=(opts={})=>simulateCombo(p,{...c,...opts},{enabled:true,steps:[step(0),step(3)]})
  const r=play()
  assert.equal(r.error,'')
  assert.equal(r.rows[0].casts,1)
  assert.equal(r.rows[0].skipped,1)
  assert.equal(r.swaps,2)
  assert.equal(r.rage.average,10)
  assert.equal(play({distance:10}).rage.average,0)
  const q=p.alternate(3),war=warcry(p.loadout.groups[0],q,c)
  assert.equal(war.use.cost,46.8)
  assert.ok(r.timeline[0].mana<q.rows.find(v=>v.name==='魔力上限').value)
  assert.match(simulateCombo(p,c,{enabled:true,steps:[step(0)]}).error,/输出技能/)
})

test('凶蛮咆哮缺少魔符时指出实际的施放组',()=>{
  const {library,step}=setup()
  library.plans[0].weapon3={主手:0}
  const r=simulateCombo(character(library),defaults,{enabled:true,steps:[step(0),step(3)]})
  assert.ok(r.weaponBlocked)
  assert.match(r.error,/Ⅲ.*需要魔符/)
})

test('魔符组咆哮强化跨组消耗，破甲只影响后续批次，范围外不生效',()=>{
  const {p,step}=setup()
  const play=(armour,distance=0)=>simulateCombo(p,{...defaults,armour,evasion:0,distance,power:20,targets:1,rounds:1},
    {enabled:true,steps:[step(0),step(3),step(3),step(3)]})
  const r=play(3000)
  assert.equal(r.error,'')
  assert.equal(r.rows[0].empowered,2)
  assert.equal(r.rows[0].damage,0)
  assert.ok(r.rows[2].mainDamage>r.rows[1].mainDamage)
  assert.equal(play(3000,10).rows[0].empowered,0)
  assert.ok(r.timeline.some(e=>e.label.includes('咆哮强化')))
})
