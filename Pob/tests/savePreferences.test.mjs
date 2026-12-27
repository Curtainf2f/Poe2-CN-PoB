import {test} from 'node:test'
import assert from 'node:assert/strict'
import {decode,encode,merge,planStorageKey,storageKey} from '../src/plans.ts'
import {localSession,rememberHome,withSettings} from '../src/saveFiles.ts'
import {snapshot} from '../src/share.ts'
import {addCache,cachedQuote} from '../src/portableMarket.ts'
import {fresh,uniqueBases} from '../src/uniqueFilter.ts'
import {whiteBases} from '../src/whiteFilter.ts'
import {hour,rateLeague} from '../src/tradeRates.ts'
import {marketURL} from '../src/valuation.ts'

const make=()=>({active:0,items:[],plans:[{name:'甲',gear:{}},{name:'乙',gear:{}}]})
test('迁移旧浏览器偏好，整库恢复到新设备，追加时保留目标库设置，分享剔除私有数据',t=>{
  const storage={getItem:k=>storage[k]??null,setItem:(k,v)=>storage[k]=v,removeItem:k=>delete storage[k]}
  Object.defineProperty(globalThis,'localStorage',{value:storage,configurable:true})
  t.after(()=>delete globalThis.localStorage)
  const state=make(),key=planStorageKey('local',state.plans[1])
  storage['pob.cn.trade.league']=rateLeague
  storage['pob.cn.reference.stars.1']='["词条"]'
  storage['pob.cn.filter.1.'+key]='{"minLevel":83,"sound":false}'
  storage['pob.cn.trade.zero.1.'+JSON.stringify([key,'左戒','戒指'])]='{"ids":["词缀"],"effects":[],"required":{"a":15}}'
  storage['pob.cn.queryTemplates.1']=JSON.stringify([{name:'自用',url:marketURL+'league/H4sI'}])
  storage['pob.cn.comparisons.1']=JSON.stringify([{name:'快照',at:1,version:'v',source:encode(state)}])
  storage['pob.cn.session']='请勿保存'
  const migrated=withSettings(state)
  migrated.preferences.rates={[rateLeague]:{rate:'415',chaosRate:''}}
  migrated.preferences.listings=[{league:rateLeague,mode:'普通',at:1,price:3,currency:'E',id:'a',match:{key:'x',values:[1]}}]
  migrated.plans[0].preferences={options:{outfit:{price:'5',selected:['主手','副手']},trade:{price:'100',limits:{minGain:8}},tree:{metric:'single'}}}
  const text=encode(migrated)
  assert.doesNotMatch(text,/请勿保存/)
  rememberHome(migrated,text)
  assert.ok(storage[storageKey])
  const local=localSession(make).library
  assert.deepEqual(JSON.parse(encode(local)),JSON.parse(text))
  storage['pob.cn.trade.league']='另一区'
  const restored=withSettings(decode(text),'new')
  assert.equal(restored.preferences.league,rateLeague)
  assert.equal(restored.preferences.rates[rateLeague].chaosRate,'')
  assert.equal(restored.preferences.listings[0].price,3)
  assert.equal(restored.preferences.comparisons[0].name,'快照')
  assert.equal(restored.plans[0].preferences.options.outfit.price,'5')
  assert.equal(restored.plans[1].preferences.filter.minLevel,83)
  assert.equal(restored.plans[1].preferences.trade['["左戒","戒指"]'].required.a,15)
  const combined=merge({...make(),preferences:{league:'另一区'}},restored)
  assert.equal(combined.preferences.league,'另一区')
  assert.equal(combined.plans[3].preferences.filter.sound,false)
  assert.doesNotMatch(snapshot(restored,true),/preferences|marketCache|自用/)
})

test('过滤器缓存按交易区、基底和物等合并，保留原时间，只携带报价所需数据',()=>{
  const league=rateLeague,now=Date.now(),archive={}
  const {base}=uniqueBases[0],b=[...whiteBases.values()][0],key=b.en+'@82'
  const price={at:now-1000,league,base:base.name,identifiedFloor:true,complete:true,offers:[{unit:'exalted',amount:8,seller:1,name:'物品',token:'禁止'}]}
  const white={at:now-2000,league,base:b.name,minLevel:82,offers:[]}
  addCache(archive,league,{quotes:{[base.en]:price},white:{[key]:white,[b.en+'@83']:white},rates:{league,fetchedAt:now-1000,nextUpdate:now+30000,divine:{at:now-1000,buy:400}}})
  for(const at of [now-5000,now+hour])addCache(archive,league,{quotes:{[base.en]:{...price,at}}})
  addCache(archive,'别区',{white:{[key]:white}})
  const id=JSON.stringify(['key',false])
  addCache(archive,league,{online:{[id]:{league,collected:now-100,requested:3,total:3,excluded:{},relaxed:false,
    groups:[{unit:'exalted',currency:'E',byListing:0,samples:[2,3,4].map(price=>({price,at:now-1000}))}]}}})
  const text=encode({...make(),marketCache:archive})
  assert.doesNotMatch(text,/禁止|别区/)
  const restored=decode(text),cache=restored.marketCache[league]
  assert.deepEqual(Object.keys(cache.white),[key])
  assert.equal(cache.quotes[base.en].at,price.at)
  assert.equal(fresh(cache.quotes[base.en],league,base.name,now+7*hour),false)
  assert.equal(cache.rates.divine.buy,400)
  assert.equal(cachedQuote(cache,'key',league,false,now).groups[0].estimate.median,3)
  assert.equal(cachedQuote(cache,'key',league,false,now+120000),undefined)
  assert.doesNotMatch(snapshot(restored,false),/marketCache/)
})
