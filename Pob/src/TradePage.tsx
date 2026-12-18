import {useContext,useEffect,useMemo,useState} from 'react'
import catalog from '../data/trade.json' with {type:'json'}
import {Scenario} from './BattlePanel'
import {useRating} from './GlobalRating'
import {skills} from './gems'
import {partsOf} from './mechanics'
import type {Library} from './plans'
import {localService} from './runtime'
import {handLabel,handOptions,tradeTarget,tradeSlots,goals,defaultTradeGoal,excludedStats,tradePolicy,type Goal,type TradeSlot} from './tradeGains'
import {capacity,defaultMinimum,dpsFields,panelFields,scale,validLeague,type Filters,type Floors,type PanelField} from './tradeSearch'
import {baseChoices,makeSearch,suggestPanel,panelOptions} from './tradeStrategy'
import {useGearCalculation} from './useGearCalculation'
import {baseline} from './assessment'
import {panelDps} from './tradeWeapons'
import {speedId,trialItem} from './tradeScoring'
import {TradeRanking,type InspectTrade} from './TradeRanking'
import {TradeWeights,tradeWeights,useTradeSettings} from './TradeWeights'
import {weaponTypes,weaponLabel} from './equipment'
import type {Search} from './tradeRounds'
import './trade.css'

const savedLeague='pob.cn.trade.league'
function useLeagues(){
  const [online,load]=useState<string[]>()
  const [chosen,select]=useState(()=>{
    try{return localStorage.getItem(savedLeague)??''}catch{return ''}
  })
  useEffect(()=>{
    if(!localService||!window.fetch)return
    const controller=new AbortController()
    fetch('/api/trade-leagues',{method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal})
      .then(r=>r.json()).then(({leagues})=>{
        if(Array.isArray(leagues)&&leagues.length&&leagues.every(l=>typeof l==='string'&&validLeague(l)))load(leagues)
      }).catch(()=>{})
    return ()=>controller.abort()
  },[])
  const leagues=online??catalog.leagues
  return {leagues,online,league:chosen||leagues[0],choose:(value:string)=>{
    select(value)
    try{localStorage.setItem(savedLeague,value)}catch{}
  }}
}

