import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {decode,encode,storageKey} from '../src/plans.ts'
import {baseline,assessSwap,damagePreview,compareDamage} from '../src/assessment.ts'
import {character} from '../src/character.ts'
import {parseItem} from '../src/parser.ts'
import {defaults,flagStats,ids,usage,readConditions} from '../src/battleRules.ts'
import {simulateCombo} from '../src/combo.ts'
import {conditions as combatConditions} from '../assistant/combat.ts'
import {defaultCombo,makeStep,readCombo,resolveStep} from '../src/comboSteps.ts'
import {measures,rate,ratingDefaults} from '../src/rating.ts'
import {battle} from '../assistant/combat.ts'
import {swap,upgrades} from '../assistant/gear.ts'
import {trade} from '../assistant/trade.ts'

const file='Pob/examples/双持测试.json'
const library=decode(readFileSync('examples/双持测试.json','utf8'))
const {items,plans,active}=library,plan=plans[active]
const p=character(library),groups=p.loadout.groups
const preset=()=>defaultCombo(groups)
const run=(combo=preset(),c={},profile=p)=>simulateCombo(profile,{...defaults,...c},combo,c.seconds?'window':'rounds')
const detailed=(combo,c,profile)=>run(combo,{simple:false,grade:0,rounds:10,...c},profile)
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b)
const command=(tool,options)=>tool.run(tool.inputSchema.parse({file,...options}))

test('沙暴斩长按经威吓保留就绪，触发震波和回旋，第二次挥砍恢复基本形态',()=>{
  const run=detailed
  const combo=preset()
  assert.equal(combo.enabled,true)
  const result=run(combo)
  assert.deepEqual(result.rows.map(r=>r.group),[6,4,3,2])
  assert.deepEqual(result.timeline.slice(0,3).map(e=>e.label),['沙暴斩 · 长按','威吓','充能挥砍 · 就绪回旋 + 震波'])
  const [sand,cry,charged,banner]=result.rows
  assert.ok(sand.casts>=charged.casts&&charged.casts>1)
  assert.equal(charged.spins,charged.casts)
  assert.equal(cry.empowered,3)
  assert.equal(cry.empowered,cry.casts)
  assert.ok(cry.damage>0&&cry.skipped>0)
  assert.equal(banner.casts,0)
  assert.match(result.notes.join(' '),/荣耀未满/)
  near(result.rows.reduce((n,r)=>n+r.damage,0),result.dps*result.seconds)
  combo.steps[2].repeat=2
  assert.match(run(combo).timeline[3].label,/基本/)
  combo.steps[0].hold=false
  const basic=run(combo)
  assert.equal(basic.rows[2].spins,0)
  assert.notEqual(basic.dps,result.dps)
  combo.steps[1].enabled=false
  const quiet=run(combo,{intimidate:true,banner:2})
  assert.equal(quiet.rows[1].damage,0)
  near(quiet.dps,run(combo).dps)
})

test('荣耀按击中累计，插旗耗时并中断就绪，自动跳过未充满或生效中的战旗',()=>{
  const run=detailed
  const [sand,cry,charge,flag]=preset().steps
  const combo={enabled:true,steps:[sand,flag,charge,cry]}
  const scarce=run(combo)
  assert.equal(scarce.rows[1].casts,0)
  assert.equal(scarce.rows[2].spins,scarce.rows[2].casts)
  const full=run(combo,{glory:100})
  assert.equal(full.rows[1].casts,1)
  near(full.rows[1].elapsed,0.5)
  near(full.rows[1].uptime,Math.min(10,full.seconds-full.timeline[1].end))
  assert.match(full.timeline[2].label,/基本/)
  assert.equal(full.timeline[1].glory,0)
  assert.ok(full.rows[1].skipped>0)
  assert.equal(run(combo,{targets:80}).rows[1].casts,2)
  const unavailable=run(combo,{glory:100},{...p,spirit:{...p.spirit,left:-1}})
  assert.equal(unavailable.rows[1].casts,0)
  assert.match(unavailable.notes.join(' '),/精魂不足/)
})

