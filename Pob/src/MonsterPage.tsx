import {useContext,useMemo,useState} from 'react'
import {encounter} from './encounter'
import type {Library} from './plans'
import {character,round} from './character'
import {battle,effectiveResist} from './battle'
import {enemy,ids,mod,type Profile} from './battleRules'
import {NumberField,Scenario,Settings} from './BattlePanel'
import {skills,type Link} from './gems'
import {partsOf} from './mechanics'
import {bosses,bossName,damageTypes,fields,grades,models,monsterDefaults,monsterFields,
  preset,resKeys,type Field} from './monster'
import {equipmentGains,trialGains,type Gain} from './monsterGains'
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

function TargetControls({p,target:t}:{p:Profile,target:Target}){
  const {c,change,saved}=useContext(Scenario)
  const overrides=fields.filter(k=>c[k]!=null)
  const exposed=c.exposeFire||c.exposeCold||c.exposeLightning
  const check=(key:'moving'|'broken'|'exposeFire'|'exposeCold'|'exposeLightning',label:string)=>
    <label><input type="checkbox" checked={c[key]} onChange={e=>change({...c,[key]:e.target.checked})}/>{label}</label>
  function useModel(model:string,grade=0){
    change({...c,...preset(model,grade),distance:c.distance,targets:c.targets,moving:c.moving})
  }
  return <section className="targetControls">
    <nav><h2>目标怪物</h2><button onClick={()=>change({...c,...monsterDefaults})}>恢复默认</button></nav>
    <div className="targetPicker">
      <div className="monsterPresets">{models.map((name,i)=>{
        const key=i===4?'map':i===5?'pinnacle':''
        return <button key={name} aria-pressed={c.model===key&&c.grade===Math.min(3,i)}
          onClick={()=>useModel(key,i)}>{name}</button>
      })}</div>
      <select aria-label="指定首领" value={t.boss?.key??''} onChange={e=>useModel(e.target.value)}>
        <option value="">选择具名首领与形态…</option>
        {['剧情','地图','巅峰'].map(stage=><optgroup key={stage} label={stage}>
          {bosses.filter(b=>b.stage===stage).map(b=><option key={b.key} value={b.key}>{stage} · {bossName(b)}　Lv.{b.level}</option>)}
        </optgroup>)}
      </select>
      <div className="monsterHint">
        <span>{c.level!=null?'已手动指定等级 · 自动值 '+t.suggested.level:t.boss?'按首领资料定级':c.model?'按通用首领预设定级':'跟随角色 Lv.'+p.loadout.level+'，最高 85 级'}</span>
        <a className="dbLink" href={db+(t.boss?.page??'Monster')} target="_blank" rel="noreferrer">资料 ↗</a>
      </div>
    </div>
    <div className="monsterSub"><h4>基础与防御</h4>{overrides.length?
      <button onClick={()=>change({...c,...Object.fromEntries(fields.map(k=>[k,null]))})}>全部自动 · {overrides.length} 项手填</button>:<small>直接输入可覆盖</small>}</div>
    <div className="monsterFields">{fields.map(k=><AutoField key={k} field={k} target={t}/>)}</div>
    <div className="encounter">
      <div className="battleFields">
        <NumberField k="targets" title="目标数" min={1} max={100}/>
        <NumberField k="distance" title="距离（米）" min={0} max={100} step={0.1}/>
      </div>
      <div className="monsterChecks">{check('broken','护甲完全粉碎')}{check('moving','移动或恶性流血')}</div>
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
    <footer>{saved?'怪物设置自动保存在本浏览器，所有方案共用。':'浏览器未能保存，本次设置只在当前页面生效。'}换怪会清除手填防御与减益，保留距离、数量和移动状态。</footer>
  </section>
}

