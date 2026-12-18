import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {defaults,withPassives} from '../src/battleRules.ts'
import {battle} from '../src/battle.ts'
import {character} from '../src/character.ts'
import {simulateCombo} from '../src/combo.ts'
import {dagger,makeStep,readCombo} from '../src/comboSteps.ts'
import {assessSwap,baseline} from '../src/assessment.ts'
import {previewHit} from '../src/damage.ts'
import {link,skills,skillRequirements} from '../src/gems.ts'
import {parseItem} from '../src/parser.ts'
import {allocate,emptyRoute} from '../src/passives.ts'
import {decode,encode,storageKey} from '../src/plans.ts'
import {battle as query} from '../assistant/combat.ts'

const {shroud,knives,blade,assault,viper,edge}=dagger
function fixture(ids=[blade,shroud,knives,assault,edge]){
  const l=decode(readFileSync('examples/双持测试.json','utf8'))
  const plan=l.plans[l.active]
  plan.route=emptyRoute('Shadow')
  plan.gear={主手:0,副手:1}
  for(const i of [0,1])l.items[i]=parseItem('物品类别: 匕首\n稀有度: 普通\n幻影短剑\n--------\n物理伤害: 40-40\n暴击率: 15.00%\n每秒攻击次数: 2.00\n--------\n物品等级: '+(50+i))
  const groups=ids.map(id=>({...link(skills.get(id)),level:11}))
  Object.assign(plan.skills,{level:50,spirit:60,groups})
  const byId=id=>groups.find(g=>g.id===id)
  const preset=()=>({enabled:true,steps:groups.filter(g=>g.id!==edge).map(g=>({
    ...makeStep(groups,g),repeat:g.id===knives?2:1,
    ...([assault,viper].includes(g.id)?{untilReady:shroud}:{})
  }))})
  const run=(options={},combo=preset(),p=character(l))=>simulateCombo(p,{...defaults,...options},combo,options.seconds?'window':'rounds')
  return {l,plan,groups,byId,preset,run}
}

test('通用冷却条件保留旧连招，重排或停用指定技能有提示',()=>{
  const {groups,preset,run}=fixture()
  const combo=preset()
  assert.deepEqual(combo.steps.map(s=>s.skill.id),[blade,shroud,knives,assault])
  assert.equal(combo.steps[2].repeat,2)
  assert.equal(combo.steps[3].untilReady,shroud)
  combo.steps[3].shadeHits=2
  const saved=readCombo(JSON.parse(JSON.stringify(combo)),groups)
  assert.equal(saved.steps[3].shadeHits,2)
  assert.equal(run({},saved).dps,run({},combo).dps)
  const legacy=structuredClone(combo)
  delete legacy.steps[3].untilReady
  legacy.steps[3].untilShroud=true
  assert.deepEqual(readCombo(legacy,groups),saved)
  assert.ok(query.inputSchema.safeParse({combo:[1,2,{skill:3,repeat:2},{skill:4,untilReady:2,shadeHits:2}]}).success)
  saved.steps[1].enabled=false
  assert.match(run({},saved).error,/前面.*幽影/)
  saved.steps.reverse()
  saved.steps[2].enabled=true
  assert.match(run({},saved).error,/前面.*幽影/)
  groups.push({...groups[3]})
  assert.match(run({},combo).error,/重新选择/)
})

test('匕首循环按幽影冷却结算，观察时间不能截断末击或改变换装结果',()=>{
  const {l,byId,preset}=fixture()
  byId(assault).supports=['SupportCrescendoPlayer']
  const combo=preset()
  for(const aps of [1.8,2.05]){
    l.items[1].attacksPerSecond=aps
    const simulate=seconds=>simulateCombo(character(l),{...defaults,seconds,rounds:10},combo,'cycles')
    const r=simulate(10)
    assert.equal(r.error,'')
    assert.equal(r.dps,simulate(11).dps)
    assert.equal(r.dps,simulate(60).dps)
    assert.deepEqual(r.rows.slice(0,3).map(row=>row.casts),[10,10,20])
    assert.ok(r.rows[3].casts>10)
    assert.equal(r.unfinished,'')
    assert.equal(r.timeline[0].round,3)
    assert.ok(r.timeline.some(e=>e.label.includes('追加末击')))
    assert.ok(r.actions>r.timeline.length)
    assert.equal(r.dps,r.damage/r.seconds)
  }
})

