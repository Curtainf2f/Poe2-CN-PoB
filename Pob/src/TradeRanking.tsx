import type {Potential} from './tradePotential'
import {dpsFields} from './tradeSearch'
import {rankItems,type ItemOptions} from './itemTrade'
import {useContext,useMemo,useState,type ReactNode} from 'react'
import type {baseline} from './assessment'
import {Scenario} from './BattlePanel'
import {round} from './character'
import {weaponLabel,type Item} from './equipment'
import {skills} from './gems'
import {RatingSummary,SceneGains,useRating} from './GlobalRating'
import {partsOf} from './mechanics'
import type {Library} from './plans'
import {comparisonText,weaponComparison} from './weaponComparison'
import {titleOf} from './RatingInputs'
import {goals,handLabel,type Goal,type TradeSlot} from './tradeGains'
import {listingKey,listingPrice,type Listing} from './tradeListings'
import {panelDps,rankTrials,scoringBaseline,type TradeLimits} from './tradeWeapons'
import {useTradeTrials} from './useTradeTrials'
import {customTrial,speedId,type TrialRules} from './tradeScoring'
import {TradeGuide} from './TradeGuide'
import {AutoTrade} from './AutoTrade'
import {MarketFailure,tradeRequest} from './tradeAuto'
import {localService} from './runtime'
import {marketURL} from './valuation'
import type {Search} from './tradeRounds'
import type {Discovery} from './tradeDiscovery'

const number=(n?:number|null)=>n==null?'—':round(n)
const change=(n?:number|null)=>n==null?'—':(round(n)>0?'+':'')+round(n)+'%'
export type InspectTrade=(item:Item,slot:TradeSlot)=>void
// The expanded list can contain 1,200 listings. Keep summaries searchable
// and defer the full affix tables, action controls and raw text below the top ten.
function RankItem({index,summary,children}:{index:number,summary:ReactNode,children:()=>ReactNode}){
  const [loaded,load]=useState(index<10)
  return <details className="rankItem" onToggle={e=>{if(e.currentTarget.open)load(true)}}>
    {summary}
    {(loaded||index<10)&&children()}
  </details>
}
type Props={library:Library,slot:TradeSlot,part:string,goal:Goal,evaluate:InspectTrade,league:string,search?:Search,discovery?:Discovery,error:string,preparing:boolean,weapon:boolean,rules:TrialRules,
  start:ReturnType<typeof baseline>,limits:TradeLimits,filter:(limits:TradeLimits)=>void}