function DamageSummary({sim,target:t,p}:{sim:Result,target:Target,p:Profile}){
  const {c}=useContext(Scenario)
  const adjustments=[
    ['对稀有或传奇击中伤害%',c.grade>=2],['对稀有或传奇攻击伤害%',c.grade>=2&&sim.base?.hit.attack],
    ['对稀有或传奇伤害总增%',c.grade>=2],['对传奇击中伤害%',c.grade===3],['对传奇暴击伤害加成%',c.grade===3]
  ] as const
  return <div className="monsterDamage">
    <div className="monsterNumbers">
      <span>主目标秒伤<strong>{fmt(round(sim.total))}</strong></span>
      <span>命中几率<strong>{fmt(100*sim.accuracy)}%</strong></span>
      <span>击杀折算<strong>{seconds(sim.ttk)}</strong></span>
    </div>
    <div className="damageStack">{[...sim.byType,{element:'点燃',direct:sim.ignite},{element:'流血',direct:sim.bleed}].map(({element,direct})=>
      direct>0&&<i key={element} className={'type'+element} style={{width:100*direct/sim.total+'%'}} title={element+' '+fmt(direct)}/>)}</div>
    <div className="damageGrid">
      <small>直击</small><small>减免前</small><small>穿透后抗性</small><small>实战秒伤</small>
      {sim.byType.map(({element,raw,direct,pens})=><div key={element}>
        <span><i className={'type'+element}/>{element}</span><span>{fmt(raw)}</span>
        <span>{element==='物理'?'护甲 '+fmt(t.armour):[...new Set(pens.map(n=>fmt(effectiveResist(t,element,n,sim.exposures))))].join(' / ')+'%'}</span>
        <strong>{fmt(direct)}</strong>
      </div>)}
      {sim.ignite>0&&<div><span><i className="type点燃"/>点燃</span><span>持续</span><span>{fmt(effectiveResist(t,'火焰',0,sim.exposures))}%</span><strong>{fmt(sim.ignite)}</strong></div>}
      {sim.bleed>0&&<div><span><i className="type流血"/>流血</span><span>持续</span><span>无视护甲</span><strong>{fmt(sim.bleed)}</strong></div>}
    </div>
    {sim.byType.map(r=>r.pens.some(Boolean)&&<small key={r.element}>{r.element}穿透 {r.pens.join(' / ')}%（仅击中，默认最低穿至 0%）</small>)}
    {sim.exposures.map(e=><small key={e.element}>{e.element}曝露辅助 · 预计覆盖 {fmt(e.uptime*100)}%，上表抗性按覆盖率折算。</small>)}
    {adjustments.map(([key,on])=>!!mod(p,key)&&<small key={key}>{key.slice(0,-1)} +{mod(p,key)}% · {on?'已计入':'条件未满足'}</small>)}
    <small>减免前按命中后的直击计算。实战列含感电等增伤。击杀时间按持续输出折算，未模拟起手、走位、转阶段与护盾回复。</small>
    {!!sim.base?.hit.ignored.length&&<small className="unknown">辅助未完整计入　{sim.base.hit.ignored.join('、')}</small>}
  </div>
}

function GainTable({rows}:{rows:Gain[]}){
  const max=Math.max(0.001,...rows.map(r=>Math.abs(r.delta)))
  return <div className="gainTable">
    <div><small>词条</small><small>秒伤差</small><small>提升</small></div>
    {rows.map((r,i)=><div key={i} className={round(r.delta)>0?'higher':round(r.delta)<0?'lower':''}>
      <span>{r.label}{r.local&&' *'}<i style={{width:Math.abs(r.delta)/max*100+'%'}}/></span>
      <strong>{signed(r.delta)}</strong><span>{r.percent==null?'—':signed(r.percent)+'%'}</span>
    </div>)}
  </div>
}

function Gains({library,p,g,sim,choice}:{library:Library,p:Profile,g:Link,sim:Result,choice:number}){
  const {c}=useContext(Scenario)
  const [trial,switchTab]=useState(false),[amount,set]=useState('10')
  const value=Number(amount)
  const {rows,skipped}=useMemo(()=>{
    if(!trial)return equipmentGains(library,g,p,c,choice,sim)
    const valid=Number.isInteger(value)&&value>0&&value<=1000
    return {rows:valid?trialGains(g,p,c,choice,sim,value):[],skipped:[]}
  },[trial,library,g,p,c,choice,sim,value])
  return <section className="monsterGains">
    <nav><h2>词条收益</h2><div className="gainTabs">
      <button aria-pressed={!trial} onClick={()=>switchTab(false)}>已装备</button>
      <button aria-pressed={trial} onClick={()=>switchTab(true)}>试加词条</button>
    </div></nav>
    <div className="gainIntro"><strong>{skills.get(g.id)!.name}</strong> · {sim.total.toFixed(2)} 秒伤
      {trial?<><label>试加数值<input type="number" min={1} max={1000} value={amount} onChange={e=>set(e.target.value)}/></label>
        <small>逐行试加，和当前秒伤比较。技能等级固定加 1，固定命中取输入的 10 倍。点伤和百分比的词缀取值范围不同。</small></>:
        <small>每次只移除一行，用当前秒伤减去移除后的秒伤。提升以移除后的值为基准，各行不能相加。</small>}
    </div>
    {rows.length?<GainTable rows={rows}/>:<footer>{trial?'请输入 1 至 1000 的整数。':'没有可逐条计算的装备属性。可切换到「试加词条」比较提升。'}</footer>}
    {!!skipped.length&&<details><summary>未能单独折算 · {skipped.length} 条</summary>
      {skipped.map((s,i)=><small key={i}>{s}</small>)}</details>}
    <footer>{rows.some(r=>r.local)&&<>* 由成品武器反推，存在取整误差。<br/></>}只比较当前模型的主目标伤害。命中已满、抗性为零或魔力受限时，相关词条可能没有收益。防御、掉落与其他未支持效果未参与排名。</footer>
  </section>
}

