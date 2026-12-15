import {useContext,useState} from 'react'
import {Scenario,NumberField} from './BattlePanel'
import {flagStats,ids,rageBonus,type Conditions,type Profile} from './battleRules'
import {canReserve,skills,type Link} from './gems'
import {round} from './character'
import {channel,resolveStep,utility} from './comboSteps'
import {partsOf} from './mechanics'
import './conditions.css'

function Switch({label,on,toggle}:{label:string,on:boolean,toggle:(v:boolean)=>void}){
  return <label className="effectSwitch"><input type="checkbox" role="switch" aria-label={label}
    checked={on} onChange={e=>toggle(e.target.checked)}/>{label}</label>
}

export function SkillConditions({p,g}:{p:Profile,g:Link}){
  const {c,change,combo,setCombo}=useContext(Scenario)
  const [open,show]=useState(false)
  const {id}=g
  if(!g.enabled)return null
  const name=skills.get(id)!.name
  const steps=combo.enabled?combo.steps.flatMap((step,i)=>
    step.enabled&&step.skill?.id===id&&resolveStep(p.loadout.groups,step).group===g?[i]:[]):[]
  const patch=(update:Partial<Conditions>)=>change({...c,...update})
  const flag=id===ids.banner?flagStats(g,p,c,0):null
  const attack=partsOf(id).some(part=>part.attack)
  const outside=combo.enabled&&!steps.length&&!utility(id)
  const field=(k:keyof Conditions,label:string,min:number,max:number,step=1)=>
    <NumberField k={k} title={label} min={min} max={max} step={step}/>
  const stepFlag=(i:number,k:'hold'|'frenzy',label:string)=>
    <Switch label={(steps.length>1?'第 '+(steps.indexOf(i)+1)+' 次 · ':'')+label} on={combo.steps[i][k]}
      toggle={on=>setCombo({...combo,steps:combo.steps.map((s,j)=>i===j?{...s,[k]:on}:s)})}/>
  const custom=!Object.values(ids).includes(id)
  const manual=!!(c[`more:${id}`]||c[`area:${id}`])
  const status=flag?c.banner===2?'全程光环':c.banner===1?'满荣耀放置':'关闭':
    id===ids.cry?c.intimidate?'已威吓':'关闭':id===ids.berserk?c.berserk?'开启':'关闭':
    manual?'手填增益':outside?'未编入连招':steps.length?'连招中':'单技能'
  return <div className="skillCondition">
    <div className="skillOption">
      {c.simple&&flag?<Switch label="战旗效果" on={c.banner===2} toggle={on=>patch({banner:on?2:0})}/>:
        c.simple&&id===ids.cry?<Switch label="威吓效果" on={c.intimidate} toggle={on=>patch({intimidate:on})}/>:
        id===ids.berserk?<Switch label="盛怒" on={c.berserk} toggle={on=>patch({berserk:on})}/>:<span>{name}</span>}
      <small>{utility(id)&&!c.simple&&combo.enabled?'按连招步骤':status}</small>
      <button aria-label={name+'设置'} aria-expanded={open} onClick={()=>show(!open)}>{open?'收起':'设置'}</button>
    </div>
    {p.spirit.left<0&&(flag||id===ids.berserk||manual&&canReserve(g))&&<small className="loss">精魂不足，{name}的增益未生效。</small>}
    {open&&<div className="skillFields">
      {flag&&<>
        <small>攻击伤害总增 {flag.damage}%，攻速提高 {flag.speed}%，命中值提高 {flag.accuracy}%。</small>
        {!c.simple&&<>
          {!combo.enabled&&<label>放置方式<select value={c.banner} onChange={e=>patch({banner:+e.target.value})}>
            <option value="0">不放置</option><option value="1">满荣耀放置</option><option value="2">已在光环内</option>
          </select></label>}
          {field('glory','起始荣耀',0,100)}
        </>}
      </>}
      {id===ids.cry&&(c.simple?<><small>开启时首领全程受到的伤害提高 10%。震波按强化过的近战动作占比估算，填 0 只计减益。</small>
        {field('empowered','震波强化占比 %',0,100)}</>:combo.enabled?<small>按连招步骤和冷却触发震波，战吼保留就绪。</small>:
        <><Switch label="联动威吓" on={c.intimidate} toggle={intimidate=>patch({intimidate})}/>
          {field('driver','每秒后续近战次数',0,1000,0.1)}</>)}
      {id===ids.berserk&&<small>按宝石等级与品质提高怒火效果。需要开启怒火且精魂充足，不计算生命流失。</small>}
      {channel(id)&&(combo.enabled?steps.map(i=><div key={i}>
        {stepFlag(i,'hold','长按进入就绪')}{stepFlag(i,'frenzy','消耗狂怒球')}
      </div>):<Switch label="每次消耗狂怒球" on={c.frenzy} toggle={frenzy=>patch({frenzy})}/>)}
      {id===ids.sand&&<>
        {field('disks','沙盘重叠数',0,3)}{field('contact','沙盘接触时间 %',0,100)}
        <small>消耗狂怒球才计入沙盘，长按可让连招中的下一次充能挥砍进入就绪回旋。</small>
      </>}
      {id===ids.blood&&<Switch label="目标移动或恶性流血" on={c.moving} toggle={moving=>patch({moving})}/>}
      {id===ids.charged&&<>
        {field('projectiles','主目标投射物',0,100)}
        <small>就绪时才发射投射物，重叠数最多取实际发射数量。</small>
      </>}
      {(id===ids.earth||id===ids.charged)&&<Switch label="开场已就绪" on={c.stance!==0} toggle={on=>patch({stance:on?1:0})}/>}
      {id===ids.earth&&<>
        {field('blades','就绪时刀刃数',1,10)}
        {field('overlap','喷发重叠数',1,10)}
        {!combo.enabled&&field('charged','可充能刀刃数',0,10)}
      </>}
      {id===ids.dash&&<>{field('dashInterval','冲刺间隔（秒）',0,300,0.1)}
        <small>填 0 按技能冷却，手填间隔不能短于冷却。未计入消耗失血和疾风刃的效果。</small></>}
      {custom&&<>
        {partsOf(id).length>0&&<>{field(`hits:${id}`,attack?'攻击命中段数倍率':'施法命中段数倍率',0.1,100,0.1)}
          <small>填 1 保留原有段数，填 2 按两倍段数估算。仅作用于可计算的技能形态。</small></>}
        <small>其他增益可按实测手填，默认 0。应用于所有输出技能，同名技能只计一次。</small>
        {field(`more:${id}`,'额外伤害总增 %',-99,500)}
        {field(`area:${id}`,'额外效果区域提高 %',-99,500)}
      </>}
      {outside&&id!==ids.berserk&&<small>未编入连招。动作设置仅在使用该技能时生效。</small>}
    </div>}
  </div>
}