export function TradeRanking({library,slot,part,goal,evaluate,league,search,discovery,error,preparing,weapon,rules,start,limits,filter}:Props){
  const {group,c,choice,combo,notice}=useContext(Scenario)
  const {opts}=useRating()
  const plan=library.plans[library.active]
  const {listings,setListings,all,showAll,version,reset,busy,setBusy,traveling,report,actions}=useMarketResults(league,slot,evaluate)
  const adjusted=customTrial(rules)
  const reference=useMemo(()=>scoringBaseline(start,slot,rules),[start,slot,rules])
  const setup=useMemo(()=>({library,slot,c,group,choice,combo,opts,rules,goal}),[library,slot,c,group,choice,combo,opts,rules,goal])
  const {trials,pending,failed,cancel,evaluate:evaluateListings}=useTradeTrials(setup,listings)
  const rows=useMemo(()=>rankTrials(trials,goal,limits),[trials,goal,limits])
  const upgrades=rows.filter(r=>r.gain!=null&&r.gain>0)
  const visible=all?rows:upgrades.slice(0,10)
  const count=rows.filter(r=>r.gain!=null).length
  const worn=library.items[start.before.gear[slot]!]
  const {active,rotation,target}=start
  const skill=rotation?'技能连招':active?skills.get(active.g.id)!.name+' · 第 '+(active.index+1)+' 组 · '+(partsOf(active.g.id)[active.selected]?.name??'默认'):'无输出技能'
  // Changing individual weights updates the links in place. Reset the guide
  // when the search stages or limits change, e.g. the last weight is removed.
  const guideKey=JSON.stringify([version,goal,search?.field,search?.alternatives,search?.threshold,
    search?.primary.stats.length,!!search?.weighted,!!search?.mixed,!!search?.hit,!!search?.ignoreSpeed,search?.supplement?.minimum,search?.supplement?.pinned])
  return <section className="weaponRank">
    {preparing?<div className="guide" role="status">{error}</div>:localService?<AutoTrade key={JSON.stringify([version,goal,search,!!discovery,discovery?.skip,rules.multipliers,rules.potential,opts.attackSpeedAffix,opts.affixWeights])} league={league} part={part} search={search}
      discovery={discovery&&{...discovery,minResists:limits.minResists}}
      error={error} update={setListings} score={async(items,probe,signal)=>rankTrials(await evaluateListings(items,probe,signal),goal,limits)} busy={busy} setBusy={setBusy} traveling={!!traveling}/>:
      <details className="offlineTrade" open>
        <summary>离线导入与搜索链接 · 自动搜索请使用本机服务</summary>
        <TradeGuide key={guideKey} league={league} part={part} goal={goal} pending={pending} rows={rows} search={search} error={error} listings={listings} update={setListings}/>
      </details>}
    <nav><h2>③ {all?'全部候选':'候选前十'}</h2><strong>{slot}{part&&part!==slot?' · '+handLabel(part):''}</strong>
      <button disabled={busy||!!traveling||!listings.length} onClick={()=>{cancel();setListings([]);report({});reset(v=>v+1);showAll(false)}}>清空候选</button>
    </nav>
    <div className="tradeLimits">
      <label>{goals[goal]}提升至少 <input type="number" min="0" step="any" disabled={busy} placeholder="0" value={limits.minGain??''}
        onChange={e=>filter({...limits,minGain:e.target.value?Math.max(0,+e.target.value):undefined})}/> %</label>
      {([['minDpsGain',start.c.scene==='mapping'?'刷图秒伤不降':'首领秒伤不降'],['minDefenceGain','生存不降'],['minTravelGain','跑图不降']] as const).map(([key,label])=>
        <label key={key}><input type="checkbox" disabled={busy} checked={limits[key]===0}
          onChange={e=>filter({...limits,[key]:e.target.checked?0:undefined})}/>{label}</label>)}
      <label><input type="checkbox" disabled={busy} checked={!!limits.noLethal}
        onChange={e=>filter({...limits,noLethal:e.target.checked})}/>排除新增一击风险</label>
      <details>
        <summary>换装后抗性下限{Object.keys(limits.minResists??{}).length?' · 已设置':''}</summary>
        <div>{['火焰','冰霜','闪电','混沌'].map(key=><label key={key}>{key}
          <input type="number" max={90} placeholder="不限" disabled={busy} value={limits.minResists?.[key]??''}
            onChange={e=>{
              const minResists={...limits.minResists}
              if(e.target.value)minResists[key]=Math.min(90,+e.target.value)
              else delete minResists[key]
              filter({...limits,minResists})
            }}/> %</label>)}</div>
      </details>
      {(limits.minGain!=null||limits.minDpsGain!=null||limits.minDefenceGain!=null||limits.minTravelGain!=null||limits.noLethal||!!Object.keys(limits.minResists??{}).length)&&
        <button disabled={busy} onClick={()=>filter({})}>重置换装门槛</button>}
    </div>

    <details className="rankContext listingExtra"><summary>{skill} · 当前秒伤 {number(start.dps)} · 试穿设置</summary>
      {adjusted&&<small className="guideNote">自定义排名 · 对比基准秒伤 {number(reference.dps)}。{rules.fixedRate?'当前和候选武器统一按每秒 '+rules.fixedRate+' 次攻击。':
        weapon&&rules.effects.has(speedId)?'忽略已识别的攻速词缀，保留基底攻速。':''}当前装备与候选同时忽略归零属性，目标提升下限按自定义评分判断。穿戴要求、各项不降、抗性下限和一击风险均按原属性检查。面板反推有取整误差。</small>}
      <small>{plan.name} · 武器组 {weaponLabel(start.before.loadout.mode)} · {slot} {worn?titleOf(worn):'空位'} · {target.name} Lv.{target.level}{c.targets>1&&' × '+c.targets} · {rotation?'完整循环':c.seconds+' 秒'} · {c.flasks?'用药':'不用药'}</small>
      {rotation?.cycle&&<small>{rotation.cycle.warmup?'预热 '+rotation.cycle.warmup+' 轮，按接下来 '+rotation.cycle.rounds+' 轮总伤害 ÷ 总耗时计算。':'单轮，不预热。'}当前平均每轮 {number(rotation.cycle.averageDamage)} 伤害，耗时 {number(rotation.cycle.averageSeconds)} 秒。</small>}
      {(notice||start.notice)&&<em>{notice||start.notice}</em>}
      {start.dps==null&&<em>当前技能或连招无法计算秒伤，请检查战斗设置和武器要求。</em>}
      <RatingSummary/>
    </details>
    {failed?<footer role="alert">候选试算失败，请重新搜索或检查方案。</footer>:pending?<footer role="status">正在试穿 {listings.length} 件候选…</footer>:
      listings.length>rows.length&&<footer>按词条设置已排除 {listings.length-rows.length} 件。恢复词条后可重新查看。</footer>}
    {!rows.length?(!listings.length&&<footer>按{goals[goal]}增幅选出最多 10 件能穿且有提升的装备。仅试穿，不写入存档。</footer>):<>
      <div className="rankInfo">
        <div className="guideBar">
          <strong>去重后 {rows.length} 件 · {count} 件符合条件 · {upgrades.length} 件有提升</strong>
          {rows.length>Math.min(10,upgrades.length)&&<button onClick={()=>showAll(!all)}>{all?'只看前十':'查看全部 '+rows.length+' 件'}</button>}
        </div>
        {upgrades.length<10&&<em>有提升的装备不足 10 件。可以增加预算或放宽筛选。{rows.length>upgrades.length&&'点「查看全部」核对其余装备。'}</em>}
        <small>{localService?'仅对已取回的挂牌排名，价格和库存以市集为准。':'只对已导入装备排名。展开后可复制名称回市集核对。'}{weapon&&!rules.potential&&'武器按当前品质试算，市集可能按满品质显示。'}</small>
        {localService&&!rows[0].listing.travelSupported&&<em>请重启本机服务，重新连接市集并搜索，以启用前往藏身处。</em>}
        {rows.some(r=>r.preference!=null)&&<small>按偏好分排序。偏好分根据移除各词条后测得的增幅差和自定义倍率计算。</small>}
      </div>
      {!!visible.length&&<div className="rankLine rankHead"><span>装备 / 挂牌价</span><span>{weapon?adjusted?'计分 DPS':'武器 DPS':'需求等级'}</span><span>{adjusted?'计分秒伤':'换后秒伤'}</span><span>{goals[goal]}增幅</span></div>}
      {visible.map(({listing,projection,panel,dps,cycle,actualDps,actualRating,issues,notes,gaps,rating,gain,preference,attributeShift},i)=>
        <RankItem key={listingKey(listing)} index={i} summary={
          <summary className="rankLine">
            <span><strong>{gain!=null&&gain>0?(i+1)+'. ':''}{titleOf(listing.item)}</strong>
              <small>{listingPrice(listing)} · {issues[0]??(gain==null?'缺少评分基准':rating?.verdict)}</small>
              {rules.ignoreLevel&&(listing.item.requiredLevel??0)>start.before.loadout.level&&<em>需 {listing.item.requiredLevel} 级 · 仅模拟</em>}
              {attributeShift&&<em>{attributeShift.note}</em>}
              <Highlights item={projection?.item??listing.item}/>
              {projection&&<small className="projectionNote">潜力 · {projection.note}</small>}
            </span>
            <span data-label={weapon?'武器 DPS':'需求等级'}>{weapon?number(panel?.dps):listing.item.requiredLevel??'—'}</span>
            <span data-label={adjusted?'计分秒伤':'换后秒伤'}>{number(dps)}</span>
            <span data-label={goals[goal]+'增幅'} className={gain==null?'':gain>0?'rankUp':gain<0?'rankDown':''}>{change(gain)}
              {gain!=null&&preference!=null&&<small>偏好 {number(preference)}</small>}</span>
          </summary>}>
          {()=><div className="rankDetail">
            {actions(listing,!!projection)}
            <div className="listingBody">
              <EquipmentFacts item={projection?.item??listing.item}/>
              <div className="listingScore">
                <b>换装变化</b>
                {rating&&(['output','defence','travel'] as const).map(k=>
                  <div key={k}>{goals[k]}<span className={(rating[k]??0)>0?'rankUp':(rating[k]??0)<0?'rankDown':''}>{change(rating[k])}</span></div>)}
                {!!gaps?.length&&<small>抗性缺口 · {gaps.join(' / ')}</small>}
                {issues.map(s=><em key={s}>{s}</em>)}
                {rating?.lethal.map(l=><em key={l.type}>一击风险 · {l.type}</em>)}
              </div>
            </div>
            <details className="listingExtra">
              <summary>计算详情</summary>
              {listing.source&&<small>{localService?'来源':'首次导入'} · {listing.source}</small>}
              {cycle&&<small>{adjusted?'计分':'换后'}平均每轮 {number(cycle.averageDamage)} 伤害，耗时 {number(cycle.averageSeconds)} 秒 · 循环秒伤 {number(dps)}</small>}
              {listing.marketDps!=null&&<small>市集显示 DPS {listing.marketDps} · 当前品质 DPS {number(panelDps(listing.item)?.dps)}</small>}
              {adjusted&&<strong>按原属性试穿 · 换后秒伤 {number(actualDps)} · {goals[goal]} {change(actualRating?.[goal])}</strong>}
              {rating&&<small>综合 {change(rating.score)} · 战斗秒伤 {change(rating.dps)}</small>}
              <SceneGains values={rating?.scenes}/>
              {!!rating?.affixAdjustment&&<small>词条修正 · 综合评分调整 {number(rating.affixAdjustment)} 个百分点</small>}
              {[...new Set(notes)].map(s=><small key={s}>{s}</small>)}
            </details>
            <RawItem item={listing.item}/>
          </div>}
        </RankItem>)}
    </>}
  </section>
}

