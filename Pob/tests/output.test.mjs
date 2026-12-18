import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {character} from '../src/character.ts'
import {defaults,ids,buffed,rageBonus} from '../src/battleRules.ts'
import {battle} from '../src/battle.ts'
import {encounter} from '../src/encounter.ts'
import {simulateCombo} from '../src/combo.ts'
import {defaultCombo,makeStep} from '../src/comboSteps.ts'
import {decode,encode,storageKey} from '../src/plans.ts'
import {parseItem} from '../src/parser.ts'
import {emptyLoadout,link,skills} from '../src/gems.ts'
import {allocate,emptyRoute} from '../src/passives.ts'
import {previewHit} from '../src/damage.ts'
import {baseline,assessSwap} from '../src/assessment.ts'
import {equipmentGains} from '../src/monsterGains.ts'
import {planTree,previewStep} from '../src/treePlanning.ts'
import {measures,rate,ratingDefaults} from '../src/rating.ts'
import {outputGain} from '../src/output.ts'
import {conditions,gains} from '../assistant/combat.ts'
import {links} from '../assistant/supports.ts'

const file='Pob/examples/双持测试.json'
function fixture(){
  const library=decode(readFileSync('examples/双持测试.json','utf8'))
  const plan=library.plans[library.active],groups=plan.skills.groups
  const p=character(library),combo=defaultCombo(groups)
  const run=(patch={},profile=p,steps=combo)=>simulateCombo(profile,{...defaults,...patch},steps)
  return {library,plan,p,groups,combo,run,sand:groups[5],charged:groups[2]}
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b)
const query=(tool,opts)=>tool.run(tool.inputSchema.parse({file,...opts}))

test('简化模式跳过重复战旗与威吓步骤，固定效果只计一次，需启用对应技能且满足精魂',()=>{
  const {run,combo,groups,p,sand}=fixture()
  const onlyAttacks={enabled:true,steps:[combo.steps[0],combo.steps[2]]}
  const original=structuredClone(combo)
  const off=run(),flag=run({banner:2}),cry=run({intimidate:true}),both={banner:2,intimidate:true}
  near(off.dps,run({glory:100},p,onlyAttacks).dps)
  near(run(both).dps,run(both,p,onlyAttacks).dps)
  assert.ok(flag.dps>off.dps&&cry.dps>off.dps&&run(both).dps>flag.dps)
  assert.ok(run({intimidate:true,empowered:50}).dps>cry.dps)
  assert.deepEqual(run(both).rows.filter(r=>r.enabled).map(r=>r.group),[6,3])
  const disabled={...p,loadout:{...p.loadout,groups:groups.map(g=>[ids.cry,ids.banner].includes(g.id)?{...g,enabled:false}:g)}}
  near(run(both,disabled).dps,off.dps)
  near(battle(sand,disabled,{...defaults,...both}).total,battle(sand,p).total)
  near(run({banner:2},{...p,spirit:{...p.spirit,left:-1}}).dps,off.dps)
  assert.ok(run({simple:false,glory:100}).rows[3].casts>0)
  const cryFirst={...p,loadout:{...p.loadout,groups:[groups[3],sand]}}
  assert.equal(encounter(cryFirst,defaults).active.g.id,ids.sand)
  assert.equal(encounter(cryFirst,{...defaults,simple:false}).active.g.id,ids.cry)
  assert.deepEqual(combo,original)
})

test('固定怒火与战旗独立相乘，不改法术和原始面板，威吓只附加一次承伤',()=>{
  const {p,sand,run}=fixture()
  const c={...defaults,banner:2,rageEnabled:true,rage:15}
  near(1+buffed(p,c,{damage:25,speed:25,accuracy:50}).skillStats.get('攻击伤害总增%')/100,1.15*1.25)
  assert.ok(run(c).dps>run({banner:2}).dps)
  near(run({rageEnabled:false,rage:30}).dps,run({rageEnabled:true,rage:0}).dps)
  const spell=link(skills.get('ArcPlayer'))
  near(battle(spell,p,c).total,battle(spell,p).total)
  assert.equal(battle(spell,p,c).area,null)
  assert.equal(p.skillStats.has('攻击伤害总增%'),false)
  const struck=battle(sand,p,{...defaults,intimidate:true})
  assert.ok(struck.total>battle(sand,p).total)
  assert.equal(struck.base.breakdown.has('震波'),false)
  assert.ok(battle(sand,p,{...defaults,intimidate:true,empowered:50}).base.breakdown.has('震波'))
})

