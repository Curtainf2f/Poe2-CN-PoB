// Refresh from Pob/. Runtime and tests only need the checked-in snapshot.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import workbench from '../data/workbench.json' with {type:'json'}
import references from '../data/references.json' with {type:'json'}

const cache='../.tmp/loot/',output='data/filterBases.json'
const hashes={},bases=[]
function read(key,url){
  const path=cache+key
  if(!existsSync(path)&&process.argv.includes('--fetch')){
    mkdirSync(cache,{recursive:true})
    const bytes=execFileSync('curl',['-fsSL','--compressed','--max-time','30',url],{maxBuffer:8*1024*1024})
    writeFileSync(path,bytes)
  }
  const bytes=readFileSync(path)
  hashes[key]=createHash('sha256').update(bytes).digest('hex')
  return bytes.toString()
}
const pages={
  sword:['One_Hand_Swords','Two_Hand_Swords'],mace:['One_Hand_Maces','Two_Hand_Maces'],
  dagger:['Daggers'],spear:['Spears'],bow:['Bows'],crossbow:['Crossbows'],traptool:['Traps'],
  staff:['Staves','Quarterstaves'],talisman:['Talismans'],wand:['Wands'],sceptre:['Sceptres'],
  quiver:['Quivers'],shield:['Tower_Shields','Targes','Bucklers','Crest_Shields'],focus:['Foci'],
  body:['Body_Armours'],boots:['Boots'],gloves:['Gloves'],helmet:['Helmets'],
  ring:['Rings'],amulet:['Amulets'],belt:['Belts'],flask:['Life_Flasks','Mana_Flasks','Charms']
}
const slug=name=>name.replaceAll(' ','_').replaceAll("'","")
// Unmodified attack panels for trade previews when changing weapon class.
function weaponPanel(block){
  const line=block.match(/\bweapon = \{([^}]+)\}/)?.[1]
  if(!line)return
  const values=Object.fromEntries([...line.matchAll(/(\w+) = ([\d.]+)/g)].map(([,k,v])=>[k,+v]))
  const damage={}
  for(const [key,type] of Object.entries({Physical:'物理',Fire:'火焰',Cold:'冰霜',Lightning:'闪电',Chaos:'混沌'})){
    const min=values[key+'Min'],max=values[key+'Max']
    if(min==null&&max==null)continue
    assert(min>=0&&max>=min)
    damage[type]={min,max,augmented:false}
  }
  const {CritChanceBase:criticalChance,AttackRateBase:attacksPerSecond}=values
  assert(Object.keys(damage).length&&criticalChance>=0&&attacksPerSecond>0,line)
  return {damage,criticalChance,attacksPerSecond,reload:values.ReloadTimeBase}
}
function equipmentPanel(block){
  const armour=block.match(/\barmour = \{([^}]+)\}/)?.[1]??''
  const panel={}
  for(const [key,field] of Object.entries({Armour:'ar',Evasion:'ev',EnergyShield:'es',BlockChance:'block',Spirit:'spirit'})){
    const value=key==='Spirit'?block.match(/\bspirit = (\d+)/)?.[1]:armour.match(new RegExp('\\b'+key+' = (\\d+)'))?.[1]
    if(+value>0)panel[field]=+value
  }
  if(Object.keys(panel).length)return panel
}
for(const [file,classes] of Object.entries(pages)){
  const names=new Map()
  for(const key of classes){
    const html=read(key,'https://poe2db.tw/cn/'+key)
    const category=(references.pools[key]??references.pools[key+'_str']).split('(')[0]
    for(const [,url,name] of html.matchAll(/<a class="whiteitem [^>]+href="([^"]+)">([^<]+)<\/a>/g)){
      const id=slug(decodeURIComponent(url.split('/').at(-1)))
      const entry={name,category,cls:key.replaceAll('_',' ')}
      if(names.has(id))assert.equal(names.get(id).name,name)
      names.set(id,entry)
    }
  }
  const lua=read(file+'.lua','https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/'+workbench.commit+'/src/Data/Bases/'+file+'.lua')
  for(const [,path,block] of lua.matchAll(/itemBases\["([^"]+)"\] = \{([\s\S]*?)\n\}/g)){
    // Restrict automatic suggestions to ordinary equipment series. Avoid temporary,
    // reward, league-specific and unique-only variants sharing the same item class.
    if(!/^(Four[A-Za-z]+|Talisman)\d+(?:Cruel|Endgame)?$/.test(path.split('/').at(-1))||/Unique|Verisium|Demigod/.test(path))continue
    const en=block.match(/\bname = "([^"]+)"/)[1]
    const entry=names.get(slug(en))
    assert(entry,'Missing localised base '+en)
    assert.match(en,/^[A-Za-z '-]+$/)
    const req=Object.fromEntries([...block.matchAll(/\b(level|str|dex|int) = (\d+)/g)].map(([,k,v])=>[k,+v]))
    const defence=block.match(/subType = "([A-Za-z /]+)"/)?.[1]
      ?.replace('Armour','护甲').replace('Evasion','闪避').replace('Energy Shield','护盾')
    const kind=['body','boots','gloves','helmet'].includes(file)?defence:undefined
    bases.push({...entry,en,level:req.level??1,str:req.str??0,dex:req.dex??0,int:req.int??0,kind,weapon:weaponPanel(block),panel:equipmentPanel(block)})
  }
}
// BaseType cannot distinguish same-name variants. Drop ambiguous requirements.
const byName=Map.groupBy(bases,b=>b.en)
const catalogue=[...byName.values()].flatMap(rows=>rows.every(r=>JSON.stringify(r)===JSON.stringify(rows[0]))?[rows[0]]:[])
assert.deepEqual([...byName.keys()].filter(en=>!catalogue.some(b=>b.en===en)).sort(),['Ascetic Garb','Ornate Buckler','Studded Boots'])
for(const b of workbench.bases)assert(catalogue.some(v=>v.en===b.english&&v.name===b.name&&v.category===b.category),b.english)
const data={version:'2026-12-14',commit:workbench.commit,hashes,bases:catalogue}
const body=JSON.stringify(data).replaceAll('},{"name":','},\n{"name":')+'\n'
if(process.argv.includes('--check'))assert.equal(readFileSync(output,'utf8').replaceAll('\r\n','\n'),body)
else writeFileSync(output,body)
console.log(catalogue.length,'bases in',new Set(catalogue.map(b=>b.cls)).size,'classes')
