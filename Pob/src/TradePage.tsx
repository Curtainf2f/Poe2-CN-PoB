import {useOption} from './usePreferences'
import {useContext,useMemo} from 'react'
import {SectionLinks} from './SectionLinks'
import {useLeagues} from './useLeagues'
import catalog from '../data/trade.json' with {type:'json'}
import {Scenario} from './BattlePanel'
import {useRating} from './GlobalRating'
import {skills} from './gems'
import {partsOf} from './mechanics'
import type {Library} from './plans'
import {localService} from './runtime'
import {marketStats,handLabel,handChoices,tradeTarget,tradeSlots,goals,defaultTradeGoal,excludedStats,tradePolicy,type Goal,type TradeSlot} from './tradeGains'
import {capacity,defaultMinimum,dpsFields,panelFields,scale,validLeague,type Filters,type Floors,type PanelField} from './tradeSearch'
import {baseChoices,makeSearch,suggestPanel,panelOptions} from './tradeStrategy'
import {useGearCalculation} from './useGearCalculation'
import {baseline} from './assessment'
import {attributePoints} from './attributePoints'
import {panelDps,type TradeLimits} from './tradeWeapons'
import {speedId,trialItem} from './tradeScoring'
import {upgradeOptions,type Potential} from './tradePotential'
import {itemSearch,type WeaponSort} from './itemTrade'
import {ItemRanking,TradeRanking,type InspectTrade} from './TradeRanking'
import {OutfitPanel} from './OutfitPanel'
import {JewelPanel} from './JewelPanel'
import {useTradeCurrency,useTradeRates} from './TradeCurrency'
import {TradeWeights,tradeWeights,useTradeSettings} from './TradeWeights'
import {giantsBlood,weaponTypes,weaponLabel,type Item} from './equipment'
import type {Search} from './tradeRounds'
import './trade.css'


