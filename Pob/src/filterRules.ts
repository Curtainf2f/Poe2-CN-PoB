export const rarities=['普通','魔法','稀有','传奇'] as const
export type Rarity=typeof rarities[number]
const tokens={普通:'Normal',魔法:'Magic',稀有:'Rare',传奇:'Unique'}
export type Style={text:string,border:string,bg:string,size:number,icon?:string,beam?:string,sound?:number,unpriced?:boolean,band?:string,step?:number,category?:string,expired?:boolean}
export const clearBg='0 0 0 0'
export const labelBackground=(style:Style)=>style.bg===clearBg?'transparent':'rgb('+style.bg+')'
// Square and cross markers are reserved for non-market drops.
export const styles:Record<string,Style>={
  unpriced:{text:'31 30 27',border:'255 255 255',bg:'224 222 214',size:40,icon:'1 White Diamond',unpriced:true},
  subdued:{bg:clearBg,text:'172 164 152',border:'99 93 83',size:28},
  supply:{bg:clearBg,text:'255 181 59',border:'192 125 22',size:41,icon:'2 Yellow Square',beam:'Yellow Temp'},
  special:{bg:clearBg,text:'255 102 201',border:'255 147 213',size:42,icon:'1 Pink Square',beam:'Pink Temp'},
  top:{bg:clearBg,text:'59 255 249',border:'227 255 255',size:45,icon:'0 Cyan Cross',beam:'Cyan Temp',sound:6},
  pin:{bg:clearBg,text:'255 239 73',border:'255 238 60',size:45,icon:'0 Yellow Square',beam:'Yellow Temp',sound:2},
  weapon:{bg:clearBg,text:'255 175 154',border:'255 99 120',size:42,icon:'1 Pink Cross',beam:'Pink Temp'},
  gap:{bg:clearBg,text:'119 255 185',border:'52 215 157',size:40,icon:'2 Cyan Cross'},
  armour:{bg:clearBg,text:'167 207 255',border:'89 134 189',size:38},
  currency:{bg:clearBg,text:'248 218 175',border:'162 126 79',size:37},
  gem:{bg:clearBg,text:'215 168 255',border:'153 102 201',size:39},
  rare:{bg:clearBg,text:'216 242 115',border:'151 163 76',size:35}
}
export const numeric={gemLevel:'GemLevel',stack:'StackSize',waystone:'WaystoneTier',area:'AreaLevel',
  sockets:'Sockets',quality:'Quality',tier:'UnidentifiedItemTier'}
const flags={identified:'Identified',corrupted:'Corrupted',mirrored:'Mirrored',enchanted:'AnyEnchantment',always:'AlwaysShow',
  twice:'TwiceCorrupted',vaal:'HasVaalUniqueMod',vaalUnique:'IsVaalUnique'}
export type Condition=[keyof typeof numeric,'>='|'<',number]|[keyof typeof flags,boolean]
export type Drop={name:string,en?:string,cls?:string,rarity:Rarity,level?:number}
  &Partial<Record<keyof typeof numeric,number>>&Partial<Record<keyof typeof flags,boolean>>
export type Rule={
  name:string,hide?:boolean,style?:Style,bases?:string[],classes?:string[],contains?:string[],rarity?:Rarity,minLevel?:number,
  maxLevel?:number,when?:Condition[],reason?:string,classContains?:string[]
}
export const ruleLabel=(rule:Rule)=>rule.name+(rule.style?.unpriced?' · 暂无估价':'')
export function matches(drop:Drop,condition:Condition){
  if(condition.length===2)return (drop[condition[0]]??false)===condition[1]
  const [key,op,n]=condition
  const value=drop[key]??(key==='stack'?1:undefined)
  return value!=null&&(op==='>='?value>=n:value<n)
}
export function addNames(rules:Rule[],rule:Rule,names:string[]){
  for(let i=0;i<names.length;i+=20)rules.push({...rule,bases:names.slice(i,i+20)})
}
const label=(s:string)=>'"'+s+'"'
export function lines(rule:Rule,sound:boolean){
  const {style:s}=rule
  const rows=[rule.hide?'Hide':'Show']
  if(rule.classes)rows.push('Class == '+rule.classes.map(label).join(' '))
  if(rule.classContains)rows.push('Class '+rule.classContains.map(label).join(' '))
  if(rule.bases)rows.push('BaseType == '+rule.bases.map(label).join(' '))
  if(rule.contains)rows.push('BaseType '+rule.contains.map(label).join(' '))
  if(rule.rarity)rows.push('Rarity '+tokens[rule.rarity])
  if(rule.minLevel)rows.push('ItemLevel >= '+rule.minLevel)
  if(rule.maxLevel)rows.push('ItemLevel < '+(rule.maxLevel+1))
  for(const c of rule.when??[]){
    if(c.length===2)rows.push(flags[c[0]]+(c[1]?' True':' False'))
    else rows.push(numeric[c[0]]+' '+c[1]+' '+c[2])
  }
  if(s){
    const layered=s.category&&!rule.hide
    const conditions=layered?rows.join('\r\n    '):''
    rows.push('SetFontSize '+s.size)
    if(!layered)rows.push('SetTextColor '+s.text,'SetBorderColor '+s.border)
    rows.push('SetBackgroundColor '+s.bg)
    if(s.icon)rows.push('MinimapIcon '+s.icon)
    if(s.beam)rows.push('PlayEffect '+s.beam)
    if(sound&&s.sound)rows.push('PlayAlertSound '+s.sound+' 180')
    // A matched value block must stop at its own type block, even when a
    // smaller stack or lower item level would also match a later rule.
    if(layered){
      rows.push('Continue')
      return rows.join('\r\n    ')+'\r\n\r\n# 类别 · '+s.category+'\r\n'+conditions+
        '\r\n    SetBorderColor '+s.border+'\r\n    SetTextColor '+s.text
    }
  }
  return rows.join('\r\n    ')
}

