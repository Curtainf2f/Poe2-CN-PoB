// Keep the planner's pinned tree and its point graph untouched. Only supplement
// it with liquid emotion recipes, CN aliases and missing passive descriptions.
import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import tree from '../data/passives.json' with {type:'json'}

const cache=new URL('../../.tmp/tree/',import.meta.url)
const output=new URL('../data/anointments.json',import.meta.url)
const sources={}
function load(locale){
  const file=new URL(locale+'.json',cache)
  if(process.argv.includes('--fetch')){
    mkdirSync(cache,{recursive:true})
    execFileSync('curl',['-fsSL','--max-time','30','-o',fileURLToPath(file),
      'https://poe2db.tw/data/passive-skill-tree/1.0/data_'+locale+'.json?25'])
  }
  const raw=readFileSync(file)
  sources[locale]=createHash('sha256').update(raw).digest('hex')
  return JSON.parse(raw).nodes
}
const cn=load('cn'),us=load('us')
const emotions={
  DilutedLiquidIre:'稀释的液化愤怒',DilutedLiquidGuilt:'稀释的液化内疚',DilutedLiquidGreed:'稀释的液化贪婪',
  LiquidParanoia:'液化偏执',LiquidEnvy:'液化嫉妒',LiquidDisgust:'液化憎恶',LiquidDespair:'液化绝望',
  ConcentratedLiquidFear:'浓缩的液化恐惧',ConcentratedLiquidSuffering:'浓缩的液化痛苦',ConcentratedLiquidIsolation:'浓缩的液化孤独',
  PotentLiquidMelancholy:'强效的液化悲哀',PotentLiquidFerocity:'强效的液化凶残',PotentLiquidContempt:'强效的液化轻蔑'
}
const clean=s=>s.replace(/\[([^\]]+)\]/g,(_,label)=>label.split('|').at(-1)).trim()
const lines=n=>n.stats.flatMap(s=>s.split('\n').map(clean))
const nodes=new Map(tree.nodes.map(n=>[n.id,n]))
const recipes=[],extra=[],seen=new Set()
for(const n of Object.values(us)){
  if(!n.recipe)continue
  const id=n.skill,local=cn[id],name=clean(local.name),en=clean(n.name)
  const oils=n.recipe.map(s=>Object.keys(emotions).indexOf(s))
  if(!name||local.id!==n.id||local.skill!==id||n.ascendancyName||n.unlockConstraint||
    oils.length!==3||oils.includes(-1)||seen.has(oils.join()))throw Error('请核对涂油数据 #'+id)
  seen.add(oils.join())
  // The old tree has Prospero's Pact at 27417. Never silently substitute
  // that effect for the new Explosives Expert that reuses its ID.
  const passive=id===9609&&nodes.get(27417)?.en===en?27417:id
  const base=nodes.get(passive)
  const row={id,name,oils}
  if(base){
    if(base.branch||base.requires||base.en.trim()!==en){
      if(id!==27417||en!=='Explosives Expert'||base.en!=="Prospero's Pact")throw Error('天赋版本不匹配 #'+id)
      row.conflict=lines(local)
    }else{
      if(id!==passive)row.passive=passive
      if(name!==base.name.trim())row.alias=base.name.trim()
    }
  }else{
    const englishStats=lines(n),stats=lines(local).filter(s=>!s.startsWith('gain random charge every X ms'))
    if(!stats.length||stats.length!==englishStats.length)throw Error('天赋说明不匹配 #'+id)
    extra.push({id,name,en,stats,englishStats})
  }
  recipes.push(row)
}
if(recipes.length<900)throw Error('涂油目录不完整')
const result=JSON.stringify({version:tree.version,sources,materials:Object.values(emotions),recipes,extra})+'\n'
if(process.argv.includes('--check')){
  if(readFileSync(output,'utf8').trim()!==result.trim())throw Error('涂油目录与源数据不一致')
}else writeFileSync(output,result)
console.log(recipes.length+' 条涂油配方，'+extra.length+' 个树外天赋')
