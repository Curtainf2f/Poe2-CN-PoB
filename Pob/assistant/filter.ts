import {z} from 'zod'
import {filterBases,filterBuild} from '../src/filterBuild.ts'
import {generateFilter,inspectDrop,samples} from '../src/itemFilter.ts'
import {name,numberOrName,tool} from './common.ts'
import {selection} from './combat.ts'
import {buildInput} from './saves.ts'

function baseName(value:string){
  const found=filterBases.filter(b=>b.name===value||b.en.toLowerCase()===value.toLowerCase())
  if(!found.length)throw Error('未收录的过滤器基底「'+value+'」')
  if(found.length>1)throw Error('同名基底，请指定英文名 '+found.map(b=>b.en).join('、'))
  return found[0].en
}
export const filter=tool('按磁盘 BD 生成只高亮的 PoE2 过滤器文本与命中预览，不写入文件或游戏目录。',{
  ...buildInput,skill:numberOrName.optional().describe('指定启用的技能组。省略时跟随默认连招或第一个输出技能'),
  preset:z.enum(['自动','开荒','成型']).optional(),
  minLevel:z.int().min(1).max(100).optional().describe('自动推荐的最低物品等级'),
  watch:z.array(name).max(100).optional().describe('固定关注的完整中文或英文基底名，优先于 skip'),
  skip:z.array(name).max(100).optional().describe('移出自动推荐的基底名，不隐藏掉落'),
  sound:z.boolean().optional(),preview:z.boolean().optional().describe('附带模拟掉落及命中规则')
},args=>{
  const {library,source,g}=selection(args)
  const build=filterBuild(library,g,g?{enabled:false,steps:[]}:undefined)
  const result=generateFilter(build,{preset:args.preset,minLevel:args.minLevel,sound:args.sound,
    watch:args.watch?.map(baseName),skip:args.skip?.map(baseName)})
  const preview=args.preview?samples(result,build.level??1).map(drop=>{
    const {rule,misses,also}=inspectDrop(result,drop)
    return {...drop,rule:rule.name,misses,also:also.map(i=>result.rules[i].name)}
  }):undefined
  return {source,skill:build.source,types:build.types,stage:build.stage,preset:result.preset,minLevel:result.minLevel,
    watch:result.watched.map(b=>b.en),targets:result.targets.map(({base:b,reason})=>({name:b.name,en:b.en,reason})),
    notes:[...build.notes,'仅高亮，未鉴定物品不判断词缀，国服客户端加载效果待实测。'],preview,text:result.text}
})
