import {JSDOM} from 'jsdom'
import {createMarket} from '../market.mjs'
import {app} from '../server.mjs'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {test} from 'node:test'

test('打包网页经本机服务取样，严格与放宽分别显示有效样本的中位数和区间',async t=>{
  const league='测试区'
  const rows=[1,2,10,11,12].map((amount,i)=>({id:'id'+i,listing:{price:{amount,currency:'exalted'},
    indexed:new Date().toISOString(),account:{name:'anon'+Math.max(1,i)}},
    item:{league,identified:true,ilvl:82,frameType:2,name:'测试',baseType:'红玉戒指',explicitMods:['+90 生命上限','火焰抗性 +30%']}}))
  const market=createMarket(async url=>Response.json(url.includes('/search/')?{id:'ref',result:rows.map(r=>r.id)}:{result:rows}),0)
  await market({action:'connect',session:'local-test-placeholder-123456'})
  const server=app(undefined,null,undefined,()=>{},market).listen(0,'127.0.0.1')
  t.after(()=>{server.close();server.closeAllConnections()})
  await once(server,'listening')
  const origin='http://127.0.0.1:'+server.address().port
  const html=await fetch(origin).then(r=>r.text())
  const {window:w}=new JSDOM(html,{url:origin+'/#rating',runScripts:'outside-only'})
  t.after(()=>w.close())
  const d=w.document
  Object.assign(w,{Blob,CompressionStream,DecompressionStream,Response,TextDecoder,AbortController,AbortSignal,
    fetch:async(url,opts)=>url==='/api/trade-leagues'?Response.json({leagues:[league]}):
      fetch(origin+url,{...opts,headers:{...opts.headers,origin}})})
  async function wait(pred){
    for(let i=0;i<200;i++){
      if(pred())return
      await new Promise(r=>setTimeout(r,30))
    }
    assert.fail('界面超时 '+pred+' '+d.querySelector('.onlinePrice')?.textContent)
  }
  const click=text=>[...d.querySelectorAll('button')].find(el=>el.textContent===text).click()
  w.eval(d.querySelector('script').textContent)
  await wait(()=>d.querySelector('.ratingInput'))
  const box=d.querySelector('.ratingInput textarea')
  Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype,'value').set.call(box,"物品类别: 戒指\n稀有度: 稀有\n比价样本\n红玉戒指\n--------\n{ 前缀 (等阶: 3) }\n+90 生命上限\n{ 后缀 (等阶: 4) }\n火焰抗性 +30%")
  box.dispatchEvent(new w.Event('input',{bubbles:true}))
  await wait(()=>d.querySelector('.onlinePrice select')?.value===league)
  click('获取国服挂牌')
  await wait(()=>d.querySelector('.onlinePrice .estimate strong'))
  click('放宽次要条件并单独取样')
  await wait(()=>d.querySelectorAll('.onlinePrice .estimate strong').length===2)
  const summary=[...d.querySelectorAll('.onlinePrice .estimate')].map(e=>[
    e.querySelector('b').textContent,e.querySelector('strong').textContent,e.querySelector('strong + small').textContent])
  assert.deepEqual(summary,['严格样本','放宽样本'].map(title=>[title+' · 测试区','11 崇高石','中间 50% · 10.5 – 11.5 崇高石']))
  const sword='物品类别: 单手剑\n稀有度: 传奇\n翠绿獠牙\n庇护之剑\n--------\n{ 显式词缀 }\n+16 敏捷'
  for(const [i,row] of rows.entries()){
    Object.assign(row.item,{name:'翠绿獠牙',frameType:3,baseType:'庇护之剑',explicitMods:['+'+(16+i)+' 敏捷']})
  }
  Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype,'value').set.call(box,sword)
  box.dispatchEvent(new w.Event('input',{bubbles:true}))
  await wait(()=>d.querySelector('.onlinePrice input[type=number]'))
  click('查询同名挂牌')
  const offers=()=>d.querySelectorAll('textarea[aria-label="挂牌装备原文"]')
  await wait(()=>offers().length===5)
  const select=[...d.querySelectorAll('select')].find(s=>s.textContent.includes('敏捷从高到低'))
  select.value='敏捷'
  select.dispatchEvent(new w.Event('change',{bubbles:true}))
  await wait(()=>offers()[0].value.includes('+20 敏捷'))
  let copied
  Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async raw=>{copied=raw}}})
  click('复制装备')
  await wait(()=>copied===offers()[0].value)
})
