import {useContext,useMemo,useState} from 'react'
import {SectionLinks} from './SectionLinks'
import {encounter} from './encounter'
import type {Library} from './plans'
import {character,round} from './character'
import {battle,effectiveResist} from './battle'
import {sceneDefaults,enemy,ids,mod,skillProfile,type Profile} from './battleRules'
import {weaponLabel} from './equipment'
import {simulateCombo} from './combo'
import {utility} from './comboSteps'
import {ComboEditor,ComboPanel,OutputModes} from './ComboPanel'
import {OutputWeight,useRating} from './GlobalRating'
import {CombatControls} from './SkillConditions'
import {areaText} from './output'
import {MinionSummary,NumberField,Scenario,Settings} from './BattlePanel'
import {skills,type Link} from './gems'
import {minionAttack,partsOf} from './mechanics'
import {bosses,bossName,damageTypes,fields,grades,levelBoss,mappingTargets,models,monsterFields,
  preset,resKeys,scenes,type Field} from './monster'
import {equipmentGains,gainSource,trialGains,type Gain} from './monsterGains'
import './monster.css'

type Target=ReturnType<typeof enemy>
type Result=ReturnType<typeof battle>
const fmt=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:2})
const seconds=(t:number|null)=>t==null?'—':t<0.01?'<0.01 秒':t>=60?fmt(t/60)+' 分':fmt(t)+' 秒'
const signed=(n:number)=>(round(n)>0?'+':'')+fmt(round(n))
const db='https://poe2db.tw/cn/'

function AutoField({field:k,target}:{field:Field,target:Target}){
  const {c,change}=useContext(Scenario)
  const [draft,edit]=useState<string>()
  const [title,min,max]=monsterFields[k],manual=c[k]!=null
  const valid=(n:number)=>Number.isFinite(n)&&n>=min&&n<=max
  return <div className={'monsterField '+k+(manual?' custom':'')}>
    <label>{title}
      <input type="number" aria-label={title} min={min} max={max} step={k==='power'?0.1:1}
        value={draft??c[k]??target.suggested[k]} onFocus={e=>e.target.select()}
        onChange={e=>{
          const value=e.target.value,n=e.target.valueAsNumber
          edit(value)
          if(!value)change({...c,[k]:null})
          else if(valid(n))change({...c,[k]:k==='power'?n:Math.round(n)})
        }}
        onBlur={e=>{
          const n=e.target.valueAsNumber
          if(draft&&Number.isFinite(n)&&!valid(n))change({...c,[k]:Math.min(max,Math.max(min,n))})
          edit(undefined)
        }}/>
    </label>
    {manual?<button title={'恢复自动值 '+target.suggested[k]} aria-label={title+'恢复自动'} onClick={()=>change({...c,[k]:null})}>↺</button>:<small>自动</small>}
  </div>
}

