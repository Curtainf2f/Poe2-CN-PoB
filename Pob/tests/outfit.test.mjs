import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {JSDOM} from 'jsdom'
import {trade} from '../assistant/trade.ts'
import {baseline} from '../src/assessment.ts'
import {defaults} from '../src/battleRules.ts'
import {emptyLoadout} from '../src/gems.ts'
import {allocate,emptyRoute} from '../src/passives.ts'
import {parseItem} from '../src/parser.ts'
import {ratingDefaults} from '../src/rating.ts'
import {encode,decode} from '../src/plans.ts'
import {exalted,optimizeOutfit,outfitNeeds,outfitSave} from '../src/outfit.ts'
import {character} from '../src/character.ts'
import {collectOutfit,outfitRounds} from '../src/outfitSearch.ts'
import {shoppingLink,readShoppingList,locateListing} from '../src/purchase.ts'

const offer=(category,name,cost,mods=[],req=[])=>{
  const weapon=category.endsWith('剑')
  const raw=['物品类别: '+category,'稀有度: 稀有',name,weapon?'双手巨剑':category==='戒指'?'红玉戒指':'生皮腰带','--------',
    ...weapon?['物理伤害: 10-20','每秒攻击次数: 1.2','暴击率: 5%']:[],'物品等级: 80','等级: 73',...req,'{ 显式词缀 }',...mods].join('\n')
  return {item:parseItem(raw),price:cost+' 崇高石'}
}
const sword=(name,cost,req=[])=>offer('双手剑',name,cost,['+10 命中值'],req)
const ring=offer('戒指','红环',10,['+50 敏捷','火焰抗性 +30%'])
const belt=offer('腰带','皮带',20,['+20 力量','闪电抗性 +35%'])
const build=(giant=true)=>({items:[],active:0,plans:[{name:'样本',gear:{},weapon2:{},route:giant?allocate(emptyRoute(),32349):emptyRoute(),
  skills:{...emptyLoadout(),level:76}}]})
const minimum={火焰:0,冰霜:0,闪电:0,混沌:0}
const opts={slots:['主手','副手'],rate:380,budget:100,minimum}
const run=(lib,items,options={})=>optimizeOutfit(baseline(lib.items,lib.plans[0],defaults,undefined,0,1,undefined,'cycles',lib),
  ratingDefaults,items,{...opts,...options})

test('双持同时校验每把与合计限价、互换、去重、等级和巨人之血',()=>{
  const a=sword('精魂 锐刃',50),b=sword('咒缚 锐刃',20)
  assert.equal(run(build(),[a,b],{perItem:50}).rows.length,2)
  assert.equal(run(build(),[a,b],{perItem:49}).rows.length,0)
  assert.equal(run(build(),[a,b],{budget:50}).rows.length,0)
  assert.equal(run(build(),[a,b],{weaponBudget:69}).rows.length,0)
  assert.equal(run(build(),[a,{...a,price:'45 崇高石'}]).rows.length,0)
  assert.equal(run(build(false),[a,b]).rows.length,0)
  assert.equal(run(build(),[a,{...b,item:{...b.item,requiredLevel:77}}]).rows.length,0)
  assert.equal(run(build(),[a,b],{minimum:undefined}).rows.length,0)
  const lib=build()
  lib.items=[a.item,b.item]
  lib.plans[0].gear={主手:0,副手:1}
  const rows=run(lib,[sword('第三把',90)],{keepWeapons:true}).rows
  assert.deepEqual(rows.map(r=>r.cost).sort((a,b)=>a-b),[0,0,90,90,90,90])
  const copy=decode(encode(outfitSave(lib,rows.find(r=>r.cost).purchases,'独立方案')))
  assert.equal(copy.items.length,3)
  assert.equal(lib.items.length,2)
  assert.equal(lib.plans[0].name,'样本')
})

