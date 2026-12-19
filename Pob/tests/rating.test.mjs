import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {once,EventEmitter} from 'node:events'
import {PassThrough} from 'node:stream'
import {JSDOM} from 'jsdom'
import {app} from '../server.mjs'
import {baseline,currentRequirements} from '../src/assessment.ts'
import {mitigatedPhysical} from '../src/battle.ts'
import {defaults,ids,mappingDefaults} from '../src/battleRules.ts'
import {makeStep} from '../src/comboSteps.ts'
import {incendiary,oil} from '../src/crossbow.ts'
import {emptyLoadout,skills,link} from '../src/gems.ts'
import {parseItem} from '../src/parser.ts'
import {decode,encode,storageKey} from '../src/plans.ts'
import {measures,physicalThreshold,preferences,rate,ratingDefaults,readCandidate,removalRatings,scenePreferences,trials,weighted} from '../src/rating.ts'
import {fingerprint,importListings,lifetime,manualQuotes,valuation} from '../src/valuation.ts'

const item=(category,...lines)=>parseItem(['物品类别: '+category,'稀有度: 普通','测试'+category,'--------',...lines].join('\n'))
const sword=(aps=1.5)=>item('单手剑','物理伤害: 10-20','每秒攻击次数: '+aps,'暴击率: 5%')
const plan=(gear={},groups=[])=>({name:'基准',gear,skills:{...emptyLoadout(),level:50,spirit:100,groups}})
const group=id=>link(skills.get(id))
const settings=patch=>({...ratingDefaults,...patch})
function swap(items,build,patch={},id=items.length-1){
  const o=settings(patch)
  const start=baseline(items,build,defaults)
  const view=(p,g)=>measures(p,g,items,start.target.level,o)
  const before=view(start.before,build.gear)
  return trials(start,id).map(({next,result,slot,blocked})=>{
    if(blocked)return {blocked}
    const after=view(result.after,next)
    return {before,after,next,result,slot,rating:rate(before,after,result,o)}
  })
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' vs '+b)

test('单件卸下评分独立试算，双持换手后分差跟随武器，保留原方案',()=>{
  const items=[sword(),parseItem(sword().raw.replace('10-20','30-60')),item('鞋子','移动速度提高 20%')]
  const build=plan(Object.freeze({主手:0,副手:1,鞋子:2}),[group(ids.blood)])
  const start=baseline(items,build,defaults)
  const a=removalRatings(start,ratingDefaults)
  const b=removalRatings(baseline(items,{...build,gear:{主手:1,副手:0,鞋子:2}},defaults),ratingDefaults)
  assert.equal(a.size,3)
  assert.ok(a.get('主手').rating.score>a.get('副手').rating.score)
  assert.ok(b.get('副手').rating.score>b.get('主手').rating.score)
  // The dual-wield baseline itself can change when the first hit changes hands.
  for(const [slot,id] of [['主手',1],['副手',0]]){
    const single=baseline(items,{...build,gear:{主手:id,鞋子:2}},defaults)
    near(a.get(slot).rating.dps,(single.dps/start.dps-1)*100)
  }
  near(a.get('鞋子').rating.score,(100/120-1)*15)
  const solo=baseline(items,plan({主手:0},[group(ids.blood)]),defaults)
  const removed=removalRatings(solo,ratingDefaults).get('主手')
  assert.match(removed.weaponError,/主手武器/)
  assert.equal(removed.rating.missing,false)
  assert.equal(removed.rating.output,-100)
  assert.equal(removalRatings(solo,settings({defence:0,travel:0})).get('主手').rating.score,-100)
})

