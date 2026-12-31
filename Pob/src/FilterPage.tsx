import {usePreferences} from './usePreferences'
import {marketItems,stackLimit} from './filterPrices'
import {ruleLabel} from './filterRules'
import {useContext,useEffect,useMemo,useState} from 'react'
import {Scenario} from './BattlePanel'
import {baseSummary,byEnglish,filterBases,filterBuild,requirement,type FilterBase} from './filterBuild'
import {baseDrop,effectivePreset,generateFilter,inspectDrop,rarities,replayItem,samples,settings,strategies,
  type Drop,type Filter,type FilterSettings,type Rarity} from './itemFilter'
import type {Library} from './plans'
import {useGearCalculation} from './useGearCalculation'
import './filter.css'
import {localService} from './runtime'
import {UniquePanel,DropSettings,UtilityLegend,useUniqueMarket} from './UniquePanel'
import {lowerWhite,whiteCacheHours,type WhitePrefs} from './whiteFilter'
import {ChancePanel,FloorQuote,WhitePanel,WhiteRegion,useWhiteExport} from './WhitePanel'
import {HighlightSettings} from './HighlightSettings'
import {DropLabel,FilterOptions,PriceOptions,SetOptions,ValueTargets} from './FilterOptions'

const tabs=['模拟掉落','装备库回放','规则文件'] as const
type Tab=typeof tabs[number]
const gradeNames:Record<string,string>={'基底优先':'宽松','保留黄装':'标准','只留好底':'严格'}
function gradeName(strategy:string){
  return gradeNames[strategy]??strategy
}
function download(filter:Filter){
  const href=URL.createObjectURL(new Blob([filter.text],{type:'text/plain;charset=utf-8'}))
  const a=document.createElement('a')
  a.href=href
  a.download='PoB-CN-'+filter.preset+'-'+gradeName(filter.strategy)+'-'+(filter.plan.replace?'换装':'价值')+'-'+new Date().toISOString().replace(/\D/g,'')+'.filter'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(href),30000)
}

function Level({label,value,placeholder,onChange,max=100,min=1}:{label:string,value?:number,placeholder?:string,onChange:(v?:number)=>void,max?:number,min?:number}){
  return <label>{label}<input type="number" min={min} max={max} value={value??''} placeholder={placeholder}
    onChange={e=>{
      const n=e.currentTarget.valueAsNumber
      onChange(Number.isFinite(n)?Math.max(min,Math.min(max,Math.round(n))):undefined)
    }}/></label>
}
function description(d:Drop){
  return [d.rarity,d.level!=null&&'物等 '+d.level,d.gemLevel&&d.gemLevel+' 级',d.waystone&&'T'+d.waystone,
    d.stack&&'× '+d.stack,d.quality&&'品质 '+d.quality+'%',d.sockets&&d.sockets+' 孔',d.tier&&d.tier+' 阶'].filter(Boolean).join(' · ')
}