test('盛怒依赖怒火和精魂，撕裂冲刺间隔不能绕过冷却，冲刺保留就绪',()=>{
  const {p,groups,run,combo}=fixture()
  const dash=link(skills.get(ids.dash)),berserk=link(skills.get(ids.berserk))
  const extra={...p,spirit:{...p.spirit,left:10},loadout:{...p.loadout,groups:[...groups,dash,berserk]}}
  const c={...defaults,rageEnabled:true,rage:20,berserk:true}
  near(rageBonus(p,c),20)
  near(rageBonus(extra,c),30.6)
  near(rageBonus({...extra,spirit:{...p.spirit,left:-1}},c),20)
  near(rageBonus(extra,{...c,rageEnabled:false}),0)
  near(battle(dash,extra,{...c,dashInterval:1}).total,battle(dash,extra,c).total)
  assert.ok(battle(dash,extra,{...c,dashInterval:7}).total<battle(dash,extra,c).total)
  const steps=[combo.steps[0],makeStep(extra.loadout.groups,dash),combo.steps[2]]
  const r=run({},extra,{enabled:true,steps})
  assert.ok(r.rows[2].spins>0)
  assert.equal(r.rows[2].spins,r.rows[2].casts)
})

test('范围计入天赋、装备和专属辅助，集中只强化范围击中，连招按实际施放计权',()=>{
  const {p,sand,run,charged}=fixture()
  const big={...sand,supports:['SupportMagnifiedAreaPlayer']}
  const small={...sand,supports:['SupportConcentratedAreaPlayer']}
  near(battle(big,p).area,1.35)
  near(battle(small,p).area,0.5)
  assert.ok(battle(small,p).total>battle(sand,p).total)
  const projectile={...charged,supports:small.supports}
  near(battle(projectile,p,defaults,1).base.breakdown.get('投射物').damage,
    battle(charged,p,defaults,1).base.breakdown.get('投射物').damage)
  const groups=p.loadout.groups.map(g=>g===sand?big:g)
  const next=run({},{...p,loadout:{...p.loadout,groups}})
  near(next.area,(1.35*next.rows[0].casts+next.rows[2].casts)/(next.rows[0].casts+next.rows[2].casts))
  assert.equal(outputGain(20,10,25),17.5)
  assert.equal(outputGain(-20,10,100),10)
  assert.equal(outputGain(-20,10,0),-20)
  assert.equal(outputGain(20,null,50),20)
  assert.equal(outputGain(20,null,100),null)
})

test('仅增加效果区域时，装备、移除词条和天赋规划按同一配比评分',()=>{
  const {library,plan,p,sand,combo}=fixture()
  const gloves=parseItem('物品类别: 手套\n稀有度: 稀有\n测试\n--------\n{ 显式词缀 }\n攻击技能的效果区域提高 15%\n效果区域提高 10%')
  const start=baseline(library.items,plan,defaults,sand,0,undefined,combo)
  const gear={...plan.gear,手套:library.items.push(gloves)-1}
  const result=assessSwap(start,gear)
  const weights={...ratingDefaults,dps:100,area:40,mappingShare:0,defence:0,travel:0}
  const metrics=(profile,slots)=>measures(profile,slots,library.items,start.target.level,weights)
  const rating=rate(metrics(p,plan.gear),metrics(result.after,gear),result,weights)
  near(rating.dps,0)
  near(rating.area,25)
  near(rating.score,10)
  const tree=planTree(library,defaults,{points:10,targets:[5920],goal:'damage',weights,combo})
  const candidate=tree.routes[0]
  assert.ok(candidate.full.damage.area.percent>0)
  assert.equal(candidate.full.damage.index,-1)
  near(candidate.score,candidate.stage.damage.percent*.6+candidate.stage.damage.area.percent*.4)
  const step=previewStep(library,defaults,candidate,1,0)
  assert.equal(step.damage.index,-1)
  plan.gear=gear
  const sim=battle(sand,result.after)
  const rows=equipmentGains(library,sand,result.after,defaults,0,sim,{combo,areaWeight:40}).rows
  const area=rows.find(r=>r.label.includes('攻击技能的效果区域'))
  near(area.output,40*(1.25/1.1-1))
})

