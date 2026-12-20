import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {character} from '../src/character.ts'
import {battle} from '../src/battle.ts'
import {previewHit} from '../src/damage.ts'
import {splitTrees,editTree,checkTrees} from '../src/weaponTrees.ts'
import {assessSwap,baseline,damagePreview} from '../src/assessment.ts'
import {defaults,ids,row} from '../src/battleRules.ts'
import {simulateCombo} from '../src/combo.ts'
import {makeStep,readCombo} from '../src/comboSteps.ts'
import {equip,gearFor,withGear} from '../src/equipment.ts'
import {emptyLoadout,link,skills} from '../src/gems.ts'
import {parseItem} from '../src/parser.ts'
import {emptyRoute,allocate,readRoute,counts,paths,refund,node} from '../src/passives.ts'
import {decode,encode,merge,removeItems,storageKey,syncRole} from '../src/plans.ts'
import {trials,removalRatings,ratingDefaults} from '../src/rating.ts'
import {copyTreePlan,planTree} from '../src/treePlanning.ts'
import {tradeGains} from '../src/tradeGains.ts'
import {convert} from '../wegame.mjs'
import {describeBuild,selectPlan} from '../assistant/saves.ts'
import {context,rotationScenario} from '../assistant/combat.ts'
import {z} from 'zod'

const item=(type,...lines)=>parseItem(['物品类别: '+type,'稀有度: 普通','测试'+type,'--------',...lines].join('\n'))
const sword=(min,aps)=>item('单手剑','物理伤害: '+min+'-'+(min+4),'每秒攻击次数: '+aps,'暴击率: 5%')
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b)
function sample(){
  const items=[sword(10,1.4),sword(60,2.1),item('盾牌','护甲: 90','格挡几率: 30%'),item('戒指','+12 力量'),sword(20,1.6),
    item('双手剑','物理伤害: 85-110','每秒攻击次数: 1.5','暴击率: 5%')]
  const group=link(skills.get(ids.blood)),groups=[group]
  const route=readRoute(allocate(emptyRoute('Duelist'),59915,2,0))
  const plan={name:'双组',gear:{主手:0,副手:4,左戒:3},weapon2:{主手:1,副手:2},skills:{...emptyLoadout(),level:25,groups},route}
  const library={items,plans:[plan],active:0}
  const step={...makeStep(groups,group),hold:false,followCurrent:false}
  const combo={enabled:true,steps:[step,{...step,mode:2}]}
  return {library,plan,items,group,combo}
}

test('同一技能由对应组的双手、盾牌、局部面板和分组天赋共同计算，树规划沿用该组',()=>{
  const {library,plan,items,group}=sample(),original=encode(library)
  const one=baseline(items,plan,defaults,group),two=baseline(items,plan,defaults,group,0,2)
  const a=one.before,b=two.before
  assert.ok(a.hands.dual&&!a.hands.shield&&b.hands.shield&&!b.hands.dual)
  assert.equal(b.hands.main,items[1])
  assert.equal(a.totals.has('攻击伤害%'),false)
  assert.equal(b.totals.get('攻击伤害%'),10)
  assert.equal(row(b,'护甲')-row(a,'护甲'),90)
  assert.equal(row(a,'力量'),row(b,'力量'))
  const plain=baseline(items,{...plan,route:emptyRoute('Duelist')},defaults,group,0,2)
  assert.ok(two.dps>plain.dps&&plain.dps>one.dps)
  assert.equal(planTree(library,defaults,{mode:2,points:1,targets:[7741]},group).skill.dps,two.dps)
  const copy=copyTreePlan(library,plan.route,2,'副本')
  assert.deepEqual(copy.plans[1].weapon2,plan.weapon2)
  assert.notEqual(copy.plans[1].weapon2,plan.weapon2)
  assert.equal(damagePreview(character(copy),defaults,copy.plans[1].skills.groups[0]).dps,two.dps)
  const trial=trials(two,5)[0]
  assert.deepEqual(trial.affected,['主手','副手'])
  assert.equal(trial.result.after.hands.main,items[5])
  assert.equal(trial.result.after.alternate().hands.main,items[0])
  assert.equal(removalRatings(two,ratingDefaults).get('主手').single,false)
  assert.equal(encode(library),original)
  plan.skills.mode=2
  const market=tradeGains(library,'主手',{weaponType:'双手剑'})
  assert.equal(market.worn,items[1])
  assert.equal(market.removedOffhand,true)
  assert.equal(market.start.before.hands.main.category,'双手剑')
  assert.equal(market.start.before.alternate().hands.main,items[0])
})