test('幽影只让下一次破潜攻击伏击，普通段接末击，渐入佳境多打一段末击，冲刺受数量限制',()=>{
  const {l,plan,byId,run,preset}=fixture()
  plan.route=allocate(plan.route,63064)
  const base=run()
  assert.equal(base.error,'')
  assert.equal(base.wait,0)
  assert.match(base.timeline[1].label,/进入潜行/)
  assert.match(base.timeline[4].label,/伏击.*末击.*冲刺 ×2/)
  assert.match(base.timeline[5].label,/第 1 击/)
  assert.match(base.timeline[6].label,/第 2 击/)
  assert.match(base.timeline[7].label,/末击.*冲刺 ×3/)
  const manual={ambush:true,stealth:true,stealthBroken:true,highAlert:true}
  assert.equal(run(manual,preset(),withPassives(character(l),{...defaults,...manual})).damage,base.damage)
  byId(assault).supports=['SupportCrescendoPlayer']
  const extra=run()
  assert.match(extra.timeline[5].label,/追加末击/)
  assert.doesNotMatch(extra.timeline[5].label,/伏击/)
  assert.equal(extra.timeline.filter(e=>e.round===1&&e.label.includes('伏击')).length,1)
  const one=preset()
  one.steps[3].shadeHits=1
  const limited=run({},one)
  assert.ok(limited.rows[3].damage<extra.rows[3].damage)
  assert.equal(limited.actions,extra.actions)
  assert.ok(limited.timeline.filter(e=>e.label.includes('末击')).every(e=>e.label.includes('冲刺 ×1')))
})

test('潜行匕首不直接击中，拔除时计入混沌抗性与爆炸，锯齿锋刃只加后续攻击',()=>{
  const {l,byId,run}=fixture()
  const common={evasion:0,armour:0,rounds:1}
  assert.equal(battle(byId(knives),character(l),defaults,1).base,undefined)
  const full=run(common)
  const before=run({...common,seconds:full.timeline[3].end})
  assert.equal(before.rows[2].damage,0)
  assert.equal(before.rows[3].casts,0)
  const first=run({...common,seconds:full.timeline[4].end})
  assert.ok(first.rows[2].damage>0)
  assert.equal(first.rows[2].damage,full.rows[2].damage)
  assert.equal(run({...common,chaos:50}).rows[2].damage,first.rows[2].damage/2)
  assert.ok(run({...common,'hits:EtherealKnivesPlayer':4}).rows[2].damage>first.rows[2].damage)
  assert.equal(run({...common,'hits:EtherealKnivesPlayer':100}).rows[2].damage,
    run({...common,'hits:EtherealKnivesPlayer':15}).rows[2].damage)
  byId(edge).enabled=false
  assert.equal(run({...common,seconds:full.timeline[4].end}).damage,first.damage)
  assert.ok(run(common).rows[3].damage<full.rows[3].damage)
})

test('幽影次数依次恢复，可用即回到开场，缺蓝与未完成动作仍受观察时间限制',()=>{
  const {byId,run,preset}=fixture()
  const sh=byId(shroud)
  sh.supports=['SupportCooldownRecoveryPlayer','SupportSecondWindPlayer','SupportConcealPlayer']
  const long=run({seconds:40})
  const actions=long.timeline.filter(e=>e.index===1)
  assert.match(actions[0].label,/黑暗 10/)
  assert.equal(long.timeline.filter(e=>e.round===1&&e.index===3).length,1)
  assert.ok(actions[1].start-actions[0].start<5)
  const paused=actions.slice(0,2).reduce((sum,a)=>{
    const exit=long.timeline.find(e=>e.round===a.round&&e.label.includes('伏击'))
    return sum+exit.end-a.end
  },0)
  const recovering=actions[2].start-actions[0].start-paused
  assert.ok(recovering>=9/1.3*2)
  assert.ok(recovering<9/1.3*2+1.2)
  assert.equal(long.wait,0)
  const limited=run({seconds:40,manaLimited:true})
  assert.ok(limited.wait>0&&limited.actions<long.actions&&limited.mana>=0)
  const fixed=preset()
  delete fixed.steps[3].untilReady
  assert.ok(run({seconds:40},fixed).wait>0)
})