export function useMarketResults(league:string,slot?:TradeSlot,evaluate?:InspectTrade){
  const [copied,mark]=useState('')
  const [listings,setListings]=useState<Listing[]>([])
  const [all,showAll]=useState(false)
  const [version,reset]=useState(0)
  const [busy,setBusy]=useState(false)
  const [traveling,send]=useState('')
  const [travelStatus,report]=useState<Record<string,{message:string,done:boolean}>>({})
  async function travel(id:string){
    if(busy||traveling||travelStatus[id]?.done)return
    send(id)
    try{
      const result=await tradeRequest<{sent:boolean}>({action:'travel',travelId:id})
      if(!result.sent)throw Error()
      report(prev=>({...prev,[id]:{message:'请求已发送，请在游戏中确认。',done:true}}))
    }catch(e){
      const message=e instanceof MarketFailure?e.message:'未能确认传送。请先检查游戏状态，再决定是否重试。'
      const done=e instanceof MarketFailure&&[401,404,410].includes(e.status)
      report(prev=>({...prev,[id]:{message,done}}))
      if(e instanceof MarketFailure&&e.status===401)reset(v=>v+1)
    }finally{send('')}
  }
  const actions=(listing:Listing,projected=false,destination=slot,remove=()=>setListings(listings.filter(l=>l!==listing)))=>{
    const id=listing.travelId,status=id?travelStatus[id]:undefined
    const key=listingKey(listing),name=listing.item.name||listing.item.base
    return <>
      <div className="listingActions" role="group" aria-label={name+'操作'}>
        {localService&&listing.travelSupported&&id&&<button className="goHideout"
          disabled={busy||!!traveling||status?.done} onClick={()=>void travel(id)}>
          {traveling===id?'正在前往…':status?.done===false?'重试前往藏身处':'前往藏身处'}</button>}
          {evaluate&&destination&&<button className="primary" onClick={()=>evaluate(listing.item,destination)}>{projected?'按挂牌原件评估':'装备评估'} ↗</button>}
        {listing.queryId&&<a href={marketURL+encodeURIComponent(league)+'/'+encodeURIComponent(listing.queryId)}
          target="_blank" rel="noreferrer">查看市集 ↗</a>}
        {!localService&&<button onClick={async()=>{
          try{await navigator.clipboard.writeText(name);mark(key)}
          catch{mark('manual'+key)}
        }}>{copied===key?'名称已复制':'复制名称'}</button>}
          {evaluate&&<button className="removeListing" disabled={busy||!!traveling} onClick={remove}>移除</button>}
      </div>
      {copied==='manual'+key&&<input readOnly aria-label="手动复制装备名称" autoFocus value={name} onFocus={e=>e.currentTarget.select()}/>}
      {status&&<small role="status">{status.message}</small>}
    </>
  }
  return {listings,setListings,all,showAll,version,reset,busy,setBusy,traveling,report,actions}
}