export function CombatControls({p}:{p:Profile}){
  const {c,change}=useContext(Scenario)
  const groups=p.loadout.groups.filter(g=>g.enabled)
  const attacks=groups.some(g=>partsOf(g.id).some(part=>part.attack))
  return <div className="combatControls">
    <div className="monsterSub"><h4>实战效果</h4>
      <div className="gainTabs">{[true,false].map(simple=><button key={String(simple)} aria-pressed={c.simple===simple}
        onClick={()=>change({...c,simple,banner:simple&&c.banner===1?2:c.banner})}>{simple?'简化':'详细'}</button>)}</div>
    </div>
    {groups.some(g=>utility(g.id))&&<small>{c.simple?'开启的战旗和威吓全程生效，不占出招时间。':'按战斗条件或连招步骤计算荣耀、放旗和战吼。'}</small>}
    <div className="skillCondition">
      <div className="skillOption">
        <Switch label="输出计入魔力限制" on={c.manaLimited} toggle={manaLimited=>change({...c,manaLimited})}/>
        <small>{c.manaLimited?'按消耗和回复计算':'假定魔力充足'}</small>
      </div>
    </div>
    {attacks&&<div className="skillCondition">
      <div className="skillOption">
        <Switch label="怒火" on={c.rageEnabled} toggle={rageEnabled=>change({...c,rageEnabled})}/>
        {c.rageEnabled?<NumberField k="rage" title="怒火值" min={0} max={100}/>:<small>关闭</small>}
      </div>
      {c.rageEnabled&&<small>攻击伤害总增 {round(rageBonus(p,c))}%。默认上限 30，超出请自行核对。按固定值估算。</small>}
    </div>}
    {groups.map((g,i)=><SkillConditions key={g.id+i} g={g} p={p}/>)}
    {!groups.length&&<small>在「技能」启用宝石后，这里会显示对应设置。</small>}
    {attacks&&<Switch label="首领已被招架" on={c.parry} toggle={parry=>change({...c,parry})}/>}
  </div>
}
