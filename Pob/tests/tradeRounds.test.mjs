import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {gunzipSync} from 'node:zlib'
import {decode,encode,storageKey} from '../src/plans.ts'
import {baseline} from '../src/assessment.ts'
import {defaults} from '../src/battleRules.ts'
import {preferences} from '../src/rating.ts'
import {tradeQuery} from '../src/tradeSearch.ts'
import {importListings,listingKey,listingBase} from '../src/tradeListings.ts'
import {searchRounds,checkRound,bestBases,pickBases} from '../src/tradeRounds.ts'
import {rankTrials,tradeTrials} from '../src/tradeWeapons.ts'

const f={category:'weapon.onesword',level:25,status:'securable',price:1,currency:'exalted'}
const primary=tradeQuery(f,null)
const weighted=tradeQuery(f,[{id:'explicit.stat_9187492',weight:100}])
const search={primary,weighted,attack:true}
const example=()=>decode(readFileSync('examples/双持测试.json','utf8'))
const page=(n,offset=0,sum=false)=>'正在展示100个结果 (427个匹配项)\n'+Array.from({length:n},(_,i)=>{
  const j=i+offset
  return `试穿${j} 锋刃
练习剑
单手剑
物理伤害: ${120-j}-${155-j}
暴击率: 5.00%
每秒攻击次数: 1.50
物品等级: 30
需求： 等级 20
${sum?'Sum: '+(90-j)+'e+2\n':''}~b/o 1 exalted
每秒造成伤害${220-j}
每秒物理伤害${220-j}
询价:
1×崇高石
忽略玩家`
}).join('\n')

test('分轮区分快速、推荐和深搜，限定条件不变，满页和全部匹配分开判断',()=>{
  assert.deepEqual(searchRounds(search,'quick').map(r=>r.sort),['dps'])
  assert.deepEqual(searchRounds(search,'deep').map(r=>r.sort),['dps','pdps','edps','sum'])
  const [a,b]=searchRounds(search,'normal')
  assert.equal(a.query,primary)
  assert.equal(b.query,weighted)
  assert.deepEqual(a.query.filters,b.query.filters)
  const parse=s=>importListings(s,'单手剑',[],primary)
  const check=s=>checkRound(a,parse(s),'normal')
  assert.equal(check(page(100)).full,false)
  assert.equal(check(page(5).replace('100个结果 (427个匹配项)','5个结果')).full,true)
  assert.match(check(page(10)).warning,/还差 20/)
  assert.match(check(page(30).replace('伤害220','伤害15')).warning,/从大到小/)
  assert.equal(check(page(30)).done,true)
  assert.match(checkRound(b,parse(page(30)),'normal').warning,/Sum/)
  assert.equal(checkRound(b,parse(page(30,0,true)),'normal').done,true)
  assert.equal(parse(page(3).replace('1 exalted','2 exalted').replace('等级 20','等级 26').replace('1 exalted','1 divine')).outside,2)
  assert.equal(parse(page(1).replace('1 exalted','3/2 exalted')).outside,1)
  assert.equal(parse(page(1).replace('1 exalted','1/2 exalted')).added,1)
  assert.equal(parse(page(1).replace('1 exalted','1/0 exalted')).added,0)
  const plain=page(1).replace('~b/o 1 exalted','')
  assert.equal(parse(plain).added,1)
  for(const price of ['1×混沌石','3/2 × 崇高石',''])assert.equal(parse(plain.replace('1×崇高石',price)).outside,1)
  const both=tradeQuery({...f,currency:'exalted_divine'},null)
  assert.equal(importListings(plain.replace('崇高石','混沌石'),'单手剑',[],both).outside,1)
})

