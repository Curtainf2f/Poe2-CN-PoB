import catalog from '../data/trade.json' with {type:'json'}
import type {Goal,TradeRow} from './tradeGains.ts'
import {marketURL} from './valuation.ts'
import {jewelSearchStats} from './jewelStats.ts'
import {consumableCategories,purchaseStats} from './purchaseStats.ts'
import type {Rates} from './tradePrices.ts'

function statFor(id:string,category?:string){
  if(category==='jewel')return jewelSearchStats.find(s=>s.id===id)
  return catalog.stats.find(s=>s.id===id&&(!category||s.parts.some(p=>(catalog.categories as Record<string,string>)[p]===category)))??
    purchaseStats.find(s=>s.id===id&&(!category||s.categories.includes(category)))
}

export const dpsFields={dps:'总 DPS',pdps:'物理 DPS',edps:'元素 DPS'}
export const defenceFields={ar:'护甲',ev:'闪避',es:'能量护盾',block:'格挡几率'}
export const panelFields={...dpsFields,...defenceFields,spirit:'精魂'}
export type PanelField=keyof typeof panelFields
export type Floors=Partial<Record<PanelField,number>>
export type Filters={category:string,status:'securable'|'any',level?:number,price?:number,currency:string,rates?:Rates,floors?:Floors,base?:string,exclude?:string[],required?:Record<string,number>}
export const scale=1000
export const defaultMinimum=0.001
export const validLeague=(s:string)=>/^[\p{L}\p{N}（）() ·_-]{1,64}$/u.test(s)&&!!s.trim()
// Community PoB's complexity estimate. The server may apply a lower limit.
const floorKeys=Object.keys(panelFields) as PanelField[]
const applied=(f:Filters)=>floorKeys.filter(k=>f.floors?.[k]!=null&&(
  k==='spirit'?f.category==='weapon.sceptre':
  k==='block'?['armour.shield','armour.buckler'].includes(f.category):
  k in dpsFields?f.category?.startsWith('weapon.'):f.category?.startsWith('armour.')&&f.category!=='armour.quiver'))
export const capacity=(f:Filters)=>Math.max(0,Math.floor((200-54-4-(f.level?3:0)-(f.price?3:0)-(f.base?4:0)-3*applied(f).length)/4)
  -(Object.keys(f.required??{}).length?1+Object.keys(f.required!).length:0)
  -(f.exclude?.length?1+f.exclude.length:0))
export function ranked(rows:TradeRow[],goal:Goal,excluded:Set<string>,multipliers:Record<string,number>={}){
  const unique=new Set<string>()
  return rows.map(row=>({...row,gain:(row[goal]??0)*(multipliers[row.effect]??1)}))
    .filter(r=>Number.isFinite(r.gain)&&r.gain>0&&!excluded.has(r.id))
    .sort((a,b)=>b.gain-a.gain||a.id.localeCompare(b.id))
    .filter(r=>!unique.has(r.id)&&unique.add(r.id))
    .map(r=>({...r,weight:Math.max(0.001,Math.round(r.gain*scale*1000)/1000)}))
}
export type Weighted=Pick<ReturnType<typeof ranked>[number],'id'|'weight'>
// A null list leaves Sum off, so a good panel needs no matching secondary mod.
export function tradeQuery(f:Filters,rows:Weighted[]|null,min=defaultMinimum){
  if(f.category!=='jewel'&&!Object.values<string>(catalog.categories).includes(f.category)&&!Object.values(consumableCategories).includes(f.category))throw Error('缺少可查询的装备类型')
  if(f.level!=null&&(!Number.isInteger(f.level)||f.level<1||f.level>100))throw Error('需求等级须为 1 到 100')
  // The CN market's 崇高石等价物 has no currency ID. Omit option on the wire.
  const equivalent=f.currency==='equivalent'
  if(f.price!=null&&(!Number.isFinite(f.price)||f.price<=0||!equivalent&&!catalog.currencies.some(c=>c.id===f.currency)))
    throw Error('请填写正数预算并选择通货')
  const equipment=Object.fromEntries(applied(f).map(key=>{
    const min=f.floors![key]!
    if(!Number.isFinite(min)||min<=0)throw Error(panelFields[key]+' 下限须为正数，或留空不限。')
    return [key,{min}]
  }))
  const required=Object.entries(f.required??{}).map(([id,min])=>{
    const stat=statFor(id,f.category)
    if(!stat)throw Error('必选词条不适用于当前部位。')
    if(f.exclude?.includes(id))throw Error('必选词条与排除条件冲突「'+stat.text+'」')
    if(!Number.isFinite(min)||min<=0)throw Error('请为「'+stat.text+'」填写正数下限。')
    return {id,value:{min}}
  })
  if(!capacity(f))throw Error('必选或排除的词条过多，请减少几项再搜。')
  const filters=rows?.filter(r=>!r.id.startsWith('trial.')&&r.weight>0&&!f.exclude?.includes(r.id)).slice(0,capacity(f)).map(({id,weight})=>({id,value:{weight}}))
  if(filters&&!filters.length)throw Error('没有可搜索的正收益词缀')
  const ticks=Math.round(min*1000)
  if(min<defaultMinimum||!Number.isSafeInteger(ticks)||ticks/1000!==min)
    throw Error('请输入有效的加权下限，最小为 0.001，最多三位小数。')
  const stats=[
    ...filters?[{type:'weight',value:{min},filters}]:[],
    ...required.length?[{type:'and',filters:required}]:[],
    ...f.exclude?.length?[{type:'not',filters:f.exclude.map(id=>({id}))}]:[]
  ]
  return {status:{option:f.status},...f.base&&{type:f.base},stats,filters:{
    type_filters:{filters:{category:{option:f.category},rarity:{option:'nonunique'}}},
    ...Object.keys(equipment).length>0&&{equipment_filters:{filters:equipment}},
    ...f.level&&{req_filters:{filters:{lvl:{max:f.level}}}},
    ...f.price&&{trade_filters:{filters:{price:{...!equivalent&&{option:f.currency},max:f.price}}}}
  }}
}
export type Query=ReturnType<typeof tradeQuery>
export async function tradeLink(league:string,query:object){
  if(!validLeague(league))throw Error('请核对交易区名称')
  // Like PoB's B64GzipEncode, encode the filters alone. The query/sort
  // envelope belongs to the POST endpoint and would clear the site's filters.
  return marketURL+encodeURIComponent(league)+'/'+await packTradeData(query)
}
export async function packTradeData(query:object){
  const stream=new Blob([JSON.stringify(query)]).stream().pipeThrough(new CompressionStream('gzip'))
  const bytes=new Uint8Array(await new Response(stream).arrayBuffer())
  const data=btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
  return data
}

