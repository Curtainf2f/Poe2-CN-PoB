import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {conditions} from '../assistant/combat.ts'
import {decode,encode,storageKey} from '../src/plans.ts'
import {allocate,bonuses,emptyRoute,passiveAdjustment,refund,replacements,tree} from '../src/passives.ts'
import {passiveLabels,passiveValue} from '../src/passiveConditions.ts'
import {character} from '../src/character.ts'
import {defaults,readConditions,supplies,withPassives} from '../src/battleRules.ts'
import {battle} from '../src/battle.ts'
import {simulateCombo} from '../src/combo.ts'
import {defaultCombo} from '../src/comboSteps.ts'
import {baseline,assessPlan} from '../src/assessment.ts'
import {link,skills} from '../src/gems.ts'
import {parseItem} from '../src/parser.ts'
import {previewHit} from '../src/damage.ts'

function example(){
  const l=decode(readFileSync('examples/双持测试.json','utf8'))
  return {l,plan:l.plans[l.active],g:l.plans[l.active].skills.groups[5]}
}
// Exercise the exact stats without adding incidental travel nodes. The UI and
// save tests below use full connected paths.
function profile(...ids){
  const {l,plan,g}=example()
  plan.route={...emptyRoute('Shadow'),ids}
  const p=character(l),run=(patch={},group=g)=>battle(group,p,{...defaults,...patch}).base
  return {p,run,plan,l,g}
}
const near=(n,want)=>assert.ok(Math.abs(n-want)<1e-7,n+' vs '+want)

test('暗夜之刃普通打击按国服双匕首样本计算满血面板',()=>{
  const {p}=profile(56453)
  const g={...link(skills.get('BladeOfNightPlayer')),level:12,supports:['SupportAddedLightningDamagePlayer']}
  p.skillStats=new Map([['攻击伤害%',157],['物理伤害%',20],['暴击伤害加成%',30],['攻击速度%',3],['技能速度%',16]])
  // Fold flat attack additions into each hand for this panel fixture.
  p.equipment.added=[]
  Object.assign(p.hands.main,{category:'匕首',attacksPerSecond:1.7,criticalChance:15,
    damage:{物理:{min:57,max:132},火焰:{min:9,max:15},冰霜:{min:15,max:17}}})
  Object.assign(p.hands.off,{category:'匕首',attacksPerSecond:1.8,criticalChance:16,
    damage:{物理:{min:52,max:101},火焰:{min:9,max:15}}})
  const h=previewHit(g,withPassives(p,{...defaults,fullLife:true}))
  assert.deepEqual([h.average,h.rate,h.dps],[528.26,2.17,1146.32])
  assert.equal(previewHit(g,p).dps,995.88)
})

test('来自暗影按职业替换，潜行、脱离和伏击分开，伏击仅影响攻击',()=>{
  const {p,g,run}=profile(63064,13724,25226,27955,535)
  const base=run(),single=previewHit(g,p)
  assert.equal(p.conditional.filter(e=>e.key==='ambush').length,4)
  assert.equal(run({stealth:true}).total,base.total)
  near(supplies(p,{...defaults,stealth:true}).regen,supplies(p,defaults).regen*1.2)
  const moving=withPassives(p,{...defaults,stealth:true})
  assert.equal(moving.movement.increased,p.movement.increased+14)
  const a=withPassives(p,{...defaults,stealthBroken:true})
  assert.ok(a.rows.find(r=>r.name==='闪避值').value>p.rows.find(r=>r.name==='闪避值').value)
  const hit=run({ambush:true}).hit
  assert.equal(hit.increased,base.hit.increased+60)
  near(hit.hands[0].criticalBonus,base.hit.hands[0].criticalBonus+40)
  const spell=link(skills.get('ArcPlayer'))
  assert.equal(run({ambush:true},spell).total,run({},spell).total)
  assert.deepEqual(previewHit(g,p),single)
  assert.deepEqual(bonuses({...p.route,role:'Monk',ids:[63064]},1,p.hands).conditional.map(e=>e.key),['fullLife'])
})