function TargetControls({p,target:t,active,choice}:{p:Profile,target:Target,active?:Link,choice?:number}){
  const {c,change,saved,scene,combo}=useContext(Scenario)
  const mapping=scene==='mapping'
  const overrides=fields.filter(k=>c[k]!=null)
  const exposed=c.exposeFire||c.exposeCold||c.exposeLightning
  const check=(key:'electrocuted'|'moving'|'broken'|'exposeFire'|'exposeCold'|'exposeLightning',label:string)=>
    <label><input type="checkbox" checked={c[key]} onChange={e=>change({...c,[key]:e.target.checked})}/>{label}</label>
  function useModel(model:string){
    change({...c,...preset(model,3),distance:c.distance,moving:c.moving})
  }
  return <section className="targetControls">
    <nav><h2>{scenes[scene]}设置</h2><button title="重置当前场景的战斗条件" onClick={()=>change({...sceneDefaults(scene)})}>恢复默认</button></nav>
    <div className="targetPicker">
      {mapping?<>
        <div className="monsterPresets">{models.slice(0,3).map((name,i)=>
          <button key={name} aria-pressed={c.grade===i}
            onClick={()=>change({...c,...preset('',i),targets:c.targets,distance:c.distance,moving:c.moving})}>{name}</button>)}</div>
        <div className="battleFields">
          <NumberField k="targets" title="每次命中单位数" min={1} max={100} initial={mappingTargets}/>
          {combo.enabled&&<NumberField k="kills" title="期间击败数" min={0} max={10000}/>}
        </div>
        <small>含主目标，填 1–100。投射物重叠和命中段数另算。击败数需单独设置。</small>
      </>:<>
      <div className="monsterPresets">{[levelBoss,models[4],models[5]].map((name,i)=>{
        const key=['','map','pinnacle'][i]
        return <button key={name} aria-pressed={c.model===key}
          onClick={()=>useModel(key)}>{name}</button>
      })}</div>
      <select aria-label="指定首领" value={t.boss?.key??''} onChange={e=>useModel(e.target.value)}>
        <option value="">选择具名首领与形态…</option>
        {['剧情','地图','巅峰'].map(stage=><optgroup key={stage} label={stage}>
          {bosses.filter(b=>b.stage===stage).map(b=><option key={b.key} value={b.key}>{stage} · {bossName(b)}　Lv.{b.level}</option>)}
        </optgroup>)}
      </select>
      </>}
      <div className="monsterHint">
        <span>{c.level!=null?'已手动指定等级 · 自动值 '+t.suggested.level:t.boss?'按首领资料定级':c.model?'按通用首领预设定级':'跟随角色 Lv.'+p.loadout.level+'，最高 85 级'}</span>
        <a className="dbLink" href={db+(t.boss?.page??'Monster')} target="_blank" rel="noreferrer">资料 ↗</a>
      </div>
    </div>
    <CombatControls p={p} active={active} choice={choice}/>
    <details className="advancedTarget"><summary>{mapping?'怪物':'首领'}防御与减益{overrides.length>0&&' · '+overrides.length+' 项手填'}</summary>
    <div className="monsterSub"><h4>基础与防御</h4>{overrides.length?
      <button onClick={()=>change({...c,...Object.fromEntries(fields.map(k=>[k,null]))})}>全部自动 · {overrides.length} 项手填</button>:<small>直接输入可覆盖</small>}</div>
    <div className="monsterFields">{fields.map(k=><AutoField key={k} field={k} target={t}/>)}</div>
    <div className="encounter">
      <div className="battleFields">
        <NumberField k="distance" title="距离（米）" min={0} max={100} step={0.1}/>
      </div>
      <div className="monsterChecks">{check('broken','护甲完全粉碎')}{check('moving','移动或恶性流血')}{check('electrocuted','假设目标始终被你触电')}</div>
      <div className="monsterChecks">{check('exposeFire','火焰曝露')}{check('exposeCold','冰霜曝露')}{check('exposeLightning','闪电曝露')}</div>
      {(c.disableAutoExposure||p.loadout.groups.some(g=>g.supports.some(id=>/^Support(Fire|Cold|Lightning)ExposurePlayer$/.test(id))))&&
        <div className="monsterChecks"><label><input type="checkbox" checked={!c.disableAutoExposure}
          onChange={e=>change({...c,disableAutoExposure:!e.target.checked})}/>自动估算已连接的曝露辅助</label><small>手动勾选表示常驻，同类曝露取较强值。</small></div>}
      {exposed&&<div className="battleFields"><NumberField k="exposure" title="曝露幅度 %" min={0} max={100}/><small>实际减抗 {t.exposure}%</small></div>}
      <details open={c.extraPhysical>0||c.lessDamage>0||undefined}>
        <summary>额外减伤与地图词缀</summary>
        <div className="battleFields">
          <NumberField k="extraPhysical" title="额外物理减免 %" min={0} max={75}/>
          <NumberField k="lessDamage" title="承伤总降 %" min={0} max={100}/>
        </div>
        <small>地图附加抗性可直接填入上方总值，先扣曝露再按 75% 封顶。物理总减免上限 75%。</small>
      </details>
    </div>
    </details>
    <footer>{saved?'两种场景分别保存战斗条件，当前存档的所有方案共用。':'浏览器未能保存，本次设置只在当前页面生效。'}切换目标会重置防御与减益。</footer>
  </section>
}