test('卸掉跨组连招必需的任一战弩，输出全损；不参与的武器组不影响输出',()=>{
  const items=[item('战弩','物理伤害: 33-86','火焰伤害: 11-24','暴击率: 5%','每秒攻击次数: 1.65','装填时间: 0.70')]
  const groups=[incendiary,oil].map((id,i)=>({...group(id),level:10,weaponSet:i+1}))
  const build={...plan({主手:0},groups),weapon2:{主手:0}}
  const combo={enabled:true,steps:[makeStep(groups,groups[1]),{...makeStep(groups,groups[0]),repeat:3}]}
  const opts=settings({dps:45,defence:40,travel:15,area:100,affixWeights:{attack_fire_damage:130}})
  for(const mode of [1,2]){
    const start=baseline(items,build,defaults,groups[0],0,mode,combo,'cycles')
    const {rating,weaponError}=removalRatings(start,opts).get('主手')
    assert.match(weaponError,mode===1?/燃烧射击/:/黏油榴弹/)
    assert.equal(rating.dps,-100)
    assert.equal(rating.output,-100)
    assert.equal(rating.score,-45)
  }
  const onlyShot=baseline(items,build,defaults,groups[0],0,2,{enabled:true,steps:combo.steps.slice(1)},'cycles')
  const unused=removalRatings(onlyShot,ratingDefaults).get('主手')
  assert.equal(unused.weaponError,undefined)
  assert.equal(unused.rating.dps,0)
})

test('场景独立用弩时，卸下只损失对应场景，切换场景不改变综合评分',()=>{
  const items=[item('战弩','物理伤害: 33-86','火焰伤害: 11-24','暴击率: 5%','每秒攻击次数: 1.65','装填时间: 0.70')]
  const groups=[incendiary,oil].map((id,i)=>({...group(id),level:10,weaponSet:i+1}))
  const rotation=g=>({combo:{enabled:true,steps:[makeStep(groups,g)]}})
  const combat={boss:rotation(groups[0]),mapping:rotation(groups[1])}
  const build={...plan({主手:0},groups),weapon2:{主手:0},combat}
  for(const mode of [1,2])for(const c of [defaults,mappingDefaults]){
    const start=baseline(items,build,c,undefined,0,mode,combat[c.scene].combo,'cycles',{})
    assert.ok(start.dps>0&&start.other.dps>0)
    for(const mappingShare of [0,60,100]){
      const opts=scenePreferences({dps:100,defence:0,travel:0,mappingShare},c.scene)
      const {rating}=removalRatings(start,opts).get('主手')
      assert.deepEqual(rating.scenes,mode===1?{mapping:0,boss:-100}:{mapping:-100,boss:0})
      near(rating.score,mode===1?mappingShare-100:-mappingShare)
      near(rating.output,rating.score)
    }
  }
})

test('保存的首领技能被删除时，不用其他技能替代，生存仍按首领等级计算',()=>{
  const items=[sword()]
  const build=plan({主手:0},[group(ids.blood)])
  const combo={enabled:false,steps:[]}
  build.combat={boss:{combo,focus:{id:'removed',index:0,choice:0,variants:[]}},mapping:{combo}}
  const library={conditions:{...defaults,level:85},mappingConditions:{...mappingDefaults,level:20}}
  for(const c of [library.conditions,library.mappingConditions]){
    const start=baseline(items,build,c,undefined,0,1,combo,'cycles',library)
    const boss=c.scene==='boss'?start:start.other
    assert.equal(boss.dps,null)
    assert.match(boss.notice,/重新选择/)
    const view=level=>measures(start.before,build.gear,items,level,ratingDefaults).survival
    assert.equal(view(start).hit,view(85).hit)
    assert.notEqual(view(start).accuracy,view(20).accuracy)
  }
})

test('原武器缺少伤害数据时，卸下不推定损失全部输出',()=>{
  const start=baseline([item('单手剑')],plan({主手:0},[group(ids.blood)]),defaults)
  const removed=removalRatings(start,ratingDefaults).get('主手')
  assert.equal(removed.weaponError,undefined)
  assert.equal(removed.rating.output,null)
})