test('战旗的延长与压缩辅助独立乘算，连招使用实际持续时间',()=>{
  const profile={...p,skillStats:new Map(p.skillStats).set('技能效果持续时间%',32)}
  const flag=groups.find(g=>g.id===ids.banner)
  const seconds=id=>flagStats({...flag,supports:[id]},profile,defaults,1).seconds
  near(seconds('ProlongedDurationSupportPlayer'),17.16)
  near(seconds('CompressedDurationSupportPlayer'),9.24)
  const linked={...profile,loadout:{...p.loadout,groups:groups.map(g=>g===flag?{...g,supports:['ProlongedDurationSupportPlayer']}:g)}}
  const combo=defaultCombo(linked.loadout.groups)
  combo.steps[3].every=25
  const result=detailed(combo,{glory:100,rounds:20},linked)
  near(result.rows[3].uptime,17.16)
})

test('攻速跨过续旗时点时双向换装均可沿用慢剑节奏，保留全速结果和真实伤害损失',()=>{
  const pool=[...items,...[1.42,1.44].map(attacksPerSecond=>({...items[0],attacksPerSecond}))]
  const slow=items.length,fast=slow+1
  const start=id=>baseline(pool,{...plan,gear:{...plan.gear,主手:id}},
    {...defaults,rounds:15,simple:false,grade:3},undefined,0,1,preset(),'cycles')
  const a=start(slow),b=start(fast)
  assert.ok(b.dps<a.dps&&b.rotation.rows[3].uptime<a.rotation.rows[3].uptime)
  const up=assessSwap(a,b.before.gear),down=assessSwap(b,a.before.gear)
  assert.ok(up.rotation.wait>0&&up.damage.percent>=0)
  assert.match(up.notes.join(' '),/全速秒伤/)
  near(up.damage.from,down.damage.to)
  near(up.damage.to,down.damage.from)
  near(up.rotation.seconds,a.rotation.seconds)
  assert.ok(b.dps<down.damage.from)
  const physicalDamage={min:1,max:1,augmented:false}
  const weak={...pool[fast],physicalDamage,damage:{物理:physicalDamage}}
  const loss=assessSwap({...a,items:[...pool,weak]},{...a.before.gear,主手:pool.length})
  assert.ok(loss.damage.percent<0)
})

test('穿插效果按完成时刻、持续时间与轮次生效，过期不永久叠加',()=>{
  const [sand]=preset().steps
  // Pure physical damage isolates increased damage taken from additive shock.
  const sword=parseItem('物品类别: 单手剑\n稀有度: 普通\n测试剑\n--------\n物理伤害: 10-20\n每秒攻击次数: 1.7\n暴击率: 5%')
  const basic=character({items:[sword],active:0,plans:[{name:'测试',gear:{主手:0},skills:plan.skills}]})
  const simulate=(combo,c)=>run(combo,{extraMana:100,rounds:10,...c},basic)
  const baseline=simulate({enabled:true,steps:[sand]})
  const effect={...makeStep(groups,'敌人承伤提高'),seconds:12,amount:25}
  const combo={enabled:true,steps:[effect,sand]}
  const more=simulate(combo)
  near(more.dps,baseline.dps*1.25)
  assert.equal(more.rows[0].casts,1)
  near(more.rows[0].uptime,more.seconds)
  effect.seconds=0.1
  effect.every=2
  const short=simulate(combo)
  near(short.dps,baseline.dps)
  assert.deepEqual(short.timeline.filter(e=>!e.index).slice(0,3).map(e=>e.round),[1,3,5])
  effect.cast=0.4
  assert.ok(simulate(combo).seconds>baseline.seconds)
  combo.steps[0]={...makeStep(groups,'攻击速度提高'),seconds:10,amount:50}
  assert.ok(simulate(combo).seconds<baseline.seconds)
  combo.steps[0]={...makeStep(groups,'护甲完全粉碎'),seconds:12}
  near(simulate(combo).dps,simulate({enabled:true,steps:[sand]},{broken:true}).dps)
})

