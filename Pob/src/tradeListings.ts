import catalog from '../data/trade.json' with {type:'json'}
import bases from '../data/filterBases.json' with {type:'json'}
import {weaponTypes,type Item} from './equipment.ts'
import {readCandidate,unidentified} from './rating.ts'
import {canonicalPart} from './tradeGains.ts'
import type {Query} from './tradeSearch.ts'
import {checkedCost,matchesPrice,priceAmount,type Rates} from './tradePrices.ts'
export {priceAmount} from './tradePrices.ts'

export type Listing={item:Item,price:string,cost?:number,socketCount?:number,occupied?:number,unknownSockets?:boolean,marketDps?:number,source?:string,queryId?:string,travelId?:string,travelSupported?:boolean}
export const listingCost=(l:Listing)=>l.cost??priceAmount(l.price)
export const listingPrice=(l:Listing)=>l.cost==null?l.price||'未标价':l.price+' · 折 '+Number(l.cost.toFixed(4))+' E'
export const listingLimit=1200
export const listingKey=(l:Listing)=>l.item.raw.replaceAll('\r','')+'\n'+l.price
const categories:Record<string,string>={...catalog.categories,珠宝:'jewel'}
const marketPart=(name:string)=>name==='胸甲'?'护甲':canonicalPart(name)
// Magic listings can have an affix and base on the same line. Prefer the
// longest known suffix for that slot, never the full generated magic name.
const knownBases=new Map<string,string[]>()
for(const {category,name} of bases.bases){
  const part=marketPart(category)
  if(!knownBases.has(part))knownBases.set(part,[])
  knownBases.get(part)!.push(name)
}
for(const names of knownBases.values())names.sort((a,b)=>b.length-a.length)
export function listingBase(item:Item){
  if(item.base&&item.rarity!=='魔法')return item.base
  const name=item.base||item.name
  return knownBases.get(marketPart(item.category))?.find(base=>name.endsWith(base))
}
const priceLine=/^~(?:b\/o|price)\s+([\d.,/]+)\s+([\w-]+)$/i
const tail=/^(?:Sum\s*[:：]|~(?:b\/o|price)\s|每秒(?:造成|物理|元素|混沌)伤害|询价\s*[:：]|一口价\s*[:：]|费用\s*[:：]|上架|.*#\d+\s*上架|前往藏身处|忽略玩家|加载更多|©)/i
const panel=/^(?:品质|物理伤害|元素伤害|火焰伤害|冰霜伤害|闪电伤害|混沌伤害|暴击率|暴击几率|每秒攻击次数|每秒施法次数|装填时间|精魂|物品等级|获得技能|武器范围|护甲|闪避值|能量护盾|格挡率|格挡几率|偏转值|符文结界)\s*[:：]/
const tier=/^[PS]\d+(?:\s*\+\s*[PS]\d+)*$/i

// Keep trade sort values separate from the actual item panel used by PoB.
export const sortLabels={dps:'每秒造成伤害',pdps:'每秒物理伤害',edps:'每秒元素伤害',sum:'Sum',
  ar:'护甲',ev:'闪避',es:'能量护盾',block:'格挡几率',spirit:'精魂'}
export type SortField=keyof typeof sortLabels
const sortPattern=/^(每秒造成伤害|每秒物理伤害|每秒元素伤害|Sum|护甲|闪避值?|能量护盾|格挡率|格挡几率|精魂)\s*[:：]?\s*\+?([\d.,]+(?:e[+-]?\d+)?)%?$/i
function marketItems(text:string){
  const lines=text.split(/\r\n?|\n/).map(l=>l.trim().replace(/\s+/g,' ')).filter(Boolean)
  const starts=lines.flatMap((l,i)=>Object.hasOwn(categories,marketPart(l))&&panel.test(lines[i+1])?[i]:[])
  return starts.map((i,index)=>{
    const category=marketPart(lines[i]),base=lines[i-1],prev=lines[i-2]??''
    if(!base||tail.test(base))return
    const rare=prev&&!tail.test(prev)&&!prev.includes('#')&&!/结果|过滤器|紧凑|搜索|交易|^\d+ /.test(prev)
    const heading=rare?'稀有\n'+prev+'\n'+base:'魔法\n'+base
    const body=lines.slice(i+1,starts[index+1]??lines.length)
    const end=body.findIndex(l=>tail.test(l)||/^(?:护甲|能量护盾|闪避|格挡率)\d/.test(l))
    const visible=body.slice(0,end<0?body.length:end)
    if(!visible.some(l=>/^物品等级\s*[:：]\s*\d+$/.test(l)))return
    const properties=visible.filter(l=>!tier.test(l)&&!/^羁绊\s*[:：]/.test(l))
      .map(l=>l.replace(/^获得技能\s+(?![:：])/,'获得技能: ').replace(/\s+羁绊\s*[:：].*$/,'').replace(/\s+[PS]\d+(?:\s*\+\s*[PS]\d+)*$/,''))
    const item=readCandidate('物品类别: '+category+'\n稀有度: '+heading+'\n--------\n'+properties.join('\n'))
    if(!item)return
    const quote=body.find(l=>priceLine.test(l))?.match(priceLine)
    const price=quote?quote[1]+' '+(catalog.currencies.find(c=>c.id===quote[2])?.text??quote[2]):
      body.find(l=>/^[\d.,/]+\s*×/.test(l))??''
    const values:Record<string,number>={}
    for(const line of body){
      const match=line.match(sortPattern)
      if(match)values[match[1].replace('闪避值','闪避').replace('格挡率','格挡几率')]=Number(match[2].replaceAll(',',''))
    }
    return {item,price,quote,values,marketDps:values[sortLabels.dps]}
  })
}

function gameItems(text:string){
  return text.split(/(?=^[ \t]*物品类别\s*[:：])/m).filter(l=>l.trim()).map(raw=>{
    const item=readCandidate(raw.replace(/^(物品类别\s*[:：][ \t]*)([^\r\n]+)/,(_,label,name)=>label+canonicalPart(name.trim())))
    if(!item)return
    return {item,price:'',quote:undefined,values:undefined,marketDps:undefined}
  })
}

export function importListings(text:string,part:string,previous:Listing[]=[],query?:Query,rates?:Rates){
  if(text.length>2_000_000)throw Error('文本太长，请分批复制。')
  const rows=/^物品类别\s*[:：]/m.test(text.trim())?gameItems(text.trim()):marketItems(text)
  const listings=[...previous]
  const seen=new Set(listings.map(listingKey))
  let invalid=0,other=0,duplicates=0,overflow=0,outside=0
  const level=query?.filters.req_filters?.filters.lvl.max
  const budget=query?.filters.trade_filters?.filters.price
  const values:Record<string,number>[]=[]
  const bases:string[]=[]
  const keys:string[]=[]
  for(const listing of rows){
    if(!listing){invalid++;continue}
    const {item}=listing
    if(marketPart(item.category)!==part||!Object.hasOwn(categories,part)){other++;continue}
    if(unidentified(item)||!['稀有','魔法','普通'].includes(item.rarity)||
        Object.hasOwn(weaponTypes,part)&&(!item.attacksPerSecond||item.criticalChance==null||!Object.keys(item.damage).length)){
      invalid++;continue
    }
    const cost=checkedCost(listing.price,rates,budget?.max)
    if(cost===null){outside++;continue}
    if(listing.values){
      const unit=listing.quote?.[2]??listing.price.split('×')[1]?.trim()??''
      if(level&&item.requiredLevel!=null&&item.requiredLevel>level||
        budget&&!matchesPrice(priceAmount(listing.price),unit,budget)){
        outside++;continue
      }
      values.push(listing.values)
      bases.push(listingBase(item)??(item.base||item.name))
      keys.push(listingKey(listing))
    }
    if(seen.has(listingKey(listing))){duplicates++;continue}
    if(listings.length>=listingLimit){overflow++;continue}
    seen.add(listingKey(listing))
    listings.push({item,unknownSockets:!!listing.values,price:listing.price,cost,marketDps:listing.marketDps})
  }
  const shown=Number(text.match(/正在展示\s*(\d+)\s*个结果/)?.[1]??0)
  const matches=Number(text.match(/([\d,]+)\s*个匹配项/)?.[1].replaceAll(',','')??shown)
  return {listings,added:listings.length-previous.length,invalid,other,outside,duplicates,overflow,shown,matches,values,bases,keys,found:rows.length}
}