test('刷图可假设击杀后恢复幽影，早期蝮蛇打击与虚空匕首均可用',()=>{
  const {groups,run,byId}=fixture()
  const clear={enabled:true,steps:[shroud,knives,blade].map(id=>makeStep(groups,byId(id)))}
  clear.steps[0].resetOnKill=true
  assert.match(run({rounds:3},clear).timeline[2].label,/伏击.*击杀重置/)
  assert.equal(run({rounds:3},clear).wait,0)
  clear.steps[0].resetOnKill=false
  assert.ok(run({rounds:3},clear).wait>0)
  for(const early of [[shroud,knives,viper],[blade,shroud,knives,viper]]){
    const f=fixture(early)
    assert.deepEqual(f.preset().steps.map(s=>s.skill.id),early)
    assert.ok(f.run().timeline.some(e=>e.label.includes('伏击 + 剧毒爆发')))
    assert.ok(f.run().dps>0)
  }
})

test('离线战斗设置只显示通用编排，手动添加技能并按冷却重复，保留拔除与末击',async t=>{
  const {l,plan,run}=fixture()
  plan.route=allocate(plan.route,63064)
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://test.local/#monster',runScripts:'outside-only'})
  t.after(()=>w.close())
  const raw=encode(l)
  w.localStorage.setItem(storageKey,raw)
  const d=w.document,find=s=>d.querySelector(s)
  const button=name=>[...d.querySelectorAll('button')].find(b=>b.textContent===name)
  async function wait(check){
    for(let i=0;i<120;i++){if(check())return;await new Promise(r=>setTimeout(r,25))}
    assert.fail(String(check))
  }
  w.eval(find('script').textContent)
  await wait(()=>button('技能连招'))
  button('技能连招').click()
  await wait(()=>find('.comboEdit'))
  assert.doesNotMatch(find('.comboEdit').textContent,/匕首开荒|14–51|先铺穿刺|首领即将位移/)
  const select=(field,value)=>{
    field.value=value
    field.dispatchEvent(new w.Event('change',{bubbles:true}))
  }
  for(const index of [1,2,3]){
    select(find('[aria-label="添加技能或增减益"]'),String(index))
    await wait(()=>d.querySelectorAll('.comboStep').length===index+1)
  }
  const repeat=find('[aria-label="第 4 步重复方式"]')
  assert.equal(find('[aria-label="第 1 步重复方式"]'),null)
  assert.match(repeat.textContent,/直到幽影可用/)
  const count=d.querySelectorAll('.comboStep')[2].querySelector('input[type=number]')
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(count,'2')
  count.dispatchEvent(new w.Event('input',{bubbles:true}))
  await wait(()=>find('.comboLog')?.textContent.includes('拔除 2'))
  select(repeat,shroud)
  await wait(()=>find('.monsterNumbers strong').textContent===run().dps.toFixed(2))
  assert.ok(find('.comboLog').textContent.includes('伏击 · 末击'))
  assert.equal(find('.monsterNumbers strong').textContent,run().dps.toFixed(2))
  assert.equal(d.querySelectorAll('.comboStep').length,4)
  assert.ok(find('[data-condition="ambush"]').textContent.includes('随连招判断'))
  const saved=JSON.parse(w.localStorage.getItem('pob.cn.combos.1'))
  assert.equal(Object.values(saved)[0].steps[3].untilReady,shroud)
  button('单技能').click()
  await wait(()=>!find('.comboEdit'))
  assert.ok(find('[data-condition="ambush"] input'))
  assert.deepEqual(JSON.parse(w.localStorage.getItem(storageKey)),JSON.parse(raw))
})

