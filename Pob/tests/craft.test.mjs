import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseItem,parseItems} from '../src/parser.ts'
import {summarize} from '../src/totals.ts'
import {comparisons} from '../src/comparison.ts'
import {decode,encode,merge} from '../src/plans.ts'
import {bases,baseOf,blank,copyDraft,counts,candidateIssues,changeTier,context,mods,maximize,pool,
  preview,rollFor,saveDraft,switchBase,validate} from '../src/craft.ts'

const gloves=parseItem(readFileSync('src/gloves.txt','utf8'))
const batch=parseItems(readFileSync('src/batch.txt','utf8'))
const lib=(...items)=>({items,plans:[{name:'当前',gear:{}}],active:0})
const byName=name=>bases.find(b=>b.name===name)
const build=(name,ids,level=82)=>{
  const b=byName(name)
  return {...blank(b),level,rolls:ids.map(id=>rollFor(b,mods.get(id)))}
}

test('实物副本仅两项差值，撤销不会写回，跨方案导入不串用',()=>{
  const before=lib(gloves)
  before.plans[0].gear.手套=0
  const unchanged=encode(before)
  const d=copyDraft(gloves)
  assert.equal(d.locked.length,0)
  d.rolls[0].values[0][0]=19
  d.rolls[3].values[0][0]=10
  const it=preview(d)
  assert.deepEqual(it.defences,gloves.defences)
  assert.deepEqual(comparisons([gloves,it],{手套:0},1)[0].changes,[
    {key:'maximum_life',from:11,to:19,delta:8},{key:'fire_resistance',from:9,to:10,delta:1}
  ])
  assert.equal(encode(before),unchanged)
  const target=saveDraft(d)
  assert.equal(target.simulation.draft.sourceRaw,gloves.raw)
  d.rolls[0].values[0][0]=10
  assert.equal(copyDraft(target).rolls[0].values[0][0],19)
  const state={items:[gloves,target],plans:[...before.plans,{name:'模拟',gear:{手套:1}}],active:1}
  assert.deepEqual(decode(encode(state)),state)
  const merged=merge(lib(parseItem(target.raw)),state)
  assert.equal(merged.items.length,3)
  assert.deepEqual(merged.plans.slice(1).map(p=>p.gear),[{手套:1},{手套:2}])
  assert.equal(merge(state,decode(encode(state))).items.length,2)
})

test('数值校验含两端，拒绝空白、非步长值、越界和非法物等',()=>{
  const d=copyDraft(gloves)
  for(const value of [9,10,19,20,null,NaN,10.5]){
    d.rolls[0].values[0][0]=value
    if([10,19].includes(value)) assert.doesNotThrow(()=>saveDraft(d))
    else assert.throws(()=>saveDraft(d),/生命上限/)
  }
  for(const level of [0,null,1.5,-5]) assert.throws(()=>saveDraft({...blank(),level}),/正整数/)
  assert.throws(()=>saveDraft({...blank(),title:'a\n物品等级: 1'}))
})

test('等阶切换保留可变值并提示越界，降低物等不丢选项，检查同组与数量',()=>{
  const d=build('绳索袖带',['IncreasedLife1'],6)
  const old=d.rolls[0]
  const next=changeTier(bases[0],old,mods.get('IncreasedLife2'))
  assert.deepEqual(next.values,old.values)
  assert.throws(()=>saveDraft({...d,rolls:[next]}),/超出范围/)
  const max=maximize({...d,rolls:[next]})
  assert.doesNotThrow(()=>saveDraft(max))
  assert.throws(()=>saveDraft({...max,level:5}),/物等不足/)
  assert.throws(()=>saveDraft({...max,rolls:[old,...max.rolls]}),/同组/)
  assert.throws(()=>saveDraft({...copyDraft(gloves),rarity:'魔法'}),/最多 1 条后缀/)
  assert.throws(()=>saveDraft({...d,rarity:'普通'}),/最多 0 条前缀/)
  const switched=switchBase(copyDraft(gloves),byName('短剑'))
  assert.equal(switched.rolls.length,4)
  assert.throws(()=>saveDraft(switched),/基底/)
  assert.doesNotThrow(()=>saveDraft(switchBase(switched,bases[0])))
})

test('样本固定移速不滚值，双数值独立，复合词缀只占一个后缀，小数精度无损',()=>{
  const amulet=copyDraft(batch[1])
  assert.equal(amulet.implicit,2.5)
  assert.equal(decode(encode(lib(saveDraft(amulet)))).items[0].mods[0].stats[0].value,2.5)
  assert.throws(()=>saveDraft({...amulet,implicit:2.55}),/步长/)
  assert.equal(maximize(amulet).implicit,4)
  const shoes=copyDraft(batch[2])
  assert.equal(saveDraft(maximize(shoes)).mods[0].stats[0].value,10)
  const body=copyDraft(batch[3])
  assert.deepEqual(maximize(body).rolls[0].values,[[2,4]])
  const ring=build('红玉戒指',['LightRadiusAndManaRegeneration1'])
  assert.deepEqual(counts(ring),{prefix:0,suffix:1})
  assert.deepEqual(saveDraft(maximize(ring)).mods[1].stats.map(s=>s.value),[12,5])
  assert.deepEqual(copyDraft(parseItem(saveDraft(ring).raw)).rolls,ring.rolls)
})