function DamageSummary({sim,target:t,p}:{sim:Result,target:Target,p:Profile}){
  const {c}=useContext(Scenario)
  const adjustments=[
    ['对稀有或传奇击中伤害%',c.grade>=2],['对稀有或传奇攻击伤害%',c.grade>=2&&sim.base?.hit.attack],
    ['对稀有或传奇伤害总增%',c.grade>=2],['对传奇击中伤害%',c.grade===3],['对传奇暴击伤害加成%',c.grade===3]
  ] as const
  return <div className="monsterDamage">
    <small>主目标命中几率 {fmt(100*sim.accuracy)}% · 击杀折算 {seconds(sim.ttk)}</small>
    <div className="damageStack">{[...sim.byType,{element:'点燃',direct:sim.ignite},{element:'流血',direct:sim.bleed},{element:'中毒',direct:sim.poison},{element:'腐化之血',direct:sim.corrupted}].map(({element,direct})=>
      direct>0&&<i key={element} className={'type'+element} style={{width:100*direct/sim.mainDps+'%'}} title={element+' '+fmt(direct)}/>)}</div>
    <div className="damageGrid">
      <small>直击</small><small>减免前</small><small>穿透后抗性</small><small>实战秒伤</small>
      {sim.byType.map(({element,raw,direct,pens})=><div key={element}>
        <span><i className={'type'+element}/>{element}</span><span>{fmt(raw)}</span>
        <span>{element==='物理'?'护甲 '+fmt(t.armour):[...new Set(pens.map(n=>fmt(effectiveResist(t,element,n,sim.exposures))))].join(' / ')+'%'}</span>
        <strong>{fmt(direct)}</strong>
      </div>)}
      {sim.ignite>0&&<div><span><i className="type点燃"/>点燃</span><span>持续</span><span>{fmt(effectiveResist(t,'火焰',0,sim.exposures))}%</span><strong>{fmt(sim.ignite)}</strong></div>}
      {sim.poison>0&&<div><span><i className="type中毒"/>中毒</span><span>持续</span><span>{fmt(t.resist.混沌)}%</span><strong>{fmt(sim.poison)}</strong></div>}
      {sim.bleed>0&&<div><span><i className="type流血"/>流血</span><span>持续</span><span>无视护甲</span><strong>{fmt(sim.bleed)}</strong></div>}
      {sim.corrupted>0&&<div><span><i className="type腐化之血"/>腐化之血</span><span>后续伤害</span><span>额外生命损失</span><strong>{fmt(sim.corrupted)}</strong></div>}
    </div>
    {sim.byType.map(r=>r.pens.some(Boolean)&&<small key={r.element}>{r.element}穿透 {r.pens.join(' / ')}%（仅击中，默认最低穿至 0%）</small>)}
    {sim.exposures.map(e=><small key={e.element}>{e.element}曝露辅助 · 预计覆盖 {fmt(e.uptime*100)}%，上表抗性按覆盖率折算。</small>)}
    {adjustments.map(([key,on])=>!!mod(p,key)&&<small key={key}>{key.slice(0,-1)} +{mod(p,key)}% · {on?'已计入':'条件未满足'}</small>)}
    <small>减免前按命中后的直击计算。实战列含感电等增伤。击杀时间计入起手换组耗时，其余按持续输出折算，未模拟走位、转阶段与护盾回复。</small>
    {!!sim.base?.hit.ignored.length&&<small className="unknown">辅助未完整计入　{sim.base.hit.ignored.join('、')}</small>}
  </div>
}

