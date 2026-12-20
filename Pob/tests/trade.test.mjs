import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {once} from 'node:events'
import {JSDOM} from 'jsdom'
import {app} from '../server.mjs'
import {decode,encode,storageKey} from '../src/plans.ts'
import {defaultCombo} from '../src/comboSteps.ts'
import {handOptions,tradeGains} from '../src/tradeGains.ts'
import {capacity,ranked,tradeLink,tradeQuery,validLeague} from '../src/tradeSearch.ts'
import catalog from '../data/trade.json' with {type:'json'}

const example=()=>decode(readFileSync('examples/双持测试.json','utf8'))
const base={category:'accessory.ring',status:'securable',currency:'exalted'}
const rows=Array.from({length:45},(_,i)=>({id:'explicit.stat_'+i,score:i/100}))
const weights=ranked(rows,'score',new Set())
const unpack=url=>JSON.parse(gunzipSync(Buffer.from(url.split('/').at(-1),'base64url')))

test('市集每点收益按原方案独立试算，戒指分左右、连招不变、命中和局部攻速按部位区分',()=>{
  const lib=example(),saved=encode(lib),combo=defaultCombo(lib.plans[lib.active].skills.groups)
  const left=tradeGains(lib,'左戒',{combo}),right=tradeGains(lib,'右戒',{combo})
  assert.equal(left.category,'accessory.ring')
  assert.ok(left.start.rotation)
  assert.notEqual(left.start.dps,right.start.dps)
  const life=left.rows.find(r=>r.id==='explicit.stat_3299347043')
  assert.ok(life.defence>0)
  assert.equal(life.dps,0)
  assert.ok(left.rows.find(r=>r.id==='explicit.stat_3032590688').dps>0)
  assert.ok(!left.rows.some(r=>r.id==='explicit.stat_691932474'))
  assert.ok(left.rows.some(r=>r.id==='explicit.stat_803737631'))
  const sword=tradeGains(lib,'主手',{combo})
  assert.equal(sword.category,'weapon.onesword')
  assert.ok(sword.rows.some(r=>r.id==='explicit.stat_210067635'))
  assert.ok(!sword.rows.some(r=>r.id==='explicit.stat_681332047'))
  const boots=tradeGains(lib,'鞋子',{combo})
  assert.ok(ranked(boots.rows,'travel',new Set()).some(r=>r.id==='explicit.stat_2250533757'))
  assert.equal(encode(lib),saved)
})

test('主手可换武器类型，按等级选同类白装面板，在试算中清理冲突副手并重算词缀',()=>{
  const lib=example(),saved=encode(lib),combo=defaultCombo(lib.plans[lib.active].skills.groups)
  const main=handOptions.主手.flatMap(g=>g.parts)
  const off=handOptions.副手.flatMap(g=>g.parts)
  assert.deepEqual(main.map(p=>catalog.categories[p]).sort(),Object.values(catalog.categories).filter(v=>v.startsWith('weapon.')).sort())
  assert.ok(off.includes('单手剑')&&off.includes('盾牌')&&off.includes('箭袋'))
  assert.ok(!off.includes('双手剑')&&!off.includes('弓类'))
  const weaponType='双手剑'
  const two=tradeGains(lib,'主手',{weaponType,combo})
  assert.equal(two.category,'weapon.twosword')
  assert.equal(two.start.before.hands.main.category,weaponType)
  assert.equal(two.start.plan.gear.副手,undefined)
  assert.ok(two.removedOffhand&&two.start.before.hands.twoHand)
  assert.equal(two.start.before.hands.dual,false)
  assert.equal(two.base.category,weaponType)
  assert.equal(two.base.level,23)
  assert.deepEqual(two.start.before.hands.main.damage,two.base.weapon.damage)
  assert.ok(two.start.dps>0&&ranked(two.rows,'dps',new Set()).length>0)
  assert.ok(two.rows.every(r=>catalog.stats.find(s=>s.id===r.id).parts.includes(weaponType)))
  const lower=tradeGains(lib,'主手',{weaponType,level:10,combo})
  assert.equal(lower.base.level,9)
  assert.notEqual(lower.start.dps,two.start.dps)
  assert.equal(tradeGains(lib,'副手',{weaponType}).category,undefined)
  assert.equal(tradeGains(lib,'左戒',{weaponType}).category,'accessory.ring')
  assert.equal(encode(lib),saved)
})