test('短剑基础伤害加一次；面板无法核对时保留局部词缀并锁定',()=>{
  const d=copyDraft(batch[0])
  assert.deepEqual(preview(d).physicalDamage,batch[0].physicalDamage)
  assert.deepEqual(preview(maximize(d)).physicalDamage,{min:8,max:14,augmented:true})
  assert.deepEqual(comparisons([batch[0],saveDraft(maximize(d))],{主手:0},1)[0].panel,
    [{label:'武器物理下限',from:7,to:8,unit:'',delta:1}])
  assert.deepEqual(preview({...d,rolls:d.rolls.slice(1)}).physicalDamage,batch[6].physicalDamage)
  const unknown=copyDraft(parseItem(batch[0].raw.replace('7-14','9-20')))
  assert.equal(context(unknown).localSafe,false)
  assert.equal(saveDraft(unknown).physicalDamage.min,9)
  assert.equal(saveDraft(unknown).simulation.status,'pending')
  assert.ok(candidateIssues(unknown,mods.get('LocalAddedPhysicalDamage1')).length)
})

test('戒指基底和显式抗性独立，全属性及全元素抗性展开，双槽单独替换',()=>{
  const items=[
    saveDraft(build('红玉戒指',['FireResist1'])),saveDraft(build('蓝玉戒指',[])),
    saveDraft(build('三相戒指',['AllAttributes1','AllResistances1']))
  ]
  const gear={左戒:0,右戒:1}
  const [left,right]=comparisons(items,gear,2)
  assert.deepEqual(left.next,{左戒:2,右戒:1})
  assert.deepEqual(right.next,{左戒:0,右戒:2})
  assert.equal(summarize(items,gear).totals.fire_resistance,26)
  const t=summarize(items,left.next).totals
  assert.deepEqual([t.strength,t.intelligence,t.dexterity,t.cold_resistance,t.fire_resistance,t.lightning_resistance,t.chaos_resistance],[2,2,2,30,10,10,0])
})

test('未知词缀和额外文字只读，待确认状态往返保留',()=>{
  const original=parseItem(gloves.raw+'\n{ 其他属性 }\n额外未知 309\n--------\n已腐化')
  const d=copyDraft(original)
  assert.equal(context(d).canSwitch,false)
  const it=saveDraft(maximize(d))
  assert.equal(it.simulation.status,'pending')
  assert.deepEqual(it.unmatched,['已腐化'])
  assert.equal(it.mods[0].stats[0].raw,'额外未知 309')
  assert.deepEqual(decode(encode(lib(it))).items[0],it)
})

test('旧版本与缺失 ID 保持历史数值并标记复核，损坏结构拒绝导入',()=>{
  const saved=saveDraft(copyDraft(gloves))
  const backup=encode(lib(saved))
  const mutate=change=>{
    const obj=JSON.parse(backup)
    change(obj.entries[0].simulation)
    return decode(JSON.stringify(obj)).items[0]
  }
  for(const change of [s=>s.version='old',s=>s.draft.rolls[0].id='unknown']){
    const old=mutate(change)
    assert.equal(old.raw,saved.raw)
    assert.match(old.simulation.review,/重新核对/)
    assert.equal(decode(encode(lib(old))).items[0].raw,saved.raw)
  }
  for(const change of [s=>s.draft.rolls[0].values=[[20]],s=>s.draft.rolls[0].values=[[12]],
    s=>s.draft.locked=[99],s=>s.draft.rolls=[null],s=>s.draft=null]){
    assert.throws(()=>mutate(change))
  }
})

test('WeGame 旧存档与本地样本整件匹配后才补等阶',()=>{
  const item=parseItem(gloves.raw.replace(/\{ (前缀属性|后缀属性)[^}]+\}/g,'{ $1 }').replace(/ \(\d+-\d+\)/g,''))
  const d=copyDraft(item,[gloves])
  assert.equal(d.sampleMatch,true)
  assert.deepEqual(d.rolls,copyDraft(gloves).rolls)
  assert.equal(saveDraft(d).simulation.draft.sourceRaw,item.raw)
  const changed=copyDraft(parseItem(item.raw.replace('+11','+12')),[gloves])
  assert.equal(changed.rolls.length,0)
  assert.equal(saveDraft(changed).simulation.status,'pending')
})

test('所有收录基底、等阶在最低物等可选，最大值快照可重新解析',()=>{
  const ids=new Set()
  for(const b of bases){
    assert.equal(baseOf(saveDraft(blank(b))),b)
    for(const mod of pool(b)){
      ids.add(mod.id)
      const d={...blank(b),level:mod.minLevel,rolls:[rollFor(b,mod,'max')]}
      assert.equal(validate(d).status,'checked')
      assert.ok(candidateIssues({...d,level:d.level-1},mod).length)
      const it=saveDraft(d)
      const copy=copyDraft(parseItem(it.raw))
      assert.deepEqual(copy.rolls,d.rolls)
      assert.equal(copy.implicit,d.implicit)
      assert.deepEqual(copy.locked,[])
    }
  }
  assert.equal(ids.size,mods.size)
})
