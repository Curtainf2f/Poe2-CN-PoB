import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {bosses,hitResistance,monsterDefaults,monsterKey,monsterSettings,preset,resolveMonster,timeToKill} from '../src/monster.ts'
import {equipmentGains,trialGains} from '../src/monsterGains.ts'
import {defaults,ids,enemy,warcry} from '../src/battleRules.ts'
import {battle,mitigatedPhysical,effectiveResist} from '../src/battle.ts'
import {previewHit} from '../src/damage.ts'
import {character,round} from '../src/character.ts'
import {emptyLoadout,link,skills} from '../src/gems.ts'
import {parseItem} from '../src/parser.ts'
import {emptyRoute} from '../src/passives.ts'
import {encode,storageKey} from '../src/plans.ts'

function sample(){
  const item=(type,lines)=>parseItem(['物品类别: '+type,'稀有度: 稀有','测试装备','--------',...lines].join('\n'))
  const sword=(...mods)=>item('单手剑',['物理伤害: 10-20','火焰伤害: 5-10','暴击率: 5%','每秒攻击次数: 1.6',
    '{ 显式词缀 }','附加 5 - 10 火焰伤害',...mods])
  const items=[sword('使用该武器击中时穿透 15% 的火焰抗性'),sword(),
    item('手套',['{ 显式词缀 }','攻击附加 1 - 10 闪电伤害','伤害穿透 6% 火焰抗性','击中稀有和传奇敌人的伤害提高12%'])]
  const groups=[ids.blood,'ArcPlayer','FireballPlayer','FrostboltPlayer',ids.cry].map(id=>link(skills.get(id)))
  const plan={name:'双持',gear:{主手:0,副手:1,手套:2},skills:{...emptyLoadout(),level:16,groups}}
  const lib={items,plans:[plan],active:0}
  const p=character(lib)
  const run=(i,c={},supports=[])=>battle({...groups[i],supports},p,{...defaults,extraMana:100,...c})
  return {lib,groups,plan,p,run}
}

test('同级目标按等级、稀有度自动生成，威力同步给战吼，阈值不随血量缩放',()=>{
  const {p,groups}=sample()
  const normal=enemy(p,{...defaults,grade:0})
  assert.deepEqual([normal.level,normal.life,normal.armour,normal.evasion,normal.threshold,normal.poise],[16,158,60,128,171,344])
  for(const grade of [0,1,2,3]){
    const c={...defaults,grade}
    const t=enemy(p,c)
    assert.equal(t.life,[158,392,1264,4582][grade])
    assert.equal(t.poise,[344,433,774,2064][grade])
    assert.equal(t.threshold,171)
    assert.equal(warcry(groups[4],p,c).power,[1,2,5,20][grade])
  }
  assert.equal(resolveMonster(100,defaults).level,85)
  assert.equal(resolveMonster(16,{...defaults,level:100}).level,100)
})

test('指定形态使用本体抗性和等级，切换模板不带入覆盖，零值不回退',()=>{
  assert.equal(new Set(bosses.map(b=>b.key)).size,17)
  for(const b of bosses){
    const t=resolveMonster(16,preset(b.key))
    assert.equal(t.grade,3)
    assert.equal(t.level,b.level)
    assert.deepEqual(Object.values(t.resist),b.res)
    assert.ok(t.life>0&&t.armour>0&&t.poise>0&&t.shield>=0)
  }
  const c=preset('BaronBossHumanForm'),t=resolveMonster(50,c)
  assert.deepEqual([t.level,t.armour,t.evasion,t.resist.冰霜],[15,108,120,45])
  const custom=resolveMonster(20,{...c,level:16,cold:0,armour:0})
  assert.deepEqual([custom.level,custom.armour,custom.evasion,custom.resist.冰霜],[16,0,128,0])
  assert.equal(custom.suggested.armour,120)
  assert.equal(resolveMonster(16,preset('map')).resist.火焰,30)
  assert.equal(resolveMonster(16,preset('pinnacle')).resist.闪电,50)
})