export function TradePage({library,evaluate,addJewel}:{library:Library,evaluate:InspectTrade,addJewel:(item:Item)=>void}){
  const {planKey,c,group,choice,combo,notice}=useContext(Scenario)
  const {opts}=useRating()
  const plan=library.plans[library.active]
  const [slot,pick]=useOption<TradeSlot>('trade','slot','左戒')
  const hand=slot==='主手'||slot==='副手'
  const [weaponType,setWeaponType]=useOption('trade','weaponType','')
  const [standalone,setStandalone]=useOption('trade','standalone',false)
  const [outfit,setOutfit]=useOption('trade','outfit',false)
  const [jewels,setJewels]=useOption('trade','jewels',false)
  const [sortWeapon,setSortWeapon]=useOption<WeaponSort|undefined>('trade','sortWeapon')
  const [itemFloors,setItemFloors]=useOption<Floors>('trade','itemFloors',{})
  const [itemLevel,setItemLevel]=useOption('trade','itemLevel','')
  const [boost,setBoost]=useOption('trade','boost',false)
  const [replaceRunes,setReplaceRunes]=useOption('trade','replaceRunes',false)
  const [rune,chooseRune]=useOption<Potential['rune']|undefined>('trade','rune')
  const [metric,sortBy]=useOption<Goal>('trade','metric',defaultTradeGoal)
  // New budgets and query filters invalidate fetched listings, but the
  // character requirements should survive retries for the same slot.
  const [limits,filter]=useOption<TradeLimits>('trade','limits',{})
  const [extras,enableExtras]=useOption('trade','extras',false)
  const [customFloors,setFloors]=useOption<Floors>('trade','customFloors',{})
  const [extraMin,setExtraMin]=useOption('trade','extraMin','')
  const [customBase,chooseBase]=useOption('trade','customBase','')
  const [customField,chooseField]=useOption<PanelField|undefined>('trade','customField')
  const [customFloor,tune]=useOption('trade','customFloor','')
  function resetType(){
    filter({})
    chooseBase('')
    chooseField(undefined)
    tune('')
    setFloors({})
    setItemFloors({})
    setSortWeapon(undefined)
    setExtraMin('')
    enableExtras(false)
  }
  const [customLevel,setLevel]=useOption<string|undefined>('trade','customLevel')
  const level=standalone?itemLevel:customLevel??String(plan.skills?.level??'')
  const [price,setPrice]=useOption('trade','price','1')
  const [minimum,setMinimum]=useOption('trade','minimum','')
  const [status,setStatus]=useOption<Filters['status']>('trade','status','securable')
  const region=useLeagues()
  const {leagues,league,choose,online}=region
  const exchange=useTradeRates(league)
  const {currency,rates,controls}=useTradeCurrency(exchange)
  const baseLevel=hand&&level?+level:undefined
  const {category,part,worn,current,base}=tradeTarget(library,slot,{weaponType,level:baseLevel,standalone})
  const settings=useTradeSettings(planKey,slot,part,worn?.attacksPerSecond??base?.weapon?.attacksPerSecond??1)
  const upgrades=upgradeOptions(part)
  const selectedRune=upgrades.choices.find(n=>n===rune)??upgrades.choices[0]
  const runeLevel=level?(standalone?+level:Math.min(plan.skills?.level??100,+level)):undefined
  const potential=useMemo(()=>boost&&upgrades.enabled?{rune:selectedRune,level:runeLevel,replaceRunes:upgrades.defence&&replaceRunes}:undefined,
    [boost,upgrades.enabled,upgrades.defence,replaceRunes,selectedRune,runeLevel])
  const {rules,skipSpeed,skip,ignoredEffects}=useMemo(()=>tradePolicy(part,metric,opts,{...settings.rules,ignoreLevel:level==='',potential},settings.settings.ids),
    [part,metric,opts,settings.rules,settings.settings.ids,level,potential])
  // Exclusions and multipliers change ranking only, not the white base probes.
  const effects=JSON.stringify([...rules.effects])
  const inputs=useMemo(()=>({library,slot,c,group,choice,combo,opts,weaponType,level:level?+level:undefined,
    rules:{effects:rules.effects,fixedRate:rules.fixedRate}}),
    [library,slot,c,group,choice,combo,opts,weaponType,level,effects,rules.fixedRate])
  const prepared=useGearCalculation('prepare',inputs,!standalone&&!outfit&&!jewels)
  const {rows=[],trialRows=[],summary:start,gaps={},resists=[],blocked,removedOffhand,references=[]}=prepared?.value??{}
  const weapon=hand&&category?.startsWith('weapon.')
  const attack=!!weapon&&Object.hasOwn(weaponTypes,part)
  const weights=tradeWeights(settings,[...rows,...trialRows],metric)
  const {selected}=weights
  const ignoreSpeed=attack&&skipSpeed
  const origin=useMemo(()=>standalone?undefined:baseline(library.items,plan,c,group,choice,undefined,combo,'cycles',library),[standalone,library,plan,c,group,choice,combo])
  const choices=useMemo(()=>baseChoices(references,metric),[references,metric])
  const manual=choices.find(b=>b.name===customBase)
  const best=manual??choices[0]
  const original=useMemo(()=>!standalone&&worn&&(part===current||!hand)?trialItem(worn,rules):undefined,[standalone,part,current,hand,worn,rules])
  const fields=panelOptions(choices,part,original)
  const suggested=useMemo(()=>origin&&suggestPanel(part,best,original,{start:origin,slot,opts}),[part,best,original,origin,slot,opts])
  const field=fields.find(key=>key===customField)??suggested
  const reference=field?(best?.panel[field]?best:choices.find(b=>b.panel[field])):undefined
  const threshold=weapon?extraMin:minimum
  const panel=weapon&&part===current?panelDps(worn):undefined
  const weaponSort=attack&&standalone?sortWeapon:undefined
  const armourFloors=standalone&&category?.startsWith('armour.')&&category!=='armour.quiver'
  const floors:Floors=standalone?(attack||armourFloors?itemFloors:{}):attack?customFloors:{}
  const exclude=useMemo(()=>standalone||!rules.excluded?.size?undefined:excludedStats(part,rules),[standalone,part,rules])
  const filters:Filters={category,status,currency,rates,level:level?+level:undefined,price:price?+price:undefined,floors,exclude}
  const required=settings.settings.required??{}
  const available=useMemo(()=>marketStats(part).filter(s=>s.text.includes('#')).sort((a,b)=>a.text.localeCompare(b.text,'zh-CN')), [part])
  function requireStat(id:string,min?:number){
    const next={...required}
    if(min===undefined)delete next[id]
    else next[id]=min
    settings.save({...settings.settings,required:next})
  }
  const statLabel=(id:string)=>((({explicit:'显式',implicit:'固有',rune:'符文',desecrated:'渎灵'} as Record<string,string>)[id.split('.')[0]])??'其他')+' · '+(available.find(s=>s.id===id)?.text??id)
  filters.required=required
  const cap=capacity(filters)
  let error='',search:Search|undefined
  if(!standalone&&!start)error=prepared?.error??'正在试算词缀和基底…'
  else if(!category)error=slot==='副手'?'请选择副手类型。':'请选择武器类型。'
  else if(!validLeague(league)||online&&!leagues.includes(league))error='请核对当前国服交易区。'
  else try{
    if(standalone)search=itemSearch(part,filters,potential,weaponSort)
    else{
      search=makeSearch({filters,ignoredEffects,rows:selected,minimum:selected.length&&threshold?+threshold:defaultMinimum,requireStats:extras,
        field,base:best,reference,worn:original,custom:customFloor?+customFloor:undefined,attack,forceBase:!!manual,
        ignoreSpeed})
      search.alternatives=fields
    }
  }catch(e){error=(e as Error).message}
  const anchor=part===current?worn:best?.item
  const discovery=localService&&anchor&&!blocked&&!manual&&!extras&&!customFloor&&!threshold&&!customField?
    {filters,part,goal:metric,anchor,prior:Object.fromEntries(rows.filter(r=>(r[metric]??0)>0).map(r=>[r.effect,r[metric]!])),byDps:attack&&!ignoreSpeed,multipliers:rules.multipliers,skip}:undefined
  const chooseSlot=(next:TradeSlot)=>{
    if(slot===next)return
    pick(next)
    setWeaponType('')
    resetType()
  }
  const active=start?.active
  const points=origin&&attributePoints(origin.before.route,origin.before.loadout.mode).length
  const skill=start?.rotation?'技能连招':active?skills.get(active.id)!.name+' · '+partsOf(active.id)[active.selected]?.name:'无输出技能'
  const issues=Object.entries(gaps).filter(([,n])=>n>0).map(([label,n])=>label+'缺 '+n)
  const modes=<div className="tradeWide guidePresets" role="group" aria-label="搜索模式">
    <button aria-pressed={!jewels&&!outfit&&!standalone} onClick={()=>{setJewels(false);setOutfit(false);setStandalone(false)}}>角色试穿</button>
    <button aria-pressed={!outfit&&standalone} onClick={()=>{setJewels(false);setOutfit(false);setStandalone(true)}}>只看装备</button>
    <button aria-pressed={outfit} onClick={()=>{setJewels(false);setOutfit(true)}}>整套选装</button>
    <button aria-pressed={jewels} onClick={()=>{setJewels(true);setOutfit(false);setStandalone(false)}}>珠宝</button>
  </div>
  if(jewels&&origin)return <JewelPanel key={planKey} start={origin} {...{opts,region,modes,addJewel,exchange}}/>
  if(outfit)return <OutfitPanel key={league} {...{library,region,evaluate,modes,exchange}}/>
  return <>
    <SectionLinks sections={[['搜索条件','.tradeSide'],['排名与试穿','.tradeResults']]}/>
    <div className="tradePage">
    <div className="tradeSide">
      <section>
        <nav><h2>① 选装备和预算</h2><small>国服 · 非传奇</small></nav>
        <div className="tradeFields">
          {modes}
          {standalone&&<small className="tradeWide">按装备本身排名，不使用角色评分权重。武器可在排名区对照当前方案，穿戴缺口不影响排序。</small>}
          <div className="tradeWide slotButtons" role="group" aria-label="装备部位">
            {tradeSlots.map(v=><button key={v} aria-pressed={slot===v} onClick={()=>chooseSlot(v)}>{v}</button>)}
          </div>
          {hand&&<label>{slot==='主手'?'武器类型':'副手类型'}
            <select value={part} onChange={e=>{setWeaponType(e.target.value===current?'':e.target.value);resetType()}}>
              {!part&&<option value="" disabled>请选择</option>}
              {handChoices(standalone||giantsBlood(plan))[slot].map(g=><optgroup key={g.name} label={g.name}>
                {g.parts.map(p=><option key={p} value={p}>{handLabel(p)}{p===current?'（已装备）':''}</option>)}
              </optgroup>)}
            </select>
          </label>}
          {!standalone&&<>
          {!!points&&<small className="tradeWide">本组有 {points} 个可切换的过路属性点。试穿缺属性时按需调整，每点 5 属性，排名计入调整后的收益和损失。</small>}
          <label className={hand?undefined:'tradeWide'}>换装排序<select aria-label="换装排序" value={metric} onChange={e=>{
            sortBy(e.target.value as Goal)
            filter({...limits,minGain:undefined})
          }}>
            {Object.entries(goals).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
          {opts.attackSpeedAffix===0&&!rules.excluded?.has(speedId)&&!rules.fixedRate&&
            <small className="tradeWide">攻速词条权重为 0%，搜索和排名均不计攻速词条。其他属性有提升的装备仍可入榜。</small>}
          {opts.attackSpeedAffix>0&&opts.attackSpeedAffix!==100&&metric!=='score'&&<small className="tradeWide">全局攻速词条权重为 {opts.attackSpeedAffix}%。选择「综合」排序可应用此权重。</small>}
          {!!Object.keys(opts.affixWeights??{}).length&&<small className="tradeWide">已启用其他词条修正。0% 的词条不参与加权搜索和排名，其他比例只影响综合评分。</small>}
          </>}
          <label>一口价上限<input type="number" min={0} step="any" value={price} placeholder="不限" onChange={e=>setPrice(e.target.value)}/></label>
          {controls}
          <div className="tradeWide guidePresets">{['1','5','10','30',''].map(n=>
            <button key={n} aria-pressed={price===n} onClick={()=>setPrice(n)}>{n||'不限价'}</button>)}</div>
          <label className="tradeWide">交易区 · {online?'已同步':catalog.date+' 快照'}
            <select value={league} onChange={e=>choose(e.target.value)}>{!leagues.includes(league)&&<option>{league}</option>}
              {leagues.map(l=><option key={l}>{l}</option>)}</select></label>
          <label>交易状态<select value={status} onChange={e=>setStatus(e.target.value as Filters['status'])}>
            <option value="securable">立即购买</option><option value="any">不限</option></select></label>
          {standalone&&(attack||armourFloors)&&<>
            {attack&&<label>武器排名<select value={weaponSort??''} onChange={e=>setSortWeapon(e.target.value as WeaponSort||undefined)}>
              <option value="">综合装备分</option>
              {(Object.keys(dpsFields) as WeaponSort[]).map(k=><option key={k} value={k}>{dpsFields[k]}</option>)}
            </select></label>}
            <div className="tradeWide dpsFloors">
              <small>下限按挂牌当前品质核对。{attack?'选择 DPS 排名时，优先搜索该项，同分低价优先。':'同时填写护甲和闪避时，两项都须达标。'}启用潜力后按预测值排名。</small>
              <div>{((attack?Object.keys(dpsFields):['ar','ev','es']) as PanelField[]).map(k=>
                <label key={k}>{panelFields[k]} 下限<input type="number" min={0} step="any" placeholder="不限" value={itemFloors[k]??''}
                  onChange={e=>setItemFloors({...itemFloors,[k]:+e.target.value||undefined})}/></label>)}</div>
            </div>
          </>}
          <label>需求等级上限<input type="number" min={1} max={100} value={level} placeholder="不限" onChange={e=>(standalone?setItemLevel:setLevel)(e.target.value)}/></label>
          {!standalone&&<>
          <div className="tradeWide guidePresets">
            <button aria-pressed={level===''} onClick={()=>setLevel('')}>忽略需求等级</button>
            <button aria-pressed={customLevel===undefined} onClick={()=>setLevel(undefined)}>按角色等级</button>
          </div>
          {!level&&<small className="tradeWide">搜索与试穿均忽略候选装备的等级要求，仍检查属性需求。超等级装备暂时无法穿戴。</small>}
          </>}
          <small className="tradeWide">切换模式、部位或更改预算、等级、交易区、交易状态和必选条件会清空候选。{!standalone&&'同部位保留换装门槛。'}</small>
          {upgrades.enabled&&<div className="tradeWide tradePotential">
            <label><input type="checkbox" checked={boost} onChange={e=>setBoost(e.target.checked)}/>按装备潜力比较</label>
            {potential&&<>
              {!!upgrades.sockets&&<select aria-label="补孔符文" value={selectedRune} onChange={e=>chooseRune(e.target.value as Potential['rune'])}>
                {upgrades.choices.map(n=><option key={n} value={n}>{n} · {n==='钢铁'&&upgrades.defence?'局部防御':n==='钢铁'&&!upgrades.martial?'法术':({身躯:'生命',钢铁:'物理',沙漠:'火焰',冰川:'冰霜',风暴:'闪电'})[n]}{upgrades.defence&&n!=='身躯'&&n!=='钢铁'?'抗性':''}</option>)}
              </select>}
              {upgrades.defence&&<label><input type="checkbox" checked={replaceRunes} onChange={e=>setReplaceRunes(e.target.checked)}/>替换防具符文</label>}
              <small>{potential.replaceRunes?'普通防具补至 20% 品质和常规孔数，腐化防具只用已有孔。覆盖可确认的生命、属性、抗性或钢铁符文，原符文会消失。':
                '品质补至 20%'+(upgrades.sockets?' · 补至 '+upgrades.sockets+' 孔，保留已有符文':'')+' · 腐化不改'} · 材料另计</small>
            </>}
          </div>}
          <div className="tradeWide requiredStats">
            <strong>必选词条 · 每轮同时满足</strong>
            {slot==='鞋子'&&<div className="guidePresets">{[25,30,35].map(n=>
              <button key={n} aria-pressed={required['explicit.stat_2250533757']===n}
                onClick={()=>requireStat('explicit.stat_2250533757',n)}>移速 ≥ {n}%</button>)}</div>}
            {Object.entries(required).map(([id,min])=><div key={id}>
              <label>{statLabel(id)} ≥ <input type="number" min="0" step="any" placeholder="下限" value={min||''}
                onChange={e=>requireStat(id,+e.target.value)}/></label>
              <button onClick={()=>requireStat(id)} aria-label={'移除'+statLabel(id)}>移除</button>
            </div>)}
            <select aria-label="添加必选词条" value="" onChange={e=>requireStat(e.target.value,1)}>
              <option disabled value="">＋ 添加必选词条</option>
              {available.filter(s=>!Object.hasOwn(required,s.id)).map(s=><option key={s.id} value={s.id}>{statLabel(s.id)}</option>)}
            </select>
            <small>按所选来源单独计算，按方案和部位记住下限。{settings.failed?'本地保存失败。':''}</small>
          </div>
          {!standalone&&<details className="tradeWide guideOptions"><summary>高级筛选 · 初次使用可跳过</summary>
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
          </details>}
        </div>
      </section>
      {!standalone&&best&&<section className="basePreview">
        <strong>白装试算参考 · {best.name} <small>Lv.{best.level}</small></strong>
        <span>{Object.entries(best.panel).filter(([,v])=>v>0).map(([k,v])=>panelFields[k as PanelField]+' '+Number(v.toFixed(2))+(k==='block'?'%':'')).join(' · ')}</span>
        {best.implicit&&<small>{best.implicit}</small>}
        {best.attributeShift&&<small>{best.attributeShift.note}</small>}
        <small>{manual?'已手动追加此基底。':'已试算 '+choices.length+' 种白装。'}{field&&search?.mixed?'传统搜索综合轮带入'+panelFields[field]+' ≥ '+search.threshold+'。':!field?'没有独立面板可筛，按固有属性和词缀搜索。':''}{discovery?'自适应搜索按实物反馈选取下一轮条件。':'补搜基底由前几轮的换装收益决定。'}</small>
      </section>}
      {!standalone&&start&&(!weapon||!!rows.length)&&<section><details className="guideHelp"><summary>查看词缀试算基准</summary>
        <nav><h2>词缀试算基准</h2><small>武器组 {weaponLabel(start.mode)} · {start.rotation?'完整循环均值':c.seconds+' 秒'}</small></nav>
        <div className="tradeHelp">
          <strong>{slot} · {hand&&part!==current?handLabel(part)||'空位':worn?.base||worn?.name||part||'空位'}</strong>
          {base&&!blocked&&<small>按 {base.level} 级「{base.name}」的无词缀面板估算，仅作参考。</small>}
          {removedOffhand&&<small>本次试算已卸下不兼容的副手。</small>}
          {prepared?.value?.attributeShift&&<small>词缀试算基准 · {prepared.value.attributeShift.note}</small>}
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
    {!origin?<ItemRanking key={JSON.stringify([league,slot,part,filters,weaponSort])} {...{library,slot,part,league,search,error,evaluate,potential,weaponSort,floors}}/>:<>
    <TradeWeights key={JSON.stringify([slot,part,metric])} {...weights} goal={metric} slot={slot} cap={cap} attack={attack} preparing={!prepared}/>
    <TradeRanking key={JSON.stringify([league,slot,part,status,price,currency,rates,level,floors,required])} library={library} slot={slot} start={origin} limits={limits} filter={filter}
      league={league} search={search} discovery={discovery} error={error} preparing={!prepared} weapon={attack} part={part} goal={metric} rules={rules} evaluate={evaluate}/>
    </>}
    </div>
  </div></>
}
