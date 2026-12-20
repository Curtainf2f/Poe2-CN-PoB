// Generate independent test filters and an expected first-match sheet. Never write to the game directory.
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {decode} from '../src/plans.ts'
import {byEnglish,filterBuild} from '../src/filterBuild.ts'
import {generateFilter,inspectDrop,baseDrop,samples} from '../src/itemFilter.ts'

const out=fileURLToPath(new URL('../../.tmp/client-check/',import.meta.url))
mkdirSync(out,{recursive:true})
const library=decode(readFileSync(new URL('../examples/双持测试.json',import.meta.url),'utf8'))
const results=[]
for(const preset of ['开荒','成型']){
  const level=preset==='开荒'?16:85
  library.plans[library.active].skills.level=level
  const options={preset,watch:['Ruby Ring','Shortsword','Bone Wand'],skip:['Ruby Ring'],sound:preset==='开荒'}
  const filter=generateFilter(filterBuild(library),options)
  const file='PoB-CN-验收-'+preset+'.filter'
  writeFileSync(join(out,file),filter.text)
  const drops=samples(filter,level)
  for(const en of ['Ruby Ring','Bone Wand','Sapphire Ring','Rope Cuffs','Quickslip Shoes','Makeshift Crossbow']){
    const base=byEnglish.get(en)
    const min=filter.thresholds.get(en)?.minLevel??filter.minLevel
    for(const ilvl of [Math.max(1,min-1),min]){
      for(const rarity of ['普通','魔法','稀有','传奇']){
        const drop=baseDrop(base,rarity,ilvl)
        drops.push({...drop,identified:rarity==='普通'})
      }
    }
  }
  const checks=drops.map(drop=>{
    const {rule,index}=inspectDrop(filter,drop)
    const style=rule.style
    return {drop,first:index+1,expected:{rule:rule.name,hide:!!rule.hide,style:style&&{...style,sound:filter.sound?style.sound:null}},
      actual:null,status:'待国服客户端验证'}
  })
  results.push({file,preset,clientVersion:null,checks})
}
writeFileSync(join(out,'expected.json'),JSON.stringify(results,null,2))
console.log(out,results.map(r=>[r.file,r.checks.length]))
