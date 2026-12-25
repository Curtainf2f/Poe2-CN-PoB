import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {compare,measurements,assertDirection,direction} from '../scripts/accuracy.mjs'
import {parseItem} from '../src/parser.ts'
import {sceneConditions,decode,encode,storageKey,readWeights} from '../src/plans.ts'
import {captureComparison,replayComparison,comparisonReport} from '../src/comparisonSnapshot.ts'
import {baseline} from '../src/assessment.ts'
import {defaultCombo} from '../src/comboSteps.ts'
import {trials,scenePreferences} from '../src/rating.ts'
import {diagnostics} from '../src/diagnostics.ts'
import {defaults,mappingDefaults} from '../src/battleRules.ts'
import {character} from '../src/character.ts'

const raw="物品类别: 戒指\n稀有度: 稀有\n比价样本\n红玉戒指\n--------\n{ 前缀 (等阶: 3) }\n+90 生命上限\n{ 后缀 (等阶: 4) }\n火焰抗性 +30%"
const ring=parseItem(raw)
const lib=()=>decode(readFileSync('examples/双持测试.json','utf8'))
test('独立比较保留两套战斗条件、手填值和候选，修改共享方案后重算一致',()=>{
  const l=lib(),plan=l.plans[l.active]
  l.scene='mapping'
  l.conditions={...defaults,model:'PerennialKing',rageEnabled:true,rage:14}
  l.mappingConditions={...mappingDefaults,targets:7}
  l.weights=readWeights({dps:40,area:32,mappingArea:85,mappingShare:75})
  const copy=captureComparison('双戒试算',l,ring,'左戒')
  const start=baseline([...l.items,ring],plan,sceneConditions(l),undefined,0,undefined,defaultCombo(plan.skills.groups),'cycles',l)
  const expected=comparisonReport(start,scenePreferences(l.weights,'mapping'),trials(start,l.items.length)[0])
  assert.deepEqual(replayComparison(copy),expected)
  l.conditions.model='map'
  l.mappingConditions.targets=1
  l.weights.dps=0
  plan.skills.groups=[]
  assert.deepEqual(replayComparison(JSON.parse(JSON.stringify(copy))),expected)
  assert.throws(()=>replayComparison({...copy,version:'old'}),/版本/)
})
test('无输出时保留防御与原因，Ⅱ 组未识别词条不出现在 Ⅰ 组诊断里',()=>{
  const sword=parseItem('物品类别: 单手剑\n稀有度: 普通\n测试\n--------\n{ 显式词缀 }\n仅二组未识别效果\n+55 生命上限')
  const l={items:[sword],plans:[{name:'测试',gear:{},weapon2:{主手:0}}],active:0}
  const summary=replayComparison(captureComparison('无输出',l,ring,'右戒'))
  assert.equal(summary.output,null)
  assert.ok(summary.mean[1]>summary.mean[0])
  assert.ok(summary.scenes.every(s=>s.findings.some(v=>v.kind==='数据缺失'&&v.reason.includes('仍可核对防御'))))
  assert.doesNotMatch(JSON.stringify(summary),/仅二组/)
  const second=baseline(l.items,l.plans[0],defaults,undefined,0,2)
  assert.match(JSON.stringify(diagnostics(second)),/仅二组/)
  assert.ok(character(l,0,2).rows.find(r=>r.name==='生命上限').value>character(l).rows.find(r=>r.name==='生命上限').value)
})
test('国服面板复算，定位攻击时间差异，完整循环、伏击与免费专精分别核对',()=>{
  const rows=measurements(),lookup=Object.fromEntries(rows.map(r=>[r.id,r.local]))
  const report=compare(rows)
  assert.equal(report.filter(r=>r.vsClient==='一致').length,8)
  assert.equal(report.filter(r=>r.vsCommunity==='不可比').length,rows.length)
  assert.equal(direction(null,1),'不可比')
  assertDirection('伏击',lookup['ambush.false'],lookup['ambush.true'],'上升')
  assertDirection('关伏击',lookup['ambush.true'],lookup['ambush.false'],'下降')
  assertDirection('专精',lookup['mastery.false'],lookup['mastery.true'],'不变')
  assertDirection('取整',1,1.004,'不变')
  assert.equal(lookup['bow.reload'],11)
  assert.ok(Math.abs(lookup['bow.ignite']-266.33)<0.005)
  assert.ok(Math.abs(lookup['bow.cycle']-350.09)<0.005)
  for(const scene of ['mapping','boss']){
    const pair=rows.filter(r=>r.id.startsWith('blade.'+scene))
    assert.equal(pair.length,2)
    assert.ok(pair.every(r=>Number.isFinite(r.local)&&r.local>0))
    assert.match(pair[0].scope,scene==='mapping'?/普通怪物/:/亚曼拉/)
  }
  rows.find(r=>r.id==='sand.strike.time').local-=0.25
  const bad=compare(rows).filter(r=>r.vsClient.includes('超出'))
  assert.equal(bad.length,1)
  assert.match(bad[0].vsClient,/沙暴斩.*打击.*攻击时间/)
})