test('卸下仅提示新增或加重的缺口，按单件比较并保留原方案警告',()=>{
  const items=[item('鞋子','需求: 智慧 14','--------','+9 智慧'),item('手套','需求: 智慧 13'),item('戒指'),item('戒指','+2 智慧')]
  const build=plan({鞋子:0,手套:1,左戒:2,右戒:3})
  const start=baseline(items,build,defaults)
  const ratings=removalRatings(start,ratingDefaults)
  assert.deepEqual(ratings.get('左戒').issues,[])
  assert.deepEqual(ratings.get('右戒').issues,['手套需要智慧 13，其他来源提供 7','鞋子需要智慧 14，其他来源提供 7'])
  assert.deepEqual(ratings.get('鞋子').issues,[])
  assert.deepEqual(currentRequirements(start).map(d=>d.message),['手套需要智慧 13，其他来源提供 9','鞋子需要智慧 14，其他来源提供 9'])
})

test('破碎移速与普通移速等效，分裂之物只标记状态',()=>{
  const boots=parseItem(`物品类别: 鞋子
稀有度: 稀有
恶魔 之途
线缝便鞋
--------
闪避值: 50 (augmented)
能量护盾: 24 (augmented)
--------
需求： 等级 16, 14 敏捷, 14 智慧
--------
物品等级: 22
--------
{ 破碎的 前缀属性 "短跑的" (等阶：5) — 速度 }
移动速度提高 15%
{ 前缀属性 "绿宝石的" (等阶：9) — 魔力 }
+14 (10-14) 魔力上限
{ 前缀属性 "仙子的" (等阶：3) — 闪避, 能量护盾 }
+15 (11-41) 点闪避值
+9 (9-15) 能量护盾上限
{ 后缀属性 "冰雹之" (等阶：7) — 元素, 闪电, 抗性 }
闪电抗性 +13 (11-15)%
{ 后缀属性 "学徒之" (等阶：7) — 属性 }
+9 (9-12) 智慧
--------
分裂之物`)
  assert.deepEqual(boots.unmatched,[])
  assert.equal(boots.panel.状态,'分裂之物')
  assert.equal(boots.mods[0].type,'prefix')
  assert.equal(boots.mods[0].fractured,true)
  const [trial]=swap([item('鞋子','移动速度提高 15%'),item('戒指','+20 敏捷','+20 智慧'),boots],plan({鞋子:0,左戒:1}))
  assert.equal(trial.after.travel.walk,115)
  assert.equal(trial.rating.travel,0)
  assert.equal(item('鞋子','{ 破碎的 后缀属性 }','+9 智慧').mods[0].type,'suffix')
})

test('一击线按原始击中反解护甲，平均承伤单独考虑闪避格挡，混沌双倍消耗护盾',()=>{
  for(const armour of [0,150,3000,1e7]){
    const limit=physicalThreshold(500,armour)
    near(mitigatedPhysical(limit,armour,0,0.9),500)
  }
  const items=[item('护甲','能量护盾: 100','护甲: 1500'),item('盾牌','闪避值: 9999','格挡几率: 65%')]
  const run=patch=>swap(items,plan({胸甲:0}),patch)[0]
  const {before,after,rating}=run({hit:100})
  const a=before.survival,b=after.survival
  assert.equal(a.weakest.type,'混沌')
  assert.equal(a.weakest.limit,a.life+50)
  assert.equal(b.block,50)
  assert.ok(b.evade>a.evade&&b.mean>a.mean*2)
  assert.equal(rating.limit,0)
  assert.equal(run({avoid:false}).rating.mean,0)
  const big=run({hit:800,element:'物理',avoid:false}).before.survival
  assert.equal(big.weakest.limit,a.lines[0].limit)
  assert.ok(big.mean<run({hit:100,element:'物理',avoid:false}).before.survival.mean)
  assert.ok(a.lines[0].limit<a.lines[0].pool*100/a.lines[0].taken)
})

