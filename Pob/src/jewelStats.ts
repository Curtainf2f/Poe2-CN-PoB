import type {Item} from './equipment.ts'

// 国服 trade2/data/stats 的全局词条。相同文本的武器、护甲局部编号不能用于珠宝。
const rows:[number,string,string?,number?][]=[
  [1002362373,'近战伤害'],[83050999,'剑类伤害'],[2843214518,'攻击伤害'],
  [1310194496,'全局物理伤害','物理伤害'],[1509134228,'物理伤害'],[2154246560,'伤害'],
  [681332047,'攻击速度',undefined,4],[1181419800,'锤类的伤害','锤类伤害'],
  [387439868,'攻击技能的元素伤害','攻击元素伤害'],[3141070085,'元素伤害'],
  [2231156303,'闪电伤害'],[3291658075,'冰霜伤害'],[3962278098,'火焰伤害'],
  [736967255,'混沌伤害'],[1839076647,'投射物伤害'],[2974417149,'法术伤害'],
  [2891184298,'施法速度',undefined,4],[3556824919,'暴击伤害加成'],
  [2194114101,'攻击暴击率'],[3714003708,'攻击伤害的暴击伤害加成','攻击暴击伤害加成'],
  [280731498,'效果区域'],[1840985759,'攻击技能的效果区域','攻击范围效果'],
  [2866361420,'护甲'],[2106365538,'闪避值'],[2482852589,'能量护盾上限'],
  [983749596,'生命上限'],[789117908,'魔力再生率'],[624954515,'命中值'],[680068163,'晕眩阈值'],
  [4159248054,'战吼冷却回复速度'],[1316278494,'战吼速度'],[970213192,'技能速度',undefined,4],
  [1967040409,'法术技能的效果区域','法术范围效果'],[859094198,'穿刺强度']
]
export const jewelStats=[
  ...rows.map(([id,label,key=label,sample=12])=>({id:'explicit.stat_'+id,text:label+'提高 #%',key:key+'%',sample})),
  {id:'explicit.stat_1181501418',text:'+# 怒火上限',key:'怒火上限',sample:2},
  {id:'explicit.stat_2709367754',text:'近战击中时获得 # 怒火',key:'近战击中获得怒火',sample:1},
  {id:'explicit.stat_2480498143',text:'技能的魔力消耗的 #% 转化为生命消耗',key:'魔力消耗转生命%',sample:4},
  {id:'explicit.stat_3771516363',text:'#% 额外物理伤害减免',key:'额外物理减免%',sample:1},
  ...['火焰','冰霜','闪电'].map((e,i)=>({id:'explicit.stat_'+[2653955271,3417711605,818778753][i],
    text:'伤害穿透 #% '+(i===2?'的':'')+e+'抗性',key:e+'穿透%',sample:6})),
  ...['火焰','冰霜','闪电','混沌','元素','全部'].map((e,i)=>({
    id:'explicit.stat_'+[4095671657,3676141501,1011760251,1301765461,1978899297,569299859][i],
    text:'+#% '+e+'抗性上限',key:e+'抗性上限%',sample:1}))
]

// 仅用于市集筛选，尚未验证角色收益，保留未计入提示。
export const jewelSearchStats=[...jewelStats,
  ...([[3851254963,'图腾伤害',12],[2401517567,'幽影持续时间',14],
    [2941585404,'陷阱伤害',10],[3417757416,'投掷陷阱冷却回复速度',8],
    [101878827,'在场范围',20],[2968503605,'易燃强度',15],
    [1772247089,'造成异常状态的几率',10],[1303248024,'你造成的异常状态强度',10],
    [1876670776,'沙盘的效果区域',5],[2523933828,'已装备盾牌获得的护甲，闪避与能量护盾',25],
    [3174700878,'装备法器的能量护盾',42],[4188894176,'弓类伤害',11]] as const)
    .map(([id,key,sample])=>({id:'explicit.stat_'+id,text:key+'提高 #%',key:key+'%',sample})),
  {id:'explicit.stat_1589917703',text:'召唤生物的伤害提高 #%',key:'召唤生物伤害%',sample:10},
  {id:'explicit.stat_3102607795',text:'最大能量护盾的 #% 加入你的晕眩阈值',key:'能量护盾加入晕眩阈值%',sample:10},
  {id:'explicit.stat_1569159338',text:'招架伤害提高 #%',key:'招架伤害%',sample:20},
  {id:'explicit.stat_3725547027',text:'幽影生命上限提高 #%',key:'幽影生命上限%',sample:12}]
const compact=(s:string)=>s.replace(/[\s+]/g,'')
const byText=new Map(jewelStats.map(s=>[compact(s.text),s]))
export function jewelEffects(lines:string[]){
  const values=new Map<string,number>(),known:string[]=[],unknown:string[]=[]
  for(const line of lines){
    // Advanced clipboard descriptions include the tier range after the actual roll.
    const rolled=line.normalize('NFKC').replace(/(?<=\d)\s*\([+-]?\d+(?:\.\d+)?\s*[-–—~至]\s*[+-]?\d+(?:\.\d+)?\)/g,'')
      .replace(/\s*(?:\(数值不可调整\)|-数值不可调整)\s*$/,'')
    const number=rolled.match(/[+-]?\d+(?:\.\d+)?/)
    const label=compact(rolled.replace(/[+-]?\d+(?:\.\d+)?/,'#'))
    const stat=number&&byText.get(label)
    if(!number||!stat||!Number.isFinite(+number[0])){unknown.push(line);continue}
    values.set(stat.key,(values.get(stat.key)??0)+Number(number[0]))
    known.push(line)
  }
  return {values,known,unknown}
}

// A socket can retain its planning note while occupied. As with gear, item
// indices are zero-based internally. Always derive rolls from the library.
export type JewelSlot=string|{item:number,note?:string}
export const jewelIndex=(slot?:JewelSlot)=>typeof slot==='object'?slot.item:undefined
export const jewelNote=(slot?:JewelSlot)=>typeof slot==='string'?slot:slot?.note??''
export function writeSlot(jewels:Record<number,JewelSlot>,id:number,item?:number,note=jewelNote(jewels[id])){
  if(item!=null)jewels[id]=note?{item,note}:{item}
  else if(note)jewels[id]=note
  else delete jewels[id]
}

export function itemJewel(item:Item){
  const lines=[...item.mods.flatMap(m=>m.stats.map(s=>s.raw)),...item.unmatched]
    .map(line=>line.trim()).filter(s=>!/^(?:已腐化|被腐化|已镜像|分裂之物)$/.test(s))
  return {name:item.name||item.base,...jewelEffects(lines)}
}

export function legacyJewel(note:string){
  if(!note.startsWith('计入珠宝｜'))return
  const [,name,...lines]=note.split('｜').map(s=>s.trim())
  if(!name||!lines.length)return
  return {name,lines:lines.filter(Boolean)}
}

export function socketJewel(slot?:JewelSlot,items?:Item[]){
  if(typeof slot==='object'){
    const item=items?.[slot.item]
    return item?.category==='珠宝'?itemJewel(item):undefined
  }
  const old=slot&&legacyJewel(slot)
  if(old)return {name:old.name,...jewelEffects(old.lines)}
}