test('武器、戒指和腰带联动，先补敏捷再穿剑，锁定副手且不允许自撑',()=>{
  const lib=build()
  lib.items=[sword('保留',40).item]
  lib.plans[0].gear={副手:0}
  const chosen=[sword('新剑',55,['敏捷: 16']),ring,belt]
  const config={slots:['主手','左戒','腰带'],minimum:{...minimum,火焰:30,闪电:35}}
  const out=run(lib,chosen,config)
  assert.equal(out.rows.length,1,JSON.stringify(out.problems))
  const [r]=out.rows
  assert.equal(r.cost,85)
  assert.equal(r.order[0].slot,'左戒')
  assert.equal(outfitSave(lib,r.purchases,'新').plans[0].gear.副手,0)
  assert.equal(run(lib,chosen,{...config,budget:84}).rows.length,0)
  assert.equal(run(lib,chosen,{...config,minimum:{...minimum,闪电:36}}).rows.length,0)
  const self=offer('戒指','自撑',10,['+50 敏捷','火焰抗性 +30%'],['敏捷: 50'])
  const shifted=run(lib,[chosen[0],self,belt],config).rows[0]
  assert.equal(shifted.attributeShift.count,8)
  assert.ok(shifted.modes.every(m=>m.stats.敏捷===101))
  const copy=decode(encode(outfitSave(lib,shifted.purchases,'调点',shifted.attributeShift)))
  assert.deepEqual(character(copy).failures,[])
  assert.equal(Object.values(copy.plans[0].route.choices).filter(v=>v===1).length,8)
  assert.ok(Object.values(lib.plans[0].route.choices).every(v=>v===0))
  const tooHigh=offer('戒指','不能自撑',10,['+50 敏捷','火焰抗性 +30%'],['敏捷: 92'])
  assert.equal(run(lib,[chosen[0],tooHigh,belt],config).rows.length,0)
  lib.plans[0].weapon2={主手:lib.items.push(sword('另一组',10,['智慧: 100']).item)-1}
  assert.match(run(lib,chosen,config).problems.join(' '),/Ⅱ.*智慧/)
})

test('整套预估和穿戴顺序共用调点后的属性，双组相冲突时不能各花一次共享点',()=>{
  const lib=build(false),plan=lib.plans[0]
  plan.route=allocate(emptyRoute(),42350)
  lib.items=[sword('既有武器',1,['敏捷: 16']).item,sword('另一组',1,['智慧: 12']).item]
  plan.gear={主手:0}
  const config={...opts,slots:['左戒']}
  const listing=offer('戒指','不带属性',5,['+20 生命上限'])
  const estimate=outfitNeeds(lib.items,plan,config)
  assert.equal(estimate.need[1],0)
  assert.equal(estimate.attributeShift.count,1)
  const [result]=run(lib,[listing],config).rows
  assert.equal(result.attributeShift.count,1)
  assert.ok(result.modes.every(m=>m.stats.敏捷===16&&m.stats.力量===11))
  plan.weapon2={主手:1}
  assert.equal(run(lib,[listing],config).rows.length,0)
  plan.route2=allocate(emptyRoute(),61438)
  const [ok]=run(lib,[listing],config).rows
  assert.equal(ok.attributeShift.count,2)
  assert.deepEqual(ok.modes.map(m=>[m.stats.敏捷,m.stats.智慧]),[[16,7],[16,12]])
})

test('过路点只能补部分缺口时按剩余需求取样，最终试穿不能重复抵扣',()=>{
  const lib=build(false),plan=lib.plans[0]
  plan.route=allocate(emptyRoute(),42350)
  lib.items=[sword('武器',1,['敏捷: 20','智慧: 9']).item]
  plan.gear={主手:0}
  const config={...opts,slots:['左戒']}
  assert.deepEqual(outfitNeeds(lib.items,plan,config).need.slice(0,3),[0,4,2])
  const fill=dex=>offer('戒指','补属性',5,['+'+dex+' 敏捷','+2 智慧'])
  assert.equal(run(lib,[fill(3)],config).rows.length,0)
  assert.equal(run(lib,[fill(4)],config).rows[0].attributeShift.count,1)
})