test('同一节点不能分组选不同属性，旧分组按原节点分开，不同节点可独立选属性和退点',()=>{
  const {library,plan}=sample()
  plan.route=allocate(allocate(emptyRoute(),59915),7741,2,1)
  plan.route=allocate(plan.route,59779,1)
  const pair=splitTrees(plan)
  assert.deepEqual(pair.route.ids,[59915,59779])
  assert.deepEqual(pair.route2.ids,[59915,7741])
  assert.equal(pair.route2.choices[7741],1)
  assert.equal(pair.route.choices[7741],undefined)
  assert.deepEqual(plan.route.weapons,{59779:1,7741:2})
  assert.throws(()=>editTree(pair,1,allocate(emptyRoute(),7741,0,0)),/#7741.*共享/)
  Object.assign(plan,editTree(pair,1,allocate(pair.route,42350,0,0)))
  const raw=encode(library),restored=decode(raw)
  assert.equal(JSON.parse(raw).version,8)
  const p=character(restored)
  assert.equal(row(p,'力量')-row(p.alternate(),'力量'),5)
  assert.equal(row(p.alternate(),'敏捷')-row(p,'敏捷'),5)
  const copied=copyTreePlan(restored,emptyRoute(),2,'复核')
  assert.deepEqual(copied.plans[1].route2.ids,[])
  assert.deepEqual(copied.plans[1].route.choices,{42350:0})
  assert.deepEqual(restored.plans[0].route2.choices,{7741:1})
  const broken=JSON.parse(raw)
  broken.plans[0].route2.budget++
  assert.throws(()=>decode(JSON.stringify(broken)))
})

test('限定组优先于起手组和步骤设定，同装备时只计施放组天赋，换组延迟单次扣除',()=>{
  const {library,plan,group,combo,items}=sample()
  plan.weapon2={主手:0,副手:4}
  Object.assign(plan,splitTrees(plan))
  const one=character(library),two=one.alternate()
  const a=battle(group,one),b=battle(group,two)
  assert.ok(b.total>a.total)
  group.weaponSet=2
  assert.equal(battle(group,one).total,b.total)
  assert.equal(previewHit(group,one).dps,previewHit(group,two).dps)
  const c={...defaults,rounds:2,swapSeconds:0.25}
  const cast=battle(group,one,c)
  const shorter=battle(group,two,{...c,seconds:c.seconds-0.25})
  near(cast.total,shorter.total*(c.seconds-0.25)/c.seconds)
  near(cast.ttk,shorter.ttk+0.25)
  assert.equal(cast.mode,2)
  assert.equal(cast.swapTime,0.25)
  assert.equal(battle(group,two,c).swapTime,0)
  assert.equal(battle(group,one,{...c,seconds:1,swapSeconds:2}).total,0)
  combo.steps[0].mode=1
  const result=simulateCombo(one,c,combo)
  assert.equal(result.swaps,1)
  assert.deepEqual(result.rows.map(s=>s.mode),[2,2])
  assert.ok(result.timeline.length>2&&result.timeline.every(s=>s.mode===2))
  assert.equal(result.timeline[0].start,0.25)
  const opened=selectPlan({},decode(encode(library)),{file:'测试',modified:''},'')
  const summary=context({combo:[{skill:1,mode:1}]},false,opened).summary
  assert.equal(summary.combo.steps[0].mode,2)
  const start=baseline(items,plan,c,group)
  near(assessSwap(start,{主手:5}).damage.to,cast.total)
  assert.equal(plan.skills.mode,1)
  assert.equal(combo.steps[0].mode,1)
  delete group.weaponSet
  assert.deepEqual(simulateCombo(one,c,combo).rows.map(r=>r.mode),[1,2])
  const planned=planTree(library,c,{mode:2,points:1,targets:[7741]},group)
  assert.equal(planned.skill.dps,b.total)
  assert.deepEqual(planned.routes[0].stage.route.ids,[59915,7741])
})

test('每个技能组分别自动切换武器和树，停用步骤不切组，精魂按组保留',()=>{
  const {library,plan,group}=sample()
  Object.assign(plan,splitTrees(plan))
  group.weaponSet=2
  const first={...group,weaponSet:1},aura={...link(skills.get(ids.banner)),weaponSet:2,override:20}
  const groups=plan.skills.groups=[group,first,aura]
  const steps=[group,first].map(g=>({...makeStep(groups,g),hold:false}))
  const c={...defaults,rounds:2,swapSeconds:0.1}
  const p=character(library)
  assert.equal(p.spirit.used,0)
  assert.equal(p.alternate().spirit.used,20)
  const result=simulateCombo(p,c,{enabled:true,steps})
  assert.deepEqual(result.timeline.slice(0,3).map(e=>e.mode),[2,1,2])
  assert.ok(result.rows[0].damage/result.rows[0].casts>result.rows[1].damage/result.rows[1].casts)
  steps[0].enabled=false
  assert.equal(simulateCombo(p,c,{enabled:true,steps}).swaps,0)
  const bad=JSON.parse(encode(library))
  bad.plans[0].skills.groups[0].weaponSet=3
  assert.throws(()=>decode(JSON.stringify(bad)))
  plan.weapon2={}
  assert.match(damagePreview(character(library),c,group).notice,/武器组 Ⅱ.*主手/)
})

test('旧配置首次换武器后两组分开，卸空不回退，复制、合并和删库重排都保留归属',()=>{
  const {library,plan,items}=sample()
  delete plan.weapon2
  const old=decode(encode(library)).plans[0]
  assert.deepEqual(gearFor(old,2),plan.gear)
  const split=withGear(old,equip(plan.gear,items,'主手',5),1)
  assert.deepEqual(split.weapon2,{主手:0,副手:4})
  const changed=withGear(split,{主手:1,副手:2},2)
  assert.deepEqual(changed.gear,{主手:5})
  assert.deepEqual(changed.weapon2,{主手:1,副手:2})
  assert.deepEqual(old.gear,plan.gear)
  const raw=encode({...library,plans:[changed]})
  assert.equal(JSON.parse(raw).version,7)
  const merged=merge({items:[item('项链')],plans:[{name:'已有',gear:{}}],active:0},decode(raw))
  assert.deepEqual(merged.plans[1].weapon2,{主手:2,副手:3})
  const next=removeItems(merged,new Set([1,2]))
  assert.deepEqual(next.plans[1].weapon2,{副手:1})
  const empty=removeItems(next,new Set([1]))
  assert.deepEqual(decode(encode(empty)).plans[1].weapon2,{})
  assert.equal(character(empty,1,2).hands.main,undefined)
  assert.equal(character(empty,1,1).hands.main.raw,items[5].raw)
  for(const bad of [{主手:0,副手:0},{左戒:3},{主手:5,副手:2},{主手:99},null,[]]){
    const broken=JSON.parse(raw)
    broken.plans[0].weapon2=bad
    assert.throws(()=>decode(JSON.stringify(broken)))
  }
})

test('新步骤沿用实际武器组，跨轮切换按组取面板，旧步骤仍回起手组',()=>{
  const {library,plan,group}=sample()
  const groups=plan.skills.groups
  const bound={...group,weaponSet:2}
  groups.push(bound)
  const free={...makeStep(groups,group),hold:false}
  const second={...makeStep(groups,bound),hold:false}
  const p=character(library),c={...defaults,rounds:2,swapSeconds:0.2,manaLimited:false}
  const run=steps=>simulateCombo(p,c,readCombo({enabled:true,steps},groups))
  const result=run([free,second,free])
  assert.deepEqual(result.timeline.map(e=>e.mode),[1,2,2,2,2,2])
  assert.equal(result.swaps,1)
  assert.equal(result.rows[0].mixed,true)
  const fixed=run([{...free,mode:1},second])
  near(result.rows[0].elapsed,(fixed.rows[0].elapsed+fixed.rows[1].elapsed)/2)
  near(result.rows[0].damage,(fixed.rows[0].damage+fixed.rows[1].damage)/2)
  const {followCurrent,...legacy}=free
  assert.deepEqual(run([second,legacy]).timeline.map(e=>e.mode),[2,1,2,1])
  assert.deepEqual(run([{...second,enabled:false},free]).timeline.map(e=>e.mode),[1,1])
})

test('连招按动作分别取攻速和伤害，共用时间，计入换组延迟并报告无效组',()=>{
  const {library,plan,group,combo,items}=sample()
  const p=character(library)
  const result=simulateCombo(p,{...defaults,rounds:2},combo)
  assert.deepEqual(result.timeline.slice(0,3).map(e=>e.mode),[1,2,1])
  assert.equal(result.swapTime,0)
  for(const r of result.rows){
    const solo=simulateCombo(character(library,0,r.mode),defaults,{enabled:true,steps:[combo.steps[0]]}).rows[0]
    near(r.damage/r.casts,solo.damage/solo.casts)
    near(r.elapsed/r.casts,solo.elapsed/solo.casts)
  }
  const delayed=simulateCombo(p,{...defaults,swapSeconds:0.5},combo)
  near(delayed.timeline[1].start-delayed.timeline[0].end,0.5)
  assert.ok(delayed.swaps>0&&delayed.dps<result.dps)
  assert.equal(readCombo(JSON.parse(JSON.stringify(combo)),[group]).steps[1].mode,2)
  const base=baseline(items,plan,defaults,group,0,1,combo)
  const trial=assessSwap(base,{主手:5,左戒:3})
  const mean=r=>r.damage/r.casts
  near(mean(trial.rotation.rows[1]),mean(result.rows[1]))
  assert.notEqual(mean(trial.rotation.rows[0]),mean(result.rows[0]))
  plan.weapon2={}
  plan.skills.groups.push(link(skills.get('ArcPlayer')))
  const invalid=simulateCombo(character(library),defaults,combo)
  assert.equal(invalid.dps,null)
  assert.match(invalid.error,/武器组 Ⅱ.*主手/)
  assert.equal(baseline(items,plan,defaults,group,0,2).dps,null)
})

test('助手指定组读取该组装备和天赋，连招覆盖与网页一致，覆写不影响另一组',()=>{
  const {library,items,plan,group,combo}=sample()
  const opened=selectPlan({mode:2},decode(encode(library)),{file:'测试',modified:''},'')
  const info=describeBuild(opened,true)
  assert.equal(info.gear.find(s=>s.slot==='主手').item,2)
  assert.deepEqual(info.weaponSets.map(w=>w.副手),[5,3])
  assert.equal(info.passives[0].active,true)
  const seq=combo.steps.map((s,i)=>({skill:1,mode:i+1,hold:s.hold}))
  const args=z.object(rotationScenario).parse({combo:seq,conditions:{swapSeconds:0.15}})
  const {summary}=context(args,false,opened)
  const steps=combo.steps.map((s,i)=>({...s,mode:i+1}))
  const result=baseline(items,plan,{...defaults,swapSeconds:0.15},group,0,2,{enabled:true,steps})
  near(summary.combo.dps,result.dps)
  assert.deepEqual(summary.combo.steps.map(s=>s.mode),[1,2])
})

test('WeGame 分别导入 Weapon2 和 Offhand2，后续未提供第二组时保留手填配置',()=>{
  const gear=(inventoryId,typeLine)=>({inventoryId,typeLine,baseType:typeLine,frameType:0,ilvl:10,properties:[{type:109,name:'单手剑'}]})
  const role={role_id:'test',name:'测试',class_name:'Duelist',level:20}
  const one=gear('Weapon','短剑'),two=gear('Weapon2','长剑'),off=gear('Offhand2','宽剑')
  const read={},a=convert({role,equipments:[one,two,off]},[],read)
  assert.deepEqual(a.plans[0].gear,{主手:0})
  assert.deepEqual(a.plans[0].weapon2,{主手:1,副手:2})
  const status={},b=convert({role,equipments:[one]},[],status)
  const synced=syncRole(a,b,status)
  assert.deepEqual(synced.library.plans[0].weapon2,a.plans[0].weapon2)
  assert.match(synced.notes.join(' '),/保留原主副手/)
})

test('离线成品切组换装、已穿戴保护、两组秒伤与连招步骤设置一致',async t=>{
  const {library,items,plan,group}=sample()
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://test.local/',runScripts:'outside-only'})
  t.after(()=>w.close())
  w.confirm=()=>true
  const d=w.document,get=s=>d.querySelector(s)
  const wait=async condition=>{
    for(let n=0;n<150;n++){
      if(condition())return
      await new Promise(resolve=>setTimeout(resolve,20))
    }
    assert.fail(String(condition))
  }
  const saved=()=>decode(w.localStorage.getItem(storageKey)).plans[0]
  const click=name=>[...d.querySelectorAll('button')].find(b=>b.textContent===name).click()
  const change=(selector,value)=>{
    const el=get(selector)
    el.value=String(value)
    el.dispatchEvent(new w.Event('change',{bubbles:true}))
  }
  w.localStorage.setItem(storageKey,encode(library))
  w.eval(get('script').textContent)
  await wait(()=>get('.weaponSets button'))
  get('.weaponSets button:nth-child(2)').click()
  await wait(()=>saved().skills.mode===2)
  assert.match(get('.slots button').textContent,/#2 /)
  assert.match(get('.slots button:nth-child(3)').textContent,/#3 /)
  click('批量删除')
  await wait(()=>get('.inventory input'))
  assert.equal(get('.inventory input').disabled,true)
  assert.equal(get('.inventory .row:nth-child(2) input').disabled,true)
  click('退出多选')
  await wait(()=>!get('.inventory input'))
  w.confirm=()=>false
  click('从武器组 Ⅰ 复制主副手')
  assert.deepEqual(saved().weapon2,plan.weapon2)
  w.confirm=()=>true
  click('从武器组 Ⅰ 复制主副手')
  await wait(()=>saved().weapon2.主手===0)
  assert.deepEqual(saved().weapon2,{主手:0,副手:4})
  assert.deepEqual(saved().gear,plan.gear)
  await wait(()=>get('.inventory button:nth-child(6)'))
  get('.inventory button:nth-child(6)').click()
  await wait(()=>get('.choice[data-slot=主手] button')?.textContent==='替换 · 主手')
  click('替换 · 主手')
  await wait(()=>saved().weapon2.主手===5)
  assert.deepEqual(saved().weapon2,{主手:5})
  assert.deepEqual(saved().gear,plan.gear)
  click('面板')
  await wait(()=>get('.setDamage b'))
  const shown=()=>[...d.querySelectorAll('.setDamage b')].map(b=>b.textContent)
  const expected=[1,2].map(mode=>baseline(items,{...plan,weapon2:{主手:5}},defaults,group,0,mode).dps.toFixed(2)+' 秒伤')
  assert.deepEqual(shown(),expected)
  assert.equal(get('.plans select[aria-label="当前武器组"]'),null)
  change('[aria-label="面板武器组"]',1)
  await wait(()=>get('.setDamage div[data-current=true] b')?.textContent===expected[0])
  assert.deepEqual(shown(),expected)
  click('战斗设置')
  await wait(()=>get('.monsterReport'))
  click('技能连招')
  const selector='[aria-label="第 1 步武器组"]'
  await wait(()=>get(selector))
  change(selector,2)
  await wait(()=>get('.comboLog')?.textContent.includes('Ⅱ · 浸血之刃'))
  assert.ok(get('[aria-label="每次切换武器组（秒）"]'))
  assert.equal(saved().skills.mode,1)
  const [savedCombo]=Object.values(JSON.parse(w.localStorage.getItem('pob.cn.combos.1')))
  assert.equal(savedCombo.steps[0].mode,2)
  click('技能')
  const binding='[aria-label="技能武器组"]'
  await wait(()=>get(binding))
  change(binding,1)
  await wait(()=>saved().skills.groups[0].weaponSet===1)
  click('战斗设置')
  await wait(()=>get(selector)?.disabled&&get(selector).value==='1')
  await wait(()=>get('.comboLog')?.textContent.includes('Ⅰ · 浸血之刃'))
  click('天赋树')
  const second='[aria-label="武器组 Ⅱ 天赋树"]'
  await wait(()=>get(second))
  assert.match(get(second).textContent,/1 点/)
  get(second).click()
  await wait(()=>saved().skills.mode===2&&get(second)?.getAttribute('aria-pressed')==='true')
  click('从武器组 Ⅰ复制天赋')
  await wait(()=>saved().route2?.ids.length===0)
  assert.deepEqual(saved().route.ids,[])
  click('撤销')
  await wait(()=>saved().route2?.ids[0]===59915)
  assert.deepEqual(saved().route.ids,[])
  assert.equal(saved().skills.groups[0].weaponSet,1)
})

test('校验技能属性使用实际施放组，另一组的属性不能补足缺口',()=>{
  const {plan,items,group,combo}=sample()
  plan.route=emptyRoute('Duelist')
  group.level=4
  plan.gear.主手=items.push(parseItem(items[0].raw+'\n+2 敏捷'))-1
  const check=()=>assessSwap(baseline(items,plan,defaults,group,0,1,combo),plan.gear)
  assert.deepEqual(check().issues,['武器组 Ⅱ · 浸血之刃需要敏捷 13，当前 11'])
  plan.weapon2.主手=items.push(parseItem(items[1].raw+'\n+2 敏捷'))-1
  assert.deepEqual(check().issues,[])
})

test('多面大师为每组提供一个免费专精，退回时同步移除',()=>{
  const start={...emptyRoute(),asc:'Duelist1'}
  const base=allocate(start,50042)
  assert.equal(counts(base).asc,2)
  const options=node(50042).links.filter(id=>node(id).parent===50042)
  assert.equal(options.length,7)
  for(const id of options)assert.equal(paths(base,0,true).distance.get(id),0)
  const first=allocate(start,49122)
  assert.equal(counts(first).asc,2)
  assert.throws(()=>allocate(first,32805))
  let pair=editTree(splitTrees({route:start}),1,first)
  assert.deepEqual(pair.route2.ids,base.ids)
  pair=editTree(pair,2,allocate(pair.route2,32805))
  checkTrees(readRoute(pair.route),readRoute(pair.route2))
  assert.ok(pair.route.ids.includes(49122))
  assert.ok(pair.route2.ids.includes(32805))
  pair=editTree(pair,1,refund(first,50042))
  assert.deepEqual(pair.route2.ids,[34463])
  assert.equal(counts(pair.route).asc,1)
})