test('共享魔力、冷却与同一观察期，不计算未完成的动作及越界的沙盘',()=>{
  const run=detailed
  const combo=preset()
  const short=run(combo,{seconds:2})
  assert.equal(short.rows[1].damage,0)
  assert.equal(short.rows[2].casts,0)
  near(short.dps*2,short.rows[0].damage)
  const long=run(combo,{seconds:60,manaLimited:true}),supplied=run(combo,{seconds:60,manaLimited:true,extraMana:200})
  const normal=run(combo,{seconds:60})
  near(normal.dps,supplied.dps)
  assert.equal(normal.wait,0)
  assert.deepEqual(normal.rows.map(r=>r.casts),supplied.rows.map(r=>r.casts))
  assert.ok(long.wait>0&&long.mana>=0&&long.actions<supplied.actions)
  const cries=supplied.timeline.filter(s=>s.index===1)
  assert.ok(cries.length>2&&cries.slice(1).every((e,i)=>e.start-cries[i].start>=8-1e-8))
  const [sand]=combo.steps
  const disk={enabled:true,steps:[{...sand,frenzy:true}]}
  const end=short.timeline[0].end
  const initial=run(disk,{seconds:end})
  near(initial.damage,run(combo,{seconds:end}).damage)
  const firstTick=end+0.15
  near(run(disk,{seconds:firstTick-0.001}).damage,initial.damage)
  assert.ok(run(disk,{seconds:firstTick}).damage>initial.damage)
  const single=run(disk,{rounds:1})
  assert.equal(single.actions,1)
  assert.ok(single.cycle.afterSeconds>=0.15-1e-8)
  near(single.seconds,single.timeline[0].end+single.cycle.afterSeconds)
  assert.ok(single.damage>run(disk,{seconds:firstTick}).damage)
})

test('换装两侧独立重跑同一连招，评分使用整段秒伤，失去武器不能回退到其他技能',()=>{
  const combo=preset(),start=baseline(items,plan,defaults,groups[0],0,undefined,combo)
  assert.equal(start.active,undefined)
  const same=assessSwap(start,plan.gear)
  near(same.damage.percent,0)
  const gear={...plan.gear,副手:undefined}
  const preview=assessSwap(start,gear)
  const expected=character({items,plans:[{...plan,gear}],active:0})
  near(preview.damage.to,run(combo,{},expected).dps)
  assert.notEqual(preview.damage.percent,0)
  const view=(p,g)=>measures(p,g,items,start.target.level,ratingDefaults)
  const score=rate(view(p,plan.gear),view(preview.after,gear),preview,{...ratingDefaults,area:0,dps:100,defence:0,travel:0})
  near(score.score,preview.damage.percent)
  const unarmed=assessSwap(start,{})
  assert.equal(unarmed.damage.to,null)
  assert.equal(unarmed.damage.percent,null)
  assert.match(unarmed.rotation.error,/武器/)
  assert.ok(baseline(items,plan,defaults,groups[0]).active)
})

test('技能组重排仍能识别，失效或歧义步骤明确报告，禁用输出循环不会死循环',()=>{
  const combo=preset()
  const change=groups=>({...p,loadout:{...p.loadout,groups}})
  near(run(combo,{},change([...groups].reverse())).dps,run().dps)
  const missing=change(groups.filter(g=>g.id!==ids.charged))
  assert.match(run(combo,{},missing).error,/充能挥砍/)
  assert.equal(defaultCombo(missing.loadout.groups).enabled,false)
  assert.match(run(combo,{},change([...groups,groups[5]])).error,/重新选择/)
  const stale=readCombo({enabled:true,steps:[null]},groups)
  assert.ok(run(stale).error)
  assert.equal(run({enabled:true,steps:[combo.steps[1],combo.steps[3]]}).dps,null)
})