function Preview({filter,library,selected,select,level,watch,replay,job}:{
  filter:Filter,library:Library,selected?:Drop,select:(d:Drop)=>void,level:number,watch:(b:FilterBase)=>void,replay:boolean,job:ReturnType<typeof useWhiteExport>
}){
  const simulated=useMemo(()=>samples(filter,level),[filter,level])
  const inventory=useMemo(()=>replay?library.items.map(replayItem):[],[replay,library.items])
  const unknown=inventory.flatMap((d,i)=>d?[]:['#'+(i+1)+' '+(library.items[i].base||library.items[i].name)])
  const drops=replay?inventory:simulated
  const [onlyHidden,showHidden]=useState(false)
  const known=drops.filter((d):d is Drop=>!!d)
  const rules=known.map(d=>inspectDrop(filter,d).rule)
  const count=rules.filter(r=>r.style).length,hidden=rules.filter(r=>r.hide).length
  const focus=selected??known.find(d=>d.rarity==='稀有')??known[0]
  const base=focus?.en?byEnglish.get(focus.en):undefined
  const cap=stackLimit(focus?.en)
  const hit=focus&&inspectDrop(filter,focus)
  return <>
    <div className="dropStats">
      <span><strong>{count}</strong> 高亮</span><span>{known.length-count-hidden} 原样</span>
      <label><input type="checkbox" checked={onlyHidden} onChange={e=>{showHidden(e.target.checked)
        const first=known.find((_,i)=>rules[i].hide);if(first&&e.target.checked)select(first)}}/>{hidden} 隐藏 · 只看隐藏</label>
      <small>{replay?'按库内原物等回放':'点选标签查看命中原因'}</small>
    </div>
    <div className="dropField">
      {drops.map((d,i)=>d&&(!onlyHidden||inspectDrop(filter,d).rule.hide)&&<button key={i} onClick={()=>select(d)} title={ruleLabel(inspectDrop(filter,d).rule)}
        aria-pressed={d.en===focus?.en&&d.name===focus?.name&&description(d)===description(focus)}>
        <DropLabel drop={d} rule={inspectDrop(filter,d).rule}/>
        <small>{replay?'#'+(i+1)+' · ':''}{description(d)}</small>
      </button>)}
      {!known.length&&<small>暂无可回放的装备，请切回模拟掉落。</small>}
      {onlyHidden&&!!known.length&&!hidden&&<small>本组样本均显示</small>}
    </div>
    {replay&&!!unknown.length&&<details><summary>{unknown.length} 件未能唯一识别，未计入统计</summary>{unknown.join('、')}</details>}
    {hit&&<div className="dropInspect">
      <div className="filterLine">
        <DropLabel drop={focus} rule={hit.rule}/>
        {base&&<>
          <select aria-label="模拟稀有度" value={focus.rarity} onChange={e=>select({...focus,rarity:e.target.value as Rarity})}>
            {rarities.map(r=><option key={r}>{r}</option>)}
          </select>
          <Level label="模拟物等" value={focus.level} onChange={n=>select({...focus,level:n})}/>
          <button onClick={()=>watch(base)}>{filter.watched.includes(base)?'取消关注':'＋ 关注'}</button>
        </>}
        {focus.en?.match(/^Uncut (Skill|Spirit) Gem/)&&<Level label="宝石等级" value={focus.gemLevel} max={20} onChange={gemLevel=>select({...focus,gemLevel})}/>}
        {focus.cls==='Waystones'&&<>
          <Level label="引路石阶级" value={focus.waystone} max={16} onChange={waystone=>select({...focus,waystone})}/>
          <Level label="区域等级" value={focus.area} onChange={area=>select({...focus,area})}/>
          <label><input type="checkbox" checked={!!focus.enchanted} onChange={e=>select({...focus,enchanted:e.target.checked})}/>附魔</label>
        </>}
        {(cap!=null?cap>1:focus.stack!=null||focus.cls==='Stackable Currency')&&
          <Level label="堆叠数量" value={focus.stack??1} max={cap??50000} onChange={stack=>select({...focus,stack:stack??1})}/>}
      </div>
      {base&&<div className="dropProperties">
        <Level label="品质 %" min={0} max={50} value={focus.quality} onChange={quality=>select({...focus,quality})}/>
        <Level label="插槽" min={0} max={6} value={focus.sockets} onChange={sockets=>select({...focus,sockets})}/>
        <Level label="未鉴定等阶" placeholder="无阶" max={5} value={focus.tier} onChange={tier=>select({...focus,tier,identified:false})}/>
        {(focus.rarity==='魔法'||focus.rarity==='稀有')&&<label><input type="checkbox" checked={!!focus.identified}
          onChange={e=>select({...focus,identified:e.target.checked,tier:undefined})}/>已鉴定</label>}
        <label><input type="checkbox" checked={!!focus.twice} onChange={e=>select({...focus,twice:e.target.checked})}/>双重腐化</label>
      </div>}
      <div className="dropResult" aria-live="polite">
        <strong>#{hit.index+1} {ruleLabel(hit.rule)}</strong>　{hit.reason}
        {hit.rule.style?.sound&&filter.sound&&<small> · 提示音 {hit.rule.style.sound}</small>}
      </div>
      {base&&<small>{base.en} · {base.category} · 需求 {requirement(base)}</small>}
      {base&&baseSummary(base)&&<small>{baseSummary(base)}</small>}
      {base&&focus.rarity==='普通'&&focus.level!=null&&lowerWhite(base,focus.level)&&<div className="floorQuote">
        <FloorQuote filter={filter} base={base} level={focus.level} job={job}/>
      </div>}
      {hit.threshold?.tier&&<small>{focus.rarity==='普通'?'做装白底':'基底'}要求物等 ≥ {hit.threshold.minLevel} · {hit.threshold.tier.source}
        {focus.rarity==='普通'&&focus.level!=null&&focus.level<hit.threshold.minLevel&&<em> · 满阶做装还差 {hit.threshold.minLevel-focus.level} 级，可按当前物等下限查价</em>}
        {hit.threshold.tier.affixes.length>0&&<> · 物等 {hit.threshold.tier.level} 解锁最高阶 · {hit.threshold.tier.affixes.join('、')}</>}
      </small>}
      {hit.misses.map(s=><em key={s}>{s}</em>)}
      {hit.rule.style?.category&&<small>叠加顺序　{hit.rule.style.band?hit.rule.style.band+' 档':'暂无估价'}背景与提醒 → {hit.rule.style.expired?'过期橙框与'+hit.rule.style.category+'字色':hit.rule.style.category+'边框与字色'}</small>}
      {!!hit.also.length&&<small>命中后停止，后续跳过 {hit.also.map(i=>'#'+(i+1)+' '+filter.rules[i].name).join('、')}</small>}
      <details><summary>查看命中规则</summary><pre>{filter.blocks[hit.index]}</pre></details>
    </div>}
  </>
}

