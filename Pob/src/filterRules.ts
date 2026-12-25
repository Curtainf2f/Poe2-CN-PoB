export const rarities=['普通','魔法','稀有','传奇'] as const
export type Rarity=typeof rarities[number]
const tokens={普通:'Normal',魔法:'Magic',稀有:'Rare',传奇:'Unique'}
export type Style={text:string,border:string,bg:string,size:number,icon?:string,beam?:string,sound?:number,unpriced?:boolean,band?:string,step?:number}
export const styles:Record<string,Style>={
  unpriced:{text:'31 30 27',border:'255 255 255',bg:'224 222 214',size:40,icon:'1 White Diamond',unpriced:true},
  subdued:{text:'166 181 181',border:'72 89 92',bg:'13 21 26',size:28},
  supply:{text:'255 228 180',border:'246 174 72',bg:'76 44 17',size:41,icon:'1 Orange Circle',beam:'Orange Temp'},
  special:{text:'247 231 255',border:'209 169 252',bg:'71 33 109',size:42,icon:'1 Purple Star',beam:'Purple Temp'},
  unique:{text:'255 180 116',border:'238 144 76',bg:'59 30 13',size:43,icon:'1 Orange Star',beam:'Orange',sound:3},
  top:{text:'53 16 28',border:'255 255 255',bg:'255 163 179',size:45,icon:'0 Red Star',beam:'Red',sound:6},
  pin:{text:'24 16 35',border:'255 255 255',bg:'222 188 255',size:45,icon:'0 Purple Diamond',beam:'Purple',sound:2},
  weapon:{text:'160 252 243',border:'82 223 206',bg:'10 53 54',size:42,icon:'1 Cyan Diamond',beam:'Cyan Temp'},
  gap:{text:'182 215 255',border:'124 174 255',bg:'22 40 74',size:40,icon:'2 Blue Circle'},
  armour:{text:'212 242 190',border:'141 194 115',bg:'27 53 27',size:38},
  currency:{text:'255 224 155',border:'207 169 105',bg:'56 40 16',size:37},
  gem:{text:'207 191 255',border:'166 142 225',bg:'45 30 63',size:39},
  rare:{text:'252 231 151',border:'153 134 87',bg:'30 29 22',size:35}
}
export const numeric={gemLevel:'GemLevel',stack:'StackSize',waystone:'WaystoneTier',area:'AreaLevel',
  sockets:'Sockets',quality:'Quality',tier:'UnidentifiedItemTier'}
const flags={corrupted:'Corrupted',mirrored:'Mirrored',enchanted:'AnyEnchantment',always:'AlwaysShow',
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
    rows.push('SetFontSize '+s.size,'SetTextColor '+s.text,'SetBorderColor '+s.border,'SetBackgroundColor '+s.bg)
    if(s.icon)rows.push('MinimapIcon '+s.icon)
    if(s.beam)rows.push('PlayEffect '+s.beam)
    if(sound&&s.sound)rows.push('PlayAlertSound '+s.sound+' 180')
  }
  return rows.join('\r\n    ')
}