test('助手可指定范围权重和连招，拒绝无效手填，停用后额外效果消失',()=>{
  const {p,sand}=fixture()
  const opts={skill:'沙暴斩',query:'范围',weights:{area:100}}
  const rows=query(links,opts).rows
  assert.equal(rows[0].name,'范围扩大 II')
  near(rows[0].output,45)
  assert.equal(query(links,{...opts,weights:{area:0}}).rows[0].name,'范围集中')
  const trials=query(gains,{combo:true,weights:{area:100}}).rows
  near(trials[0].output,10)
  assert.equal(trials[0].label,'效果区域 +10%')
  for(const bad of [{rage:-1},{rage:3.5},{rage:101},{empowered:101},{'hits:ArcPlayer':0},{'area:bogus':10}])
    assert.throws(()=>conditions({conditions:bad}),/战斗条件/)
  const spell=link(skills.get('ArcPlayer')),c=conditions({conditions:{'area:ArcPlayer':20,'hits:ArcPlayer':2}})
  const extra={...p,loadout:{...p.loadout,groups:[...p.loadout.groups,spell]}}
  near(battle(sand,extra,c).area,1.2)
  near(battle(spell,extra,c).base.attempts,2*battle(spell,extra).base.attempts)
  spell.enabled=false
  near(battle(sand,extra,c).area,1)
})

test('技能列表和详情只取常驻属性，移动、用药和怒火仍计入实战',async t=>{
  const bow=parseItem(['物品类别: 战弩','稀有度: 稀有','样本','穿刺战弩','--------','物理伤害: 29-104',
    '火焰伤害: 30-50','暴击率: 8.50%','每秒攻击次数: 1.55','装填时间: 0.85'].join('\n'))
  const g={...link(skills.get('IncendiaryShotAmmoPlayer')),level:16}
  const route=[17077,38895,32932].reduce((r,id)=>allocate(r,id),emptyRoute())
  const plan={name:'面板',gear:{主手:0},route,
    skills:{...emptyLoadout(),level:68,groups:[g]}}
  const conditions={...defaults,playerMoving:true,flask8s:true,rageEnabled:true,rage:30}
  const library={items:[bow],active:0,plans:[plan],conditions}
  const p=character(library),average=previewHit(g,p).average.toFixed(2)
  const sim=battle(g,p,conditions)
  assert.ok(sim.total>battle(g,p,defaults).total)
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test/#skills',runScripts:'outside-only'})
  t.after(()=>w.close())
  w.localStorage.setItem(storageKey,encode(library))
  const find=s=>w.document.querySelector(s)
  w.eval(find('script').textContent)
  for(let i=0;i<100&&!find('.battleMetrics');i++)await new Promise(resolve=>setTimeout(resolve,25))
  assert.equal(find('.skillSummary')?.textContent,'平均击中 '+average)
  assert.ok(find('.hitCard .breakdown')?.textContent.includes('每次击中平均伤害'+average))
  assert.equal(find('.battleMetrics strong')?.textContent,sim.total.toFixed(2))
})

