// Run from Pob with Node 24. The browser only needs the matching public rows.
import {writeFile} from 'node:fs/promises'
import {parseStat,parts,special} from '../src/affixes.ts'
import {weaponTypes} from '../src/equipment.ts'
import {parseItem} from '../src/parser.ts'
import {summarize} from '../src/totals.ts'
import regular from '../data/references.json' with {type:'json'}

async function read(name){
  const response=await fetch('https://poe.game.qq.com/api/trade2/data/'+name,{redirect:'error',signal:AbortSignal.timeout(15000)})
  if(!response.ok)throw Error(name+' HTTP '+response.status)
  return (await response.json()).result
}
const [stats,filters,leagues]=await Promise.all(['stats','filters','leagues'].map(read))
const options=(group,key)=>filters.find(g=>g.id===group).filters.find(f=>f.id===key).option.options.filter(v=>v.id)
const names={护甲:'胸甲',弓类:'弓',爪类:'爪',权杖:'短杖',盾牌:'盾',塔盾:'盾',纹章盾:'盾',圆盾:'盾'}
const categories={}
for(const part of new Set([...Object.values(parts),'盾牌'])){
  const row=options('type_filters','category').find(o=>o.text===(names[part]??part))
  if(row&&/^(accessory|armour|weapon)\./.test(row.id))categories[part]=row.id
}
// Reject ambiguous labels. Keep local weapon/armour IDs distinct from global ones.
const key=s=>s.replace(/[+\s]/g,'')
const ids=new Map()
for(const group of stats)for(const s of group.entries){
  if(s.option||!s.text.includes('#'))continue
  const k=group.id+':'+key(s.text)
  ids.set(k,ids.has(k)?null:s.id)
}
const rows=new Map()
function add(kind,line,pools){
  const raw=line.replace(/\([+-]?\d+(?:\.\d+)?[—–-][+-]?\d+(?:\.\d+)?\)|\d+(?:\.\d+)?/g,'#')
  const stat=parseStat(raw.replaceAll('#','1'))
  if(!stat.statId||stat.value!==1&&stat.unit!=='range')return
  const item=parseItem('')
  item.mods.push({type:'explicit',stats:[stat]})
  const hybridDefence=kind==='explicit'&&stat.statId==='mod:护甲与能量护盾提高#%'
  if(!hybridDefence&&summarize([item],{左戒:0}).excluded.length&&stat.scope!=='weapon'&&!/物理(攻击)?伤害的 #% 转化为(生命|魔力)偷取/.test(raw)&&
    !/和(力量|敏捷|智慧)$|与..抗性$|^(使用该武器击中时|该武器的攻击)穿透/.test(raw))return
  for(const pool of pools){
    const part=parts[pool]
    if(!categories[part])continue
    const weapon=Object.hasOwn(weaponTypes,part)
    const armour=categories[part].startsWith('armour.')&&part!=='箭袋'
    if(hybridDefence&&!armour)continue
    const local=weapon&&['attack_speed_increased','accuracy'].includes(stat.statId)||
      armour&&['armour','energy_shield','evasion','mod:护甲提高#%','mod:闪避值提高#%'].includes(stat.statId)
    const text=key(raw)+(local?'(区域)':'')
    // The public catalogue has two "# 精魂" rows. Only use the one
    // verified on body armour and amulets, never another matching label.
    const id=kind==='explicit'&&stat.statId==='spirit'&&['项链','护甲'].includes(part)
      ?stats.find(g=>g.id===kind)?.entries.find(e=>e.id==='explicit.stat_3981240776'&&key(e.text)===text)?.id
      :ids.get(kind+':'+text)
    if(!id)continue
    if(!rows.has(id))rows.set(id,{id,text:raw,parts:[]})
    const list=rows.get(id).parts
    if(!list.includes(part))list.push(part)
  }
}
for(const m of regular.mods)for(const line of m.template.split('\n'))add('explicit',line,m.tables.flatMap(t=>t.pools))
// Essence prefixes observed on CN two-handed swords use the global gain IDs.
for(const element of ['火焰','冰霜','闪电'])
  add('explicit','获得等同于#%伤害的额外'+element+'伤害',['Two_Hand_Swords'])
// Verified on CN two-handed swords, absent from the ordinary affix tables.
const attackLevel=ids.get('explicit:'+key('所有攻击技能等级 +#'))
if(attackLevel==='explicit.stat_3035140377'){
  const row=rows.get(attackLevel)??{id:attackLevel,text:'所有攻击技能等级 +#',parts:[]}
  if(!row.parts.includes('双手剑'))row.parts.push('双手剑')
  rows.set(attackLevel,row)
}
for(const m of special){
  const kind=({固有:'implicit',增幅器:'rune',渎灵词缀:'desecrated'})[m.kind]
  if(kind&&!m.text.includes('\n'))add(kind,m.text,m.pools)
}
// 国服原文与本地词缀库或角色计算覆盖范围不同，仍可用于估价和必选筛选。
for(const [kind,text,part] of [
  ['implicit','穿透目标的溢出几率 #%','箭袋'],
  ['implicit','具有 # 个咒符栏','腰带'],
  ['implicit','你的印记技能效果提高 #%','护甲'],
  ['explicit','召唤生物使用命令技能造成的伤害提高 #%','腰带']
]){
  const id=ids.get(kind+':'+key(text))
  if(!id||!categories[part])continue
  const row=rows.get(id)??{id,text,parts:[]}
  if(!row.parts.includes(part))row.parts.push(part)
  rows.set(id,row)
}
const snapshot={date:new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'}),categories,
  leagues:leagues.filter(l=>l.realm==='poe2').map(l=>l.id),currencies:options('trade_filters','price'),
  stats:[...rows.values()].sort((a,b)=>a.id.localeCompare(b.id))}
if(!snapshot.leagues.length||snapshot.stats.length<60||!categories.戒指)throw Error('国服市集目录不完整')
await writeFile('data/trade.json',JSON.stringify(snapshot).replaceAll('},{"id":','},\n{"id":')+'\n')
console.log(snapshot.stats.length+' 个词缀，'+snapshot.leagues.length+' 个交易区')
