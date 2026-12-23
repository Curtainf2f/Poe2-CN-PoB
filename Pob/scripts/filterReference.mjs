// Extract only exact, named groups. Never execute or concatenate a remote filter.
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
const revision='8188bc662ebd8efbdf4b37acf221a10a6c776f43'
const source='https://raw.githubusercontent.com/NeverSinkDev/NeverSink-Filter-for-PoE2/'+revision+'/'
const folder=new URL('../../.tmp/filter-ref/',import.meta.url)
mkdirSync(folder,{recursive:true})
const profiles=['SOFT','REGULAR','SEMI-STRICT','STRICT','VERY-STRICT','UBER-STRICT','UBER-PLUS-STRICT']
const hashes={}
async function read(file,remote=file){
  const path=new URL(file,folder)
  if(!existsSync(path)&&process.argv.includes('--fetch')){
    const response=await fetch(source+encodeURIComponent(remote))
    if(!response.ok)throw Error(remote)
    writeFileSync(path,Buffer.from(await response.arrayBuffer()))
  }
  const raw=readFileSync(path)
  hashes[remote]=createHash('sha256').update(raw).digest('hex')
  return raw.toString().replace(/\r\n/g,'\n')
}
const license=await read('LICENSE')
const resources={
  currency:'通货','currency->emotions':'液化情感','currency->catalysts':'催化剂','currency->essence':'精华',
  'currency->omen':'预兆','sockets->general':'增幅器','specialcurrency->wombgifts':'特殊通货',
  'gems->lineage':'血脉辅助','gems->special':'特殊宝石','fragments->generic':'地图碎片',xenotiering:'赛季材料'
}
const groups=new Map(),unique={},exotic=[],craft=[],chance=[],maps=[],stats=[]
for(const [i,profile] of profiles.entries()){
  const raw=await read(i+'.filter',"NeverSink's filter 2 - "+i+'-'+profile+'.filter')
  if(!raw.includes('VERSION:  1.0.1a')||!raw.includes('TYPE:     '+i+'-'+profile))throw Error(profile)
  stats.push({show:raw.match(/^Show\b/gm).length,hide:raw.match(/^Hide\b/gm).length})
  const waystones=[]
  for(const block of raw.split('\n\n')){
    const match=block.match(/^Show # .*\$type->(\S+) \$tier->(\S+)/m)
    if(!match)continue
    const [,type,tier]=match
    if(type==='waystones'&&/^waystone_t\d+$/.test(tier))waystones.push(+tier.slice(10))
    const line=block.match(/^\s*BaseType == (.*)$/m)?.[1]
    if(!line)continue
    const bases=[...line.matchAll(/"([^"]+)"/g)].map(m=>m[1])
    if(!bases.length||bases.some(s=>!/^[\p{L}0-9 '()-]+$/u.test(s)))throw Error(line)
    if(resources[type]&&/^(?:[sabcde]|supplylow|supplymagic|supplieslow)$/.test(tier)){
      const key=type+'/'+tier
      if(!groups.has(key))groups.set(key,{category:resources[type],tier,bases,profiles:[]})
      const g=groups.get(key)
      if(g.bases.join('|')!==bases.join('|'))throw Error(key+' changed across profiles')
      g.profiles.push(i)
    }
    if(i)continue
    if(type==='uniques'&&['t1','t2','multispecialhigh','multispecial'].includes(tier))unique[tier]=bases
    if(type==='exoticbases')exotic.push(...bases)
    if(type==='chancing')chance.push(...bases)
    if(type==='endgame->normalcraft->economy')craft.push({level:+block.match(/ItemLevel >= (\d+)/)[1],bases})
  }
  maps.push(Math.min(...waystones))
}
const materials=[...groups.values()]
if(materials.length<35||unique.t1.length<10||craft.length!==5||!maps.every(Number.isInteger))throw Error('分组不全')
const data={revision,license,hashes,profiles,stats,maps,materials,unique,exotic:[...new Set(exotic)],chance,craft}
const path=new URL('../data/filterReference.json',import.meta.url),json=JSON.stringify(data,null,2)+'\n'
if(process.argv.includes('--check')){
  if(readFileSync(path,'utf8').replace(/\r\n/g,'\n')!==json)throw Error('快照不同')
}else writeFileSync(path,json)
console.log(stats,maps,materials.length,materials.flatMap(g=>g.bases).length)
