import {listingBase,listingKey,sortLabels,type importListings,type Listing,type SortField} from './tradeListings.ts'
import {panelFields,tradeQuery,type Filters,type PanelField,type Query,type Weighted} from './tradeSearch.ts'
import type {Goal} from './tradeGains.ts'

export const searchModes={quick:'快速 · 取前 10 件',normal:'推荐 · 每轮 30 件',deep:'深搜 · 每轮 100 件'}
export type SearchMode=keyof typeof searchModes
export type Round={name:string,sort?:SortField,query:Query,note?:string,byBase?:boolean,
  continueOnFull?:boolean,budgetQuery?:Query}
export type Search={rates?:Filters['rates'],itemRounds?:Round[],primary:Query,weighted?:Query,attack:boolean,field?:PanelField,mixed?:Query,
  ignoreSpeed?:boolean,hit?:Query,extras?:Query,
  threshold?:number,reference?:string,alternatives?:PanelField[],
  supplement?:{filters:Filters,rows:Weighted[]|null,minimum:number,pinned?:string}}

export type Scored={listing:Listing,gain:number|null,preference?:number,rating?:Partial<Record<Goal,number|null>>,resists?:Record<string,number>}
export type BasePick={name:string,top:number,count:number,peak:number,pinned?:boolean}

// Only count real, comparable listings from the preceding searches. Replays
// of a page must not increase the apparent frequency of a base in the top ten.
export function bestBases(rows:Scored[],sample:ReadonlySet<string>){
  const groups=new Map<string,BasePick>()
  const seen=new Set<string>()
  const ranked=rows.filter(r=>r.gain!=null&&Number.isFinite(r.gain)&&r.gain>0&&sample.has(listingKey(r.listing)))
    .sort((a,b)=>(b.preference??b.gain!)-(a.preference??a.gain!))
  for(const {listing,gain} of ranked){
    const key=listingKey(listing)
    if(seen.has(key))continue
    seen.add(key)
    const name=listingBase(listing.item)
    if(!name)continue
    const group=groups.get(name)??{name,top:0,count:0,peak:gain!}
    if(seen.size<=10)group.top++
    group.count++
    groups.set(name,group)
  }
  return [...groups.values()].sort((a,b)=>b.top-a.top||b.peak-a.peak||b.count-a.count||a.name.localeCompare(b.name,'zh-CN'))
}

export function pickBases(ranked:BasePick[],limit:number,pinned?:string){
  const picks=ranked.slice(0,limit)
  if(!pinned)return picks
  if(!picks.some(p=>p.name===pinned))picks.push(ranked.find(p=>p.name===pinned)??{name:pinned,top:0,count:0,peak:0})
  return picks.map(p=>p.name===pinned?{...p,pinned:true}:p)
}

export function baseRound(search:Search,base:string):Round{
  const {filters,rows,minimum}=search.supplement!
  const query=tradeQuery({...filters,base},rows,minimum)
  return {name:'基底补搜',byBase:true,query,sort:rows?'sum':search.ignoreSpeed?undefined:search.field,
    note:'本次搜「'+base+'」'+(rows?'，同时匹配加权词缀。':'。')}
}