function GainTable({rows}:{rows:Gain[]}){
  const max=Math.max(0.001,...rows.map(r=>Math.abs(r.output??0)))
  const pct=(v:number|null)=>v==null?'—':signed(v)+'%'
  return <div className="gainTable">
    <div><small>词条</small><small>范围</small><small>秒伤</small><small>综合输出</small></div>
    {rows.map((r,i)=><div key={i} className={round(r.output??0)>0?'higher':round(r.output??0)<0?'lower':''}>
      <span>{r.label}{r.local&&' *'}<i style={{width:Math.abs(r.output??0)/max*100+'%'}}/></span>
      <span>{pct(r.area)}</span><span title={'秒伤差 '+signed(r.delta)}>{pct(r.percent)}</span><strong>{pct(r.output)}</strong>
    </div>)}
  </div>
}

function Gains({library,p,g,sim,choice}:{library:Library,p:Profile,g:Link,sim:Result,choice:number}){
  const {c,combo}=useContext(Scenario)
  const {opts:{area:areaWeight}}=useRating()
  const [trial,switchTab]=useState(false),[amount,set]=useState('10')
  const value=Number(amount)
  const {rows,skipped}=useMemo(()=>{
    if(!trial)return equipmentGains(library,g,p,c,choice,sim,{areaWeight,combo})
    const valid=Number.isInteger(value)&&value>0&&value<=1000
    return {rows:valid?trialGains(g,p,c,choice,sim,value,{areaWeight,combo}):[],skipped:[]}
  },[trial,library,g,p,c,choice,sim,value,areaWeight,combo])
  return <section className="monsterGains">
    <nav><h2>词条收益</h2><div className="gainTabs">
      <button aria-pressed={!trial} onClick={()=>switchTab(false)}>已装备</button>
      <button aria-pressed={trial} onClick={()=>switchTab(true)}>试加词条</button>
    </div></nav>
    <div className="gainIntro"><strong>{combo.enabled?'技能连招':skills.get(g.id)!.name}</strong> · 按综合输出排序
      {trial?<><label>试加数值<input type="number" min={1} max={1000} value={amount} onChange={e=>set(e.target.value)}/></label>
        <small>每次试加一行，比较范围和秒伤。技能等级固定加 1，固定命中取输入的 10 倍。</small></>:
        <small>每次移除一行，以移除后的结果为基准计算该词条的贡献。各行不能相加。</small>}
    </div>
    {rows.length?<GainTable rows={rows}/>:<footer>{trial?'请输入 1 至 1000 的整数。':'没有可逐条计算的装备属性。可切换到「试加词条」比较提升。'}</footer>}
    {!!skipped.length&&<details><summary>未能单独折算 · {skipped.length} 条</summary>
      {skipped.map((s,i)=><small key={i}>{s}</small>)}</details>}
    <footer>{rows.some(r=>r.local)&&<>* 由成品武器反推，存在取整误差。<br/></>}只比较当前场景的技能范围和秒伤。悬停秒伤列可查看数值差。</footer>
  </section>
}