test('高度戒备、低血、满血与弱点分别计入，暴击伤害加成相加，冷启动和武器组隔离',()=>{
  const {l,plan,p,g,run}=profile(44914,61601,30456,56453,36479,32721)
  const base=run(),alert=run({highAlert:true,enemyLowLife:true})
  assert.equal(alert.hit.increased,base.hit.increased+30)
  near(alert.hit.hands[0].criticalBonus,base.hit.hands[0].criticalBonus+50)
  assert.equal(run({highAlert:true,enemyBlinded:true}).blind,0)
  assert.equal(run({enemyBlinded:true}).blind,1)
  assert.equal(run({fullLife:true,impale8s:true,ailment8s:true}).hit.increased,base.hit.increased+72)
  assert.equal(run({lowLife:true}).hit.increased,base.hit.increased+60)
  assert.equal(withPassives(p,{...defaults,fullLife:true}).skillStats.get('闪避值%'),50)
  assert.equal(withPassives(p,{...defaults,highAlert:true}).skillStats.get('闪避值%'),undefined)
  plan.gear.魔力药剂=l.items.push(parseItem('物品类别: 魔力药剂\n稀有度: 普通\n魔力药剂\n--------\n2.50 秒内回复 140 魔力\n每次使用会从 70 充能次数中消耗 10 次\n目前有 70 充能次数'))-1
  const supply=c=>supplies(character(l),{...defaults,...c}).rows.find(r=>!r.charm)
  near(supply({highAlert:true}).gain,supply({}).gain)
  near(supply({highAlert:true,kills:2}).gain-supply({kills:2}).gain,2.4)
  plan.route.weapons={44914:2,61601:2}
  const other=character(l)
  assert.equal(other.conditional.some(e=>e.key==='highAlert'),false)
  // The talent is set-specific. The monster's blind immunity is not.
  const unbuffed=battle(g,other).base,immune=battle(g,other,{...defaults,highAlert:true}).base
  assert.equal(immune.hit.increased,unbuffed.hit.increased)
  assert.equal(immune.hit.hands[0].criticalBonus,unbuffed.hit.hands[0].criticalBonus)
  assert.ok(unbuffed.blind>0)
  assert.equal(immune.blind,0)
  assert.equal(run().total,base.total)
})

test('近期击杀、按层数封顶、额外元素伤害、距离和就绪条件按技能计算',()=>{
  const {p,run,plan}=profile(59263,27290,17340,49819,63400,49618,2511,11886,15606)
  const a=withPassives(p,{...defaults,killsRecently:100,darkness8s:55,recent:true})
  assert.equal(a.skillStats.get('攻击速度%')-(p.skillStats.get('攻击速度%')??0),28)
  assert.equal(a.skillStats.get('剑类范围效果%'),30)
  assert.equal(a.skillStats.get('混沌伤害%'),30)
  assert.ok(run({enemyChilled:true}).total>run().total)
  assert.equal(run({distance:2}).hit.stunInc-run({distance:2.1}).hit.stunInc,40)
  assert.equal(run({glory6s:30}).hit.increased-run().hit.increased,60)
  const charged=plan.skills.groups[2]
  near(run({stance:1,broken:true},charged).hit.hands[0].criticalBonus,run({},charged).hit.hands[0].criticalBonus+90)
  near(run({stance:1}).hit.hands[0].criticalBonus,run().hit.hands[0].criticalBonus)
  assert.ok(conditions({conditions:{killsRecently:2}}).killsRecently===2)
  assert.throws(()=>conditions({conditions:{killsRecently:-1}}),/战斗条件/)
  assert.throws(()=>conditions({conditions:{lowLife:true,fullLife:true}}),/不能同时/)
  assert.equal(conditions({conditions:{lowLife:true}},{...defaults,fullLife:true}).fullLife,false)
})

test('单技能和连招沿用相同天赋条件，试穿与重复计算不重复叠加，手填仅跟随未计入节点',()=>{
  const {l,p,plan,g,run}=profile(44914,63064,20677)
  const c={...defaults,highAlert:true,ambush:true}
  const combo=defaultCombo(plan.skills.groups)
  assert.ok(simulateCombo(p,c,combo).dps>simulateCombo(p,defaults,combo).dps)
  const start=baseline(l.items,plan,c,g)
  near(start.dps,run(c).total)
  near(battle(g,start.before,defaults).total,run().total)
  near(assessPlan(start,plan).damage.to,start.dps)
  const key=passiveAdjustment(p.route,20677)
  const manual=readConditions({[key]:30})
  near(run(manual).hit.more,run().hit.more*1.3)
  assert.equal(readConditions({[key]:900})[key],undefined)
  const clean=profile(44914)
  assert.equal(clean.run(manual).total,clean.run().total)
})

test('自动换算属性与天赋条件同时生效，禁用的条件不改变基础属性',()=>{
  const {p,run}=profile(50392,16618,31172,56616,36479,8248)
  const row=k=>p.rows.find(r=>r.name===k).value
  assert.equal(p.totals.get('伤害%'),Math.floor(row('力量')/15)+2*Math.floor(Math.min(row('力量'),row('敏捷'),row('智慧'))/5))
  assert.equal(p.totals.get('攻击速度%'),Math.min(12,Math.floor(row('敏捷')/20)))
  near(withPassives(p,{...defaults,lowLife:true}).regen-p.regen,row('生命上限')*0.015)
  near(run().bleedSeconds,profile().run().bleedSeconds*1.2)
  assert.equal(run({impale8s:true,ailment8s:true}).hit.increased-run().hit.increased,32)
})