export function TradePage({library,evaluate}:{library:Library,evaluate:InspectTrade}){
  const {planKey,c,group,choice,combo,notice}=useContext(Scenario)
  const {opts}=useRating()
  const plan=library.plans[library.active]
  const [slot,pick]=useState<TradeSlot>('左戒')
  const hand=slot==='主手'||slot==='副手'
  const [weaponType,setWeaponType]=useState('')
  const [metric,sortBy]=useState<Goal>(defaultTradeGoal)
  const [extras,enableExtras]=useState(false)
  const [customFloors,setFloors]=useState<Floors>({})
  const [extraMin,setExtraMin]=useState('')
  const [customBase,chooseBase]=useState('')
  const [customField,chooseField]=useState<PanelField>()
  const [customFloor,tune]=useState('')
  function resetType(){
    chooseBase('')
    chooseField(undefined)
    tune('')
    setFloors({})
    setExtraMin('')
    enableExtras(false)
  }
  const [customLevel,setLevel]=useState<string>()
  const level=customLevel??String(plan.skills?.level??'')
  const [price,setPrice]=useState('1')
  const [minimum,setMinimum]=useState('')
  const [currency,setCurrency]=useState('exalted')
  const [status,setStatus]=useState<Filters['status']>('securable')
  const {leagues,league,choose,online}=useLeagues()
  const baseLevel=hand&&level?+level:undefined
  const {category,part,worn,current,base}=tradeTarget(library,slot,{weaponType,level:baseLevel})
  const settings=useTradeSettings(planKey,slot,part,worn?.attacksPerSecond??base?.weapon?.attacksPerSecond??1)
  const {rules,skipSpeed,skip,ignoredEffects}=useMemo(()=>tradePolicy(part,metric,opts,settings.rules,settings.settings.ids),
    [part,metric,opts,settings.rules,settings.settings.ids])
  // Exclusions and multipliers change ranking only, not the white base probes.
  const effects=JSON.stringify([...rules.effects])
  const inputs=useMemo(()=>({library,slot,c,group,choice,combo,opts,weaponType,level:level?+level:undefined,
    rules:{effects:rules.effects,fixedRate:rules.fixedRate}}),
    [library,slot,c,group,choice,combo,opts,weaponType,level,effects,rules.fixedRate])
  const prepared=useGearCalculation('prepare',inputs)
  const {rows=[],trialRows=[],summary:start,gaps={},resists=[],blocked,removedOffhand,references=[]}=prepared?.value??{}
  const weapon=hand&&category?.startsWith('weapon.')
  const attack=!!weapon&&Object.hasOwn(weaponTypes,part)
  const weights=tradeWeights(settings,[...rows,...trialRows],metric)
  const {selected}=weights
  const ignoreSpeed=attack&&skipSpeed
  const origin=useMemo(()=>baseline(library.items,plan,c,group,choice,undefined,combo,'cycles',library),[library,plan,c,group,choice,combo])
  const choices=baseChoices(references,metric)
  const manual=choices.find(b=>b.name===customBase)
  const best=manual??choices[0]
  const original=useMemo(()=>worn&&(part===current||!hand)?trialItem(worn,rules):undefined,[part,current,hand,worn,rules])
  const fields=panelOptions(choices,part,original)
  const suggested=useMemo(()=>suggestPanel(part,best,original,{start:origin,slot,opts}),[part,best,original,origin,slot,opts])
  const field=fields.find(key=>key===customField)??suggested
  const reference=field?(best?.panel[field]?best:choices.find(b=>b.panel[field])):undefined
  const threshold=weapon?extraMin:minimum
  const panel=weapon&&part===current?panelDps(worn):undefined
  const floors:Floors=attack?customFloors:{}
  const filters:Filters={category,status,currency,level:level?+level:undefined,price:price?+price:undefined,floors,
    exclude:excludedStats(part,rules)}
  const cap=capacity(filters)
  let error='',search:Search|undefined
  if(!start)error=prepared?.error??'正在试算词缀和基底…'
  else if(!category)error=slot==='副手'?'请选择副手类型。':'请选择武器类型。'
  else if(!validLeague(league)||online&&!leagues.includes(league))error='请核对当前国服交易区。'
  else try{
    search=makeSearch({filters,ignoredEffects,rows:selected,minimum:selected.length&&threshold?+threshold:defaultMinimum,requireStats:extras,
      field,base:best,reference,worn:original,custom:customFloor?+customFloor:undefined,attack,forceBase:!!manual,
      ignoreSpeed})
    search.alternatives=fields
  }catch(e){error=(e as Error).message}
  const anchor=part===current?worn:best?.item
  const discovery=localService&&anchor&&!blocked&&!manual&&!extras&&!customFloor&&!threshold&&!customField?
    {filters,part,goal:metric,anchor,byDps:attack&&!ignoreSpeed,multipliers:rules.multipliers,skip}:undefined
  const chooseSlot=(next:TradeSlot)=>{
    if(slot===next)return
    pick(next)
    setWeaponType('')
    resetType()
  }
  const active=start?.active
  const skill=start?.rotation?'技能连招':active?skills.get(active.id)!.name+' · '+partsOf(active.id)[active.selected]?.name:'无输出技能'
  const issues=Object.entries(gaps).filter(([,n])=>n>0).map(([label,n])=>label+'缺 '+n)
  return <div className="tradePage">
    <div className="tradeSide">
      <section>
        <nav><h2>① 选装备和预算</h2><small>国服 · 非传奇</small></nav>
        <div className="tradeFields">
          <div className="tradeWide slotButtons" role="group" aria-label="装备部位">
            {tradeSlots.map(v=><button key={v} aria-pressed={slot===v} onClick={()=>chooseSlot(v)}>{v}</button>)}
          </div>
          {hand&&<label>{slot==='主手'?'武器类型':'副手类型'}
            <select value={part} onChange={e=>{setWeaponType(e.target.value===current?'':e.target.value);resetType()}}>
              {!part&&<option value="" disabled>请选择</option>}
              {handOptions[slot].map(g=><optgroup key={g.name} label={g.name}>
                {g.parts.map(p=><option key={p} value={p}>{handLabel(p)}{p===current?'（已装备）':''}</option>)}
              </optgroup>)}
            </select>
          </label>}
          <label className={hand?undefined:'tradeWide'}>换装排序<select aria-label="换装排序" value={metric} onChange={e=>sortBy(e.target.value as Goal)}>
            {Object.entries(goals).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
          {opts.attackSpeedAffix===0&&!rules.excluded?.has(speedId)&&!rules.fixedRate&&
            <small className="tradeWide">攻速词条权重为 0%，搜索和排名均不计攻速词条。其他属性有提升的装备仍可入榜。</small>}
          {opts.attackSpeedAffix>0&&opts.attackSpeedAffix!==100&&metric!=='score'&&<small className="tradeWide">全局攻速词条权重为 {opts.attackSpeedAffix}%。选择「综合」排序可应用此权重。</small>}
          {!!Object.keys(opts.affixWeights??{}).length&&<small className="tradeWide">已启用其他词条修正。0% 的词条不参与加权搜索和排名，其他比例只影响综合评分。</small>}
          <label>一口价上限<input type="number" min={0} step="any" value={price} placeholder="不限" onChange={e=>setPrice(e.target.value)}/></label>
          <label>通货<select value={currency} onChange={e=>setCurrency(e.target.value)}>
            {catalog.currencies.map(v=><option key={v.id} value={v.id}>{v.text}</option>)}</select></label>
          <div className="tradeWide guidePresets">{['1','5','10',''].map(n=>
            <button key={n} aria-pressed={price===n} onClick={()=>setPrice(n)}>{n||'不限价'}</button>)}</div>
          <label className="tradeWide">交易区 · {online?'已同步':catalog.date+' 快照'}
            <select value={league} onChange={e=>choose(e.target.value)}>{!leagues.includes(league)&&<option>{league}</option>}
              {leagues.map(l=><option key={l}>{l}</option>)}</select></label>
          <label>交易状态<select value={status} onChange={e=>setStatus(e.target.value as Filters['status'])}>
            <option value="securable">立即购买</option><option value="any">不限</option></select></label>
          <label>需求等级上限<input type="number" min={1} max={100} value={level} placeholder="不限" onChange={e=>setLevel(e.target.value)}/></label>
          <small className="tradeWide">已按当前方案设置等级和筛选条件。改部位、预算、等级或交易区会清空候选。</small>
          <details className="tradeWide guideOptions"><summary>高级筛选 · 初次使用可跳过</summary>
          {localService&&<small className="tradeWide">全局 DPS 下限适用于所有模式。手选基底、面板排序、综合轮门槛或固定加权条件后，使用传统分轮搜索。</small>}
          {!!choices.length&&<label className="tradeWide">手动追加基底 · 也用于面板参考
            <select value={manual?.name??''} onChange={e=>chooseBase(e.target.value)}>
              <option value="">自动 · 根据挂牌换装收益补搜</option>
              {choices.map(v=><option value={v.name} key={v.name}>{v.name} · Lv.{v.level}</option>)}
            </select>
          </label>}
          {!!fields.length&&<div className="tradeWide guideTuning">
            <label>{ignoreSpeed?'手动门槛类型':'面板排序'}<select value={customField??''} onChange={e=>{chooseField(e.target.value as PanelField||undefined);tune('')}}>
              <option value="">自动</option>{fields.map(k=><option key={k} value={k}>{panelFields[k]}</option>)}
            </select></label>
            <label>综合轮下限<input type="number" min="0" step="0.01" placeholder={'自动 · '+(search?.threshold||'不限')} value={customFloor} onChange={e=>tune(e.target.value)}/></label>
          </div>}
          {attack&&<div className="tradeWide dpsFloors">
            {ignoreSpeed&&<small>已停用自动 DPS 排序和下限。手填的 DPS 条件仍按国服面板计算，包含攻速。</small>}
            <span>所有轮次的硬性下限<small>多个条件同时生效</small></span>
            <div>{(Object.keys(dpsFields) as (keyof typeof dpsFields)[]).map(k=>
              <label key={k}>{dpsFields[k]}<input type="number" min={0} step="any" placeholder="不限" value={floors[k]??''}
                onChange={e=>setFloors({...customFloors,[k]:e.target.value?+e.target.value:undefined})}/></label>)}</div>
            <small>默认留空。只想改「面板＋词缀」这一轮时，请调整上面的综合轮下限。</small>
            {!!panel?.dps&&<div className="guidePresets">
              <button onClick={()=>setFloors({dps:Math.floor(panel.dps)})}>当前总伤 {Math.floor(panel.dps)}</button>
              <button onClick={()=>setFloors({dps:Math.ceil(panel.dps*1.2)})}>提高 20%</button>
              <button onClick={()=>setFloors({})}>清空下限</button>
            </div>}
            {!!selected.length&&!ignoreSpeed&&<label><input type="checkbox" checked={extras} onChange={e=>enableExtras(e.target.checked)}/>每轮都要求匹配加权词缀</label>}
            {blocked&&<em>{blocked}</em>}
          </div>}
          {!start?<small className="tradeWide">{error}</small>:!selected.length?<small className="tradeWide">{blocked||'当前目标没有可用的正收益词缀'}，仅按基础条件搜索，不限制加权总和。</small>:<label className="tradeWide">
            <span>加权下限 · 仅用于加权轮次{threshold&&search&&<small>线性估分约 {Number((+threshold/scale).toFixed(6))}%</small>}</span>
            <input type="number" min={defaultMinimum} step={defaultMinimum} placeholder={String(defaultMinimum)} value={threshold} onChange={e=>(weapon?setExtraMin:setMinimum)(e.target.value)}/>
          </label>}
          </details>
        </div>
      </section>
      {best&&<section className="basePreview">
        <strong>白装试算参考 · {best.name} <small>Lv.{best.level}</small></strong>
        <span>{Object.entries(best.panel).filter(([,v])=>v>0).map(([k,v])=>panelFields[k as PanelField]+' '+Number(v.toFixed(2))+(k==='block'?'%':'')).join(' · ')}</span>
        {best.implicit&&<small>{best.implicit}</small>}
        <small>{manual?'已手动追加此基底。':'已试算 '+choices.length+' 种白装。'}{field&&search?.mixed?'传统搜索综合轮带入'+panelFields[field]+' ≥ '+search.threshold+'。':!field?'没有独立面板可筛，按固有属性和词缀搜索。':''}{discovery?'自适应搜索按实物反馈选取下一轮条件。':'补搜基底由前几轮的换装收益决定。'}</small>
      </section>}
      {start&&(!weapon||!!rows.length)&&<section><details className="guideHelp"><summary>查看词缀试算基准</summary>
        <nav><h2>词缀试算基准</h2><small>武器组 {weaponLabel(start.mode)} · {start.rotation?'完整循环均值':c.seconds+' 秒'}</small></nav>
        <div className="tradeHelp">
          <strong>{slot} · {hand&&part!==current?handLabel(part)||'空位':worn?.base||worn?.name||part||'空位'}</strong>
          {base&&!blocked&&<small>按 {base.level} 级「{base.name}」的无词缀面板估算，仅作参考。</small>}
          {removedOffhand&&<small>本次试算已卸下不兼容的副手。</small>}
          <span>{skill} · {start.target.name} Lv.{start.target.level}</span>
          <small>保留面板，移除本槽原词缀后独立试算。为减小取整误差，闪避值和命中值试加 25、50、100、150 点，攻速、闪避提高和偏转值相关比例试加 5%、10%、15%、20%，用总增幅除以总点数。其他属性加 1 点，伤害区间两端各加 1。</small>
          {(notice||start.notice)&&<em>{notice||start.notice}</em>}
          {start.dps==null&&<em>无法计算输出，综合评分只计可用分项。</em>}
          <small>距抗性上限　{resists.map(l=>l.name.slice(0,1)+' '+l.gap+'%').join(' · ')}</small>
          {!!issues.length&&<em>{issues.join('、')}</em>}
          <small>仅搜索已映射的正收益词缀。封顶、取整和词缀联动会影响实际收益，可在榜单中点「装备评估」复核。</small>
        </div>
      </details></section>}
    </div>
    <div className="tradeResults">
    <TradeWeights key={JSON.stringify([slot,part,metric])} {...weights} goal={metric} slot={slot} cap={cap} attack={attack} preparing={!prepared}/>
    <TradeRanking key={JSON.stringify([league,slot,part,status,price,currency,level,floors])} library={library} slot={slot}
      league={league} search={search} discovery={discovery} error={error} preparing={!prepared} weapon={attack} part={part} goal={metric} rules={rules} evaluate={evaluate}/>
    </div>
  </div>
}