// Only self-contained CN searches are replayable offline. Keep the original
// object so additional filters, grouping and disabled flags survive a round trip.
export async function readTradeLink(link:string){
  if(link.length>32768)throw Error('链接过长')
  const url=new URL(link)
  if(!url.href.startsWith(marketURL)||url.search||url.hash)throw Error('请粘贴含完整条件的国服链接')
  const [region,code,...rest]=url.href.slice(marketURL.length).split('/')
  const league=decodeURIComponent(region)
  if(!validLeague(league)||!code?.startsWith('H4sI')||rest.length||!/^[\w-]+={0,2}$/.test(code))
    throw Error('此链接没有内嵌条件。短查询编号请在国服市集打开核对。')
  const q=await unpackTradeData(code)
  return describeQuery(league,q)
}
export async function unpackTradeData(code:string){
  if(code.length>32768||!/^H4sI[\w-]+={0,2}$/.test(code))throw Error('链接格式或长度无效')
  const compressed=Uint8Array.from(atob(code.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
  const reader=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  const decoder=new TextDecoder('utf-8',{fatal:true})
  let text='',size=0
  for(;;){
    const {value,done}=await reader.read()
    if(done)break
    if((size+=value.length)>131072){await reader.cancel();throw Error('条件数据过大')}
    text+=decoder.decode(value,{stream:true})
  }
  return JSON.parse(text+decoder.decode())
}
function describeQuery(league:string,q:ReturnType<typeof JSON.parse>){
  if(!q||typeof q.status?.option!=='string'||!Array.isArray(q.stats)||q.stats.length>36)
    throw Error('不是可回读的国服筛选条件')
  const lines:string[]=[]
  const category=q.filters?.type_filters?.filters?.category?.option
  const labels:Record<string,string>={and:'必须',not:'排除',weight:'加权',count:'计数',if:'如果'}
  for(const group of q.stats){
    if(!Array.isArray(group?.filters)||!Object.hasOwn(labels,group.type))throw Error('无法核对的条件组，未删除任何条件。')
    for(const f of group.filters){
      const stat=statFor(f?.id,category)
      if(!stat)
        throw Error('未知或不适用的'+labels[group.type]+'词缀 '+String(f?.id)+'，已停止生成。')
      lines.push((group.disabled||f.disabled?'停用 · ':'')+labels[group.type]+' · '+stat.text+' '+JSON.stringify(f.value??{}))
    }
  }
  return {league,query:q as object,lines}
}