test('抗性封顶、负抗、跨过致命阈值与仅按一击线计分',()=>{
  const items=[item('戒指','火焰抗性 +120%'),item('戒指','火焰抗性 -20%','闪避值: 99999')]
  const {before,after,rating}=swap(items,plan({左戒:0}),{element:'火焰',dps:0,travel:0,hit:700,oneShot:100})[0]
  near(before.survival.weakest.limit,before.survival.life*4)
  near(after.survival.weakest.limit,after.survival.life/1.2)
  near(rating.score,rating.limit)
  assert.ok(rating.score<0&&rating.mean>0)
  assert.equal(rating.verdict,'有一击风险')
  assert.equal(rating.lethal[0].type,'火焰')
})

test('分槽按整套试戴，权重归一，缺主技能不报虚构零伤，需求和冲突单列',()=>{
  const items=[item('戒指','+30 生命上限'),item('戒指','+10 生命上限'),item('戒指','+20 生命上限')]
  const build=plan({左戒:0,右戒:1}),original=structuredClone({items,build})
  const [a,b]=swap(items,build)
  assert.ok(a.rating.score<0&&b.rating.score>0)
  assert.equal(a.rating.dps,null)
  assert.equal(a.rating.verdict,'部分评分')
  near(b.rating.score,b.rating.defence*35/50)
  assert.deepEqual({items,build},original)
  assert.deepEqual(swap(items,build,{},0)[1].next,{右戒:0})
  assert.equal(swap(items,build,{travel:0,defence:0})[0].rating.score,null)
  assert.equal(weighted([[null,50],[10,0]]),null)
  assert.equal(preferences({hit:-5,blink:200,element:'冰冻'}).hit,0)
  assert.deepEqual(preferences({hit:-5,blink:200,element:'冰冻'}),ratingDefaults)
  const heavy=item('双手剑','需求: 等级 90')
  const blocked=swap([heavy,item('盾牌')],plan({主手:0}))[0]
  assert.match(blocked.blocked,/双手剑/)
  const future=swap([sword(),sword(),heavy],plan({主手:0,副手:1}))[0]
  assert.deepEqual(future.next,{主手:2})
  assert.equal(future.rating.verdict,'暂不可用')
})

test('跑图区分移速、攻速及冷却回复，双持按间隔平均，局部速度没有叠加两次',()=>{
  const build=plan({主手:0,副手:1},[group(ids.blood)])
  const items=[sword(1),sword(2),item('鞋子','移动速度提高 20%','攻击速度提高 10%','冷却回复速度提高 15%')]
  const {before,rating:r}=swap(items,build,{area:50,walk:1,dash:1,blink:2})[0]
  near(before.travel.dash,4/3)
  near(r.walk,20);near(r.dash,10);near(r.blink,15);near(r.travel,15)
  near(r.output,r.dps*0.5)
  near(r.score,r.output*0.5+r.travel*0.15)
  assert.equal(swap(items,build,{dps:0,defence:0,walk:0,dash:0,blink:0})[0].rating.score,null)
  const local=parseItem(sword(2).raw+'\n攻击速度提高 20%')
  const v=swap([sword(1),local],plan({主手:0}),{walk:0,dash:1})[0]
  near(v.rating.travel,100)
  near(swap([item('腰带','冷却回复速度降低 15%')],plan(),{walk:0,blink:1})[0].rating.travel,-15)
})

test('位移受自身冷却限制，闪现读取有效等级、距离和辅助',()=>{
  const blink={...group('BlinkReservationPlayer'),supports:['SupportCooldownRecoveryPlayer']}
  const build=plan({主手:0},[group('RendingDashPlayer'),blink])
  const gear=item('手套','攻击速度提高 40%','冷却回复速度提高 20%','所有法术技能等级 +2')
  const {before,after,rating}=swap([sword(),gear],build,{walk:0,dash:1,blink:1,attackSkill:'0-RendingDashPlayer'})[0]
  near(rating.dash,20)
  near(before.travel.cooldown,4.1/1.3)
  near(before.travel.distance,4.3)
  near(after.travel.cooldown,4/1.5)
  near(after.travel.distance,4.4)
  near(rating.blink,(4.4/after.travel.cooldown*before.travel.cooldown/4.3-1)*100)
})