export function ItemRanking({library,slot,part,league,search,error,evaluate,potential,weaponSort,floors}:Pick<Props,'library'|'slot'|'part'|'league'|'search'|'error'|'evaluate'>&ItemOptions&{potential?:Potential}){
  const [compare,setCompare]=useState(false)
  const {listings,setListings,all,showAll,version,reset,busy,setBusy,traveling,report,actions}=useMarketResults(league,slot,evaluate)
  const label=weaponSort?dpsFields[weaponSort]:'装备分'
  const rows=useMemo(()=>rankItems(part,listings,potential,{weaponSort,floors}),[part,listings,potential,weaponSort,floors])
  const comparisons=useMemo(()=>{
    if(!compare||!(slot==='主手'||slot==='副手'))return []
    const check=weaponComparison(library,slot)
    return (all?rows:rows.slice(0,10)).map(r=>comparisonText(check(r.listing.item)))
  },[compare,slot,library,all,rows])
  return <section className="weaponRank">
    {localService?<AutoTrade key={JSON.stringify([version,potential])} {...{league,part,search,error,busy,setBusy}} traveling={!!traveling}
      update={setListings} score={async items=>rankItems(part,items,potential,{weaponSort,floors})}/>:
      <TradeGuide key={version} {...{league,part,search,error,rows,listings}} pending={false} goal="score" update={setListings}/>}
    <nav><h2>③ 装备排名</h2><strong>{handLabel(part)} · {rows.length} 件</strong>
      {(slot==='主手'||slot==='副手')&&<label><input type="checkbox" checked={compare} onChange={e=>setCompare(e.target.checked)}/>对照当前{slot}和装备缺口（挂牌原件）</label>}
      <button disabled={busy||!!traveling||!listings.length} onClick={()=>{setListings([]);report({});reset(v=>v+1);showAll(false)}}>清空候选</button>
    </nav>
    {listings.length>rows.length&&<small>按挂牌当前品质复核，已排除 {listings.length-rows.length} 件低于下限或面板不完整的装备。</small>}
    <details className="rankContext listingExtra"><summary>{label}说明</summary>
      {weaponSort?<small>以武器平均每击伤害乘每秒攻击次数，按所选伤害类型排名。暴击率和角色加成不计入。缺失面板按零计。</small>:<>
      <small>每 1% 移速 4 分，每点生命 0.45 分，每 1% 元素抗性 1 分，每 1% 混沌抗性 1.5 分。全元素抗性按三项计算。</small>
      <small>{part==='鞋子'?'鞋子只计以上四项，含符文。':'另计部分属性、技能与防御面板，攻击武器按面板 DPS 计分。'}展开查看分数明细，未列出的属性不计分。</small></>}
    </details>
    {rows.length>10&&<div className="guideBar"><button onClick={()=>showAll(!all)}>{all?'只看前十':'查看全部 '+rows.length+' 件'}</button></div>}
    {!!rows.length&&<div className="rankLine rankHead"><span>装备 / 挂牌价</span><span>需求等级</span><span>基底</span><span>{label}</span></div>}
    {(all?rows:rows.slice(0,10)).map(({listing,projection,itemScore,breakdown},i)=>
        <RankItem key={listingKey(listing)} index={i} summary={
        <summary className="rankLine">
          <span><strong>{i+1}. {listing.item.name||listing.item.base}</strong><small>{listingPrice(listing)}</small><Highlights item={projection?.item??listing.item}/>
              {comparisons[i]&&<small>{comparisons[i]}</small>}
              {projection&&<small className="projectionNote">潜力 · {projection.note}</small>}</span>
          <span data-label="需求等级">{listing.item.requiredLevel??'—'}</span><span data-label="基底">{listing.item.base}</span><span data-label={label} className="rankUp">{itemScore}</span>
          </summary>}>
          {()=><div className="rankDetail">
            {actions(listing,!!projection)}
          <div className="listingBody">
            <EquipmentFacts item={projection?.item??listing.item}/>
            <div className="listingScore">
              <b>得分明细</b>
              {breakdown.map(line=><div key={line}>{line.slice(0,line.lastIndexOf(' '))}<span>{line.slice(line.lastIndexOf(' ')+1)}</span></div>)}
              {!breakdown.length&&<small>没有可计分的属性</small>}
            </div>
          </div>
          <RawItem item={listing.item}/>
          </div>}
        </RankItem>)}
  </section>
}