test('空槽可直接选武器，箭袋与弓匹配，无法试算时类型链接仍保留预算和等级',async()=>{
  const lib=example(),plan=lib.plans[lib.active]
  const off=tradeGains(lib,'副手',{weaponType:'箭袋'})
  assert.match(off.blocked,/箭袋需要搭配弓/)
  assert.equal(off.rows.length,0)
  const link=await tradeLink('永久',tradeQuery({...base,category:off.category,level:15,price:3},null))
  const {stats,filters}=unpack(link)
  assert.deepEqual(stats,[])
  assert.equal(filters.type_filters.filters.category.option,'armour.quiver')
  assert.equal(filters.req_filters.filters.lvl.max,15)
  assert.equal(filters.trade_filters.filters.price.max,3)
  delete plan.gear.主手
  delete plan.gear.副手
  assert.equal(tradeGains(lib,'主手').category,undefined)
  const main=tradeGains(lib,'主手',{weaponType:'弓类'})
  assert.equal(main.category,'weapon.bow')
  assert.equal(main.base.category,'弓类')
  lib.items.push({...main.start.before.hands.main,category:'弓'})
  plan.gear.主手=lib.items.length-1
  assert.equal(tradeGains(lib,'主手').category,'weapon.bow')
  assert.equal(tradeGains(lib,'副手',{weaponType:'箭袋'}).blocked,undefined)
  assert.equal(plan.gear.副手,undefined)
})

test('按正收益降序去重递补，等级、预算计入复杂度，市集压缩链接回读不丢条件',async()=>{
  const f={...base,level:25,price:2}
  const list=ranked([...rows,...rows,{id:'a',score:-2},{id:'b',score:Infinity},{id:'c',score:null}],'score',new Set(['explicit.stat_44']))
  assert.equal(list.length,43)
  assert.equal(list[0].weight,430)
  assert.equal(capacity(base),35)
  assert.equal(capacity(f),34)
  const q=tradeQuery(f,list,1234.5)
  assert.deepEqual(q.stats[0].filters.map(r=>r.id),list.slice(0,34).map(r=>r.id))
  assert.equal(q.stats[0].type,'weight')
  assert.equal(q.filters.req_filters.filters.lvl.max,25)
  assert.deepEqual(q.filters.trade_filters.filters.price,{max:2,option:'exalted'})
  const url=await tradeLink('测试区（专家）',q)
  assert.equal(new URL(url).origin,'https://poe.game.qq.com')
  assert.ok(decodeURIComponent(url).includes('/trade2/search/poe2/测试区（专家）/'))
  assert.deepEqual(unpack(url),q)
  const standard=tradeQuery(base,weights)
  assert.equal(standard.stats[0].filters.length,35)
  assert.equal(standard.stats[0].value.min,0.001)
  assert.deepEqual(unpack(await tradeLink('永久',standard)),standard)
  await assert.rejects(tradeLink('../foo',standard),/交易区/)
  assert.equal(validLeague('../foo?test'),false)
  assert.throws(()=>tradeQuery({...base,level:101},weights))
  assert.throws(()=>tradeQuery({...base,price:-1},weights))
  assert.throws(()=>tradeQuery(base,weights,0.0001),/加权下限/)
  assert.throws(()=>tradeQuery(base,[]))
})

test('本机只代理公开交易区，拒绝跨站与非空请求，按 poe2 过滤并缓存',async t=>{
  const server=app().listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const origin='http://127.0.0.1:'+server.address().port,send=globalThis.fetch
  const remote=t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(url,'https://poe.game.qq.com/api/trade2/data/leagues')
    return Response.json({result:[{realm:'poe2',id:'新赛季'},{realm:'pc',id:'其他'}]})
  })
  const post=(from,body)=>send(origin+'/api/trade-leagues',{method:'POST',headers:{origin:from,'Content-Type':'application/json'},body})
  assert.equal((await post('https://example.com')).status,403)
  assert.equal((await post(origin,'{}')).status,400)
  for(let n=0;n<2;n++)assert.deepEqual(await (await post(origin)).json(),{leagues:['新赛季']})
  assert.equal(remote.mock.callCount(),1)
})

