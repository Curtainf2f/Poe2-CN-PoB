import {useContext,useState} from 'react'
import {Scenario,NumberField} from './BattlePanel'
import {effectScale,equipped,flagStats,ids,mod,rageStats,skillProfile,windDancerBuff,windDancerId,windDancerMax,type Conditions,type Profile} from './battleRules'
import {canReserve,skills,type Link} from './gems'
import {round} from './character'
import {channel,dagger,resolveStep,shroudConditions,usesShroud,utility} from './comboSteps'
import {at,effectiveLevel,mechanics,minionAttack,partsOf} from './mechanics'
import {fragments,rapid} from './crossbow'
import {passiveAdjustment,resolve} from './passives'
import {automaticKey,blindImmune,normalizePassiveOptions,passiveLabels,passiveValue,type PassiveEffect,type PassiveKey} from './passiveConditions'
import {combatSelection} from './combatSelection'
import {engageParries} from './skillRotation'
import './conditions.css'

function WindDancer({g,p}:{g:Link,p:Profile}){
  const {c}=useContext(Scenario)
  const current=skillProfile(g,p,c)
  const {stages,more,seconds}=windDancerBuff(g,current.skillStats,c.windDancerStages)
  return <>
    <NumberField k="windDancerStages" title="风舞者层数" min={0} max={windDancerMax}/>
    {current.spirit.left<0?<small className="loss">精魂不足，风舞者未生效。</small>:
      <small>按 {stages} 层估算，闪避值总增 {more}%。被敌人击中后清零，每 {seconds} 秒恢复一层。生存评分使用所选层数。</small>}
  </>
}

function Switch({label,on,toggle}:{label:string,on:boolean,toggle:(v:boolean)=>void}){
  return <label className="effectSwitch"><input type="checkbox" role="switch" aria-label={label}
    checked={on} onChange={e=>toggle(e.target.checked)}/>{label}</label>
}