export function MonsterPage({library,showSkill}:{library:Library,showSkill:(index:number)=>void}){
  const {c,group,choice,select,notice,combo,scene,dpsLabel}=useContext(Scenario)
  const mapping=scene==='mapping'
  const {opts,setArea,failed}=useRating()
  const p=useMemo(()=>character(library),[library])
  const t=enemy(p,c)
  const report=useMemo(()=>encounter(p,c,group,choice,false,notice),[p,c,group,choice,notice])
  const {results,active}=report
  const cast=active?skillProfile(active.g,p,c):p
  const rotation=useMemo(()=>combo.enabled?simulateCombo(p,c,combo):undefined,[p,c,combo])
  const source=gainSource(report,rotation,p,c)
  const area=rotation?rotation.area:active?.sim.area??null
  const dps=rotation?rotation.dps:active?.sim.total
  const peak=Math.max(0.01,...results.map(r=>r.sim.total))
  const parts=useMemo(()=>active?partsOf(active.g.id).map((part,i)=>({
    ...part,available:i===active.selected||!!battle(active.g,p,c,i).base
  })):[],[active,p,c])
  const excluded=p.loadout.groups.filter(g=>g.enabled&&!(c.simple&&utility(g.id))&&!results.some(r=>r.g===g))
  return <>
    <SectionLinks sections={[[mapping?'刷图设置':'首领设置','.targetControls'],['输出估算','.monsterReport'],[rotation?'连招':'技能',rotation?'.monsterCombo':results.length?'.rotationList':'.monsterReport'],['词条收益','.monsterGains']]}/>
    <div className="monsterPage">
    <TargetControls p={rotation?p:cast} target={t} active={active?.g} choice={active?.selected}/>
    <section className="monsterReport">
      <nav><h2>输出估算</h2><OutputModes/></nav>
      <div className="monsterNumbers" aria-live="polite">
        <span>{dpsLabel}{mapping&&' · '+c.targets+' 个目标'}<strong>{dps?.toFixed(2)??'—'}</strong></span>
        <span>技能范围<strong>{areaText(area)}</strong></span>
      </div>
      {rotation?.cycle&&<div className="cycleSummary">
        <span>{c.rounds===1?'单轮伤害':'每轮平均伤害'} <b>{fmt(rotation.cycle.averageDamage)}</b></span>
        <span>{c.rounds===1?'总用时':'每轮平均用时'} <b>{fmt(rotation.cycle.averageSeconds)} 秒</b></span>
        {rotation.cycle.afterSeconds!=null&&<span style={{gridColumn:'1 / -1'}}>其中收招后自动结算 <b>{fmt(rotation.cycle.afterSeconds)} 秒</b></span>}
      </div>}
      {mapping&&<div className="rangeNote"><small>主目标秒伤 {(rotation?rotation.mainDps:active?.sim.mainDps)?.toFixed(2)??'—'} · 直击按各段命中数合计，持续伤害按同等覆盖估算，召唤物单独计一次。</small></div>}
      {active&&!rotation&&<MinionSummary total={active.sim.total} rows={active.sim.minions}/>}
      <div className="rangeNote"><small>{area==null?'暂无可计算的范围。':'以技能基础效果区域为 100%。'}
        {rotation?'连招按已完成的范围技能使用次数加权。':active?.sim.base?.range?.radius!=null?
          (active.sim.base.range.ground?'初始地面半径 ':'估算半径 ')+active.sim.base.range.radius+' 米。':''}</small></div>
      <div className="monsterSub"><h4>{scenes[scene]} · 输出权重</h4><button onClick={()=>setArea(50)}>均衡</button></div>
      <OutputWeight mapping={mapping} value={opts.area} change={setArea}/>
      {failed&&<footer role="alert">权重未保存，只在本次打开期间有效。</footer>}
      <div className="monsterBanner">
        <div><strong>{t.name}</strong><span>{grades[t.grade]} · Lv.{t.level}</span></div>
        <small>生命 {fmt(t.life)}{t.shield?' + '+fmt(t.shield)+' 护盾':''}　护甲 {fmt(t.armour)}　闪避 {fmt(t.evasion)}</small>
        <div className="resStrip">{damageTypes.map((el,i)=><span key={el} className={resKeys[i]}>{el} {fmt(t.resist[el])}%</span>)}</div>
        {c.broken&&<small>护甲完全粉碎 · 受到的物理击中伤害提高 25%</small>}
        {!!(c.extraPhysical||c.lessDamage)&&<small>额外物理减免 {c.extraPhysical}% · 承伤总降 {c.lessDamage}%</small>}
      </div>
      {rotation?<div className="monsterCombo">
        <div className="monsterSub"><h4>{rotation.rows.filter(r=>r.enabled).map(r=>r.mixed?r.name+' 多组':r.mode?r.name+' '+weaponLabel(r.mode):r.name).join(' → ')}</h4><small>{c.rounds} 轮{!rotation.error&&' · '+fmt(rotation.seconds)+' 秒'}</small></div>
        {rotation.error&&<footer role="alert">{rotation.error}</footer>}
        <div className="comboPanel" role="group" aria-label="技能连招设置"><ComboEditor groups={p.loadout.groups} sets={p.sets}/></div>
        {!rotation.error&&<ComboPanel before={rotation} compact/>}
      </div>:results.length?<>{(notice||report.notice)&&<footer role="status">{notice||report.notice}</footer>}
        <div className="monsterSub"><h4>选择输出技能</h4><small>{c.seconds} 秒 · {dpsLabel}</small></div>
        <div className="rotationList">{results.map(({g,index,sim})=><button key={index} aria-pressed={g===active?.g}
          onClick={()=>select(g,active&&g===active.g?active.selected:0)}>
          <span>{skills.get(g.id)!.name}{sim.minions.length>0&&(minionAttack(g.id)?sim.minions.length>1?' · 召唤合计':'':' + 召唤物')}{g.weaponSet&&' · 仅 '+weaponLabel(g.weaponSet)}{results.some(r=>r.g!==g&&r.g.id===g.id)&&' · 第 '+(index+1)+' 组'}</span><i><i style={{width:100*sim.total/peak+'%'}}/></i><strong>{sim.total.toFixed(2)}</strong>
        </button>)}</div>
        {active&&<><div className="monsterSub"><h4>{skills.get(active.g.id)!.name}</h4>
          {parts.length>1&&<select aria-label="实战技能形态" value={active.selected} onChange={e=>select(active.g,+e.target.value)}>
            {parts.map((part,i)=><option value={i} key={i} disabled={!part.available}>{part.name}</option>)}
          </select>}
          <button onClick={()=>{select(active.g,active.selected);showSkill(active.index)}}>技能详情 →</button>
        </div>
        {active.g.weaponSet&&<small>武器组 {active.sim.mode} 施放 · 起手切换耗时 {active.sim.swapTime} 秒</small>}
        <details><summary>{mapping&&'主目标'}伤害构成与减免</summary><DamageSummary p={cast} sim={active.sim} target={t}/></details>
        <div className="battleBox">
          {[ids.earth,ids.charged,ids.sand,ids.blood].includes(active.g.id)&&<small>按完整循环估算。段数和触发取决于下方条件，充能挥砍非基本形态按就绪循环。</small>}
          <Settings p={cast} g={active.g}/>
        </div></>}
      </>:<footer>{report.notice||'未找到可计算循环的已启用技能。请确认已装备相应武器并启用伤害技能。'}<br/><button onClick={()=>showSkill(0)}>前往技能 →</button></footer>}
      {!rotation&&!!excluded.length&&<footer>未列出独立循环的技能　{excluded.map(g=>skills.get(g.id)!.name).join('、')}</footer>}
      <details className="monsterSources">
        <summary>模型依据与局限</summary>
        <small>参考 <a href={db+'Monster'} target="_blank" rel="noreferrer">PoE2DB 怪物表</a> 和 <a href="https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Modules/ConfigOptions.lua" target="_blank" rel="noreferrer">社区 PoB</a>，未经国服实测。指定等级是怪物等级，未额外叠加区域等级。</small>
        <small>自动值按等级与形态计算。{grades[c.grade]}生命 +{t.lifeMore}%，晕眩和冻结阈值 +{t.poiseMore}%{t.poiseMult!==1?'，再乘首领参考倍率 '+t.poiseMult:''}，曝露效果 {t.exposureMore}%。异常阈值单独取等级表。</small>
        {!mapping&&<small>同级首领按传奇稀有度、零抗性。地图和巅峰首领分别假设三元素抗性 30% 和 50%，具名首领取其形态数据。生命与护盾是单阶段参考值，不包含地图、组队及隐藏修正。</small>}
        <small>范围衡量相对自身基础的效果区域，不能直接比较不同技能的覆盖大小。未折算投射物飞行、连锁距离、打击距离和敌人分布。</small>
      </details>
    </section>
    {source&&dps!=null?<Gains library={library} p={p} g={source.g} sim={source.sim} choice={source.selected}/>:<section className="monsterGains"><nav><h2>词条收益</h2></nav>
      <footer>选择有输出技能的方案后，可查看已装备词条的贡献，或试加伤害、攻速和穿透等属性。</footer></section>}
  </div></>
}