test('角色试穿同分按实际价格排序，优先使用折价，缺价放末尾',()=>{
  const {item}=importListings(page(1),'单手剑').listings[0]
  const rows=['10 崇高石','2 崇高石','','1 神圣石'].map(price=>({
    issues:[],rating:{score:5},listing:{item,price,cost:price==='1 神圣石'?400:undefined}
  }))
  assert.deepEqual(rankTrials(rows,'score').map(r=>r.listing.price),['2 崇高石','10 崇高石','1 神圣石',''])
})

test('国服戒指与手套文本按对应槽位评估，区分市集满品质和装备面板',()=>{
  const ring=`劲风 魔环
红玉戒指
戒指
物品等级: 60
需求： 等级 20
火焰抗性 +25%
+47 生命上限
+25 智慧
Sum: 4700
~b/o 1 exalted`
  const glove=`心灵 护指
绳索袖带
手套
护甲: 25
能量护盾: 12
物品等级: 8
需求： 等级 5
+12 护甲
+6 能量护盾上限
+25 生命上限
Sum: 2500
~b/o 1 exalted
护甲30
能量护盾14`
  const batch=importListings(ring+'\n'+glove,'戒指')
  assert.equal(batch.other,1)
  assert.equal(batch.listings[0].item.name,'劲风 魔环')
  assert.deepEqual(importListings(glove,'手套').listings[0].item.defences,{护甲:25,能量护盾:12})
  const lib=example(),start=baseline(lib.items,lib.plans[lib.active],defaults)
  const trial=slot=>tradeTrials(start,slot,batch.listings,preferences({}))[0]
  assert.notEqual(trial('左戒').rating.dps,trial('右戒').rating.dps)
  assert.ok(trial('右戒').rating.defence>0)
})

test('排序只取有效正收益，分数相同不依赖粘贴顺序',()=>{
  const candidates=importListings(page(12),'单手剑').listings
  const rows=candidates.map((listing,i)=>({listing,issues:i===1?['等级不足']:[],rating:{dps:i===2?-1:10,score:5}}))
  const names=arr=>rankTrials(arr,'dps').filter(r=>r.gain>0).map(r=>r.listing.item.name)
  assert.equal(names(rows).length,10)
  assert.deepEqual(names(rows),names([...rows].reverse()))
})

test('补搜按先前实物的前十件数、最高增幅选多个基底，过滤重复、未导入、负收益和无法比较项',()=>{
  const names=['放血匕首','拆信小刀','幻影短剑','放血匕首','幻影短剑','拆信小刀','幻影短剑','幻影短剑','幻影短剑','幻影短剑','黑曜石匕首']
  const hit=(base,gain,id=base)=>({listing:{item:{raw:String(id),rarity:'稀有',category:'匕首',base},price:'1 崇高石'},gain})
  const rows=names.map((name,i)=>hit(name,25-i,i))
  rows.push(rows[0],hit('朴实匕首',null),hit('朴实匕首',-0.5,'降级'),hit('低阶',0))
  const sample=new Set(rows.map(r=>listingKey(r.listing)))
  rows.push(hit('后续补搜',99))
  const ranked=bestBases(rows.reverse(),sample)
  assert.deepEqual(pickBases(ranked,3).map(p=>[p.name,p.top,p.peak]),[['幻影短剑',6,23],['放血匕首',2,25],['拆信小刀',2,24]])
  assert.equal(pickBases(ranked,5).length,4)
  assert.equal(pickBases(ranked,3,'黑曜石匕首').length,4)
  assert.equal(pickBases(ranked,3,'拆信小刀').length,3)
  assert.deepEqual(bestBases(rows,new Set()),[])
  assert.equal(listingBase({rarity:'魔法',category:'戒指',name:'抛光的 红玉戒指'}),'红玉戒指')
  assert.equal(listingBase({rarity:'魔法',category:'匕首',name:'无法识别的名字'}),undefined)
})

