import {clearBg,type Rule,type Style} from './filterRules.ts'

export const tones={
  ice:{label:'冰青',text:'83 245 255',marker:'Cyan'},
  rose:{label:'玫粉',text:'255 136 207',marker:'Pink'},
  lime:{label:'嫩黄',text:'227 255 121',marker:'Yellow'},
  gold:{label:'金黄',text:'255 210 89',marker:'Yellow'},
  mint:{label:'薄荷',text:'108 255 192',marker:'Cyan'},
  lilac:{label:'丁香',text:'219 175 255',marker:'Pink'}
} as const
export const gemKinds=['skill','spirit','support'] as const
export const ticketKinds=['barya','ultimatum','keys','logbook','breach','simulacrum','audience'] as const
export type Kind=typeof gemKinds[number]|typeof ticketKinds[number]
type Tone=keyof typeof tones
type Choice={tone?:Tone,sound?:number,hide?:boolean,min?:number}
export type Highlights=Partial<Record<Kind,Choice>>
type Entry={label:string,tone:Tone,en?:string,market?:boolean,trial?:boolean}
export const entries:Record<Kind,Entry>={
  skill:{label:'技能宝石',tone:'ice',en:'Uncut Skill Gem'},
  spirit:{label:'精魂宝石',tone:'rose',en:'Uncut Spirit Gem'},
  support:{label:'辅助宝石',tone:'lime',en:'Uncut Support Gem'},
  barya:{label:'巨灵币',tone:'gold',en:'Djinn Barya',trial:true},
  ultimatum:{label:'贪婪战书',tone:'lilac',en:'Inscribed Ultimatum',trial:true},
  keys:{label:'终局与珍稀钥匙',tone:'mint'},
  logbook:{label:'先祖秘藏日志',tone:'gold',en:'Expedition Logbook',market:true},
  breach:{label:'裂隙石',tone:'rose',en:'Breachstone',market:true},
  simulacrum:{label:'梦魇拟像',tone:'lilac',en:'Simulacrum',market:true},
  audience:{label:'谒王之约',tone:'mint',en:'An Audience with the King',market:true}
}
export const marketTickets=new Map(ticketKinds.filter(k=>entries[k].market).map(k=>[entries[k].en!,k]))
const borders={
  门票:'255 212 50',技能宝石:'49 236 255',精魂宝石:'255 124 200',辅助宝石:'197 255 84',
  通货:'246 230 203',碎片:'255 149 113',镶嵌物:'210 146 255',材料:'94 237 181',
  传奇:'255 142 59',做装白底:'158 203 255',机会石白装:'255 153 223'
}
type Category=keyof typeof borders
export function marketCategory(en:string,category:string):Category{
  if(marketTickets.has(en))return '门票'
  if(category==='血脉辅助宝石')return '辅助宝石'
  if(category==='地图碎片')return '碎片'
  if(category==='符文'||category==='灵核'||category==='雕像')return '镶嵌物'
  return category.includes('通货')?'通货':'材料'
}
// Tint the lettering towards the category, keeping light text on dark
// backgrounds and dark text on the bright B, S and unpriced backgrounds.
export function categoryStyle(value:Style,category:Category,tint=borders[category]):Style{
  const dark=value.unpriced||value.band==='B'||value.band==='S'
  const text=tint.split(' ').map(n=>Math.round(dark?Number(n)*.13:188+Number(n)*.26)).join(' ')
  return {...value,category,border:borders[category],text}
}
export function marketStyle(en:string,category:string,value:Style,opts:Highlights){
  const kind=marketTickets.get(en)??(category==='血脉辅助宝石'?'support':undefined)
  const tint=kind?tones[opts[kind]?.tone??entries[kind].tone].text:undefined
  return categoryStyle(value,marketCategory(en,category),tint)
}
export function readHighlights(raw?:Highlights):Highlights{
  const result:Highlights={}
  for(const k of [...gemKinds,...ticketKinds]){
    const v=raw?.[k]
    if(!v)continue
    const choice:Choice={}
    if(typeof v.tone==='string'&&Object.hasOwn(tones,v.tone))choice.tone=v.tone
    if(v.sound!=null&&Number.isInteger(v.sound)&&v.sound>=0&&v.sound<=16)choice.sound=v.sound
    if(typeof v.hide==='boolean'&&k!=='skill'&&k!=='spirit')choice.hide=v.hide
    if(entries[k].trial&&v.min!=null&&Number.isInteger(v.min)&&v.min>=1&&v.min<=100)choice.min=v.min
    result[k]=choice
  }
  return result
}
export function highlight(k:Kind,opts:Highlights,level=1):Style{
  const v=opts[k],entry=entries[k],tone=tones[v?.tone??entry.tone]
  const gem=k==='skill'||k==='spirit'||k==='support'
  const high=gem?level>=19:k==='keys'||!entry.trial||level>=75
  const priority=gem&&level>=20
  const sound=v?.sound??(priority?6:((gem&&high)||k==='keys'?2:0))
  const border=k==='skill'?borders.技能宝石:k==='spirit'?borders.精魂宝石:k==='support'?borders.辅助宝石:borders.门票
  return {bg:clearBg,text:tone.text,border,
    size:priority?45:high?42:36,icon:(priority?'0 ':high?'1 ':'2 ')+tone.marker+(gem?' Cross':' Square'),
    beam:high?tone.marker+' Temp':undefined,sound:sound||undefined}
}
export function ticketRules(opts:Highlights){
  const rules:Rule[]=[]
  for(const k of ticketKinds){
    const e=entries[k],v=opts[k]
    // Forced visibility still needs the live price, so resolve it in marketRules.
    if(e.market)continue
    const rule:Rule={name:e.label,...(v?.hide?{hide:true}:{style:highlight(k,opts)})}
    if(k==='keys'){
      rules.push({...rule,classes:['Pinnacle Keys','Vault Keys']},
        {...rule,bases:["Olroth's Reliquary Key","Ritualistic Reliquary Key","Twilight Reliquary Key"]})
      continue
    }
    rule.bases=[e.en!]
    if(e.trial&&!v?.hide){
      if(v?.min&&v.min>1)rules.push({name:'隐藏低物等'+e.label,bases:rule.bases,maxLevel:v.min-1,hide:true})
      rules.push({...rule,name:'高阶'+e.label,minLevel:Math.max(75,v?.min??1),style:highlight(k,opts,75)})
    }
    rules.push(rule)
  }
  return rules
}
export function gemRules(opts:Highlights,plan:{skill:number,spirit:number}){
  const rules:Rule[]=[]
  for(const k of ['skill','spirit'] as const){
    const e=entries[k],contains=[e.en!],name='未切割'+e.label
    if(plan[k]>1)rules.push({name:'隐藏低等级'+e.label,contains,when:[['gemLevel','<',plan[k]]],hide:true})
    for(const n of [20,19])if(n>=plan[k])rules.push({name:n+' 级'+name,contains,when:[['gemLevel','>=',n]],style:highlight(k,opts,n)})
    rules.push({name,contains,style:highlight(k,opts)})
  }
  rules.push({name:'未切割辅助宝石',contains:['Uncut Support Gem'],...supportAction(opts)})
  return rules
}
export const supportAction=(opts:Highlights)=>opts.support?.hide?{hide:true}:{style:highlight('support',opts)}