test('综合伤害按同一套连招和目标比较，不把缺少步骤的方案替换成单技能',()=>{
  const combo=preset()
  const preview=damagePreview(p,defaults,groups[0],0,combo)
  near(preview.dps,run().dps)
  const other={...p,loadout:{...p.loadout,level:80,groups:[...groups].reverse()}}
  near(compareDamage(preview,other).dps,run(combo,{level:p.loadout.level},other).dps)
  other.loadout.groups=other.loadout.groups.filter(g=>g.id!==ids.sand)
  const missing=compareDamage(preview,other)
  assert.equal(missing.dps,null)
  assert.match(missing.error,/沙暴斩/)
  assert.equal(damagePreview(other,defaults,undefined,0,combo).dps,null)
})

test('重复方式可跟随其他技能的冷却，简化模式停用来源后提示重选',()=>{
  const options={conditions:{simple:false,seconds:20,rounds:3}}
  const args={...options,combo:[4,{skill:6,untilReady:4}]}
  const r=command(battle,args).rotation
  const named=command(battle,{...options,combo:['威吓',{skill:'沙暴斩',untilReady:'威吓'}]}).rotation
  assert.equal(r.dps,named.dps)
  assert.equal(r.wait,0)
  assert.ok(r.rows[1].casts>r.rows[0].casts)
  const cries=r.timeline.filter(e=>e.index===0)
  assert.ok(cries.length>=2)
  assert.ok(cries[1].start>=8&&cries[1].start<9)
  assert.throws(()=>command(battle,{combo:args.combo}),/前面.*威吓/)
  assert.throws(()=>command(battle,{combo:[6,{skill:3,untilReady:6}]}),/更改重复方式/)
  assert.throws(()=>command(battle,{...options,combo:[{skill:4,every:2},{skill:6,untilReady:4}]}),/同轮/)
})

test('换装取连续完整轮次，保留预热的增益和延迟伤害，分母包含实际回蓝等待',()=>{
  const [sand]=preset().steps
  const effect={...makeStep(groups,'敌人承伤提高'),seconds:60,amount:20}
  const combo={enabled:true,steps:[effect,{...sand,frenzy:true}]}
  const all=run(combo,{seconds:60})
  const end=n=>all.timeline.find(e=>e.round===n&&e.index===1).end
  const before=run(combo,{seconds:end(2)}),after=run(combo,{seconds:end(12)})
  const sample=simulateCombo(p,{...defaults,seconds:1,rounds:10},combo,'cycles')
  assert.equal(sample.error,'')
  assert.equal(sample.cycle.warmup,2)
  assert.equal(sample.cycle.rounds,10)
  assert.equal(sample.rows[0].casts,0)
  near(sample.rows[0].uptime,sample.seconds)
  near(sample.seconds,end(12)-end(2))
  near(sample.damage,after.damage-before.damage)
  near(sample.dps,sample.damage/sample.seconds)
  near(sample.dps,sample.cycle.averageDamage/sample.cycle.averageSeconds)
  near(sample.timeline[0].start,0)
  near(sample.timeline.at(-1).end,sample.seconds)
  const costly={enabled:true,steps:[{...sand,repeat:5}]}
  const test=manaLimited=>simulateCombo(p,{...defaults,manaLimited,rounds:10},costly,'cycles')
  const normal=test(false),limited=test(true)
  assert.equal(limited.rows[0].casts,50)
  assert.ok(limited.wait>0&&limited.dps<normal.dps)
  near(limited.seconds,limited.wait+limited.rows[0].elapsed)
})

test('连招按完整轮数结束，连续次数和隔轮使用独立计数',()=>{
  const combo=[{skill:6,hold:true,repeat:2},{skill:3,every:2}]
  const simulate=seconds=>command(battle,{combo,conditions:{rounds:3,seconds}}).rotation
  const r=simulate(1)
  assert.deepEqual(r,simulate(300))
  assert.deepEqual(r.rows.map(row=>row.casts),[6,2])
  assert.deepEqual(r.timeline.map(e=>e.round),[1,1,1,2,2,3,3,3])
  assert.equal(r.timeline.at(-1).end,r.seconds)
  assert.equal(r.cycle.warmup,0)
  near(r.damage/3,r.cycle.averageDamage)
  near(r.damage/r.seconds,r.dps)
  assert.equal(readConditions({seconds:45}).rounds,1)
  assert.throws(()=>command(battle,{combo,conditions:{rounds:1.5}}),/rounds/)
})