test('仅保留合法目标条件，不读取跨存档的技能姿态',()=>{
  assert.deepEqual(monsterSettings({level:101,armour:-1,life:0,model:'bogus',seconds:1,grade:42,exposure:-20}),monsterDefaults)
  const valid={...preset('PerennialKing'),targets:5,distance:5.5,broken:true,lightning:0,fire:-15}
  assert.deepEqual(monsterSettings({...valid,stance:3}),valid)
})

test('先曝露再封顶，穿透不加深负抗，不提高点燃的持续伤害',()=>{
  const {run}=sample()
  const exposed=resolveMonster(16,{...defaults,fire:80,exposeFire:true,grade:2})
  assert.equal(exposed.resist.火焰,59)
  assert.equal(hitResistance(59,60),0)
  assert.equal(hitResistance(-15,20),-15)
  const basic=run(2,{fire:50}),pen=run(2,{fire:50},['SupportElementalPenetrationPlayer'])
  // Gloves already penetrate 6%. The support adds another 30% for hits.
  assert.ok(Math.abs(pen.base.direct/basic.base.direct-86/56)<1e-8)
  assert.equal(basic.ignite,pen.ignite)
  assert.ok(pen.ignite>0)
  assert.equal(run(2,{fire:-15}).total,run(2,{fire:-15},['SupportElementalPenetrationPlayer']).total)
  assert.equal(run(2,{fire:140}).total,run(2,{fire:75}).total)
})

test('曝露辅助只由本技能触发，分段穿透，同类常驻曝露不重复',()=>{
  const {run}=sample()
  for(const [i,key] of [[1,'Lightning'],[2,'Fire'],[3,'Cold']]){
    const supports=['Support'+key+'ExposurePlayer']
    const c={fire:20,cold:20,lightning:20,threshold:100,poise:100}
    const auto=run(i,c,supports)
    assert.ok(auto.exposures[0].uptime>0&&auto.exposures[0].uptime<=1)
    assert.ok(auto.total>run(i,{...c,disableAutoExposure:true},supports).total)
    const manual={...c,['expose'+key]:true}
    assert.equal(run(i,manual,supports).total,run(i,manual).total)
  }
  const t=resolveMonster(16,{...defaults,fire:20})
  assert.equal(effectiveResist(t,'火焰',30,[{element:'火焰',uptime:0.5,exposed:-10}]),-5)
})

test('双持只计对应手的武器穿透，稀有及传奇增益不改变游戏面板',()=>{
  const {lib,groups,plan,run,p}=sample()
  const h=previewHit(groups[0],p)
  assert.deepEqual(h.hands.map(a=>a.penetration.火焰),[21,6])
  const normal=run(0,{grade:0}),rare=run(0,{grade:2})
  assert.ok(rare.total>normal.total)
  assert.equal(previewHit(groups[0],p).average,h.average)
  plan.route={...emptyRoute(),ids:[296,12992,9020,24483,3348]}
  const profile=character(lib)
  assert.equal(profile.skillStats.get('元素穿透%'),3)
  assert.equal(profile.skillStats.get('对稀有或传奇击中伤害%'),42)
  const result=battle(groups[1],profile,{...defaults,grade:3})
  assert.equal(result.base.hit.hands[0].penetration.闪电,9)
  assert.equal(result.base.hit.hands[0].criticalBonus,140)
})

test('完全粉碎只增幅物理击中，护甲和物理减免合计上限为 75%，护盾分开结算',()=>{
  const {run}=sample()
  const plain=run(0,{armour:0,frenzy:true,threshold:1e10}),broken=run(0,{broken:true,frenzy:true,threshold:1e10})
  assert.ok(plain.bleed>0)
  assert.equal(plain.bleed,broken.bleed)
  assert.ok(broken.total>plain.total)
  assert.equal(mitigatedPhysical(100,1000),50)
  assert.equal(mitigatedPhysical(100,1000,60),25)
  assert.equal(run(0,{lessDamage:100}).ttk,null)
  assert.equal(timeToKill(100,100,10,0,10),15)
  assert.equal(timeToKill(100,100,10,10,0),10)
  assert.equal(timeToKill(100,0,0,0,0),null)
})

