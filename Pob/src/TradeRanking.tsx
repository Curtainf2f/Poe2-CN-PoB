import {useContext,useMemo,useState} from 'react'
import {baseline} from './assessment'
import {Scenario} from './BattlePanel'
import {round} from './character'
import {weaponLabel,type Item} from './equipment'
import {skills} from './gems'
import {RatingSummary,SceneGains,useRating} from './GlobalRating'
import {partsOf} from './mechanics'
import type {Library} from './plans'
import {titleOf} from './RatingInputs'
import {goals,handLabel,type Goal,type TradeSlot} from './tradeGains'
import {listingKey,type Listing} from './tradeListings'
import {panelDps,rankTrials,scoringBaseline,type TradeLimits} from './tradeWeapons'
import {useTradeTrials} from './useTradeTrials'
import {customTrial,speedId,type TrialRules} from './tradeScoring'
import {panelSummary} from './tradeStrategy'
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
type Props={library:Library,slot:TradeSlot,part:string,goal:Goal,evaluate:InspectTrade,league:string,search?:Search,discovery?:Discovery,error:string,preparing:boolean,weapon:boolean,rules:TrialRules}

export function TradeRanking({library,slot,part,goal,evaluate,league,search,discovery,error,preparing,weapon,rules}:Props){
  const {group,c,choice,combo,notice}=useContext(Scenario)
  const {opts}=useRating()
  const plan=library.plans[library.active]
  const [listings,setListings]=useState<Listing[]>([])
  const [all,showAll]=useState(false)
  const [copied,mark]=useState('')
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
  const [limits,filter]=useState<TradeLimits>({})
  const start=useMemo(()=>baseline(library.items,plan,c,group,choice,undefined,combo,'cycles',library),[library,plan,c,group,choice,combo])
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
    {preparing?<div className="guide" role="status">{error}</div>:localService?<AutoTrade key={JSON.stringify([version,goal,search,!!discovery,discovery?.skip,rules.multipliers,opts.attackSpeedAffix,opts.affixWeights])} league={league} part={part} search={search}
      discovery={discovery&&{...discovery,minResists:limits.minResists}}
      error={error} update={setListings} score={async(items,probe,signal)=>rankTrials(await evaluateListings(items,probe,signal),goal,limits)} busy={busy} setBusy={setBusy} traveling={!!traveling}/>:
      <details className="offlineTrade" open>
        <summary>离线导入与搜索链接 · 自动搜索请使用本机服务</summary>
        <TradeGuide key={guideKey} league={league} part={part} goal={goal} pending={pending} rows={rows} search={search} error={error} listings={listings} update={setListings}/>
      </details>}
    <nav><h2>③ 候选前十</h2><strong>{slot} · {handLabel(part)}</strong>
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
    </div>

    <div className="rankContext">
      <div><strong>{skill}</strong><span>当前秒伤 {number(start.dps)}</span></div>
      {adjusted&&<small className="guideNote">自定义排名 · 对比基准秒伤 {number(reference.dps)}。{rules.fixedRate?'当前和候选武器统一按每秒 '+rules.fixedRate+' 次攻击。':
        weapon&&rules.effects.has(speedId)?'忽略已识别的攻速词缀，保留基底攻速。':''}当前装备与候选同时忽略归零属性，目标提升下限按自定义评分判断。穿戴要求、各项不降、抗性下限和一击风险均按原属性检查。面板反推有取整误差。</small>}
      <small>{plan.name} · 武器组 {weaponLabel(start.before.loadout.mode)} · {slot} {worn?titleOf(worn):'空位'} · {target.name} Lv.{target.level}{c.targets>1&&' × '+c.targets} · {rotation?'完整循环':c.seconds+' 秒'} · {c.flasks?'用药':'不用药'}</small>
      {rotation?.cycle&&<small>{rotation.cycle.warmup?'预热 '+rotation.cycle.warmup+' 轮，按接下来 '+rotation.cycle.rounds+' 轮总伤害 ÷ 总耗时计算。':'单轮，不预热。'}当前平均每轮 {number(rotation.cycle.averageDamage)} 伤害，耗时 {number(rotation.cycle.averageSeconds)} 秒。</small>}
      {(notice||start.notice)&&<em>{notice||start.notice}</em>}
      {start.dps==null&&<em>当前技能或连招无法计算秒伤，请检查战斗设置和武器要求。</em>}
    </div>
    <RatingSummary/>
    {failed?<footer role="alert">候选试算失败，请重新搜索或检查方案。</footer>:pending?<footer role="status">正在试穿 {listings.length} 件候选…</footer>:
      listings.length>rows.length&&<footer>按词条设置已排除 {listings.length-rows.length} 件。恢复词条后可重新查看。</footer>}
    {!rows.length?(!listings.length&&<footer>按{goals[goal]}增幅选出最多 10 件能穿且有提升的装备。仅试穿，不写入存档。</footer>):<>
      <div className="rankInfo">
        <div className="guideBar">
          <strong>去重后 {rows.length} 件 · {count} 件符合条件 · {upgrades.length} 件有提升</strong>
          {rows.length>Math.min(10,upgrades.length)&&<button onClick={()=>showAll(!all)}>{all?'只看前十':'查看全部 '+rows.length+' 件'}</button>}
        </div>
        {upgrades.length<10&&<em>有提升的装备不足 10 件。可以增加预算或放宽筛选。{rows.length>upgrades.length&&'点「查看全部」核对其余装备。'}</em>}
        <small>{localService?'仅对已取回的挂牌排名，价格和库存以市集为准。':'只对已导入装备排名。展开后可复制名称回市集核对。'}{weapon&&'武器按当前品质试算，市集可能按满品质显示。'}</small>
        {localService&&!rows[0].listing.travelSupported&&<em>请重启本机服务，重新连接市集并搜索，以启用前往藏身处。</em>}
        {rows.some(r=>r.preference!=null)&&<small>按偏好分排序。偏好分根据移除各词条后测得的增幅差和自定义倍率计算。</small>}
      </div>
      {!!visible.length&&<div className="rankLine rankHead"><span>装备 / 挂牌价</span><span>{weapon?adjusted?'计分 DPS':'武器 DPS':'需求等级'}</span><span>{adjusted?'计分秒伤':'换后秒伤'}</span><span>{goals[goal]}增幅</span></div>}
      {visible.map(({listing,panel,dps,cycle,actualDps,actualRating,issues,notes,gaps,rating,gain,preference},i)=>
        <details className="rankItem" key={listingKey(listing)}>
          <summary className="rankLine">
            <span><strong>{gain!=null&&gain>0?(i+1)+'. ':''}{titleOf(listing.item)}</strong>
              <small>{listing.price||'未标价'} · {issues[0]??(gain==null?'缺少评分基准':rating?.verdict)}</small>
              {localService&&listing.travelSupported&&(listing.travelId?
                <button className="goHideout" disabled={busy||!!traveling||travelStatus[listing.travelId]?.done}
                  title="让当前在线角色前往该挂牌的卖家藏身处" onClick={e=>{
                    e.preventDefault()
                    e.stopPropagation()
                    void travel(listing.travelId!)
                  }}>{traveling===listing.travelId?'正在前往…':travelStatus[listing.travelId]?.done===false?'重试前往藏身处':'前往藏身处'}</button>:
                <small>暂不支持前往藏身处</small>)}
              {listing.travelId&&travelStatus[listing.travelId]&&<small role="status">{travelStatus[listing.travelId].message}</small>}
              {listing.travelId&&travelStatus[listing.travelId]?.done===false&&listing.queryId&&
                <a href={marketURL+encodeURIComponent(league)+'/'+encodeURIComponent(listing.queryId)}
                  target="_blank" rel="noreferrer" onClick={e=>e.stopPropagation()}>打开该轮市集 ↗</a>}
            </span>
            <span>{weapon?number(panel?.dps):listing.item.requiredLevel??'—'}</span>
            <span>{number(dps)}</span>
            <span className={gain==null?'':gain>0?'rankUp':gain<0?'rankDown':''}>{change(gain)}
              {gain!=null&&preference!=null&&<small>偏好 {number(preference)}</small>}</span>
          </summary>
          <div className="rankDetail">
            {listing.source&&<small>{localService?'来源':'首次导入'} · {listing.source}</small>}
            {cycle&&<small>{adjusted?'计分':'换后'}平均每轮 {number(cycle.averageDamage)} 伤害，耗时 {number(cycle.averageSeconds)} 秒 · 循环秒伤 {number(dps)}</small>}
            {panelSummary(listing.item)&&<small>当前面板 · {panelSummary(listing.item)}</small>}
            {!!listing.item.skills.length&&<small>自带技能 · {listing.item.skills.join('、')}，请核对技能配置。</small>}
            {listing.marketDps!=null&&<small>市集显示 DPS {listing.marketDps} · 当前品质 DPS {number(panelDps(listing.item)?.dps)}</small>}
            {adjusted&&<strong>按原属性试穿 · 换后秒伤 {number(actualDps)} · {goals[goal]} {change(actualRating?.[goal])}</strong>}
            {rating&&<div>{(Object.keys(goals) as Goal[]).map(k=><span key={k}>{goals[k]} {change(rating[k])}</span>)}</div>}
            <SceneGains values={rating?.scenes}/>
            {!!rating?.affixAdjustment&&<small>词条修正 · 综合评分调整 {number(rating.affixAdjustment)} 个百分点</small>}
            {!!gaps?.length&&<small>抗性缺口 · {gaps.join(' / ')}</small>}
            {issues.map(s=><em key={s}>{s}</em>)}
            {notes?.map(s=><small key={s}>{s}</small>)}
            <pre>{listing.item.raw}</pre>
            <div><button className="primary" onClick={()=>evaluate(listing.item,slot)}>装备评估 ↗</button>
              {listing.queryId&&<a href={marketURL+encodeURIComponent(league)+'/'+encodeURIComponent(listing.queryId)} target="_blank" rel="noreferrer">查看该轮市集 ↗</a>}
              {!localService&&<button onClick={async()=>{
                try{await navigator.clipboard.writeText(listing.item.name||listing.item.base);mark(listingKey(listing))}
                catch{mark('manual'+listingKey(listing))}
              }}>{copied===listingKey(listing)?'名称已复制':'复制名称'}</button>}
              {copied==='manual'+listingKey(listing)&&<input readOnly aria-label="手动复制装备名称" autoFocus
                value={listing.item.name||listing.item.base} onFocus={e=>e.currentTarget.select()}/>}
              <button disabled={busy||!!traveling} onClick={()=>{setListings(listings.filter(l=>l!==listing))}}>移除</button></div>
          </div>
        </details>)}
    </>}
  </section>
}