test('监听只接受单份完整物品卡，未鉴定不评分，无关文字和大批文本不解析',()=>{
  const it=item('腰带','+12 生命上限')
  assert.equal(readCandidate(it.raw.replaceAll('\n','\r\n')).category,'腰带')
  for(const bad of ['口令','物品类别: 手套',it.raw+'\n'+it.raw,'a'.repeat(32769),it.raw.replace('--------','')])
    assert.equal(readCandidate(bad),undefined)
  const unknown=readCandidate(it.raw+'\n未鉴定')
  assert.deepEqual(trials(baseline([unknown],plan(),defaults),0),[])
  assert.equal(fingerprint(unknown),null)
  assert.deepEqual(swap([item('其他')],plan()),[])
})

test('估价按赛季、模式、同基底同词缀和通货筛选，去重排除旧挂牌和离群值',()=>{
  const now=Date.now(),m={league:'样本赛季',mode:'普通'}
  const raw=n=>item('戒指','+'+n+' 生命上限').raw
  const sample=(id,price,extra={})=>({...m,server:'国服',id,price,currency:'崇高石',at:new Date(now).toISOString(),raw:raw(60),...extra})
  const match=fingerprint(parseItem(raw(50)))
  const data=[sample('a',12),sample('b',10),sample('c',8),sample('d',0.5),sample('e',100),
    sample('b',6,{at:new Date(now-1000).toISOString()}),sample('f',99,{server:'国际服'}),
    sample('g',2,{at:new Date(now-lifetime-1).toISOString()}),sample('h',1,{currency:'神圣石'}),
    sample('i',99,{league:'旧赛季'}),sample('j',99,{mode:'专家'}),sample('k',99,{raw:raw(61)}),
    sample('l',99,{raw:raw(50).replace('生命','魔力')}),sample('m',-5),sample('n',99,{at:'2026-01-01'}),
    sample('o',99,{raw:raw(50)+'\n已腐化'}),sample('p',99,{raw:raw(50).replace('测试','其他')})]
  const list=importListings(data)
  const result=valuation(list,m,match,now)
  assert.equal(result.expired,1)
  assert.equal(result.groups.length,2)
  const [a,b]=result.groups
  assert.deepEqual(a.estimate,{median:10,low:9,high:11})
  assert.equal(a.count,3);assert.equal(a.excluded,2);assert.equal(b.estimate,null)
  const next=manualQuotes(list,m,match,'崇高石','11，12 13',now)
  const updated=valuation(next,m,match,now).groups
  assert.equal(updated.find(g=>g.currency==='崇高石').estimate.median,12)
  assert.equal(updated.find(g=>g.currency==='神圣石').count,1)
  assert.throws(()=>manualQuotes(next,m,match,'崇高石','1 -3',now))
  assert.deepEqual(valuation(next,m,match,now+lifetime+1).groups,[])
  const name=n=>readCandidate(raw(50).replace('普通','传奇\n'+n))
  assert.notEqual(fingerprint(name('甲')).key,fingerprint(name('乙')).key)
})

test('本机剪贴板流必须同源主动开启，只传物品卡，断开后释放监听进程',async t=>{
  const watcher=new EventEmitter(),closed=once(watcher,'stop')
  watcher.stdout=new PassThrough()
  watcher.kill=()=>watcher.emit('stop')
  let count=0
  const server=app(undefined,null,()=>{count++;return watcher}).listen(0,'127.0.0.1')
  t.after(()=>{server.closeAllConnections();server.close()})
  await once(server,'listening')
  const root='http://127.0.0.1:'+server.address().port
  const ctrl=new AbortController()
  const request=(origin,method='POST')=>fetch(root+'/api/gear-stream',{method,signal:ctrl.signal,
    headers:{origin,'Content-Type':'application/json'}})
  assert.equal((await request('https://foreign.invalid')).status,403)
  assert.equal((await request(root,'GET')).status,405)
  assert.equal(count,0)
  const response=request(root)
  for(const data of ['', '无关文本',sword().raw])watcher.stdout.write(Buffer.from(data).toString('base64')+'\n')
  const reader=(await response).body.getReader()
  let text=''
  while(!text.includes('单手剑'))text+=new TextDecoder().decode((await reader.read()).value)
  assert.equal(text,'{}\n'+JSON.stringify({item:sword().raw})+'\n')
  ctrl.abort()
  await closed
  assert.equal(count,1)
})