test('MCP 市集和试穿共用完整连招均值，战斗从首轮开始统计',async()=>{
  const expected=run()
  near(command(battle,{combo:true}).rotation.dps,expected.dps)
  near(command(battle,{combo:['沙暴斩',4,3,2]}).rotation.dps,expected.dps)
  const custom=command(battle,{conditions:{rounds:10},combo:[{skill:6,hold:false},{effect:'敌人承伤提高',amount:20,seconds:3},3]})
  assert.equal(custom.rotation.rows[2].spins,0)
  assert.equal(custom.rotation.rows[1].casts,4)
  const swapResult=command(swap,{item:4,combo:true})
  const averaged=simulateCombo(p,defaults,preset(),'cycles')
  near(swapResult.combo.dps,averaged.dps)
  near(command(swap,{item:4}).combo.dps,averaged.dps)
  const preview=await command(trade,{action:'preview',slot:'主手',combo:true,conditions:{seconds:1}})
  near(preview.dps,averaged.dps)
  assert.deepEqual(preview.cycle,swapResult.combo.cycle)
  assert.equal(command(swap,{item:4,skill:1}).combo,undefined)
  assert.ok(swapResult.results.some(r=>r.combo?.length===4))
  near(command(upgrades,{combo:true}).combo.dps,averaged.dps)
  assert.throws(()=>command(battle,{skill:1,combo:true}),/不能同时指定/)
  assert.throws(()=>command(battle,{combo:[4,2]}),/输出技能/)
})

async function until(fn){
  for(let i=0;i<100;i++){
    if(fn())return
    await new Promise(r=>setTimeout(r,20))
  }
  assert.fail('界面超时 '+fn)
}
test('评估和面板共用战斗设置的连招，切换方案和单技能，不改原始方案',async t=>{
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'http://localhost/#rating',runScripts:'outside-only'})
  t.after(()=>w.close())
  const raw=encode({...library,plans:[plan,{...plan,name:'副本',wegame:undefined}],active:0})
  w.localStorage.setItem(storageKey,raw)
  w.localStorage.setItem('pob.cn.battle.1',JSON.stringify({rounds:10}))
  const d=w.document,el=s=>d.querySelector(s)
  w.eval(el('script').textContent)
  const click=label=>[...d.querySelectorAll('button')].find(b=>b.textContent===label).click()
  await until(()=>el('.comboStrip'))
  assert.match(el('.comboPanel').textContent,/预热 2 轮.*10 个完整循环.*每轮平均伤害.*平均耗时/)
  const first=el('.ratingContext').textContent
  assert.equal(el('.comboEdit'),null)
  click('战斗设置 →')
  await until(()=>el('.monsterCombo .comboStep'))
  assert.equal(el('.monsterCombo input[aria-label="循环次数"]').value,'10')
  assert.equal(el('.monsterCombo input[aria-label="观察秒数"]'),null)
  assert.match(el('.monsterCombo .monsterSub small').textContent,/10 轮 · .* 秒/)
  const input=el('.monsterCombo input[aria-label="循环次数"]')
  const setRounds=n=>{
    Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(input,String(n))
    input.dispatchEvent(new w.Event('input',{bubbles:true}))
  }
  setRounds(3)
  await until(()=>el('.monsterCombo .monsterSub small').textContent.startsWith('3 轮'))
  assert.equal(el('.monsterCombo .comboLog div:last-child span').textContent,'3')
  setRounds(10)
  await until(()=>el('.monsterCombo .monsterSub small').textContent.startsWith('10 轮'))
  assert.equal(el('.comboStep').closest('details'),null)
  el('.comboStep .comboOptions input[type=checkbox]').click()
  click('装备评估')
  await until(()=>el('.ratingContext')&&el('.ratingContext').textContent!==first)
  assert.match(el('.comboStrip').textContent,/回旋 0 次/)
  const pick=i=>{el('#plan').value=i;el('#plan').dispatchEvent(new w.Event('change',{bubbles:true}))}
  pick(1)
  await until(()=>el('.ratingContext').textContent===first)
  click('战斗设置 →')
  await until(()=>el('.comboStep'))
  click('单技能')
  await until(()=>!el('.comboEdit'))
  click('装备评估')
  await until(()=>el('.ratingContext'))
  await until(()=>!el('.comboStrip'))
  pick(0)
  await until(()=>el('.comboStrip'))
  assert.match(el('.comboStrip').textContent,/回旋 0 次/)
  click('面板')
  await until(()=>el('.damageOverview'))
  const combo=preset()
  combo.steps[0].hold=false
  const value=()=>el('.damageNumbers strong')?.textContent
  assert.equal(value(),run(combo,{rounds:10}).dps.toFixed(2))
  assert.equal(el('.comboStep,.hitCard,.comboStrip,.skillJump'),null)
  click('战斗设置 →')
  await until(()=>el('.comboStep'))
  el('.comboStep .comboOptions input[type=checkbox]').click()
  click('面板')
  await until(()=>value()===run(preset(),{rounds:10}).dps.toFixed(2))
  assert.equal(el('.damageNumbers div:nth-child(2) strong').textContent,run().area*100+'%')
  click('装备评估')
  await until(()=>el('.comboStrip'))
  const cycleDps=simulateCombo(p,{...defaults,rounds:10},preset(),'cycles').dps.toFixed(2)
  assert.equal(el('.ratingContext .ratingPair').textContent,cycleDps)
  click('市集')
  await until(()=>el('.rankContext'))
  assert.ok(el('.rankContext').textContent.includes('当前秒伤 '+cycleDps))
  assert.match(el('.rankContext').textContent,/预热 2 轮.*10 轮总伤害/)
  assert.equal(w.localStorage.getItem(storageKey),raw)
})

