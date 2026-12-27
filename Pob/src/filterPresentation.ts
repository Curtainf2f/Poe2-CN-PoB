import {styles,type Style} from './filterRules.ts'

export const bands=['SS','S','A','B','C','D'] as const
export const soundBands=[...bands,'未知'] as const
export type Band=typeof soundBands[number]
export const bandLabel=(tier:string)=>tier==='未知'?'暂无估价':tier
export const thresholds={SS:['ss','D'],S:['s','D'],A:['a','D'],B:['b','C'],C:['c','E']} as const
const defaults={ss:8,s:1,a:0.5,b:1,c:1}
export type Presentation=typeof defaults&{sounds:Record<Band,number>}
const defaultSounds={SS:8,S:6,A:2,B:3,C:0,D:0,未知:0}
export function presentation(v?:Partial<Presentation>):Presentation{
  const sounds={...defaultSounds}
  for(const band of soundBands){
    const n=v?.sounds?.[band]
    if(n!=null&&Number.isInteger(n)&&n>=0&&n<=16)sounds[band]=n
  }
  // Old plans stored A and B in E. Do not reinterpret them as D and C.
  const prices={...defaults}
  if(v&&!('divine' in v))for(const key of Object.keys(defaults) as (keyof typeof defaults)[]){
    const n=v[key]
    if(n!=null&&Number.isFinite(n)&&n>0)prices[key]=n
  }
  return {...prices,sounds}
}

export const steps=[0,1,2,3] as const
// Price floors for visibility are independent of these display bands.
export function dropBands(config:Presentation,divine?:number,chaos?:number){
  const cuts=(p:typeof defaults)=>[divine&&p.ss*divine,divine&&p.s*divine,divine&&p.a*divine,chaos&&p.b*chaos,p.c,0]
  const requested=cuts(config)
  const known=requested.filter((v):v is number=>v!=null)
  const invalid=config.ss<config.s||config.s<config.a||known.some((n,i)=>i>0&&n>known[i-1])
  const limits=invalid?cuts(defaults):requested
  function tier(price?:number):Band{
    if(price==null||!Number.isFinite(price)||price<=0)return '未知'
    return bands[limits.findIndex(min=>min!=null&&price>=min)]
  }
  // Logarithmic quarters keep the very wide B and C ranges legible.
  function step(band:Band,price?:number){
    if(band==='未知'||!price)return 0
    const index=bands.indexOf(band)
    const low=limits[index]||limits[4]!/100
    let i=index-1
    while(i>=0&&limits[i]==null)i--
    const high=i>=0?limits[i]!:low*16
    if(high<=low||price<=low)return 0
    return Math.min(3,Math.floor(4*Math.log(price/low)/Math.log(high/low)))
  }
  return {top:limits[1],invalid,tier,step}
}
const palette:Record<Exclude<Band,'未知'>,Style>={
  SS:{text:'255 255 255',border:'255 224 110',bg:'154 0 22',size:44,icon:'0 Red Star',beam:'Red'},
  S:{text:'44 18 0',border:'255 245 191',bg:'255 145 16',size:41,icon:'0 Orange Hexagon',beam:'Orange'},
  A:{text:'255 241 255',border:'225 157 255',bg:'87 15 138',size:37,icon:'0 Purple Diamond',beam:'Purple'},
  B:{text:'3 18 46',border:'202 238 255',bg:'77 164 255',size:33,icon:'1 Blue Triangle',beam:'Blue Temp'},
  C:{text:'170 255 164',border:'80 222 99',bg:'4 50 15',size:29,icon:'2 Green Circle'},
  D:{text:'191 191 191',border:'102 102 102',bg:'17 17 17',size:25}
}
export function dropStyle(tier:Band,config:Presentation,step=0):Style{
  const sound=config.sounds[tier]||undefined
  if(tier==='未知')return {...styles.unpriced,sound}
  const style=palette[tier]
  const bg=style.bg.split(' ').map(n=>Math.min(255,Number(n)+step*13)).join(' ')
  return {...style,bg,size:Math.min(45,style.size+step),sound,band:tier,step}
}