test('界面从副手一键搜集到补搜、去重、前十、复制名称，剪贴板拒绝时可直接粘贴',async t=>{
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test/#trade',runScripts:'outside-only'})
  t.after(()=>w.close())
  Object.assign(w,{Blob,Response,CompressionStream})
  const raw=encode(decode(encode(example())))
  w.localStorage.setItem(storageKey,raw)
  const el=s=>w.document.querySelector(s)
  const wait=async fn=>{
    for(let i=0;i<250;i++){
      if(fn())return
      await new Promise(resolve=>setTimeout(resolve,20))
    }
    assert.fail(String(fn)+' '+el('.guide')?.textContent)
  }
  const query=()=>{const url=el('.tradeDirect a')?.href;return url&&JSON.parse(gunzipSync(Buffer.from(url.split('/').at(-1),'base64url')))}
  const multi=(n,offset=0,sum=false)=>page(n,offset,sum).replace(/试穿(\d+) 锋刃\n练习剑/g,(_,i)=>
    '试穿'+i+' 锋刃\n'+(i%10<6?'练习剑':i%10<8?'弯刀':'短剑'))
  let clip=multi(10)
  Object.defineProperty(w.navigator,'clipboard',{value:{readText:async()=>clip,writeText:async s=>{clip=s}}})
  w.eval(el('script').textContent)
  await wait(query)
  const click=label=>[...w.document.querySelectorAll('button')].find(b=>b.textContent===label).click()
  click('副手')
  await wait(()=>query()?.filters.type_filters.filters.category.option==='weapon.onesword')
  assert.equal(query().filters.trade_filters.filters.price.max,1)
  const read=()=>click('读取剪贴板并排名')
  read()
  await wait(()=>el('.guide em')?.textContent.includes('还差 20'))
  clip=multi(30)
  read()
  await wait(()=>query()?.stats.length===1)
  assert.match(el('.guide').textContent,/Sum/)
  const firstId=query().stats[0].filters[0].id
  el('.tradeRow input').click()
  const removed=()=>query()?.stats[0]?.filters.every(f=>f.id!==firstId)
  await wait(removed)
  assert.match(el('.guideSteps [aria-current]').textContent,/关键词缀/)
  assert.match(el('.rankInfo').textContent,/去重后 30 件/)
  assert.equal(query().filters.req_filters.filters.lvl.max,25)
  assert.equal(query().filters.trade_filters.filters.price.max,1)
  clip=multi(30,10,true)
  read()
  await wait(()=>query()?.type==='练习剑')
  assert.ok(removed())
  const secondId=query().stats[0].filters[0].id
  el('.tradeRow input').click()
  await wait(()=>query()?.type==='练习剑'&&query().stats[0].filters.every(f=>f.id!==secondId))
  assert.ok(removed())
  assert.equal(w.document.querySelectorAll('.baseQueue>div').length,3)
  assert.match(el('.guideSteps').textContent,/已覆盖/)
  assert.equal(query().filters.trade_filters.filters.price.max,1)
  const one=page(1,0,true).replace('100个结果 (427个匹配项)','1个结果')
  clip=one.replace('练习剑','弯刀').replace('试穿0','贴错')
  read()
  await wait(()=>el('.guide em')?.textContent.includes('本轮只搜'))
  assert.equal(query().type,'练习剑')
  clip=one
  read()
  await wait(()=>query()?.type==='弯刀')
  assert.match(el('.baseQueue').textContent,/已读取 1 件/)
  click('跳过此基底')
  await wait(()=>query()?.type==='短剑')
  clip=one.replace('练习剑','短剑').replace('试穿0','试穿8').replace('120-155','112-147')
  read()
  await wait(()=>el('.guideDone'))
  assert.match(el('.rankInfo').textContent,/去重后 40 件/)
  assert.equal(w.document.querySelectorAll('.rankItem').length,10)
  assert.match(el('.rankItem strong').textContent,/试穿0 锋刃/)
  el('.rankItem summary').click()
  assert.match(el('.rankDetail').textContent,/首次导入 · 第 1 轮 · 总伤/)
  click('复制名称')
  await wait(()=>clip==='试穿0 锋刃')
  click('查看全部 40 件')
  await wait(()=>w.document.querySelectorAll('.rankItem').length===40)
  const last=w.document.querySelectorAll('.rankItem')[39]
  assert.equal(last.querySelector('.rankDetail'),null)
  last.querySelector('summary').click()
  await wait(()=>last.querySelector('.rankDetail pre'))
  click('清空候选')
  await wait(()=>!el('.rankItem')&&query()?.stats.length===0)
  w.navigator.clipboard.readText=async()=>{throw Error('no permission')}
  read()
  await wait(()=>w.document.activeElement===el('.tradePaste'))
  const e=new w.Event('paste',{bubbles:true,cancelable:true})
  Object.defineProperty(e,'clipboardData',{value:{getData:()=>page(7).replace('100个结果 (427个匹配项)','7个结果')}})
  el('.tradePaste').dispatchEvent(e)
  await wait(()=>el('.guideDone')?.textContent.includes('不用再补搜'))
  assert.equal(w.document.querySelectorAll('.rankItem').length,7)
  click('清空候选')
  await wait(()=>!el('.rankItem')&&query()?.stats.length===0)
  let resolveRead
  w.navigator.clipboard.readText=()=>new Promise(resolve=>{resolveRead=resolve})
  read()
  await wait(()=>el('.guidePaste button').disabled)
  const direct=new w.Event('paste',{bubbles:true,cancelable:true})
  Object.defineProperty(direct,'clipboardData',{value:{getData:()=>page(3).replace('100个结果 (427个匹配项)','3个结果')}})
  el('.tradePaste').dispatchEvent(direct)
  assert.ok(direct.defaultPrevented)
  resolveRead(page(8))
  await wait(()=>el('.guideDone')&&!el('.guidePaste button').disabled)
  assert.equal(w.document.querySelectorAll('.rankItem').length,3)
  click('左戒')
  await wait(()=>query()?.filters.type_filters.filters.category.option==='accessory.ring')
  assert.equal(el('.baseQueue'),null)
  const rings=['红玉戒指','蓝玉戒指','黄玉戒指','紫晶戒指']
  const ring=(base,i)=>['测试 戒指'+i,base,'戒指','物品等级: 20','需求： 等级 20','+'+(300-i)+' 生命上限','Sum: '+(8000-i),'~b/o 1 exalted','忽略玩家'].join('\n')
  w.navigator.clipboard.readText=async()=>clip
  clip='正在展示100个结果 (200个匹配项)\n'+Array.from({length:30},(_,i)=>ring(rings[i%4],i)).join('\n')
  read()
  await wait(()=>query()?.type&&el('.baseQueue'))
  assert.equal(w.document.querySelectorAll('.baseQueue>div').length,3)
  assert.equal(w.document.querySelectorAll('.guideSteps span').length,2)
  const limit=el('[aria-label="自动补搜基底数量"]')
  limit.value='4'
  limit.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait(()=>w.document.querySelectorAll('.baseQueue>div').length===4)
  const names=()=>[...w.document.querySelectorAll('.baseQueue strong')].map(b=>b.textContent.slice(3))
  const ordered=names()
  assert.deepEqual([...ordered].sort(),[...rings].sort())
  clip='正在展示1个结果\n'+ring(ordered[0],-100)
  read()
  await wait(()=>query()?.type===ordered[1])
  assert.deepEqual(names(),ordered)
  assert.match(el('.rankInfo').textContent,/去重后 31 件/)
  assert.equal(el('[aria-label="自动补搜基底数量"]'),null)
  click('清空候选')
  await wait(()=>!el('.baseQueue')&&query()&&!query().type)
  click('跳过本轮')
  await wait(()=>el('.guideDone')?.textContent.includes('已跳过补搜'))
  assert.equal(query(),undefined)
  assert.equal(w.localStorage.getItem(storageKey),raw)
})