test('D 与 E 按输入汇率合并，未知价格、不同通货和同一枚戒指不能补两个位置',()=>{
  assert.equal(exalted('1/2 神圣石',380),190)
  assert.equal(exalted('3 × 崇高石',390),3)
  assert.equal(exalted('1 混沌石',380),Infinity)
  assert.equal(exalted('',380),Infinity)
  const slots=['左戒','右戒'],a={...ring,price:'1 神圣石'},b=offer('戒指','另一枚',20,['+1 力量'])
  assert.equal(run(build(),[a,a],{slots,budget:760}).rows.length,0)
  assert.equal(run(build(),[a,b],{slots,budget:399}).rows.length,0)
  assert.equal(run(build(),[a,b],{slots,budget:400}).rows[0].cost,400)
})

test('预览不联网，市集按类别共用双戒样本，限流后仅保留已读结果',async t=>{
  const calls=t.mock.method(globalThis,'fetch',()=>{throw Error('unexpected')})
  const preview=await trade.run(trade.inputSchema.parse({file:'Pob/examples/双持测试.json',action:'preview',searchMode:'outfit',
    slots:['左戒','右戒'],price:2,currency:'神圣石',scope:'quick'}))
  assert.equal(calls.mock.callCount(),0)
  assert.equal(preview.options.budget,760)
  assert.equal(preview.rounds.length,1)
  const lib=build(),search={league:'永久',deep:true,status:'securable',options:{...opts,slots:['腰带','左戒']}}
  const rounds=outfitRounds(lib,search)
  const result=await collectOutfit(search,rounds,new AbortController().signal,()=>{},async body=>{
    if(body.action==='next')throw Error('限流')
    return {requested:1,total:100,items:[{raw:belt.item.raw,price:belt.price}],cursor:'more'}
  })
  assert.equal(result.items.length,1)
  assert.match(result.partial,/限流/)
})

test('购买链接只传原文和标价，重新定位遇到同名不同词条、改价不提供传送',async()=>{
  const listing={...ring,travelId:'hidden-reference',queryId:'irrelevant'}
  const link=await shoppingLink('永久',[{slot:'左戒',listing}])
  const data=await readShoppingList(new URL(link).hash.slice(5))
  assert.equal(data.lines[0].listing.travelId,undefined)
  assert.equal(data.lines[0].listing.queryId,undefined)
  const signal=new AbortController().signal
  const exact={price:ring.price,raw:ring.item.raw,travelId:'ok'}
  const wrong={items:[{...exact,price:'11 崇高石'},{...exact,raw:exact.raw.replace('+50','+49')}]}
  assert.equal(await locateListing(data.league,ring,signal,async()=>wrong),undefined)
  const found=await locateListing(data.league,ring,signal,async body=>body.action==='search'?{...wrong,cursor:'again'}:{items:[exact]})
  assert.equal(found.travelId,'ok')
})

test('独立购买页仅在用户定位后查询，传送还需要再次点击，页面不会同步角色',async t=>{
  const url=await shoppingLink('永久',[{slot:'左戒',listing:ring}])
  const {window:w}=new JSDOM(readFileSync('装备解析器.html','utf8'),{url,runScripts:'outside-only'})
  t.after(()=>w.close())
  Object.assign(w,{Blob,TextDecoder,Response,CompressionStream,DecompressionStream})
  const calls=[]
  w.fetch=async(url,options)=>{
    assert.equal(url,'/api/trade')
    const body=JSON.parse(options.body)
    calls.push(body.action)
    if(body.action==='status')return Response.json({connected:true,verified:true})
    if(body.action==='travel')return Response.json({sent:true})
    return Response.json({requested:1,total:1,travelSupported:true,items:[{price:ring.price,raw:ring.item.raw,travelId:'local'}]})
  }
  const button=name=>[...w.document.querySelectorAll('button')].find(b=>b.textContent===name)
  async function wait(ok){
    for(let i=0;i<150;i++){if(ok())return;await new Promise(r=>setTimeout(r,20))}
    assert.fail(w.document.querySelector('main')?.textContent)
  }
  w.eval(w.document.querySelector('script').textContent)
  await wait(()=>button('重新定位'))
  assert.deepEqual(calls,['status'])
  button('重新定位').click()
  await wait(()=>button('前往藏身处'))
  assert.deepEqual(calls,['status','search'])
  button('前往藏身处').click()
  await wait(()=>calls.includes('travel'))
  assert.deepEqual(calls,['status','search','travel'])
})