export function SkillConditions({p,g,combat=false}:{p:Profile,g:Link,combat?:boolean}){
  const {c,change,combo,setCombo}=useContext(Scenario)
  const [open,show]=useState(false)
  const {id}=g
  if(!g.enabled)return null
  p=skillProfile(g,p,c)
  const name=skills.get(id)!.name
  const steps=!combat&&combo.enabled?combo.steps.flatMap((step,i)=>
    step.enabled&&step.skill?.id===id&&resolveStep(p.loadout.groups,step).group===g?[i]:[]):[]
  const patch=(update:Partial<Conditions>)=>change({...c,...update})
  if(minionAttack(id)){
    const r=p.reservations.get(g)!
    const bombs=id==='SummonSkeletalArsonistsPlayer'
    const max=1+g.supports.reduce((n,key)=>n+at(mechanics[key].sets[0].stats.number_of_additional_projectiles,1),0)
    if(combat&&(!bombs||max<=1||!r.count||canReserve(g)&&p.spirit.left<0))return null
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
    {c.painOffering&&<NumberField k="offeringEffect" title="苦痛奉献生效比例 %" min={0} max={100}/>}
    <small>请将参战数量设为献祭后实际攻击的数量。</small>
  </div>
  const flag=id===ids.banner?flagStats(g,p,c,0):null
  const attack=partsOf(id).some(part=>part.attack)
  const first=partsOf(id)[0]
  const pellets=first&&fragments(g,first.set,effectiveLevel(g,p.skillStats),p.skillStats)
  const outside=!combat&&combo.enabled&&!steps.length&&!utility(id)&&id!==windDancerId
  const field=(k:keyof Conditions,label:string,min:number,max:number,step=1)=>
    <NumberField k={k} title={label} min={min} max={max} step={step}/>
  const stepFlag=(i:number,k:'hold'|'frenzy',label:string)=>
    <Switch label={(steps.length>1?'第 '+(steps.indexOf(i)+1)+' 次 · ':'')+label} on={combo.steps[i][k]}
      toggle={on=>setCombo({...combo,steps:combo.steps.map((s,j)=>i===j?{...s,[k]:on}:s)})}/>
  const custom=!Object.values(ids).includes(id)
  const manual=!!(c[`more:${id}`]||c[`area:${id}`]||c[`speed:${id}`]||c[`taken:${id}`])
  const status=flag?c.banner===2?(c.simple?c.bannerEffect+'% 光环':'全程光环'):c.banner===1?'满荣耀放置':'关闭':
    id===ids.cry?c.intimidate?(c.simple?c.intimidateEffect+'% 威吓':'已威吓'):'关闭':id===ids.berserk?c.berserk?'开启':'关闭':
    id===windDancerId?'闪避增益 · '+mod(p,'风舞者层数')+' 层':
    manual?'手填增益 '+round(effectScale(c,id)*100)+'%':outside?'未编入连招':steps.length?'连招中':'单技能'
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
      {id===windDancerId&&<WindDancer g={g} p={p}/>}
      {flag&&<>
        <small>战旗持续 {round(flag.seconds)} 秒，攻击伤害总增 {flag.damage}%，攻速提高 {flag.speed}%，命中值提高 {flag.accuracy}%。</small>
        {c.simple&&c.banner===2&&field('bannerEffect','战旗生效比例 %',0,100)}
        {!c.simple&&<>
          {!combo.enabled&&<label>放置方式<select value={c.banner} onChange={e=>patch({banner:+e.target.value})}>
            <option value="0">不放置</option><option value="1">满荣耀放置</option><option value="2">已在光环内</option>
          </select></label>}
          {field('glory','起始荣耀',0,100)}
        </>}
      </>}
      {id===ids.cry&&(c.simple?<><small>满效果时目标受到的伤害提高 10%。震波按强化过的近战动作占比估算，填 0 只计减益。</small>
        {field('intimidateEffect','威吓生效比例 %',0,100)}{field('empowered','震波强化占比 %',0,100)}</>:combo.enabled?<small>按连招步骤和冷却触发震波，战吼保留就绪。</small>:
        <><Switch label="联动威吓" on={c.intimidate} toggle={intimidate=>patch({intimidate})}/>
          {field('driver','每秒后续近战次数',0,1000,0.1)}</>)}
      {id===ids.berserk&&c.berserk&&field('berserkEffect','盛怒生效比例 %',0,100)}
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
        {id===rapid&&<small>连招中每发积攒 1 层热度，所有武器组共享。燃烧射击、高爆榴弹和集束榴弹每次可消耗 5 层。</small>}
        {!!first?.set.stats.consume_X_heat_on_skill_use&&<small>连招按实际消耗热度的次数计算强化和「危险距离」额外火焰伤害。单技能按未消耗热度计算。</small>}
        {pellets?<>
          <NumberField k={`hits:${id}`} title="每发命中主目标的碎片数" min={1} max={pellets} initial={pellets} step={0.1}/>
          <small>默认按近身 {pellets} 枚全中。碎片融合为一次击中，散射落空时请调低。距离只影响命中率。</small>
        </>:id===dagger.knives&&steps.length?<small>在连招编辑区设置每次命中主目标的匕首数。</small>:partsOf(id).length>0&&<>{field(`hits:${id}`,attack?'攻击命中段数倍率':'施法命中段数倍率',0.1,100,0.1)}
          <small>填 1 保留原有段数，填 2 按两倍段数估算。仅作用于可计算的技能形态。</small></>}
        <small>手填满效果数值。可在「战斗设置 → 技能增益」切换开关和调整比例，同名技能只计一次。</small>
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
  const defence=!!p.skillStats.get('当前护盾提供物理护甲%')
  const active=(e:PassiveEffect)=>passiveValue(e,c)
  const immune=!shroud&&blindImmune(c)
  return <div className="passiveConditions">
    <details><summary>受击类型与护甲</summary>
      <Switch label="承受投射物攻击" on={c.incomingProjectile} toggle={incomingProjectile=>change({...c,incomingProjectile})}/>
      <Switch label="承受暴击" on={c.incomingCrit} toggle={incomingCrit=>change({...c,incomingCrit})}/>
      {c.incomingCrit&&<NumberField k="critIncomingBonus" title="敌人额外暴击伤害 %" min={0} max={1000}/>}
      {defence&&<Switch label="当前满护盾" on={c.fullShield} toggle={fullShield=>change({...c,fullShield})}/>}
      <small>受击数值按暴击前输入，未勾选时使用普通击中。护甲翻倍几率只计入平均承伤。</small>
    </details>
    <div className="monsterSub"><h4>天赋条件</h4><small>武器组 {p.loadout.mode} · {groups.size} 项</small></div>
    {!!groups.size&&<small>仅列本组装备和天赋的相关条件。{combo.enabled&&combo.steps.some(s=>s.enabled&&(resolveStep(p.loadout.groups,s).mode??p.loadout.mode)!==p.loadout.mode)&&'在「天赋树」切换武器组可查看另一组条件。'}{shroud?'幽影连招按动作判断潜行、伏击及相关条件，其余开关按全程估算。':'按整个观察期满足条件估算，数值会随开关和层数更新。'}</small>}
    {[...groups].map(([key,effects])=>{
      if(key==='incomingCrit'||key==='incomingProjectile')return null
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
          {byStep?<span>{label}</span>:automaticKey(key)?<span>{label} · 随目标设置</span>:
            typeof c[key]==='number'?<NumberField k={key} title={label} min={0} max={key.endsWith('BaseLife')||key==='blockedAmount'||key==='corpseLife'?1e9:1000}/>:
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

// Manual bonuses are keyed by the granting skill, independent of the attack
// being previewed. A switch preserves the full values for quick comparisons.
function ManualBuffs({groups}:{groups:Link[]}){
  const {c,change}=useContext(Scenario)
  const options=[...new Set(groups.map(g=>g.id))].filter(id=>!Object.values(ids).includes(id))
  const fields=[['more','额外伤害总增 %'],['area','额外效果区域提高 %'],['speed','攻击速度提高 %'],['taken','敌人承伤提高 %']] as const
  const configured=options.filter(id=>c[`enabled:${id}`]!=null||fields.some(([k])=>c[`${k}:${id}`]))
  const remaining=options.filter(id=>!configured.includes(id))
  const enable=(id:string,on:boolean)=>change({...c,[`enabled:${id}`]:on?1:0})
  function remove(id:string){
    const next={...c}
    for(const [k] of fields)delete next[`${k}:${id}`]
    delete next[`enabled:${id}`]
    delete next[`effect:${id}`]
    change(next)
  }
  return <>
    {configured.map(id=>{
      const name=skills.get(id)!.name,on=c[`enabled:${id}`]!==0
      return <details key={id} className="skillCondition" open={c[`enabled:${id}`]!=null||undefined}>
        <summary>{name} · 已手动调整 · {on?(c[`effect:${id}`]??100)+'%':'关闭'}</summary>
        <div className="skillFields">
          <Switch label={name+'增益'} on={on} toggle={v=>enable(id,v)}/>
          <NumberField k={`effect:${id}`} title={name+'生效比例 %'} min={0} max={100} initial={100}/>
          {fields.map(([k,label])=><NumberField key={k} k={`${k}:${id}`} title={label} min={-99} max={500}/>)}
          <small>填满效果数值，作用于该武器组的输出。同名只计一次，请避开已计入的效果。</small>
          <button onClick={()=>remove(id)}>移除手填增益</button>
        </div>
      </details>
    })}
    {!!remaining.length&&<select className="buffPicker" aria-label="添加技能增益" value="" onChange={e=>enable(e.target.value,true)}>
      <option value="" disabled>＋ 为其他技能手填增益</option>
      {remaining.map(id=><option key={id} value={id}>{skills.get(id)!.name}</option>)}
    </select>}
  </>
}

export function CombatControls({p,active,choice=0}:{p:Profile,active?:Link,choice?:number}){
  const {c,change,combo}=useContext(Scenario)
  const {available:groups,has,acts,attacks,melee,ready,minions,offering,pellets,manual,sandFrenzy}=combatSelection(p,c,combo,active,choice)
  const single=!combo.enabled
  const banner=has(ids.banner)&&attacks
  const aura=banner&&c.simple&&c.banner===2&&equipped(p,ids.banner)
  const flag=aura&&flagStats(aura,p,c,0)
  const scaled=(value:number)=>round(value*c.bannerEffect/100)+'%'
  const rage=rageStats(p,c)
  const wind=groups.find(g=>g.id===windDancerId)
  const cry=has(ids.cry)
  const linked=cry&&(acts(ids.cry)||(single||c.simple)&&c.intimidate)
  const earth=acts(ids.earth),charged=acts(ids.charged)
  const auto=combo.enabled&&usesShroud(combo.steps)
  const passive=(key:PassiveKey)=>p.conditional.some(e=>e.key===key||e.also===key)
  const field=(k:keyof Conditions,title:string,min=0,max=100,step=1)=>
    <NumberField k={k} title={title} min={min} max={max} step={step}/>
  const toggle=(key:keyof Conditions,label:string)=>
    <Switch label={label} on={!!c[key]} toggle={v=>change({...c,[key]:v})}/>
  return <div className="combatControls">
    <div className="skillBuffs" role="group" aria-label="技能增益">
    <details>
      <summary>移动施放与减速</summary>
      <div className="combatOptions">
        {field('skillMovePenalty','移动施放基础惩罚 %')}
        {toggle('hindered','自身缓速')}
        {toggle('maimed','自身瘫痪')}
      </div>
      <small>只在模拟边走边施放时填写技能的基础减速。默认 0 按普通行走计算，不改变位移技能的动作时间。</small>
    </details>
    <div className="monsterSub"><h4>技能增益</h4>
      {(cry||has(ids.banner))&&<div className="gainTabs">{[true,false].map(simple=><button key={String(simple)} aria-pressed={c.simple===simple}
        onClick={()=>change({...c,simple,banner:simple&&c.banner===1?2:c.banner})}>{simple?'简化':'详细'}</button>)}</div>}
    </div>
    <small>生效比例按满效果的百分比折算，不占出招时间。{(cry||banner)&&(c.simple?'战旗和威吓跳过连招步骤。':single?'战旗和威吓按施放条件计算。':'战旗和威吓按连招步骤施放。')}</small>
    <div className="combatOptions">
      {wind&&<WindDancer g={wind} p={p}/>}
      {banner&&c.simple&&<Switch label="战旗效果" on={c.banner===2} toggle={on=>change({...c,banner:on?2:0})}/>}
      {banner&&c.simple&&c.banner===2&&field('bannerEffect','战旗生效比例 %')}
      {flag&&(p.spirit.left<0?<small className="loss">当前武器组精魂不足，战旗未生效。</small>:
        <small>本组攻击伤害总增 {scaled(flag.damage)}，攻速提高 {scaled(flag.speed)}，命中值提高 {scaled(flag.accuracy)}。</small>)}
      {banner&&!c.simple&&single&&<>
        <label>战旗放置方式<select value={c.banner} onChange={e=>change({...c,banner:+e.target.value})}>
          <option value="0">不放置</option><option value="1">满荣耀放置</option><option value="2">已在光环内</option>
        </select></label>
        {c.banner===1&&field('glory','起始荣耀')}
      </>}
      {cry&&(c.simple||single&&!acts(ids.cry))&&toggle('intimidate',c.simple?'威吓效果':'联动威吓')}
      {linked&&c.simple&&field('intimidateEffect','威吓生效比例 %')}
      {linked&&c.simple&&<small>目标受到的伤害提高 {c.intimidateEffect/10}%。{melee&&'震波按强化的近战动作占比另算。'}</small>}
      {linked&&c.simple&&melee&&field('empowered','震波强化占比 %')}
      {linked&&!c.simple&&single&&<>
        {toggle('skipCooldown','消耗耐力球跳过冷却')}
        {(melee||acts(ids.cry))&&field('driver','每秒后续近战次数',0,1000,0.1)}
      </>}
      {attacks&&has(ids.berserk)&&<>
        {toggle('berserk','盛怒')}
        {c.berserk&&field('berserkEffect','盛怒生效比例 %')}
        {c.berserk&&(!c.rageEnabled||!c.dynamicRage&&!c.rage)&&<small>需开启怒火并设置层数。</small>}
      </>}
    </div>
    {offering&&<SkillConditions g={offering} p={p} combat/>}
    <ManualBuffs groups={groups}/>
    </div>
    <div className="monsterSub"><h4>实战效果</h4></div>
    {(groups.some(g=>minionAttack(g.id))||!!p.loadout.references?.length)&&<div className="skillCondition">
      <Switch label="合计在场召唤物秒伤" on={c.includeMinions} toggle={includeMinions=>change({...c,includeMinions})}/>
      <small>开启后把已启用的魔卫、焚焰使、恶魔术士和电火花灵体计入单技能或连招。可在「技能」页设置数量和变体。</small>
    </div>}
    <div className="skillCondition">
      <div className="skillOption">
        <Switch label="输出计入魔力限制" on={c.manaLimited} toggle={manaLimited=>change({...c,manaLimited})}/>
        <small>{c.manaLimited?'按消耗和回复计算':'假定魔力充足'}</small>
      </div>
    </div>
    {(attacks||rage.delaySeconds>0||!!mod(p,'每点怒火火焰伤害%'))&&<div className="skillCondition">
      <div className="skillOption">
        <Switch label="怒火" on={c.rageEnabled} toggle={rageEnabled=>change({...c,rageEnabled})}/>
        {c.rageEnabled?<NumberField k="rage" title={c.dynamicRage?"初始怒火":"怒火值"} min={0} max={100}/>:<small>关闭</small>}
      </div>
      {c.rageEnabled&&<Switch label="连招动态回怒" on={c.dynamicRage} toggle={dynamicRage=>change({...c,dynamicRage})}/>}
      {c.rageEnabled&&c.dynamicRage&&<small>按主目标的击中点燃、近战击中、狂怒辅助、凶蛮咆哮及满怒概率逐次估算。未模拟受击、药剂回怒和怒火消耗。单技能和防御沿用初始值。</small>}
      {c.rageEnabled&&<small>{c.dynamicRage?'起手':'本组'}按 {rage.stacks} 点怒火计算，上限 {rage.cap}。攻击伤害总增 {round(rage.attackMore)}%。
        {!!rage.fireIncreased&&<>狱火使火焰伤害提高 {round(rage.fireIncreased)}%。</>}</small>}
      {rage.delaySeconds>0&&<small>防御流派使怒火效果总降 {-mod(p,'怒火效果总增%')}%。击中造成的生命损失有 {rage.delayedLifePercent}% 在随后 {rage.delaySeconds} 秒内扣除。</small>}
    </div>}
    <PassiveControls p={p}/>
    <div className="combatOptions">
      {ready&&<Switch label="开场已就绪" on={c.stance!==0} toggle={v=>change({...c,stance:v?1:0})}/>}
      {attacks&&toggle('parry','主目标已被招架')}
      {!single&&acts('EngagePlayer')&&groups.some(g=>g.id==='EngagePlayer'&&engageParries(skillProfile(g,p,c)))&&
        <small>双翠绿獠牙会自动施加被招架。勾选只影响首次施加前，切组后保留突刺组的强度和剩余时间。</small>}
      {!auto&&!passive('ambush')&&(acts(dagger.assault)||acts(dagger.blade))&&toggle('ambush','从潜行发动伏击')}
      {!auto&&!passive('stealth')&&!single&&acts(dagger.knives)&&toggle('stealth','潜行施放虚空匕首')}
      {single&&(acts(ids.sand)||acts(ids.blood))&&<>
        {toggle('hold','结束后长按')}{toggle('frenzy','每次消耗狂怒球')}
        {acts(ids.sand)&&toggle('primed','目标可被重度晕眩')}
      </>}
      {sandFrenzy&&field('disks','沙暴斩 · 沙盘重叠数',0,3)}
      {sandFrenzy&&c.disks>0&&field('contact','沙盘接触时间 %')}
      {single&&charged&&(c.stance!==0||choice>0)&&field('projectiles','充能挥砍 · 主目标投射物')}
      {earth&&(!single||c.stance!==0)&&field('blades','裂地斩 · 就绪时刀刃数',1,10)}
      {single&&(earth||charged&&has(ids.earth))&&field('charged','可充能刀刃数',0,10)}
      {earth&&(!single||c.stance!==0)&&c.blades>1&&field('overlap','裂地斩 · 喷发重叠数',1,100)}
      {acts(ids.dash)&&field('dashInterval','撕裂冲刺间隔（秒，0 按冷却）',0,300,0.1)}
      {groups.some(g=>acts(g.id)&&g.supports.some(s=>s.startsWith('SupportAncestralCallPlayer')))&&
        field('ancestorHits','先祖召唤 · 每次能命中的先祖数',0,2)}
      {!single&&acts('EvisceratePlayer')&&acts('EngagePlayer')&&c['hits:EvisceratePlayer']==null&&<>
        {field('eviscerateNormal','每次剔骨击杀 · 普通')}
        {field('eviscerateMagic','每次剔骨击杀 · 魔法')}
        {field('eviscerateRare','每次剔骨击杀 · 稀有或传奇')}
        <small>只计本次剔骨的击杀，分别追加 1、2、3 刀。需有后续目标可攻击，无小怪的首领战填 0。</small>
      </>}
      {single&&acts(dagger.knives)&&field('hits:EtherealKnivesPlayer','每次命中主目标的匕首数',1,100,0.1)}
    </div>
    {minions.map((g,i)=><SkillConditions key={g.id+i} g={g} p={p} combat/>)}
    {[...pellets].map(([id,n])=><div key={id} className="skillCondition skillOption">
      <NumberField k={`hits:${id}`} title={skills.get(id)!.name+' · 每发命中主目标的碎片数'} min={1} max={n} initial={n} step={0.1}/>
      <small>最多 {n} 枚，默认全中</small>
    </div>)}
    {manual.filter(m=>m.multiplier).map(({id})=><div key={id} className="skillCondition skillOption">
      {field(`hits:${id}`,skills.get(id)!.name+' · 命中段数倍率',0.1,100,0.1)}
    </div>)}
  </div>
}