test('旧存档与新方案默认魔力充足，单技能保留消耗估算并可开启限制',()=>{
  const g=groups.find(g=>g.id===ids.sand)
  const c=readConditions({seconds:60})
  assert.equal(c.manaLimited,false)
  const normal=usage(g,p,c,10)
  const limited=usage(g,p,readConditions({...c,manaLimited:true}),10)
  assert.equal(normal.rate,normal.requested)
  assert.ok(limited.rate<normal.rate)
  assert.equal(normal.depletion,limited.depletion)
  assert.ok(normal.depletion>0)
})

test('武器组不同的同名技能调序必须重选，普通旧引用仍可恢复',()=>{
  const g=groups.find(g=>g.id===ids.charged)
  const list=[{...g,weaponSet:1},{...g,weaponSet:2}]
  const step=makeStep(list,list[0])
  assert.equal(resolveStep(list,step).mode,1)
  const reordered=resolveStep([...list].reverse(),step)
  assert.match(reordered.error,/重新选择/)
  assert.equal(reordered.group,undefined)
  const old=makeStep([g],g)
  assert.equal(resolveStep([g],old).group,g)
})

test('导入越界战斗条件时限制到允许范围，正常小数保留，MCP 拒绝越界参数',()=>{
  for(const [seconds,expected] of [[0,1],[1,1],[300,300],[301,300],[undefined,defaults.seconds]]){
    const lib=decode(encode({...library,conditions:{...defaults,seconds,swapSeconds:0.25,driver:0.5,overlap:0,kills:-10}}))
    assert.equal(lib.conditions.seconds,expected)
    assert.equal(lib.conditions.driver,0.5)
    assert.equal(lib.conditions.swapSeconds,0.25)
    assert.equal(lib.conditions.kills,0)
    assert.equal(lib.conditions.overlap,1)
    assert.ok(Number.isFinite(baseline(lib.items,lib.plans[lib.active],lib.conditions).dps))
    if(seconds!==expected&&seconds!==undefined)assert.throws(()=>combatConditions({conditions:{seconds}}),/seconds/)
  }
})
