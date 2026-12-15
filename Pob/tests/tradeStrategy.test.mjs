import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {baseline} from '../src/assessment.ts'
import {defaults} from '../src/battleRules.ts'
import {preferences} from '../src/rating.ts'
import {decode,encode} from '../src/plans.ts'
import {tradeSlots,tradeGains,defaultTradeGoal} from '../src/tradeGains.ts'
import {importListings} from '../src/tradeListings.ts'
import {ranked,tradeLink} from '../src/tradeSearch.ts'
import {baseRound,checkRound,searchRounds} from '../src/tradeRounds.ts'
import {baseChoices,probeBases,makeSearch,panelOptions,suggestPanel,itemPanel} from '../src/tradeStrategy.ts'

const example=()=>decode(readFileSync('examples/双持测试.json','utf8'))
const opts=preferences({})
function strategy(library,slot,weaponType,level=25){
  const start=baseline(library.items,library.plans[library.active],defaults)
  const {category,part,rows,worn,current}=tradeGains(library,slot,{c:defaults,opts,level,weaponType,extrasOnly:true})
  const filters={level,category,price:5,currency:'exalted',status:'securable'}
  const goal=defaultTradeGoal
  const choices=baseChoices(probeBases(start,slot,part,level,opts),goal)
  const base=choices[0],original=part===current?worn:undefined
  const field=suggestPanel(part,base,original,{start,slot,opts})
  const args={filters,rows:ranked(rows,goal,new Set()),base,field,reference:base,worn:original,attack:field==='dps'}
  const search=makeSearch(args)
  search.alternatives=panelOptions(choices,part,original)
  return {choices,base,field,args,search,rounds:searchRounds(search,'normal')}
}

test('十个部位按角色对比白装基底，独立补搜，所有链接保留预算、等级和交易状态',async()=>{
  const library=example(),raw=encode(library)
  assert.equal(tradeSlots.length,10)
  for(const slot of tradeSlots){
    const {base,choices,field,search,rounds}=strategy(library,slot)
    assert.ok(choices.length>1,slot)
    assert.ok(choices.every(b=>b.level<=25))
    assert.equal(rounds.at(-1).byBase,true)
    assert.equal(rounds.at(-1).query.type,undefined)
    const picks=choices.slice(0,3).map(c=>baseRound(search,c.name))
    assert.deepEqual(picks.map(r=>r.query.type),choices.slice(0,3).map(c=>c.name))
    assert.ok(picks.every(r=>r.sort==='sum'&&r.query.stats.length))
    assert.ok(rounds.some(r=>r.query===search.weighted&&r.sort==='sum'&&!r.query.type))
    if(['项链','左戒','右戒','腰带'].includes(slot)){
      assert.ok(base.implicit)
      assert.equal(field,undefined)
      assert.equal(rounds.length,2)
      assert.ok(rounds.every(r=>!r.query.filters.equipment_filters))
    }else{
      assert.equal(rounds.length,4)
      assert.equal(rounds[0].sort,field)
      assert.equal(rounds[0].query.stats.length,0)
      assert.ok(!rounds[0].query.filters.equipment_filters)
      assert.ok(search.threshold>0)
      assert.equal(search.mixed.filters.equipment_filters.filters[field].min,search.threshold)
      assert.ok(search.mixed.stats[0].filters.length>0)
      assert.equal(search.mixed.type,undefined)
      assert.equal(picks[0].query.filters.equipment_filters,undefined)
      assert.equal(searchRounds(search,'deep').filter(r=>r.sort&&r.sort!=='sum').length,search.alternatives.length)
    }
    assert.equal(searchRounds(search,'quick').length,1)
    for(const {query} of [...rounds.slice(0,-1),...picks]){
      const link=await tradeLink('永久',query)
      const copy=JSON.parse(gunzipSync(Buffer.from(link.split('/').at(-1),'base64url')))
      assert.deepEqual(copy,query)
      assert.equal(copy.filters.req_filters.filters.lvl.max,25)
      assert.equal(copy.status.option,'securable')
      assert.deepEqual(copy.filters.trade_filters.filters.price,{option:'exalted',max:5})
    }
  }
  assert.equal(encode(library),raw)
})

