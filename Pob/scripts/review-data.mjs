import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve,join} from 'node:path'
import {createHash} from 'node:crypto'

const root=fileURLToPath(new URL('../data/',import.meta.url))
const output=fileURLToPath(new URL('../../.tmp/pob-data-review/',import.meta.url))
const files=['manifest','workbench','filterBases','references','special','gems','mechanics','passives','trade']
const read=(dir,f)=>JSON.parse(readFileSync(join(dir,f+'.json'),'utf8').replace(/^\uFEFF/,''))
export const loadData=(dir=root)=>Object.fromEntries(files.map(f=>[f,read(dir,f)]))
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const from={
  manifest:['社区 PoB2 与 PoE2DB','简中 / 英文'],workbench:['社区 PoB2 与 PoE2DB','简中 / 英文'],
  filterBases:['社区 PoB2 与 PoE2DB','简中 / 英文'],references:['PoE2DB','简中'],special:['PoE2DB','简中'],
  gems:['社区 PoB2 与 PoE2DB','简中 / 英文'],mechanics:['社区 PoB2 与本机校准','英文 / 简中'],
  passives:['社区 PoB2 与 PoE2DB','简中 / 繁转简 / 英文回退'],trade:['腾讯国服市集','简中']
}
function sources(data){
  return files.map(key=>{
    const d=data[key],date=d.snapshot??d.date??d.version?.match(/^\d{4}-\d{2}-\d{2}$/)?.[0]
    const digits=d.version?.match(/-(\d{4})(\d{2})(\d{2})$/)
    return {file:key+'.json',source:from[key][0],language:from[key][1],hash:hash(d),
      patch:data.manifest.gameVersion??'未记录',commit:d.commit??null,version:d.version??null,
      date:date??(digits?digits.slice(1).join('-'):null),
      verification:key==='trade'?'国服映射快照':key==='mechanics'?'部分面板有样本，见 accuracy.mjs':'国服版本待核对'}
  })
}
const table=(records,fields,id=r=>r.id,label=r=>r.name)=>({records,fields,id,label})
function tables(d){
  return {
    bases:table(d.workbench.bases,['id','name','category','pool','requirements']),
    craft:table(d.workbench.mods,['id','group','components','minLevel']),
    pools:table(Object.entries(d.workbench.pools),[],r=>r[0],r=>r[0]),
    filterBases:table(d.filterBases.bases,['name','category','cls','en','level'],r=>r.cls+'/'+r.en),
    affixes:table(d.references.mods,['id','group','type','template','tables'],undefined,r=>r.template),
    special:table(d.special.mods,[0,1,2,3,4,5,6],r=>r[0],r=>r[3]),
    gems:table(d.gems.gems,['id','name','en','tier','tags']),
    mechanics:table(Object.entries(d.mechanics.gems).map(([id,record])=>({id,record})),['id','record'],undefined,r=>r.id),
    passives:table(d.passives.nodes,['id','name','kind','stats','links']),
    trade:table(d.trade.stats,['id','text','parts'],undefined,r=>r.id.split('.')[0]+' / '+r.text)
  }
}
function changes(a,b,path,result){
  if(a===b)return
  if(a&&b&&typeof a==='object'&&typeof b==='object'){
    for(const k of new Set([...Object.keys(a),...Object.keys(b)]))changes(a[k],b[k],path+'.'+k,result)
  }else result.push({path,before:a,after:b})
}
export function reviewData(before,next){
  const report={sources:sources(next),errors:[],added:[],removed:[],changed:[],idChanges:[],ambiguous:[],
    fallbacks:[],unweighted:next.references.unweighted,invalidSamples:[],checks:[],calibration:[]}
  const a=tables(before),b=tables(next)
  for(const [key,table] of Object.entries(b)){
    const {records,id,label,fields}=table
    const prior=new Map(a[key].records.map(r=>[id(r),r])),seen=new Map(),labels=new Map()
    if(!Array.isArray(records))throw Error(key+' 缺少数组')
    for(const [index,r] of records.entries()){
      const missing=fields.filter(k=>r?.[k]==null)
      if(missing.length){report.errors.push(key+'['+index+'] 缺列 '+missing.join('、'));continue}
      const token=id(r),name=label(r),path=key+'['+token+']'
      if(seen.has(token))report.errors.push(path+' 编号重复')
      seen.set(token,r)
      if(labels.has(name)&&['trade','affixes','filterBases','gems'].includes(key))
        report.ambiguous.push({key,name,ids:[labels.get(name),token]})
      labels.set(name,token)
      if(r.fallback)report.fallbacks.push(path+' '+name)
      if(!prior.has(token))report.added.push(path)
      else{
        const old=prior.get(token)
        for(const k of Object.keys(old))if(!Object.hasOwn(r,k))report.errors.push(path+' 缺列 '+k)
        changes(old,r,path,report.changed)
      }
    }
    for(const [token,r] of prior)if(!seen.has(token)){
      report.removed.push(key+'['+token+']')
      if(labels.has(label(r)))report.idChanges.push({key,name:label(r),from:token,to:labels.get(label(r))})
    }
  }
  changes(before.mechanics.combat,next.mechanics.combat,'mechanics.combat',report.calibration)
  for(const [label,old,value] of [['天赋替换',before.passives.overrides,next.passives.overrides],
    ['市集部位',before.trade.categories,next.trade.categories],['通货',before.trade.currencies,next.trade.currencies]])
    changes(old,value,label,report.changed)
  const check=(label,ok)=>{report.checks.push({label,ok:!!ok});if(!ok)report.invalidSamples.push(label)}
  const base=name=>next.filterBases.bases.find(b=>b.name===name)
  const glove=base('绳索袖带')
  check('绳索袖带 · 护甲 13 / 护盾 6',glove?.panel?.ar===13&&glove?.panel?.es===6)
  check('急迅便鞋 · 移速 30% 及市场映射',base('急迅便鞋')&&next.workbench.mods.some(m=>m.group==='MovementVelocity'&&m.components?.[0]?.values?.[0]?.min===30)&&
    next.trade.stats.some(r=>r.id==='explicit.stat_2250533757'&&r.parts?.includes('鞋子')))
  check('红玉戒指 · 生命 / 火抗',base('红玉戒指')&&['3299347043','3372524247'].every(n=>
    next.trade.stats.some(r=>r.id==='explicit.stat_'+n&&r.parts?.includes('戒指'))))
  check('拼凑战弩 · 装填与面板',base('拼凑战弩')?.weapon?.reload===0.8&&base('拼凑战弩').weapon.attacksPerSecond===1.6)
  for(const id of ['ChannelledSandScourPlayer','ChargedSlashPlayer'])
    check(id,next.mechanics.gems[id]&&next.gems.gems.some(g=>g.id===id))
  return report
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const before=loadData(),next=loadData(process.argv[2]?resolve(process.argv[2]):root)
  const report=reviewData(before,next)
  // Never stage or promote under data/. Content-addressed directories keep older candidates intact.
  const folder=join(output,hash({before:sources(before),next:report.sources}).slice(0,16))
  for(const [name,data] of [['previous',before],['candidate',next]]){
    const dir=join(folder,name)
    mkdirSync(dir,{recursive:true})
    for(const f of files)writeFileSync(join(dir,f+'.json'),JSON.stringify(data[f]))
  }
  writeFileSync(join(folder,'report.json'),JSON.stringify(report,null,2))
  console.log(folder,Object.fromEntries(Object.entries(report).map(([k,v])=>[k,v.length])))
  if(report.errors.length||report.invalidSamples.length)process.exitCode=1
}
