import {useContext,useState} from 'react'
import {Scenario,NumberField} from './BattlePanel'
import {flagStats,ids,rageBonus,rageCap,skillProfile,type Conditions,type Profile} from './battleRules'
import {canReserve,skills,type Link} from './gems'
import {round} from './character'
import {channel,dagger,resolveStep,shroudConditions,usesShroud,utility} from './comboSteps'
import {at,effectiveLevel,mechanics,minionAttack,partsOf} from './mechanics'
import {fragments,rapid} from './crossbow'
import {passiveAdjustment,resolve} from './passives'
import {automaticKey,blindImmune,normalizePassiveOptions,passiveLabels,passiveValue,type PassiveEffect,type PassiveKey} from './passiveConditions'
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
  p=skillProfile(g,p,c)
  const name=skills.get(id)!.name
  const steps=combo.enabled?combo.steps.flatMap((step,i)=>
    step.enabled&&step.skill?.id===id&&resolveStep(p.loadout.groups,step).group===g?[i]:[]):[]
  const patch=(update:Partial<Conditions>)=>change({...c,...update})
  if(minionAttack(id)){
    const r=p.reservations.get(g)!
    const bombs=id==='SummonSkeletalArsonistsPlayer'
    const max=1+g.supports.reduce((n,key)=>n+at(mechanics[key].sets[0].stats.number_of_additional_projectiles,1),0)
    return <div className="skillCondition">
      <div className="skillOption"><span>{name} × {r.count}</span><small>{r.auto&&'精魂自动 · '}{bombs?'炸弹直击':'普通魔卫'}</small></div>
      {bombs&&max>1&&<div className="skillFields"><NumberField k={`hits:${id}`} title="每次命中主目标的炸弹数" min={1} max={max} step={0.1}/></div>}
      {canReserve(g)&&p.spirit.left<0&&<small className="loss">精魂不足，未计入输出。</small>}
    </div>
  }
  if(id==='PainOfferingPlayer')return <div className="skillCondition">
    <Switch label="苦痛奉献光环" on={c.painOffering} toggle={painOffering=>patch({painOffering})}/>
    {c.painOffering&&g.supports.includes('SupportDanseMacabrePlayer')&&<Switch label="死亡之舞已额外消耗魔侍"
      on={c.danseMacabre} toggle={danseMacabre=>patch({danseMacabre})}/>}
    <small>开启后按全程覆盖估算。请将参战数量设为献祭后实际攻击的数量。</small>
  </div>
  const flag=id===ids.banner?flagStats(g,p,c,0):null
  const attack=partsOf(id).some(part=>part.attack)
  const first=partsOf(id)[0]
  const pellets=first&&fragments(g,first.set,effectiveLevel(g,p.skillStats))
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
        <small>战旗持续 {round(flag.seconds)} 秒，攻击伤害总增 {flag.damage}%，攻速提高 {flag.speed}%，命中值提高 {flag.accuracy}%。</small>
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
      {!combo.enabled&&id===dagger.assault&&<small>从零幽影开始，按完整攻击循环折算，末击触发所有存活幽影冲刺。双持时每次冲刺两手各击中一次。{c.ambush&&'当前每次都按伏击末击计算，交替潜行请用连招。'}</small>}
      {!combo.enabled&&id===dagger.blade&&<small>{c.ambush?'伏击时两手各击中一次，双持伤害总降 35%。':'普通打击双持时攻击速度总增 30%。'}</small>}
      {custom&&<>
        {id===rapid&&<small>连招中每发积攒 1 层热度，燃烧射击每次可消耗 5 层。</small>}
        {pellets?<>
          <NumberField k={`hits:${id}`} title="每发命中主目标的碎片数" min={1} max={pellets} initial={pellets} step={0.1}/>
          <small>默认按近身 {pellets} 枚全中。碎片融合为一次击中，散射落空时请调低。距离只影响命中率。</small>
        </>:id===dagger.knives&&steps.length?<small>在连招编辑区设置每次命中主目标的匕首数。</small>:partsOf(id).length>0&&<>{field(`hits:${id}`,attack?'攻击命中段数倍率':'施法命中段数倍率',0.1,100,0.1)}
          <small>填 1 保留原有段数，填 2 按两倍段数估算。仅作用于可计算的技能形态。</small></>}
        <small>其他增益可按实测手填，默认 0。应用于所有输出技能，同名技能只计一次。</small>
        {field(`more:${id}`,'额外伤害总增 %',-99,500)}
        {field(`area:${id}`,'额外效果区域提高 %',-99,500)}
      </>}
      {outside&&id!==ids.berserk&&<small>未编入连招。动作设置仅在使用该技能时生效。</small>}
    </div>}
  </div>
}