async function waitFor(fn){
  for(let i=0;i<100;i++){
    if(fn())return
    await new Promise(r=>setTimeout(r,20))
  }
  assert.fail('界面超时 '+fn)
}
test('成品网页实时评估仅预览，点击装备后入库并只更新当前方案',async t=>{
  const page=readFileSync('装备解析器.html','utf8')
  const {window:w}=new JSDOM(page,{url:'http://127.0.0.1:18742/#rating',runScripts:'outside-only'})
  t.after(()=>w.close())
  const raw=encode(decode(encode({items:[sword(),item('戒指','+12 生命上限')],active:0,
    plans:[plan({主手:0,左戒:1},[group(ids.blood)]),{name:'另一套',gear:{}}]})))
  w.localStorage.setItem(storageKey,raw)
  let events,signal
  w.TextDecoder=TextDecoder
  w.fetch=async(url,options)=>{
    assert.equal(url,'/api/gear-stream')
    signal=options.signal
    return new Response(new ReadableStream({start(ctrl){events=ctrl}}))
  }
  const d=w.document,el=s=>d.querySelector(s)
  w.eval(el('script').textContent)
  const click=name=>[...d.querySelectorAll('button')].find(n=>n.textContent===name).click()
  await waitFor(()=>el('.ratingInput'))
  assert.equal(events,undefined)
  click('开启剪贴板监听')
  await waitFor(()=>events)
  const send=text=>events.enqueue(new TextEncoder().encode(text))
  const line=item=>JSON.stringify({item})+'\n'
  const ring=item('戒指','+20 生命上限')
  send('{}\n'+line('无关内容')+line(ring.raw))
  await waitFor(()=>el('.ratingTabs'))
  assert.equal(d.querySelectorAll('.ratingTabs button').length,2)
  const first=el('.totalScore span').textContent
  el('.ratingTabs button').click()
  await waitFor(()=>el('.totalScore span').textContent!==first)
  send(line(ring.raw))
  const boots=item('鞋子','{ 破碎的 前缀属性 "短跑的" (等阶：5) — 速度 }','移动速度提高 20%','--------','分裂之物')
  const bytes=new TextEncoder().encode(line(boots.raw))
  events.enqueue(bytes.slice(0,13));events.enqueue(bytes.slice(13))
  await waitFor(()=>el('.ratingHero').textContent.includes('测试鞋子'))
  assert.equal(el('.ratingCard .prefix').textContent,'破碎前缀 T5')
  assert.equal(el('.ratingCard .stat strong').textContent,'+20%')
  assert.equal(el('.ratingCard pre').textContent,boots.raw)
  assert.equal(el('.totalScore span').textContent,'+3%')
  assert.equal(el('.ratingPage .weightLine'),null)
  click('评分权重')
  await waitFor(()=>el('.ratingDialog'))
  click('冷却传送')
  await waitFor(()=>el('.travelModes button:last-child').getAttribute('aria-pressed')==='true')
  click('应用设置')
  await waitFor(()=>el('.totalScore span').textContent==='+0.9%')
  click('暂停监听')
  await waitFor(()=>signal.aborted)
  send(line(ring.raw))
  assert.equal(w.localStorage.getItem(storageKey),raw)
  const choose=v=>{el('#plan').value=v;el('#plan').dispatchEvent(new w.Event('change',{bubbles:true}))}
  choose('1')
  await waitFor(()=>el('.totalScore').textContent.includes('部分评分'))
  assert.equal(el('.totalScore span').textContent,'+1.8%')
  choose('0')
  await waitFor(()=>el('.totalScore span').textContent==='+0.9%')
  click('装备')
  await waitFor(()=>!el('.ratingPage'))
  click('装备评估')
  await waitFor(()=>el('.ratingPage'))
  assert.equal(el('.totalScore span').textContent,'+0.9%')
  assert.equal(w.localStorage.getItem(storageKey),raw)
  const saved=()=>decode(w.localStorage.getItem(storageKey))
  click('装备 · 鞋子')
  await waitFor(()=>saved().plans[0].gear.鞋子===2)
  assert.equal(saved().items[2].raw,boots.raw)
  assert.equal(el('.ratingHero button.primary').disabled,true)
  const select=el('[aria-label="从装备库评估"]')
  select.value='1'
  select.dispatchEvent(new w.Event('change',{bubbles:true}))
  await waitFor(()=>el('.ratingTabs'))
  el('.ratingTabs button:last-child').click()
  await waitFor(()=>el('.ratingHero button.primary').textContent==='装备 · 右戒')
  click('装备 · 右戒')
  await waitFor(()=>saved().plans[0].gear.右戒===1)
  assert.equal(saved().items.length,3)
  assert.deepEqual(saved().plans[0].gear,{主手:0,右戒:1,鞋子:2})
  assert.deepEqual(saved().plans[1].gear,{})
})