test('详细弩连招只显示碎片命中和已有的手动调整',async t=>{
  const {library,plan}=fixture()
  plan.skills.groups=['IncendiaryShotAmmoPlayer','OilGrenadePlayer','RapidShotAmmoPlayer',ids.cry,ids.sand]
    .map(id=>({...link(skills.get(id)),level:10}))
  library.conditions={...defaults,simple:false,'more:RapidShotAmmoPlayer':12}
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test/#monster',runScripts:'outside-only'})
  t.after(()=>w.close())
  w.localStorage.setItem(storageKey,encode(library))
  const find=s=>w.document.querySelector(s)
  w.eval(find('script').textContent)
  for(let i=0;i<100&&!find('.combatControls');i++)await new Promise(resolve=>setTimeout(resolve,25))
  const controls=find('.combatControls')
  assert.ok(controls)
  assert.equal(controls.querySelector('[aria-label="燃烧射击 · 每发命中主目标的碎片数"]')?.value,'10')
  const rows=[...controls.querySelectorAll('.skillCondition')].map(row=>row.textContent).join('')
  assert.doesNotMatch(rows,/黏油榴弹|沙暴斩|威吓|未编入连招/)
  assert.equal(controls.querySelector('.skillOption button'),null)
  assert.match(controls.textContent,/快速射击 · 已手动调整/)
  assert.equal(controls.querySelector('[aria-label="额外伤害总增 %"]')?.value,'12')
  controls.querySelector('.gainTabs button').click()
  await new Promise(resolve=>setTimeout(resolve,0))
  const cry=controls.querySelector('[aria-label="威吓效果"]')
  cry.click()
  await new Promise(resolve=>setTimeout(resolve,0))
  assert.ok(cry.checked)
  assert.equal(controls.querySelector('[aria-label="威吓设置"]'),null)
})

test('离线战斗设置页按装备显示设置，旧多目标迁移到单首领，开关和权重不改角色 JSON',async t=>{
  const {library,run}=fixture()
  const raw=encode(library)
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test/#monster',runScripts:'outside-only'})
  t.after(()=>w.close())
  w.localStorage.setItem(storageKey,raw)
  w.localStorage.setItem('poe2-cn-monster-v1',JSON.stringify({grade:0,targets:17}))
  const d=w.document,find=s=>d.querySelector(s),label=s=>find('[aria-label="'+s+'"]')
  const wait=async check=>{
    for(let i=0;i<100;i++){if(check())return;await new Promise(resolve=>setTimeout(resolve,25))}
    assert.fail(String(check))
  }
  w.eval(find('script').textContent)
  await wait(()=>find('.monsterNumbers strong'))
  const dps=()=>find('.monsterNumbers strong').textContent
  assert.equal(dps(),run().dps.toFixed(2))
  assert.match(find('.monsterBanner').textContent,/同级首领/)
  assert.ok(label('威吓效果')&&label('战旗效果')&&!label('撕裂冲刺设置'))
  assert.ok(!label('沙暴斩设置')&&!label('沙盘接触时间 %'))
  assert.equal(d.querySelectorAll('[aria-label="主目标投射物"]').length,1)
  assert.equal(d.querySelectorAll('[aria-label="开场已就绪"]').length,1)
  const mana=label('输出计入魔力限制')
  assert.ok(mana.closest('.combatControls')&&!mana.closest('details')&&!mana.checked)
  assert.equal(d.querySelectorAll('[aria-label="输出计入魔力限制"]').length,1)
  for(const manaLimited of [true,false]){
    mana.click()
    await wait(()=>JSON.parse(w.localStorage.getItem('pob.cn.battle.1')||'{}').manaLimited===manaLimited)
    assert.equal(dps(),run({manaLimited}).dps.toFixed(2))
  }
  for(const [name,key] of [['战旗效果','banner'],['威吓效果','intimidate'],['怒火','rageEnabled']]){
    label(name).click()
    await wait(()=>JSON.parse(w.localStorage.getItem('pob.cn.battle.1')||'{}')[key])
  }
  const input=(name,value)=>{
    const field=label(name)
    Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(field,String(value))
    field.dispatchEvent(new w.Event('input',{bubbles:true}))
  }
  input('怒火值',12)
  await wait(()=>dps()===run({banner:2,intimidate:true,rageEnabled:true,rage:12}).dps.toFixed(2))
  input('首领秒伤权重',80)
  await wait(()=>JSON.parse(w.localStorage.getItem('pob.cn.rating.2')||'{}').area===20)
  const slider=label('首领秒伤权重')
  assert.equal(slider.dir,'rtl')
  assert.match(slider.style.backgroundImage,/var\(--areaColor\) 20%,\s*var\(--damageColor\) 20%/)
  assert.equal(JSON.parse(w.localStorage.getItem('pob.cn.battle.1')).targets,1)
  assert.equal(w.localStorage.getItem(storageKey),raw)
})