function PassiveControls({p}:{p:Profile}){
  const {c,change,combo}=useContext(Scenario)
  const shroud=combo.enabled&&usesShroud(combo.steps)
  const groups=new Map<PassiveKey,PassiveEffect[]>()
  for(const e of p.conditional){
    for(const k of e.also?[e.key,e.also]:[e.key]){
      if(!groups.has(k))groups.set(k,[])
      groups.get(k)!.push(e)
    }
  }
  if(groups.has('enemyBlinded')&&!groups.has('highAlert')&&c.grade===3)groups.set('highAlert',[])
  if(!groups.size&&!p.extra.length)return null
  const active=(e:PassiveEffect)=>passiveValue(e,c)
  const immune=!shroud&&blindImmune(c)
  return <div className="passiveConditions">
    <div className="monsterSub"><h4>天赋条件</h4><small>武器组 {p.loadout.mode} · {groups.size} 项</small></div>
    {!!groups.size&&<small>仅列本组装备和天赋的相关条件。{combo.enabled&&combo.steps.some(s=>s.enabled&&(resolveStep(p.loadout.groups,s).mode??p.loadout.mode)!==p.loadout.mode)&&'在「天赋树」切换武器组可查看另一组条件。'}{shroud?'幽影连招按动作判断潜行、伏击及相关条件，其余开关按全程估算。':'按整个观察期满足条件估算，数值会随开关和层数更新。'}</small>}
    {[...groups].map(([key,effects])=>{
      const label=passiveLabels[key],on=effects.some(active)
      if(!effects.length)return <div key={key} className="skillCondition" data-condition={key}>
        {shroud?<small>高度戒备随幽影连招判断。</small>:
          <Switch label={label} on={c.highAlert} toggle={highAlert=>change({...c,highAlert})}/>}
      </div>
      const byStep=shroud&&shroudConditions.includes(key)
      const totals=new Map<string,number>()
      for(const e of effects){
        const n=active(e),prev=totals.get(e.stat)??0
        totals.set(e.stat,e.stat.endsWith('总增')?prev+n+prev*n/100:prev+n)
      }
      const format=(name:string,n:number)=>name+' '+(n>0?'+':'')+round(n)+(name==='固定护甲'?'':'%')
      const current=[...totals].filter(([,n])=>n).map(([stat,n])=>format(stat,n)).join('、')
      const sources=[...new Set(effects.map(e=>e.name))]
      return <div key={key} className="skillCondition" data-condition={key}>
        <div className="skillOption">
          {byStep?<span>{label}</span>:automaticKey(key)?<span>{label} · 随首领设置</span>:
            typeof c[key]==='number'?<NumberField k={key} title={label} min={0} max={1000}/>:
            <Switch label={label} on={!!c[key]} toggle={v=>change(normalizePassiveOptions({...c,[key]:v},{[key]:v}))}/>}
          <small className={byStep||on?'effectActive':''}>{byStep?'随连招判断':on?current||'合计 0%':'未生效'}</small>
        </div>
        <details><summary>{sources.join('、')}{effects.length>1?' · '+effects.length+' 条':''}</summary>
          {effects.map((e,i)=><small key={i}>{e.name}{!e.slot&&' #'+e.id} · {format(e.stat,e.value)}
            {e.min?'（至少 '+e.min+'）':e.cap?'（上限 '+e.cap+'%）':''}
            {e.also&&' · 同时需要'+passiveLabels[key===e.key?e.also:e.key]}</small>)}
        </details>
        {!byStep&&key==='ambush'&&<small>假设每次攻击均从潜行发动并打破潜行。仅计攻击，法术不变。</small>}
        {key==='lowLife'&&p.skillStats.has('视为低血持续秒数')&&<>
          <Switch label={passiveLabels.lowLife20s} on={c.lowLife20s} toggle={lowLife20s=>change({...c,lowLife20s})}/>
          <small>任一条件满足即可生效，按观察期内持续满足估算。</small>
        </>}
        {!byStep&&key==='stealth'&&<small>只计算潜行期间的天赋加成。伏击和近期脱离潜行单独设置。</small>}
        {key==='highAlert'&&<small>进入潜行时，附近敌人获得 8 秒高度戒备。{!byStep&&'这里按全程覆盖估算。'}{immune?'传奇敌人此时免疫致盲。':''}</small>}
        {key==='enemyBlinded'&&shroud&&c.grade===3&&<small>幽影触发高度戒备期间，传奇敌人免疫致盲，暂停相关增伤。</small>}
        {key==='enemyBlinded'&&immune&&<small className="loss">当前传奇敌人高度戒备，致盲无效。</small>}
      </div>
    })}
    {!!p.extra.length&&<details className="unmodelled"><summary>未自动计入的天赋 · {p.extra.length} 个节点
      {p.extra.some(e=>c[passiveAdjustment(p.route,e.id)])&&' · 有手填增益'}</summary>
      <small>仅在有实测依据时，手填该节点剩余效果折算的伤害总增。默认 0%，对该节点生效的武器组计算，各节点相乘。请勿重复填写已计入的效果。</small>
      {p.extra.map(e=>{
        const key=passiveAdjustment(p.route,e.id)
        const name=resolve(p.route,e.id).name+' #'+e.id
        return <div className="skillFields" key={key}>
          <small>{name} · {e.lines.join('，')}</small>
          <NumberField k={key} title={name+' 伤害总增 %'} min={-99} max={500}/>
        </div>
      })}
    </details>}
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
    {groups.some(g=>utility(g.id))&&<small>{c.simple?'开启的战旗和威吓在所属武器组全程生效，不占出招时间。':'按战斗条件或连招步骤计算荣耀、放旗和战吼。'}</small>}
    {groups.some(g=>minionAttack(g.id))&&<div className="skillCondition">
      <Switch label="合计在场召唤物秒伤" on={c.includeMinions} toggle={includeMinions=>change({...c,includeMinions})}/>
      <small>开启后把已启用的魔卫、焚焰使计入单技能或连招。选召唤技能看召唤物合计，关闭开关可单看该组。可在「技能」页切换自动数量或手填。</small>
    </div>}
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
      {c.rageEnabled&&<small>攻击伤害总增 {round(rageBonus(p,c))}%。按固定值估算，本组怒火上限 {rageCap(p)}。</small>}
    </div>}
    <PassiveControls p={p}/>
    {['就绪暴击伤害加成%','就绪额外物理%','就绪范围效果%'].some(k=>p.skillStats.has(k))&&
      <Switch label="开场已就绪" on={c.stance!==0} toggle={v=>change({...c,stance:v?1:0})}/>}
    {groups.map((g,i)=><SkillConditions key={g.id+i} g={g} p={p}/>)}
    {!groups.length&&<small>在「技能」启用宝石后，这里会显示对应设置。</small>}
    {attacks&&<Switch label="首领已被招架" on={c.parry} toggle={parry=>change({...c,parry})}/>}
  </div>
}