test('技能基础等级按三维权重校验，低等级双属性与单属性及非等分需求都可表示',()=>{
  const req=(id,level)=>skillRequirements(skills.get(id),level).map(r=>[r.name,r.value])
  assert.equal([...skills.values()].filter(s=>s.attributes.reduce((a,b)=>a+b)===100).length,290)
  assert.deepEqual(req(shroud,1),[['敏捷',4],['智慧',4]])
  assert.deepEqual(req(shroud,2),[['敏捷',7],['智慧',7]])
  assert.deepEqual(req(blade,20),[['敏捷',86],['智慧',86]])
  assert.deepEqual(req([...skills.values()].find(s=>s.path==='Time_of_Need').id,20),[['力量',122],['智慧',48]])
  for(const s of skills.values())if(s.hits)
    s.hits.forEach((hit,i)=>assert.deepEqual(req(s.id,i+s.tier),[['智慧',hit[2]]]))
})

test('双面诡诈需要完整组合，副手为空或塔盾都不能作为招架盾',()=>{
  const {l,plan,groups:[g]}=fixture(['DuplicityPlayer'])
  plan.gear.项链=l.items.push(parseItem('物品类别: 项链\n稀有度: 稀有\n测试项链\n项链\n--------\n+35 敏捷\n+35 智慧'))-1
  for(const [off,ok] of [['匕首',true],['',false],['塔盾',false],['轻盾',true]]){
    if(!off)delete plan.gear.副手
    else if(off!=='匕首')plan.gear.副手=l.items.push(parseItem('物品类别: '+off+'\n稀有度: 普通\n测试'+off))-1
    const start=baseline(l.items,plan,defaults,g)
    const result=assessSwap(start,plan.gear)
    assert.equal(start.dps>0,ok)
    if(ok)assert.deepEqual(result.issues,[])
    else assert.match(result.issues.join(''),/招架盾/)
  }
})

test('蝮蛇打击单技能和稳定连招使用相同中毒与混沌抗性，单持一层、双持两层',()=>{
  const {l,plan,groups:[g]}=fixture([viper])
  const combo={enabled:true,steps:[makeStep([g],g)]}
  for(const dual of [true,false]){
    if(!dual)delete plan.gear.副手
    const p=character(l)
    for(const chaos of [0,75]){
      const c={...defaults,evasion:0,armour:0,chaos,rounds:100}
      const solo=battle(g,p,c),cycle=simulateCombo(p,c,combo,'cycles')
      assert.ok(Math.abs(solo.total-cycle.dps)<1e-8)
      assert.ok(Math.abs(solo.poison-solo.base.direct/solo.base.use.rate*0.2*2.2*(1-chaos/100))<1e-8)
      assert.equal(solo.total,solo.base.direct+solo.poison)
    }
  }
})

test('不需要额外的高度戒备天赋，传奇目标免疫致盲期间也不吃手动增伤',()=>{
  const {plan,run}=fixture([shroud,blade])
  plan.route=allocate(plan.route,61373)
  function damage(grade,enemyBlinded){
    return run({rounds:1,evasion:0,armour:0,grade,enemyBlinded}).rows[1].damage
  }
  assert.equal(damage(3,true),damage(3,false))
  assert.ok(damage(0,true)>damage(0,false))
})

test('潜行冻结冷却，直到恢复的步骤不能在保留潜行时永久等待',()=>{
  const {preset,run}=fixture([shroud,knives,blade])
  const c=preset(),r=run({rounds:2},c)
  const [first,,,exit,next]=r.timeline
  assert.ok(Math.abs(next.start-(9+exit.end-first.end))<1e-8)
  c.steps[1].untilReady=shroud
  assert.match(run({},c).error,/潜行期间冷却暂停/)
  c.steps=[c.steps[0]]
  assert.match(run({rounds:2},c).error,/潜行期间冷却暂停/)
})

test('品质的额外混沌和额外冰霜分别使用转换前的全部与物理伤害',()=>{
  for(const [id,type] of [[blade,'混沌'],['GlacialCascadePlayer','冰霜']]){
    const {l,plan,groups:[g]}=fixture([id])
    if(type==='冰霜'){
      l.items[0]=parseItem(l.items[0].raw.replace('匕首','节杖').replace('幻影短剑','测试节杖'))
      delete plan.gear.副手
    }
    const ranges=quality=>Object.fromEntries(previewHit({...g,quality},character(l)).hands[0].ranges.map(r=>[r.element,r.min]))
    const base=ranges(0),q20=ranges(20)
    assert.equal(q20.物理,base.物理)
    assert.equal(q20[type]-(base[type]??0),type==='混沌'?9:6)
  }
})