export function searchRounds(search:Search,mode:SearchMode){
  if(search.itemRounds)return mode==='quick'?search.itemRounds.slice(0,1):search.itemRounds
  const {primary,weighted,attack,mixed,supplement,reference,threshold}=search
  const field=search.field??(attack?'dps':undefined)
  const rounds:Round[]=[]
  if(search.ignoreSpeed){
    if(mode!=='quick'&&search.hit&&search.extras){
      rounds.push({name:'单次伤害',sort:'sum',query:search.hit,note:'按点伤和物理伤害词缀加权，不按市集 DPS 排序。'})
      rounds.push({name:'附加词缀',sort:'sum',query:search.extras,note:'单独补搜技能等级、暴击伤害等有收益的词缀。'})
    }
    if(weighted)rounds.push({name:'综合词缀',sort:'sum',query:weighted,note:'按已选词缀加权，市集面板 DPS 仍含被忽略的属性。'})
  }else if(field){
    const panels=new Set<PanelField>([field])
    if(mode==='deep')for(const key of search.alternatives??(attack?['pdps','edps'] as const:[]))panels.add(key)
    for(const sort of panels){
      const name=({dps:'总伤',pdps:'物理',edps:'元素',block:'格挡'} as Partial<Record<PanelField,string>>)[sort]??panelFields[sort]
      rounds.push({name,sort,query:primary,note:primary.stats.some(g=>g.type==='weight')?'保留加权条件，先找高面板装备。':'按筛选条件找高面板装备。'})
    }
  }
  if(!search.ignoreSpeed&&weighted&&(!field||mode!=='quick'))rounds.push({name:'关键词缀',sort:'sum',query:weighted,
    note:'按当前方案生成词缀权重。Sum 只用于初筛。'})
  if(!rounds.length)rounds.push({name:'基础筛选',query:primary})
  // The market's E conversion can exclude even an exact 1D listing. Keep
  // the original E cap for local checks, including pasted offline results.
  const price=primary.filters.trade_filters?.filters.price
  if(mode==='deep'&&primary.filters.type_filters.filters.category.option==='jewel'&&
    search.rates&&price&&!price.option&&price.max>=search.rates.rate){
    const max=Math.floor(price.max/search.rates.rate*1000)/1000
    const query={...primary,filters:{...primary.filters,trade_filters:{filters:{price:{option:'divine',max}}}}}
    rounds[0].continueOnFull=true
    rounds.push({name:'神圣石补搜',sort:weighted?'sum':undefined,query,budgetQuery:primary,
      note:'补搜直接标价的珠宝，按原汇率复核预算并去重。'})
  }
  if(mixed&&field&&mode!=='quick')rounds.push({name:'面板＋词缀',query:mixed,sort:'sum',
    note:panelFields[field]+' ≥ '+threshold+'，同时按词缀筛选。'+(reference?'参考基底「'+reference+'」。':'')})
  // The last stage has no fixed base until the preceding trials have finished.
  if(supplement&&(mode!=='quick'||supplement.pinned))rounds.push({name:'基底补搜',byBase:true,query:weighted??primary})
  return rounds
}

export const roundSize=(mode:SearchMode)=>({quick:10,normal:30,deep:100})[mode]

type Batch=ReturnType<typeof importListings>
export function mismatchedBase(round:Round,batch:Batch){
  const base=round.query.type
  return !!base&&batch.bases.some(b=>b!==base&&!b.endsWith(' '+base))
}
export function checkRound(round:Round,batch:Batch,mode:SearchMode){
  const {shown,matches,values,found}=batch
  const target=Math.min(shown||100,roundSize(mode))
  const full=shown>0&&matches===shown&&found===shown&&values.length===found&&!batch.overflow
  const fail=(warning:string)=>({warning,full:false,done:false,target})
  if(!values.length)return fail(batch.added||batch.duplicates?'已按游戏原文试穿。复制市集整页才能核对排序和进度。':'没有可用的挂牌，请打开本轮链接重新复制。')
  if(batch.overflow)return fail('已到候选上限，请缩小搜索范围后重试。')
  if(mismatchedBase(round,batch))return fail('本轮只搜「'+round.query.type+'」。请打开本轮链接后重新复制。')
  if(round.sort==='sum'&&!values.some(v=>Number.isFinite(v.Sum)))return fail('这页没有 Sum。请点「打开国服市集」进入本轮的新查询。')
  const limits=round.query.filters.equipment_filters?.filters
  for(const [key,limit] of Object.entries(limits??{})){
    const label=sortLabels[key as PanelField]
    if(values.some(v=>(v[label]??0)<limit.min))return fail('部分装备未达到「'+label+'」下限 '+limit.min+'，请打开本轮链接重新复制。')
  }
  if(!round.query.stats.some(g=>g.type==='weight')&&values.some(v=>Number.isFinite(v.Sum)))return fail('复制的是加权结果，请打开本轮的面板搜索链接。')
  if(full)return {warning:'',full:true,done:true,target}
  if(round.sort){
    const label=sortLabels[round.sort]
    const amounts=values.map(v=>v[label])
    if(!amounts.some(n=>Number.isFinite(n)))return fail('未读到「'+label+'」，请确认使用本轮链接和默认布局。')
    if(amounts.some((n,i)=>i>0&&(n??0)>(amounts[i-1]??0)))
      return fail('结果没有按「'+label+'」从大到小排列。请点该数值排序后再复制。')
  }
  if(values.length<target&&found>=shown&&shown>0)return fail('部分结果不符合要求。请核对筛选条件，或保留已导入的装备并跳过本轮。')
  if(values.length<target)return fail('本轮还差 '+(target-values.length)+' 件。回市集点「加载更多」，再全选复制，重复项会跳过。')
  return {warning:'',full:false,done:true,target}
}