test('词缀价值榜可排序、按词批量归零、恢复和分槽位记忆，切换攻速后直接重排已粘贴候选',async t=>{
  const html=readFileSync('装备解析器.html','utf8'),lib=example(),raw=encode(lib)
  const {window:w}=new JSDOM(html,{url:'https://local.test/#trade',runScripts:'outside-only'})
  t.after(()=>w.close())
  Object.assign(w,{Blob,Response,CompressionStream})
  w.localStorage.setItem(storageKey,raw)
  const el=s=>w.document.querySelector(s),all=s=>[...w.document.querySelectorAll(s)]
  const wait=async fn=>{
    for(let i=0;i<200;i++){
      if(fn())return
      await new Promise(resolve=>setTimeout(resolve,20))
    }
    assert.fail(String(fn))
  }
  const link=()=>el('.tradeDirect a')?.href
  const query=()=>link()&&unpack(link())
  const weights=()=>query()?.stats[0]?.filters
  const rows=()=>all('.tradeRow:not(.tradeHead)')
  const btn=name=>all('.tradeTable button,.slotButtons button').find(b=>b.textContent.startsWith(name))
  w.eval(el('script').textContent)
  await wait(weights)
  assert.ok(el('.offlineTrade').open)
  assert.equal(el('.tradeTable details').open,false)
  el('.tradeTable summary').click()
  assert.ok(el('.tradeTable details').open)
  const first=weights()
  const pair=['explicit.stat_3032590688','implicit.stat_3032590688']
  const source=id=>rows().find(row=>row.title===id)
  const multiplier=source(pair[0]).querySelector('input[type=number]')
  multiplier.value='2'
  multiplier.dispatchEvent(new w.FocusEvent('focusout',{bubbles:true}))
  const gain=id=>weights()?.find(r=>r.id===id)?.value.weight
  const doubled=2*first.find(r=>r.id===pair[0]).value.weight
  await wait(()=>Math.abs(gain(pair[1])-doubled)<0.002)
  for(const id of pair){
    source(id).querySelector('input').click()
    await wait(()=>weights()&&!gain(id))
  }
  btn('已归零').click()
  await wait(()=>source(pair[0]))
  source(pair[0]).querySelector('input').click()
  await wait(()=>Math.abs(gain(pair[0])-doubled)<0.002)
  assert.equal(gain(pair[1]),undefined)
  btn('全部恢复').click()
  await wait(()=>weights()?.length===first.length&&gain(pair[0])===doubled/2)
  el('.tradeHead button').click()
  await wait(()=>rows()[0].title!==first[0].id)
  assert.deepEqual(weights(),first)
  const input=el('.weightTools input')
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(input,'抗性')
  input.dispatchEvent(new w.Event('input',{bubbles:true}))
  await wait(()=>btn('归零匹配'))
  const excluded=rows().map(r=>r.title)
  assert.ok(excluded.length>2)
  btn('归零匹配').click()
  await wait(()=>weights()?.length===first.length-excluded.length)
  assert.ok(weights().every(f=>!excluded.includes(f.id)))
  btn('右戒').click()
  await wait(()=>btn('已归零 0')&&weights())
  btn('左戒').click()
  await wait(()=>weights()?.length===first.length-excluded.length)
  btn('已归零').click()
  await wait(()=>btn('全部恢复'))
  assert.equal(rows().length,excluded.length)
  assert.ok(rows().every(r=>r.children[2].textContent==='0%'&&r.children[3].textContent==='0'))
  rows()[0].querySelector('button').click()
  await wait(()=>weights()?.length>first.length-excluded.length)
  btn('全部恢复').click()
  await wait(()=>weights()?.length===first.length)
  btn('主手').click()
  const speed=()=>el('[aria-label="攻速计分"]')
  await wait(()=>speed()&&query()?.stats.length===0)
  assert.equal(el('[aria-label="换装排序"]').value,'score')
  assert.equal(speed().value,'actual')
  const sword=lib.items[lib.plans[lib.active].gear.主手].raw.replace('12-24','100-200')
  const event=new w.Event('paste',{bubbles:true,cancelable:true})
  Object.defineProperty(event,'clipboardData',{value:{getData:()=>sword+'\n'+sword.replace('1.35','1.90')}})
  el('.tradePaste').dispatchEvent(event)
  const numbers=()=>all('.rankItem summary span:nth-child(3)').map(v=>v.textContent)
  await wait(()=>new Set(numbers()).size===2)
  speed().value='fixed'
  speed().dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait(()=>weights()&&numbers().length===2&&new Set(numbers()).size===1)
  assert.match(el('.rankDetail').textContent,/按原属性试穿/)
  assert.ok(!el('.guideSteps').textContent.includes('总伤'))
  assert.ok(!weights().some(f=>f.id.startsWith('trial.')||f.id.endsWith('stat_210067635')))
  btn('副手').click()
  await wait(()=>speed()?.value==='actual')
  assert.equal(el('[aria-label="换装排序"]').value,'score')
  btn('主手').click()
  await wait(()=>speed()?.value==='fixed')
  assert.ok(Object.keys(w.localStorage).some(k=>k.startsWith('pob.cn.trade.zero')&&JSON.parse(w.localStorage.getItem(k)).fixed))
  assert.equal(w.localStorage.getItem(storageKey),raw)
})