test('试加与逐条移除都复算实战，穿透收益随目标而变，存档和面板不变',()=>{
  const {lib,groups,p}=sample()
  const before=structuredClone(lib),g=groups[0]
  for(const c of [defaults,{...defaults,fire:45,lightning:45}]){
    const sim=battle(g,p,c)
    const trial=trialGains(g,p,c,0,sim,10)
    const pen=trial.find(r=>r.label==='元素穿透 +10%')
    assert.equal(pen.delta>0,c.fire===45)
    const rows=equipmentGains(lib,g,p,c,0,sim).rows
    assert.ok(rows.some(r=>r.local&&r.delta>0))
    assert.ok(rows.some(r=>r.label.includes('攻击附加')&&r.delta>0))
    assert.equal(round(sim.byType.reduce((n,d)=>n+d.direct,0)+sim.ignite+sim.bleed),round(sim.total))
  }
  assert.deepEqual(lib,before)
})

test('离线战斗设置页和技能卡共用目标，刷新可恢复，返回同一技能',async t=>{
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://test.local',runScripts:'outside-only'})
  t.after(()=>w.close())
  const d=w.document,wait=()=>new Promise(r=>setTimeout(r,90))
  const original=encode(sample().lib)
  w.localStorage.setItem(storageKey,original)
  w.localStorage.setItem(monsterKey,JSON.stringify(preset('PerennialKing')))
  w.eval(d.querySelector('script').textContent)
  await wait()
  async function click(label){
    const b=[...d.querySelectorAll('button')].find(b=>b.textContent.trim()===label)
    assert.ok(b,label)
    b.click()
    await wait()
  }
  await click('战斗设置')
  assert.match(d.querySelector('.monsterBanner').textContent,/亚曼拉.*冰霜 -15%/)
  const toggle=[...d.querySelectorAll('.monsterChecks label')].find(e=>e.textContent.includes('始终被你触电')).querySelector('input')
  assert.equal(toggle.checked,false)
  toggle.click()
  await wait()
  assert.equal(JSON.parse(w.localStorage.getItem(monsterKey)).electrocuted,true)
  await click('试加词条')
  assert.match(d.querySelector('.gainTable').textContent,/元素穿透/)
  await click('地图首领')
  assert.equal(JSON.parse(w.localStorage.getItem(monsterKey)).model,'map')
  const value=d.querySelector('.monsterNumbers strong').textContent
  await click('技能详情 →')
  assert.match(d.querySelector('.targetLink').textContent,/地图首领/)
  assert.equal(+d.querySelector('.battleMetrics strong').textContent,+value)
  await click('战斗设置与词条收益 →')
  await click('恢复默认')
  assert.equal(JSON.parse(w.localStorage.getItem(monsterKey)).model,'')
  assert.deepEqual(JSON.parse(w.localStorage.getItem(storageKey)),JSON.parse(original))
})

test('面板跨等级对比锁定当前方案的目标等级',async t=>{
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://test.local/#panel',runScripts:'outside-only'})
  t.after(()=>w.close())
  const d=w.document,wait=()=>new Promise(r=>setTimeout(r,110))
  const {lib,plan,p,groups}=sample()
  const other=structuredClone(plan)
  other.name='高等级'
  other.skills.level=80
  lib.plans.push(other)
  const base=battle(groups[0],p).total
  const peer=character(lib,1)
  const diff=round(base-battle(other.skills.groups[0],peer,{...defaults,level:16}).total)
  assert.notEqual(diff,round(base-battle(other.skills.groups[0],peer).total))
  w.localStorage.setItem(storageKey,encode(lib))
  w.eval(d.querySelector('script').textContent)
  await wait()
  const compare=d.querySelector('[aria-label="对比方案"]')
  compare.value='1'
  compare.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait()
  const label=d.querySelector('.damageNumbers').textContent.match(/当前 ([+\-\d.]+)/)
  assert.equal(Number(label[1]),diff)
})