test('基底按固有属性与真实穿戴需求试算，利于当前方案的低级基底可排在前面',()=>{
  const l=example()
  const ring=strategy(l,'左戒')
  assert.equal(ring.base.name,'锻铁戒指')
  assert.ok(ring.choices.some(b=>b.level>ring.base.level))
  assert.ok(ring.base.rating.dps>0)
  const gloves=strategy(l,'手套',undefined,10)
  assert.ok(gloves.choices.every(b=>b.level<=10))
  assert.ok(gloves.choices.length<strategy(l,'手套').choices.length)
  const shield=strategy(l,'副手','盾牌')
  assert.ok(shield.base.panel.block>0)
  assert.ok(shield.search.alternatives.includes('block'))
  const wand=strategy(l,'主手','法杖')
  assert.equal(wand.field,undefined)
  assert.ok(wand.base.name)
  assert.equal(baseRound(wand.search,wand.base.name).query.type,wand.base.name)
  const sceptre=strategy(l,'主手','权杖')
  assert.equal(sceptre.field,'spirit')
  assert.equal(sceptre.base.panel.spirit,100)
})

test('组合条件只收紧综合轮，手填硬性下限在各轮保留，不重复生成等价查询',()=>{
  const {args}=strategy(example(),'副手')
  const filters={...args.filters,floors:{dps:12,pdps:5}}
  const search=makeSearch({...args,filters,custom:40})
  assert.deepEqual(search.mixed.filters.equipment_filters.filters,{dps:{min:40},pdps:{min:5}})
  for(const query of [search.primary,search.weighted,baseRound(search,'弯刀').query])
    assert.deepEqual(query.filters.equipment_filters.filters,{dps:{min:12},pdps:{min:5}})
  assert.equal(makeSearch({...args,filters,custom:10}).mixed,undefined)
  assert.throws(()=>makeSearch({...args,custom:-1}),/下限/)
  assert.equal(makeSearch({...args,rows:[]}).mixed,undefined)
})

test('市集按末尾的满品质防御数值验证顺序，试穿保留当前面板，误贴基底或低于下限不推进',()=>{
  const header='正在展示100个结果 (188个匹配项)\n'
  const glove=['忧伤 护掌','缚革护腕','手套','护甲: 53','闪避值: 42','物品等级: 25',
    '需求： 等级 19, 22 敏捷','+57 生命上限','Sum: 2.299e+4','~b/o 1 exalted','护甲64','闪避50','忽略玩家'].join('\n')
  const batch=importListings(header+glove,'手套')
  assert.deepEqual(itemPanel(batch.listings[0].item),{ar:53,ev:42})
  assert.equal(batch.values[0].闪避,50)
  assert.equal(batch.values[0].护甲,64)
  const {args}=strategy(example(),'手套')
  const s=makeSearch({...args,field:'ev',custom:51})
  const [,,mixed]=searchRounds(s,'normal')
  const base=baseRound(s,'牢固护腕')
  assert.match(checkRound(mixed,batch,'normal').warning,/下限 51/)
  assert.match(checkRound(base,batch,'normal').warning,/本轮只搜/)
  const right=importListings('正在展示1个结果\n'+glove.replace('缚革护腕','牢固护腕'),'手套')
  assert.equal(checkRound(base,right,'normal').done,true)
  const wrongOrder=importListings(header+[glove,glove.replace('闪避50','闪避60')].join('\n').replaceAll('Sum: 2.299e+4\n',''),'手套')
  assert.match(checkRound(searchRounds(s,'normal')[0],wrongOrder,'normal').warning,/从大到小/)
  const shield=importListings(['种裔 荣耀之纹','熔铸塔盾','塔盾','格挡几率: 30%','护甲: 259','物品等级: 53','获得技能 架盾','~b/o 1 exalted','护甲311'].join('\n'),'盾牌')
  assert.equal(shield.values[0].格挡几率,30)
  assert.deepEqual(shield.listings[0].item.skills,['架盾'])
  assert.equal(shield.listings[0].item.defences.护甲,259)
})
