import fs from 'node:fs'
import refs from '../data/references.json' with {type:'json'}
const dir='../.tmp/crafting/'
fs.mkdirSync(dir,{recursive:true})
const keys=Object.keys(refs.pools).filter(k=>!refs.unweighted.includes(k))
for(const page of ['Essence','Omen','Stackable_Currency','Minimum_Modifier_Level','Abyss','Augment',...keys]){
  if(fs.existsSync(dir+page))continue
  const response=await fetch('https://poe2db.tw/cn/'+page,{signal:AbortSignal.timeout(25000)})
  if(!response.ok)throw Error(page+' '+response.status)
  const body=await response.text()
  if(keys.includes(page)&&!body.includes('new ModsView('))throw Error(page)
  fs.writeFileSync(dir+page,body)
  await new Promise(done=>setTimeout(done,350))
}
import {createHash} from 'node:crypto'
import stacks from '../data/filterStacks.json' with {type:'json'}
const hashes={},pools={},records=[],ids=new Map(),materials={}
function page(name){
  const html=fs.readFileSync(dir+name,'utf8')
  hashes[name]=createHash('sha256').update(html).digest('hex')
  return html
}
function clean(s){
  return s.replace(/<br\s*\/?>/gi,' · ').replace(/<[^>]+>/g,'').replaceAll('&nbsp;',' ').replaceAll('&#039;',"'").replace(/\s+/g,' ').trim()
}
const listed=new Map(Object.values(stacks).map(x=>[x.name,x.category]))
for(const key of keys){
  const data=JSON.parse(page(key).split('new ModsView(')[1].split('\n')[0].replace(/\);?\s*$/,''))
  const pool={}
  for(const kind of ['normal','essence','perfect_essence','desecrated','bloodmark','Rune','UniqueRune','SoulCore','Idol','AbyssalEye']){
    const indexes=new Set()
    for(const row of data[kind]??[]){
      const name=clean(row.Name),text=clean(row.str),level=+row.Level,weight=+row.DropChance
      const side=+row.ModGenerationTypeID
      if(!text&&key==='Diamond'&&name==='点燃之')continue // empty in the source
      if(!name||!text||!Number.isInteger(level)||!Number.isFinite(weight)||![0,1,2].includes(side))throw Error(key+' '+kind+' '+name)
      if(kind==='normal'&&(!weight||!row.ModFamilyList.length))throw Error('Invalid pool '+key)
      const record=JSON.stringify([name,text,side,level,row.ModFamilyList,weight,(row.mod_no??[]).map(clean)])
      if(!ids.has(record)){ids.set(record,records.length);records.push(JSON.parse(record))}
      indexes.add(ids.get(record))
      if(kind==='essence'||kind==='perfect_essence'||!side){
        const slug=row.Name.match(/href="([\w-]+)"/)?.[1]
        materials[name]={category:listed.get(name),slug,kind}
      }
    }
    if(indexes.size)pool[kind]=[...indexes]
  }
  if(!pool.normal)throw Error(key)
  pools[key]=pool
}
for(const key of ['Omen','Stackable_Currency','Essence']){
  for(const chunk of page(key).split('<div class="flex-grow-1 ms-2">').slice(1)){
    const first=chunk.split('</a>')[0],name=clean(first),slug=first.match(/href="([\w-]+)"/)?.[1]
    const category=listed.get(name)
    if(!slug||!(/预兆$|精华$|合金$/.test(name)||['通货仓库','征服者通货','神庙通货','深渊通货','催化剂'].includes(category)))continue
    const body=clean(chunk.split('<div class="explicitMod">')[0])
    const min=Number(body.match(/最低词缀等级: (\d+)/)?.[1])||undefined
    const max=Number(body.match(/最大物品等级: (\d+)/)?.[1])||undefined
    materials[name]={kind:key,...materials[name],slug,category,min,max}
  }
}
if(materials['完美增幅石']?.min!==70||materials['啃噬肋骨']?.max!==64||!materials['右旋结晶预兆']||!materials['强效身躯精华'])throw Error('Missing crafting materials')
if(!clean(page('Minimum_Modifier_Level')).includes('不能用于物品等级低于'))throw Error('Recheck minimum level rule')
const snapshot={date:'2026-12-26',source:'https://poe2db.tw/cn/',hashes,pools,records,materials}
const out=JSON.stringify(snapshot),file='data/crafting.json'
if(process.argv.includes('--check')){
  if(fs.readFileSync(file,'utf8')!==out)throw Error('Snapshot differs')
}else fs.writeFileSync(file,out)
console.log(keys.length,records.length,Object.keys(materials).length,out.length)
