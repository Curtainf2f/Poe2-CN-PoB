// Run with Node 24. Read-only, never opens the browser or writes to a library.
import {existsSync,readFileSync,readdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {decode} from '../src/plans.ts'
import {character} from '../src/character.ts'
import {targets,weaponSets} from '../src/equipment.ts'
import {jewelPositions} from '../src/jewels.ts'
import {itemJewel} from '../src/jewelStats.ts'
import {summarize,unmodelled} from '../src/totals.ts'
import {parseStat,special} from '../src/affixes.ts'
import regular from '../data/references.json' with {type:'json'}

const args=process.argv.slice(2)
const files=args.length?args:['../../saves','../examples'].flatMap(sub=>{
  const dir=resolve(import.meta.dirname,sub)
  return existsSync(dir)?readdirSync(dir).filter(name=>/\.json$/i.test(name)).map(name=>resolve(dir,name)):[]
})
// A recognized reference is not necessarily a simulated effect. Check both ends of each roll.
const records=regular.mods.flatMap(m=>m.tables.flatMap(t=>t.rows))
const unknown=new Set()
for(const {text} of [...records,...special])for(const line of text.split('\n')){
  if(!line.trim())continue
  for(const roll of ['$1','$2','$1 ($1-$2)']){
    const sample=line.replace(/\(([+-]?[\d.]+)[-–—]([+-]?[\d.]+)\)/g,roll)
    if(!parseStat(sample).statId)unknown.add(line)
  }
}
console.log('资料库文本识别', {regular:records.length,special:special.length,unknown:[...unknown]})

const equipped=new Set(),reserve=new Set(),inactive=new Set()
let items=0,statLines=0,profiles=0
function check(result,pending){
  for(const e of result.excluded){
    if(e.code==='bonded')inactive.add(e.raw.trim())
    if(unmodelled(e))pending.add([e.slot,e.reason,e.raw.trim()].join(' · '))
  }
}
for(const file of files){
  const lib=decode(readFileSync(file,'utf8')),used=new Set()
  for(const index of lib.plans.keys())for(const mode of weaponSets(lib.plans[index])){
    const profile=character(lib,index,mode)
    profiles++
    for(const id of Object.values(profile.gear))used.add(id)
    for(const id of jewelPositions(profile.route).keys())used.add(id)
    check(profile,equipped)
  }
  for(const [index,item] of lib.items.entries()){
    items++
    for(const m of item.mods)statLines+=m.stats.length
    if(item.category==='珠宝'){
      const pending=used.has(index)?equipped:reserve
      for(const line of itemJewel(item).unknown)pending.add('珠宝 · 未计入 · '+line)
      continue
    }
    if(used.has(index))continue
    const [slot]=targets(item)
    if(!slot)reserve.add('未适配部位 · '+item.category)
    else check(summarize([item],{[slot]:0}),reserve)
  }
}
console.log('存档及示例', {files:files.length,items,statLines,profiles})
for(const [label,set] of [['已穿戴待核对',equipped],['库存待核对',reserve],['未激活羁绊',inactive]]){
  console.log(label,set.size)
  for(const line of [...set].sort())console.log('  '+line)
}
if(unknown.size||equipped.size||reserve.size)process.exitCode=1