const featured:Record<string,string>={
  movement_speed_increased:'移速',maximum_life:'生命',fire_resistance:'火抗',cold_resistance:'冰抗',
  lightning_resistance:'电抗',chaos_resistance:'混抗',all_elemental_resistances:'全元素抗',attack_speed_increased:'攻速'
}
function Highlights({item}:{item:Item}){
  const sums:Record<string,number>={}
  for(const mod of item.mods)for(const stat of mod.stats){
    const id=stat.statId
    if(id&&featured[id]&&stat.value!=null)sums[id]=(sums[id]??0)+stat.value
  }
  const labels=Object.keys(featured).filter(id=>sums[id]).map(id=>
    featured[id]+' '+(sums[id]>0?'+':'')+sums[id]+(id==='maximum_life'?'':'%'))
  const panel=panelDps(item)
  if(panel)labels.unshift('物理 '+number(panel.pdps)+' · 元素 '+number(panel.edps)+' · 攻速 '+item.attacksPerSecond+' · 暴击 '+(item.criticalChance==null?'—':item.criticalChance+'%'))
  return labels.length?<small className="listingHighlights">{labels.join(' · ')}</small>:null
}

export function RawItem({item}:{item:Item}){
  return <details className="listingExtra"><summary>装备原文</summary><pre>{item.raw}</pre></details>
}