test('可以在Ⅱ穿上智慧鞋再切回Ⅰ，不能借用另一组的属性或相互满足初穿需求',()=>{
  const weapon=n=>item('单手剑','物理伤害: 10-20','每秒攻击次数: 1.5','暴击率: 5%','--------','+'+n+' 智慧')
  const items=[weapon(23),weapon(25),item('鞋子','需求: 智慧 32','--------','+9 智慧'),
    item('手套','需求: 智慧 34','--------','攻击附加 6 - 12 基础火焰伤害'),weapon(24),weapon(15)]
  const build={...plan({主手:0,鞋子:2,手套:3}),weapon2:{主手:1}}
  const trial=()=>baseline(items,build,defaults).before
  const first=trial()
  assert.deepEqual(first.failures,[])
  assert.equal(first.rows.find(r=>r.name==='智慧').value,39)
  assert.equal(first.alternate().rows.find(r=>r.name==='智慧').value,41)
  assert.equal(first.equipment.added.length,1)
  build.weapon2={主手:4}
  assert.deepEqual(trial().activeGear,{主手:0})
  build.weapon2={主手:1}
  build.gear.主手=5
  assert.deepEqual(trial().activeGear,{主手:5})
})

test('切换武器组时重新判断穿戴，失效装备不贡献防御、属性或攻击点伤',()=>{
  const items=[sword(),item('单手剑','物理伤害: 10-20','每秒攻击次数: 1.5','暴击率: 5%','--------','+25 智慧'),
    item('鞋子','能量护盾: 36','需求: 智慧 32','--------','+9 智慧','+38 生命上限'),
    item('手套','能量护盾: 64','需求: 智慧 34','--------','攻击附加 6 - 12 基础火焰伤害','闪电抗性 +15%')]
  const gear=Object.freeze({主手:0,鞋子:2,手套:3})
  const build={...plan(gear,[group(ids.blood)]),weapon2:{主手:1}}
  const trial=(mode,worn)=>baseline(items,{...build,gear:worn},defaults,undefined,0,mode)
  const first=trial(1,gear),second=trial(2,gear)
  const bare={主手:0}
  assert.deepEqual(first.before.activeGear,bare)
  assert.deepEqual(first.before.rows,trial(1,bare).before.rows)
  assert.ok(first.dps>0)
  assert.equal(first.dps,trial(1,bare).dps)
  assert.deepEqual(second.before.activeGear,{...gear,主手:1})
  assert.equal(second.before.equipment.totals.energy_shield,100)
  assert.ok(second.dps>trial(2,bare).dps)
  assert.deepEqual(first.before.alternate().activeGear,second.before.activeGear)
  assert.deepEqual(second.before.alternate().activeGear,bare)
  assert.deepEqual(first.before.gear,gear)
})