test('市集切换全局攻速权重后，已导入的主手按综合提升重排，链接和单项排序同步更新',async t=>{
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test/#trade',runScripts:'outside-only'})
  t.after(()=>w.close())
  Object.assign(w,{Blob,Response,CompressionStream})
  const lib=example()
  w.localStorage.setItem(storageKey,encode(lib))
  const el=s=>w.document.querySelector(s),all=s=>[...w.document.querySelectorAll(s)]
  const wait=async fn=>{
    for(let i=0;i<200;i++){
      if(fn())return
      await new Promise(resolve=>setTimeout(resolve,20))
    }
    assert.fail(String(fn))
  }
  const button=name=>all('button').find(b=>b.textContent===name)
  const metric=()=>el('[aria-label="换装排序"]')
  const stats=()=>el('.tradeDirect a')&&unpack(el('.tradeDirect a').href).stats
  const ranked=()=>all('.rankItem summary strong').map(e=>e.textContent)
  w.eval(el('script').textContent)
  await wait(()=>button('主手'))
  button('主手').click()
  await wait(()=>el('[aria-label="攻速计分"]')&&stats()?.length===0)
  const raw=lib.items[lib.plans[lib.active].gear.主手].raw
  const fast=raw.replace('练习剑','纯攻速').replace('1.35','1.62')+'\n攻击速度提高 20%'
  const life=raw.replace('练习剑','生命')+'\n+180 生命上限'
  const both=fast.replace('纯攻速','带攻速').replace('12-24','15-30')
  const event=new w.Event('paste',{bubbles:true,cancelable:true})
  Object.defineProperty(event,'clipboardData',{value:{getData:()=>[fast,both,life].join('\n')}})
  el('.tradePaste').dispatchEvent(event)
  await wait(()=>ranked().length===3)
  assert.match(ranked()[0],/生命/)
  assert.match(el('.rankHead').textContent,/综合增幅/)
  button('评分权重').click()
  await wait(()=>button('忽略'))
  button('忽略').click()
  await wait(()=>el('[aria-label="攻速词条权重"]').value==='0')
  button('应用设置').click()
  await wait(()=>ranked().length===2&&stats()?.[0]?.type==='weight')
  assert.match(ranked()[1],/带攻速/)
  assert.doesNotMatch(JSON.stringify(stats()),/stat_210067635|"not"/)
  assert.doesNotMatch(el('.guideSteps').textContent,/总伤/)
  metric().value='dps'
  metric().dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait(()=>ranked().length===1&&stats()?.[0]?.type==='weight')
  assert.match(ranked()[0],/带攻速/)
  assert.doesNotMatch(JSON.stringify(stats()),/stat_210067635|"not"/)
  assert.match(el('.rankDetail').textContent,/按原属性试穿/)
})