export function MonsterPage({library,showSkill}:{library:Library,showSkill:(index:number)=>void}){
  const {c,group,choice,select,notice}=useContext(Scenario)
  const p=useMemo(()=>character(library),[library])
  const t=enemy(p,c)
  const report=useMemo(()=>encounter(p,c,group,choice),[p,c,group,choice])
  const {results,active}=report
  const peak=Math.max(0.01,...results.map(r=>r.sim.total))
  const parts=useMemo(()=>active?partsOf(active.g.id).map((part,i)=>({
    ...part,available:i===active.selected||!!battle(active.g,p,c,i).base
  })):[],[active,p,c])
  const excluded=p.loadout.groups.filter(g=>g.enabled&&!results.some(r=>r.g===g))
  return <div className="monsterPage">
    <TargetControls p={p} target={t}/>
    <section className="monsterReport">
      <nav><h2>实战估算</h2><small>{c.seconds} 秒 · {c.targets} 个目标 · {c.distance} 米</small></nav>
      <div className="monsterBanner">
        <div><strong>{t.name}</strong><span>{grades[t.grade]} · Lv.{t.level}</span></div>
        <small>生命 {fmt(t.life)}{t.shield?' + '+fmt(t.shield)+' 护盾':''}　护甲 {fmt(t.armour)}　闪避 {fmt(t.evasion)}</small>
        <div className="resStrip">{damageTypes.map((el,i)=><span key={el} className={resKeys[i]}>{el} {fmt(t.resist[el])}%</span>)}</div>
        {c.broken&&<small>护甲完全粉碎 · 受到的物理击中伤害提高 25%</small>}
        {!!(c.extraPhysical||c.lessDamage)&&<small>额外物理减免 {c.extraPhysical}% · 承伤总降 {c.lessDamage}%</small>}
      </div>
      {(notice||report.notice)&&<footer role="status">{notice||report.notice}</footer>}
      {active?<><div className="monsterSub"><h4>选择输出技能</h4><small>主目标秒伤 · 分别计算</small></div>
        <div className="rotationList">{results.map(({g,index,sim})=><button key={index} aria-pressed={g===active.g}
          onClick={()=>select(g,g===active.g?active.selected:0)}>
          <span>{skills.get(g.id)!.name}{results.some(r=>r.g!==g&&r.g.id===g.id)&&' · 第 '+(index+1)+' 组'}</span><i><i style={{width:100*sim.total/peak+'%'}}/></i><strong>{sim.total.toFixed(2)}</strong>
        </button>)}</div>
        <div className="monsterSub"><h4>{skills.get(active.g.id)!.name}</h4>
          {parts.length>1&&<select aria-label="实战技能形态" value={active.selected} onChange={e=>select(active.g,+e.target.value)}>
            {parts.map((part,i)=><option value={i} key={i} disabled={!part.available}>{part.name}</option>)}
          </select>}
          <button onClick={()=>{select(active.g,active.selected);showSkill(active.index)}}>技能详情 →</button>
        </div>
        <DamageSummary p={p} sim={active.sim} target={t}/>
        <div className="battleBox">
          {[ids.earth,ids.charged,ids.sand,ids.blood].includes(active.g.id)&&<small>按完整循环估算。段数和触发取决于下方条件，充能挥砍非基本形态按就绪循环。</small>}
          <Settings p={p} g={active.g}/>
        </div>
      </>:<footer>未找到可计算循环的已启用技能。请确认已装备相应武器并启用伤害技能。<br/><button onClick={()=>showSkill(0)}>前往技能 →</button></footer>}
      {!!excluded.length&&<footer>未列出独立循环的技能　{excluded.map(g=>skills.get(g.id)!.name).join('、')}</footer>}
      <details className="monsterSources">
        <summary>模型依据与局限</summary>
        <small>参考 <a href={db+'Monster'} target="_blank" rel="noreferrer">PoE2DB 怪物表</a> 和 <a href="https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/blob/868135ae474ee4014a32e3bd6a4a1d7a6e1ad4e9/src/Modules/ConfigOptions.lua" target="_blank" rel="noreferrer">社区 PoB</a>，未经国服实测。指定等级是怪物等级，未额外叠加区域等级。</small>
        <small>自动值按等级与形态计算。{grades[c.grade]}生命 +{t.lifeMore}%，晕眩和冻结阈值 +{t.poiseMore}%{t.poiseMult!==1?'，再乘首领参考倍率 '+t.poiseMult:''}，曝露效果 {t.exposureMore}%。异常阈值单独取等级表。</small>
        <small>普通至传奇通用模板按基础威力 1、零抗性。地图和巅峰模板分别假设三元素抗性 30% 和 50%，具名首领取其形态数据。生命与护盾是单阶段参考值，不包含地图、组队及隐藏修正。</small>
      </details>
    </section>
    {active?<Gains library={library} p={p} g={active.g} sim={active.sim} choice={active.selected}/>:<section><nav><h2>词条收益</h2></nav>
      <footer>选择有输出技能的方案后，可查看已装备词条的贡献，或试加伤害、攻速和穿透等属性。</footer></section>}
  </div>
}