export function FilterPage({library}:{library:Library}){
  const {planKey,group,combo,choice}=useContext(Scenario)
  const key='pob.cn.filter.1.'+planKey
  const {plan:saved,changePlan,home,shared,change:changeShared}=usePreferences()
  const [prefs,set]=useState(()=>settings({...saved.filter,minStack:shared.filterMinStack??saved.filter?.minStack,
    minPrice:shared.filterMinPrice??saved.filter?.minPrice}))
  const market=useUniqueMarket(prefs.unique,prefs.prices)
  const [panel,expand]=useState('')
  const white=useWhiteExport(market,prefs.white)
  const [initialWatch]=useState(prefs.watch)
  const [failed,fail]=useState(false)
  const [query,search]=useState('')
  const [selected,select]=useState<Drop>()
  const [tab,open]=useState<Tab>('模拟掉落')
  const build=useMemo(()=>filterBuild(library,group,combo,choice,prefs.upgrade),[library,group,combo,choice,prefs.upgrade])
  const endgame=effectivePreset(build,prefs.preset)==='成型'
  const replace=endgame?prefs.replaceMaps:prefs.replaceCampaign
  // Precompute the initial batch off the UI thread. A newly pinned base only
  // needs its own cached trial, without rerunning the whole list.
  const inputs=useMemo(()=>({library,...build.tierSetup,bases:[...new Set([
    ...(replace?build.suggestions.map(s=>s.base):[]),...initialWatch.map(en=>byEnglish.get(en)!)
  ])]}),[build,library,initialWatch,replace])
  const needsTiers=endgame&&inputs.bases.length>0
  const prepared=useGearCalculation('filterTiers',inputs,needsTiers)
  const makeFilter=(now:number,data=white.snapshot)=>{
    if(needsTiers&&!prepared)return
    const levels=prepared?.value
    return generateFilter(levels?{...build,tierFor:b=>levels.has(b.en)?levels.get(b.en):build.tierFor(b)}:build,
      {...prefs,unique:{...prefs.unique,enabled:market.enabled}},{...data,now})
  }
  function exportFilter(data=white.snapshot){
    market.forExport(data,current=>download(makeFilter(Date.now(),current)!))
  }
  const filter=useMemo(()=>makeFilter(Date.now()),[endgame,prepared,build,prefs,white.snapshot,market.enabled])
  const plan=filter&&market.valid?JSON.stringify({
    league:market.region.league,unique:(prefs.unique.automatic||market.enabled)&&!market.paused,chance:filter.chance.targets.map(t=>t.base.name),orb:filter.chance.orb,
    probe:prefs.white.enabled?(prefs.white.watchOnly?'watched':'all'):undefined,
    stopBelow:prefs.minPrice,hours:prefs.white.cacheHours,targets:filter.candidates.map(t=>[t.base.name,t.minLevel,t.watched])
  }):''
  useEffect(()=>market.configure(plan),[plan,market.configure])
  if(!filter)return <div className="loot"><section className="filterToolbar" role="status">正在试算各基底的最高阶有效词缀…</section></div>
  const {preset,minLevel,watched}=filter
  const level=build.level??1
  function change(patch:Partial<FilterSettings>){
    white.cancel()
    const next=settings({...prefs,...patch})
    if(patch.minPrice!=null||patch.minStack!=null)changeShared({filterMinPrice:next.minPrice,filterMinStack:next.minStack})
    if(!patch.upgrade)next.upgrade=prefs.upgrade
    set(next)
    changePlan({filter:next})
    if(home)try{localStorage.setItem(key,JSON.stringify(next));fail(false)}catch{fail(true)}
  }
  function toggle(list:'skip'|'watch',base:FilterBase){
    const before=prefs[list]
    change({[list]:before.includes(base.en)?before.filter(s=>s!==base.en):[...before,base.en]})
  }
  function test(base:FilterBase){
    select(baseDrop(base,'稀有',Math.max(level,base.level,filter?.thresholds.get(base.en)?.minLevel??1)))
    open('模拟掉落')
  }
  const terms=query.trim().toLowerCase().split(/\s+/)
  const matches=query.trim()?filterBases.filter(b=>terms.every(t=>
    [b.name,b.en,b.category,b.category==='护甲'?'胸甲':'',b.kind].join(' ').toLowerCase().includes(t))):[]
  const suggestions=filter.suggestions
  const checked=(rows:{at?:number}[])=>rows.length?rows.filter(q=>q.at).length+'/'+rows.length:'暂无候选'
  const panels=[
    ['机会石白装',checked(filter.chanceQuotes)],
    ['传奇',filter.grades?checked(filter.grades.rows):'参考名单'],
    ['白装基底',prefs.white.enabled?checked(filter.whites):'参考名单'],
    ['全站行情',prefs.prices?filter.prices.size+'/'+marketItems.size:'已关闭']
  ]
  return <div className="loot">
    <section className="filterToolbar">
      <div className="filterLine">
        <div className="filterSwitch">
          {(['自动','开荒','成型'] as const).map(p=><button key={p} aria-pressed={prefs.preset===p}
            onClick={()=>change({preset:p})}>{p==='自动'?'自动 · '+(build.endgame?'成型':'开荒'):p}</button>)}
        </div>
        <label><input type="checkbox" checked={prefs.sound} onChange={e=>change({sound:e.target.checked})}/>提示音</label>
        <button className="filterReset" onClick={()=>{change(settings());search('');select(undefined)}}>恢复默认</button>
        <label className="lootMaster"><input type="checkbox" aria-label="自动换装" checked={replace}
          onChange={e=>{change(endgame?{replaceMaps:e.target.checked}:{replaceCampaign:e.target.checked});select(undefined)}}/>
          换装推荐 <span>{replace?'开启':'只看价值'}</span></label>
        <button className="primary" disabled={market.exporting}
          onClick={()=>exportFilter()}>
          {market.exporting?'白底查价中…':'导出'+gradeName(filter.strategy)+' .filter'}</button>
      </div>
      <div className="floorNote">
        <strong>隐藏低于</strong>
        {([['minPrice','装备单件','通用低价门槛'],['minStack','全站行情满堆','行情满堆门槛']] as const).map(([key,label,aria])=>
          <label key={key}>{label}
            <input type="number" aria-label={aria} min={0} step="any" disabled={market.exporting}
              key={prefs[key]} defaultValue={prefs[key]} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
              onBlur={e=>{
                const n=e.currentTarget.valueAsNumber
                if(Number.isFinite(n)&&n>=0)change({[key]:n})
                else e.currentTarget.value=String(prefs[key])
              }}/> E
          </label>)}
        <small>poecurrency.top 全分类按满堆算，不能堆叠按 1 件。等于门槛保留，填 0 关闭。同一存档共用。</small>
      </div>
      <DropSettings prefs={prefs.unique} change={patch=>change({unique:{...prefs.unique,...patch}})} data={white.snapshot} sound={prefs.sound}/>
      <HighlightSettings filter={filter} prefs={prefs} change={change}/>
      <UtilityLegend filter={filter}/>
      <details className="advancedFilter"><summary>拾取与换装规则 <small>{gradeName(filter.strategy)} · {replace?'换装推荐':'只看价值'}</small></summary>
        <FilterOptions filter={filter} prefs={prefs} change={change}/>
        <div className="filterStrategy">
          <Level label={replace?'BD 最低物等':'关注物等'} value={prefs.minLevel} placeholder={preset==='开荒'?String(minLevel):'按基底'} onChange={minLevel=>change({minLevel})}/>
          <label>装备过滤档位<select value={prefs.strategy} onChange={e=>change({strategy:e.target.value as FilterSettings['strategy']})}>
            {strategies.map(s=><option key={s} value={s}>{s==='自动'?'自动 · '+gradeName(filter.strategy):s==='基底优先'?'宽松 · 装备全显':gradeNames[s]?gradeName(s)+' · '+s:s}</option>)}
          </select></label>
          <small>{build.level?build.level+' 级 · ':''}{build.stage} · {prefs.strategy==='自动'&&!endgame&&
            (build.pastStart?'按稀有或传奇穿戴情况筛选，双持和双戒需两件都达标。':'起步阶段保留白蓝装备。')}
            {filter.strategy==='只留好底'?(replace?'白、蓝、黄装保留达标的推荐、关注与热门做装底材。':'只看价值，保留热门做装白底和手动关注。'):filter.hiddenGroups.length===0?'武器、防具和首饰不按部位隐藏。':filter.keepGroups.length?
              '隐藏白蓝装备的部位有 '+filter.hiddenGroups.join('、')+'。':'隐藏武器、副手、防具、首饰和腰带的白装与蓝装。'}
            {!!filter.hiddenGroups.length&&'超品质、额外插槽、高阶未鉴定和特殊底子优先保留。'}</small>
        </div>
        <details><summary>过滤范围与例外</summary>
        <small>{preset==='开荒'?filter.strategy==='只留好底'?'开荒手动关注忽略物等。':'开荒额外标记稀有装备，手动关注忽略物等。':'成型只标记能出最高阶有效词缀的换装基底。手动关注同样受限，手填物等只能提高门槛。'}
          {endgame&&filter.strategy==='基底优先'&&<em> 宽松档也遵守通用低价门槛。只想看达标基底时请选择严格档。</em>}
          {replace&&filter.preferBases&&'达标的推荐基底优先显示，包含白装和蓝装。'}
          {!!filter.hiddenCurrency.length&&'隐藏'+filter.hiddenCurrency.map(c=>c.name).join('、')+'。'}
          {filter.supplyNote}换药后请重新导出。传奇和通货不受物等限制。
          {preset==='开荒'&&build.level&&minLevel>build.level&&<em> 最低物等高于角色等级，可能错过当前区域的推荐提示。</em>}
        </small>
        {preset==='成型'&&<small>
          满阶白底可解锁全部常规前后缀的最高阶。白装按物等下限估价，较高物等可以替代较低物等。蓝装和黄装的换装提示按当前方案有正收益、能补属性缺口或已规划的目标词缀计算。
          无法判断收益时按同类最高物等估计。机会石白装、传奇和药剂另行处理。
          点选推荐基底可查对应的词缀。达到物等只表示有机会产出。
        </small>}
        </details>
      </details>
      {failed&&<em>当前设置未能保存到浏览器。</em>}
    </section>
    <section className="filterToolbar filterQuotes">
      <div className="quoteHeader">
        <h2>市集行情</h2>
        {localService&&<><WhiteRegion market={market}/>
          <label>白装刷新间隔<select aria-label="白底缓存时长" disabled={market.exporting} value={prefs.white.cacheHours}
            onChange={e=>change({white:{...prefs.white,cacheHours:Number(e.target.value) as WhitePrefs['cacheHours']}})}>
            {whiteCacheHours.map(n=><option value={n} key={n}>{n} 小时</option>)}
          </select></label></>}
        <small>{market.exporting?white.status:market.status}</small>
      </div>
      <div className="quoteTabs">{panels.map(([title,count])=>
        <button key={title} aria-expanded={panel===title} onClick={()=>expand(panel===title?'':title)}>{title}<small>{count}</small></button>)}</div>
      <div hidden={panel!=='机会石白装'}>
        <ChancePanel filter={filter} market={market} job={white} prefs={prefs.white}
          simulate={drop=>{select(drop);open('模拟掉落')}}/>
      </div>
      <div hidden={panel!=='传奇'}>
        <UniquePanel prefs={{...prefs.unique,enabled:market.enabled}} change={patch=>change({unique:{...prefs.unique,...patch}})}
          market={market} grades={filter.grades} simulate={base=>{select(baseDrop(base,'传奇',level));open('模拟掉落')}}/>
      </div>
      <div hidden={panel!=='白装基底'}>
        <WhitePanel market={market} filter={filter} prefs={prefs.white} change={patch=>change({white:{...prefs.white,...patch}})}
          watch={base=>toggle('watch',base)}
          job={white} supplement={()=>white.run(filter.candidates,exportFilter)} skip={()=>{white.cancel();exportFilter()}} simulate={drop=>{select(drop);open('模拟掉落')}}/>
      </div>
      <div hidden={panel!=='全站行情'}>
        {panel==='全站行情'&&<PriceOptions filter={filter} prefs={prefs} change={change} market={market} simulate={drop=>{select(drop);open('模拟掉落')}}/>}
      </div>
    </section>
    <div className="filterGrid">
      <section className="filterTargets">
        <nav><h2>{replace?'当前 BD':'只看价值'}</h2><small>{build.level?build.level+' 级':'等级未设'} · {build.stage==='未设置'?'剧情未设':build.stage} · {replace?'武器组 '+build.mode:'自动换装已关'}</small></nav>
        <div className="filterProfile">
          {replace?<><SetOptions build={build} prefs={prefs} change={change}/>
          <small>力量 {build.attrs.str}　敏捷 {build.attrs.dex}　智慧 {build.attrs.int}</small>
          <div className="filterResists">{build.resistances.map(r=><span key={r.element} title={'差 '+r.gap+'%'}>{r.element} {r.value}%</span>)}</div>
          {build.notes.map(s=><small key={s}>{s}</small>)}</>:<>
            <small>只看价值 · 点击下方候选模拟掉落，或在市集行情里搜索白装。</small>
          </>}
        </div>
        <div className="filterSearch">
          <div className="filterLine"><h2>手动关注 · {watched.length}</h2><small>{preset==='开荒'?'忽略物等门槛':'装备基底按最高阶词缀筛选'}</small></div>
          <input type="search" placeholder="搜索基底，如黄玉戒指、单手剑、Wand" aria-label="搜索关注基底"
            value={query} onChange={e=>search(e.target.value)}/>
          {query.trim()&&<div className="filterMatches">
            {!matches.length&&<small>目录中没有匹配的基底，请换用类别或英文名。</small>}
            {matches.map(b=><div className="filterLine" key={b.en}>
              <button className="filterName" onClick={()=>test(b)}>{b.name}<small>{b.en} · {requirement(b)}</small>
                {baseSummary(b)&&<small>{baseSummary(b)}</small>}</button>
              <button aria-pressed={watched.includes(b)} onClick={()=>toggle('watch',b)}>{watched.includes(b)?'取消关注':'＋ 关注'}</button>
            </div>)}
          </div>}
          {!!watched.length&&<div className="filterPins">{watched.map(b=><button title={b.en} key={b.en} onClick={()=>toggle('watch',b)}>
            {b.name}{filter.thresholds.get(b.en)?.tier&&' · 白装物等 ≥ '+filter.craftLevel(b)} ×</button>)}</div>}
        </div>
        {replace?<><nav><h2>自动推荐 · {filter.targets.length}</h2><small>点名称模拟，取消勾选可移除推荐</small></nav>
        <small>同类攻击武器优先基础总秒伤，同型防具按各项基础防御占同类最高值的比例之和排序。白装面板未计品质、词缀、暴击收益和装填耗时。</small>
        <div className="filterList">
          {suggestions.map(({base:b,reason})=><div className="filterLine" key={b.en}>
            <input type="checkbox" aria-label={'推荐'+b.name} disabled={watched.includes(b)}
              checked={watched.includes(b)||!prefs.skip.includes(b.en)} onChange={()=>toggle('skip',b)}/>
            <button className="filterName" title={b.en+' · '+requirement(b)} onClick={()=>test(b)}>
              {b.name} <small>{reason}</small>
            </button>
            <small>{watched.includes(b)?'已关注':filter.thresholds.get(b.en)?.tier?
              '白装 ≥ '+filter.craftLevel(b)+' · 蓝黄 ≥ '+filter.thresholds.get(b.en)!.minLevel:'需求 '+b.level+' 级'}</small>
          </div>)}
          {!suggestions.length&&<div className="filterEmpty">暂无自动推荐。请切换到已配置的方案，或搜索上方基底手动关注。</div>}
        </div></>:<ValueTargets filter={filter} simulate={drop=>{select(drop);open('模拟掉落')}}/>}
      </section>
      <section className="filterPreview">
        <nav><h2>掉落预览</h2>
          <div className="filterSwitch">{tabs.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>{open(t);select(undefined)}}>{t}</button>)}</div>
        </nav>
        {tab==='规则文件'?<pre className="filterCode">{filter.text}</pre>:
          <Preview filter={filter} library={library} level={level} replay={tab==='装备库回放'} selected={selected} select={select} watch={b=>toggle('watch',b)} job={white}/>}
        <footer>
          <div>只按掉落时可见的信息判断。移除推荐后，稀有装备仍可能命中通用规则。鉴定后请到「装备评估」核对收益。</div>
          <details><summary>如何加载过滤器</summary>
            导出后，从游戏设置中的物品过滤器入口打开目录，将新文件放入目录，刷新并选中它。请保留旧文件，若加载报错可切回。
            <div>基底采用英文内部名，国服加载效果待实测。过滤设置随各自方案保存。</div>
          </details>
        </footer>
      </section>
    </div>
  </div>
}