test('离线市集直接打开或复制当前条件，调整下限、预算、词缀及部位时同步更新链接',async t=>{
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url:'https://local.test/#trade',runScripts:'outside-only'})
  t.after(()=>w.close())
  Object.assign(w,{Blob,Response,CompressionStream})
  const raw=encode(decode(encode(example())))
  w.localStorage.setItem(storageKey,raw)
  const el=selector=>w.document.querySelector(selector)
  const wait=async fn=>{
    for(let i=0;i<250;i++){
      if(fn())return
      await new Promise(resolve=>setTimeout(resolve,20))
    }
    assert.fail(String(fn))
  }
  const link=()=>el('.tradeDirect a')?.href
  w.eval(el('script').textContent)
  await wait(link)
  assert.equal(el('.tradePage form, .tradePage a[href^="javascript:"]'),null)
  assert.deepEqual([...w.document.querySelectorAll('.tradeDirect a,.tradeDirect button')].map(e=>e.textContent),['打开国服市集 ↗','复制链接'])
  assert.equal(el('.tradeDirect a').target,'_blank')
  assert.equal(el('.tradeDirect a').rel,'noreferrer')
  assert.equal(el('.tradeDirect a').textContent,'打开国服市集 ↗')
  let copied
  Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async value=>{copied=value}}})
  el('.tradeDirect button').click()
  await wait(()=>copied===link())
  const setNumber=(field,n)=>{
    Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(field,String(n))
    field.dispatchEvent(new w.Event('input',{bubbles:true}))
  }
  const floor=el('.tradeFields input[step="0.001"]')
  setNumber(floor,34375)
  await wait(()=>link()&&unpack(link()).stats[0].value.min===34375)
  assert.notEqual(link(),copied)
  assert.equal(el('.tradeWide span small').textContent,'线性估分约 34.375%')
  assert.equal(el('.tradeDirect button').textContent,'复制链接')
  w.navigator.clipboard.writeText=async()=>{throw Error('blocked')}
  el('.tradeDirect button').click()
  await wait(()=>el('.tradeDirect input')?.value===link())
  setNumber(floor,'')
  await wait(()=>link()&&unpack(link()).stats[0].value.min===0.001)
  assert.equal(el('.tradeWide span small'),null)
  assert.ok(decodeURIComponent(link()).includes(catalog.leagues[0]))
  const first=unpack(link()).stats[0].filters
  assert.ok(first.length>5)
  el('.tradeRow input').click()
  await wait(()=>link()&&unpack(link()).stats[0].filters.length===first.length-1)
  assert.ok(!unpack(link()).stats[0].filters.some(r=>r.id===first[0].id))
  setNumber(floor,0.0001)
  await wait(()=>!link()&&el('.guide em')?.textContent.includes('加权下限'))
  assert.ok(el('.tradePaste').disabled)
  assert.ok(el('.guidePaste button').disabled)
  setNumber(floor,5000)
  setNumber(el('.tradeFields input[step="any"]'),2)
  await wait(()=>link()&&unpack(link()).filters.trade_filters?.filters.price.max===2)
  const withBudget=unpack(link())
  assert.equal(withBudget.stats[0].value.min,5000)
  assert.equal(withBudget.filters.trade_filters.filters.price.option,'exalted')
  assert.ok(!withBudget.stats[0].filters.some(r=>r.id===first[0].id))
  const slot=name=>[...w.document.querySelectorAll('.slotButtons button')].find(b=>b.textContent===name).click()
  assert.equal(w.document.querySelectorAll('.slotButtons button').length,10)
  const select=(field,value)=>{
    field.value=value
    field.dispatchEvent(new w.Event('change',{bubbles:true}))
  }
  const category=()=>link()&&unpack(link()).filters.type_filters.filters.category.option
  const weapon=()=>el('.tradeFields optgroup')?.parentElement
  const currency=()=>el('.tradeFields option[value="equivalent"]').parentElement
  select(currency(),'equivalent')
  await wait(()=>link()&&!unpack(link()).filters.trade_filters.filters.price.option)
  setNumber(el('.tradeFields input[placeholder="留空不计混沌石"]'),25)
  await wait(()=>link()&&unpack(link()).filters.trade_filters.filters.price.max===2)
  assert.deepEqual(unpack(link()).filters.trade_filters.filters.price,{max:2})
  select(currency(),'exalted')
  await wait(()=>link()&&unpack(link()).filters.trade_filters.filters.price.option==='exalted')
  assert.equal(weapon(),undefined)
  slot('主手')
  await wait(()=>category()==='weapon.onesword')
  assert.equal(weapon().value,'单手剑')
  assert.deepEqual(unpack(link()).stats,[])
  assert.equal(unpack(link()).filters.equipment_filters,undefined)
  el('.dpsFloors .guidePresets button').click()
  await wait(()=>link()&&unpack(link()).filters.equipment_filters?.filters.dps.min===24)
  const dps=el('.dpsFloors input')
  setNumber(dps,'')
  await wait(()=>link()&&!unpack(link()).filters.equipment_filters)
  const paste=raw=>{
    const e=new w.Event('paste',{bubbles:true,cancelable:true})
    Object.defineProperty(e,'clipboardData',{value:{getData:()=>raw}})
    el('.tradePaste').dispatchEvent(e)
  }
  const lib=example(),weaponText=lib.items[lib.plans[lib.active].gear.主手].raw
  paste(weaponText+'\n'+weaponText.replace('练习剑','强剑').replace('12-24','120-240'))
  await wait(()=>el('.rankItem strong')?.textContent.includes('强剑'))
  assert.equal(w.document.querySelectorAll('.rankItem').length,1)
  el('.rankInfo button').click()
  await wait(()=>w.document.querySelectorAll('.rankItem').length===2)
  paste(weaponText)
  await wait(()=>el('.guide small[role=status]').textContent.includes('重复 1'))
  el('.rankItem summary').click()
  el('.rankItem .primary').click()
  await wait(()=>el('.ratingHero h2')?.textContent.includes('强剑'))
  assert.match(el('.ratingTabs [aria-pressed=true]').textContent,/主手/)
  ;[...w.document.querySelectorAll('.pageTabs button')].find(b=>b.textContent==='市集').click()
  await wait(()=>!el('.ratingHero')&&el('.tradePaste'))
  assert.equal(w.document.querySelectorAll('.rankItem').length,2)
  select(weapon(),'双手剑')
  await wait(()=>category()==='weapon.twosword')
  assert.equal(el('.rankItem'),null)
  assert.deepEqual(unpack(link()).stats,[])
  el('.dpsFloors input[type=checkbox]').click()
  await wait(()=>link()&&unpack(link()).stats.length>0)
  assert.ok(el('.tradeHelp').textContent.includes('仪式之剑'))
  assert.ok(unpack(link()).stats[0].filters.length>0)
  assert.equal(unpack(link()).filters.trade_filters.filters.price.max,2)
  slot('副手')
  await wait(()=>category()==='weapon.onesword')
  select(weapon(),'盾牌')
  await wait(()=>category()==='armour.shield')
  select(weapon(),'箭袋')
  await wait(()=>category()==='armour.quiver')
  assert.equal(unpack(link()).stats.length,0)
  assert.match(el('.tradeFields').textContent,/不限制加权总和/)
  slot('鞋子')
  await wait(()=>link()&&unpack(link()).filters.type_filters.filters.category.option==='armour.boots')
  assert.equal(weapon(),undefined)
  assert.equal(unpack(link()).stats.length,0)
  el('.guideSkip').click()
  await wait(()=>link()&&unpack(link()).stats.length===1)
  assert.equal(unpack(link()).stats[0].value.min,5000)
  assert.equal(w.localStorage.getItem(storageKey),raw)
})