test('遍历完整天赋树、职业替换、分支选项和武器条件，所有登记的条件都对应实际效果',()=>{
  const found=new Set(),hands={dual:false,oneHand:true,twoHand:false}
  const variants=[...tree.values()].map(n=>['Ranger',n.id,n])
  for(const [role,entries] of Object.entries(replacements)){
    for(const [id,n] of Object.entries(entries))variants.push([role,+id,n])
  }
  for(const [role,id,n] of variants){
    for(const option of n.options??[null]){
      const route={...emptyRoute(role==='Witch3b'?'Witch':role),asc:role==='Witch3b'?role:'',ids:[id],choices:option?{[id]:option.id}:{}}
      for(const category of ['单手剑','战弩','战矛','单手锤']){
        const {conditional}=bonuses(route,1,{...hands,main:{category}})
        for(const e of conditional){
          found.add(e.key)
          const c={...defaults,distance:e.key==='far6m'?7:0,exposeFire:true,[e.key]:e.min??1,...e.also?{[e.also]:true}:{}}
          assert.equal(passiveValue(e,c),e.value,n.name)
        }
      }
    }
  }
  const {l,plan}=example()
  plan.gear.主手=l.items.push(parseItem('物品类别: 单手剑\n稀有度: 传奇\n短剑\n--------\n若你在过去20秒内曾达到低血，则仍被视为处于低血\n伤害在低血时提高100%'))-1
  plan.gear.鞋子=l.items.push(parseItem('物品类别: 鞋子\n稀有度: 传奇\n鞋子\n--------\n敌人进入在场范围时使流血效果变为恶性'))-1
  for(const e of character(l).conditional.filter(e=>e.slot)){
    const key=e.afterLowLife?'lowLife20s':e.key
    assert.equal(passiveValue(e,{...defaults,[key]:true}),e.value)
    found.add(key)
  }
  assert.deepEqual([...found].sort(),Object.keys(passiveLabels).sort())
})

test('离线战斗设置仅显示当前天赋，按条件合并，切换、保存、还原及退点后不残留加成',async t=>{
  const {l,plan}=example()
  let route=emptyRoute('Shadow')
  for(const id of [63064,56453,44914,36479])route=allocate(route,id)
  plan.route=route
  const raw=encode(l)
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://test.local/#monster',runScripts:'outside-only'})
  t.after(()=>w.close())
  w.localStorage.setItem(storageKey,raw)
  const d=w.document,find=s=>d.querySelector(s),toggle=key=>find('[data-condition="'+key+'"] input')
  const saved=()=>JSON.parse(w.localStorage.getItem('pob.cn.battle.1')||'{}')
  async function wait(check){
    for(let i=0;i<120;i++){if(check())return;await new Promise(r=>setTimeout(r,25))}
    assert.fail(String(check))
  }
  w.eval(find('script').textContent)
  await wait(()=>toggle('highAlert'))
  assert.equal(d.querySelectorAll('[data-condition="ambush"]').length,1)
  assert.ok(toggle('stealth')&&toggle('stealthBroken')&&toggle('impale8s')&&toggle('ailment8s'))
  assert.equal(toggle('enemyLowLife'),null)
  assert.equal(toggle('highAlert').checked,false)
  const dps=()=>+find('.monsterNumbers strong').textContent
  const base=dps()
  toggle('highAlert').click()
  await wait(()=>saved().highAlert&&dps()>base)
  toggle('lowLife').click()
  await wait(()=>saved().lowLife)
  toggle('fullLife').click()
  await wait(()=>saved().fullLife&&!toggle('lowLife').checked)
  const tab=name=>[...d.querySelectorAll('button')].find(b=>b.textContent===name).click()
  tab('技能')
  await wait(()=>find('.gemRow'))
  const expected=previewHit(plan.skills.groups[0],character(l)).dps.toFixed(2)
  const conditioned=previewHit(plan.skills.groups[0],withPassives(character(l),{...defaults,...saved()})).dps.toFixed(2)
  assert.notEqual(expected,conditioned)
  const row=find('.gemRow')
  assert.ok(row.textContent.includes(expected))
  row.click()
  await wait(()=>find('.hitCard')?.textContent.includes(expected))
  tab('战斗设置')
  await wait(()=>toggle('fullLife'))
  const stored=decode(encode({...l,conditions:saved()}))
  assert.equal(stored.conditions.highAlert,true)
  const reverted=refund(route,44914)
  const after=character({items:l.items,plans:[{...plan,route:reverted}],active:0})
  assert.ok(!after.conditional.some(e=>e.key==='highAlert'))
  const reset=[...d.querySelectorAll('button')].find(b=>b.textContent==='恢复默认')
  reset.click()
  await wait(()=>!toggle('highAlert').checked&&dps()===base)
  assert.equal(w.localStorage.getItem(storageKey),raw)
})