async function waitFor(test){
  for(let n=0;n<200;n++){
    if(test())return
    await new Promise(done=>setTimeout(done,20))
  }
  assert.fail('界面超时 '+test)
}
test('单文件 · 单次读取不启动监听，历史重算、条件回读、迟到请求、自动与手动分别处理',async t=>{
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'http://127.0.0.1:18742/#rating',runScripts:'outside-only'})
  t.after(()=>w.close())
  const d=w.document,el=s=>d.querySelector(s)
  const saved=encode(lib())
  w.localStorage.setItem(storageKey,saved)
  const requests=[]
  Object.assign(w,{Blob,CompressionStream,DecompressionStream,Response,TextDecoder})
  w.fetch=async(url,init)=>{
    if(url==='/api/trade-leagues')return Response.json({leagues:['普通区','专家区']})
    const cmd=JSON.parse(init.body)
    if(url==='/api/trade'&&cmd.action==='status')return Response.json({connected:false,verified:false,traffic:{mode:'normal'}})
    return new Promise(resolve=>requests.push({cmd,resolve,signal:init.signal}))
  }
  let reads=0,card='无关内容'
  Object.defineProperty(w.navigator,'clipboard',{value:{readText:async()=>{reads++;return card}}})
  w.eval(el('script').textContent)
  await waitFor(()=>el('.ratingInput'))
  const key=()=>d.dispatchEvent(new w.KeyboardEvent('keydown',{bubbles:true,code:'KeyV',altKey:true}))
  const click=text=>[...d.querySelectorAll('button')].find(b=>b.textContent===text).click()
  const enter=(name,value)=>{
    const input=el('[aria-label="'+name+'"]')
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),'value').set.call(input,value)
    input.dispatchEvent(new w.Event(input.tagName==='SELECT'?'change':'input',{bubbles:true}))
  }
  await new Promise(done=>w.setTimeout(done,40))
  key()
  assert.equal(reads,1)
  await waitFor(()=>el('.ratingInput em')?.textContent.includes('未识别'))
  card=raw;key()
  await waitFor(()=>el('.onlinePrice .quoteActions a')&&el('[aria-label="估价交易区"]')?.value==='普通区')
  assert.equal(reads,2)
  assert.equal(requests.length,0)
  assert.ok(!el('.liveOn'))
  enter('比较快照名称','换戒指')
  await waitFor(()=>el('[aria-label="比较快照名称"]').value==='换戒指')
  click('保存快照')
  await waitFor(()=>el('.diagHistory')||el('.comparisonPanel em[role="alert"]'))
  assert.ok(el('.diagHistory'),el('.comparisonPanel').textContent)
  click('收起快照')
  await waitFor(()=>!el('.diagHistory'))
  click('载入重算')
  await waitFor(()=>el('.diagHistory'))
  click('读当前条件')
  await waitFor(()=>el('.templates pre'))
  assert.match(el('.templates pre').textContent,/explicit.stat_3299347043/)
  enter('模板名称','高生命')
  await waitFor(()=>!Array.from(d.querySelectorAll('button')).find(b=>b.textContent==='保存模板').disabled)
  click('保存模板')
  await waitFor(()=>el('.templates').textContent.includes('已保存'))
  click('获取国服挂牌')
  await waitFor(()=>requests.length===1)
  enter('估价交易区','专家区')
  await waitFor(()=>requests[0].signal.aborted)
  requests[0].resolve(Response.json({league:'普通区',groups:[],relaxed:false,total:777}))
  await new Promise(r=>setTimeout(r,50))
  assert.doesNotMatch(el('.onlinePrice').textContent,/777/)
  el('.onlinePrice input[type=checkbox]').click()
  await waitFor(()=>requests.length===2)
  assert.equal(requests[1].cmd.league,'专家区')
  card=raw.replace('+90','+70')
  key()
  await waitFor(()=>requests[1].signal.aborted)
  await waitFor(()=>requests.length===3)
  assert.equal(requests[2].cmd.raw,card)
  requests[2].resolve(Response.json({error:'请重新连接国服市集'},{status:401}))
  await waitFor(()=>el('.onlinePrice').textContent.includes('请重新连接'))
  assert.ok(el('.totalScore')&&el('[aria-label="可比挂牌价"]'))
  assert.equal(w.localStorage.getItem(storageKey),saved)
})