function EquipmentFacts({item}:{item:Item}){
  const panel=[
    ...Object.entries(item.defences).map(([k,v])=>k+' '+v),
    ...item.properties.filter(s=>!/^ *(需求|等级|力量|敏捷|智慧)\s*[:：]/.test(s)),
    item.physicalDamage&&'物理伤害 '+item.physicalDamage.min+'–'+item.physicalDamage.max,
    item.criticalChance!=null&&'暴击率 '+item.criticalChance+'%',
    item.attacksPerSecond!=null&&'每秒攻击 '+item.attacksPerSecond,
    ...item.unmatched.filter(s=>!/^已腐化$/.test(s.trim()))
  ].filter(Boolean)
  const requirements=Object.entries(item.requirements).map(([k,v])=>k+' '+v)
  if(item.requiredLevel!=null)requirements.unshift(item.requiredLevel+' 级')
  const labels={rune:'符文',implicit:'固有',prefix:'前缀',suffix:'后缀',explicit:'词缀',unique:'传奇',enchant:'强化',other:'其他'}
  return <div className="equipmentFacts">
    <div className="listingPanel">
      {panel.map((s,i)=><span key={i}>{s}</span>)}
      {/^已腐化\s*$/m.test(item.raw)&&<em>已腐化</em>}
    </div>
    {item.mods.map((m,i)=>m.stats.map((stat,j)=>
      <div className="listingMod" key={i+'-'+j}>
        <small title={m.header}>{stat.anointments?'涂油':labels[m.type]}{m.tier?' T'+m.tier:''}</small>
        <span>{stat.raw.trim().split(/([+-]?\d+(?:\.\d+)?%?)/).map((s,k)=>k%2?<b key={k}>{s}</b>:s)}</span>
      </div>))}
    {item.skills.map(s=><div key={s}>技能 · {s}</div>)}
    {!!requirements.length&&<small>需求 · {requirements.join(' / ')}</small>}
  </div>
}
