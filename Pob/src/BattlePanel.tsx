import {createContext,Fragment,useContext,useMemo,useState} from 'react'
import {defaultCombo,type Combo} from './comboSteps'
import {captureFocus,restoreFocus} from './encounter'
import {planStorageKey,sceneConditions,type Library,type Plan} from './plans'
import {battle} from './battle'
import {minionAttack} from './mechanics'
import {clamp,conditionRanges,normalizeNumber,defaults,sceneDefaults,enemy,equipped,ids,row,skillProfile,type Conditions,type Profile} from './battleRules'
import {monsterKey,monsterSettings,type Scene} from './monster'
import {areaText} from './output'
import {round} from './character'
import type {Link} from './gems'
import './battle.css'

export const Scenario=createContext({settings:undefined as Library|undefined,planKey:'',scene:'boss' as Scene,dpsLabel:'首领秒伤',c:defaults,change:(_c:Conditions)=>{},saved:true,
  combo:defaultCombo([]),automatic:true,setCombo:(_value?:Combo)=>{},single:(_g:Link,_choice:number)=>{},
  group:undefined as Link|undefined,choice:0,notice:'',
  select:(_g:Link|undefined,_choice:number)=>{},open:()=>{}})
const battleKey='pob.cn.battle.1'
const emptyGroups:Link[]=[]
export function MinionSummary({total,rows}:{total:number,rows:ReturnType<typeof battle>['minions']}){
  if(!rows.length)return null
  const dps=rows.reduce((sum,s)=>sum+s.dps,0)
  return <div className="minionSummary">
    <strong>{total-dps>0.005&&'角色 '+round(total-dps)+' + '}召唤物 {round(dps)} 秒伤</strong>
    {rows.map(s=><small key={s.group}>第 {s.group} 组 · {s.name} Lv.{s.level} × {s.count}　{round(s.dps)} 秒伤
      {s.reason&&' · '+s.reason}{!!s.ignored.length&&' · 辅助未完整计入 '+s.ignored.join('、')}</small>)}
    <small>假定持续在场，未计补召、走位、指令引爆和召唤物异常伤害。</small>
  </div>
}
export function useBattleState(open:()=>void,library:Library,documentKey:string,home:boolean,
  update:(patch:Partial<Plan>)=>void,write:(conditions:Conditions)=>void){
  const [saved,mark]=useState(true)
  const {scene='boss',plans,active}=library
  const plan=plans[active],c=sceneConditions(library)
  const key=planStorageKey(documentKey,plan)
  const groups=plan.skills?.groups??emptyGroups
  const current=plan.combat?.[scene]
  const focused=restoreFocus(groups,current?.focus)
  const combo=useMemo(()=>current?.combo??defaultCombo(groups),[current?.combo,groups])
  function setCombo(combo?:Combo){
    update({combat:{...plan.combat,[scene]:combo?{...current,combo}:undefined}})
  }
  function single(g:Link,choice:number){
    update({combat:{...plan.combat,[scene]:{focus:captureFocus(groups,g,choice),combo:{...combo,enabled:false}}}})
  }
  function select(g:Link|undefined,choice:number){
    const focus=g?captureFocus(groups,g,choice):undefined
    update({combat:{...plan.combat,[scene]:{...current,focus}}})
  }
  function change(next:Conditions){
    write(next)
    if(home&&scene==='boss')try{
      localStorage.setItem(monsterKey,JSON.stringify(monsterSettings(next)))
      localStorage.setItem(battleKey,JSON.stringify(next))
      mark(true)
    }catch{mark(false)}
  }
  return {settings:library,planKey:key,scene,dpsLabel:scene==='mapping'?'群体秒伤':'首领秒伤',c,change,saved,...focused,select,open,combo,setCombo,single,automatic:!current?.combo&&!current?.focus}
}

function Value({label,v,unit=''}:{label:string,v:number|string,unit?:string}){
  return <div className="breakdownRow"><span>{label}</span><strong>{typeof v==='string'?v:
    Number.isFinite(v)?round(v)+unit:'—'}</strong></div>
}
export function NumberField({k,title,min,max,step=1,initial}:{k:keyof Conditions,title:string,min:number,max:number,step?:number,initial?:number}){
  const {c,change}=useContext(Scenario)
  const [draft,edit]=useState<string>()
  const range=conditionRanges[k]
  if(range){min=Math.max(min,range[0]);max=Math.min(max,range[1])}
  const normalize=(v:number)=>clamp(range?normalizeNumber(k,v):step===1?Math.round(v):v,min,max)
  const fallback=initial??defaults[k]??(k.startsWith('hits:')?1:0)
  function apply(value:number){
    if(value!==(c[k]??fallback))change({...c,[k]:value})
  }
  return <label>{title}<input aria-label={title} type="number" step={step} min={min} max={max} value={draft??clamp(Number(c[k]??fallback),min,max)}
    onChange={e=>{
      edit(e.target.value)
      const v=e.target.valueAsNumber
      if(Number.isFinite(v)&&v>=min&&v<=max)apply(normalize(v))
    }}
    onBlur={e=>{
      const v=e.target.valueAsNumber
      if(draft!==undefined)apply(Number.isFinite(v)?normalize(v):Number(fallback))
      edit(undefined)
    }} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/></label>
}
export function Settings({g,p,skillCard=false}:{g:Link,p:Profile,skillCard?:boolean}){
  const {c,change,scene}=useContext(Scenario)
  function field(k:keyof Conditions,title:string,min=0,max=100,step=1){
    return <NumberField k={k} key={k} title={title} min={min} max={max} step={step}/>
  }
  function pick(k:keyof Conditions,title:string,items:string[]){
    return <label>{title}<select value={Number(c[k])} onChange={e=>change({...c,[k]:+e.target.value})}>
      {items.map((s,i)=><option key={s} value={i}>{s}</option>)}</select></label>
  }
  const check=(k:keyof Conditions,title:string)=><label className="battleCheck"><input type="checkbox" checked={!!c[k]}
    onChange={e=>change({...c,[k]:e.target.checked})}/>{title}</label>
  const has=(id:string)=>!!equipped(p,id)
  const blood=g.id===ids.blood,earth=g.id===ids.earth,charged=g.id===ids.charged,sand=g.id===ids.sand
  return <details className="battleSettings">
    <summary>调整战斗条件</summary>
    <div className="battleActions">
      <small>当前场景的所有方案共用。切换场景可单独设置。</small>
      <button onClick={()=>change({...sceneDefaults(scene),...monsterSettings(c)})}>重置战斗条件</button>
    </div>
    <div className="battleFields">
      {field('seconds','观察秒数',1,300)}
      {g.weaponSet&&field('swapSeconds','每次切换武器组（秒）',0,10,0.01)}
      {field('distance','距离（米）',0,100,0.1)}
      {field('kills','期间击败数',0,10000)}
      {skillCard&&p.conditional.some(e=>e.key==='recent')&&check('recent','近期有击杀')}
    </div>
    {skillCard&&<><h5>技能与联动</h5>
    <div className="battleFields">
      {(blood||earth||charged||sand)&&pick('stance','起始姿态',['普通','就绪','血','沙'])}
      {(blood||sand)&&check('hold','结束后长按')}
      {(blood||sand)&&check('frenzy','每次消耗狂怒球')}
      {g.id!==ids.banner&&g.id!==ids.cry&&check('parry','主目标已被招架')}
      {blood&&check('moving','目标移动或恶性流血')}
      {sand&&check('primed','目标可被重度晕眩')}
      {earth&&field('blades','就绪时刀刃数',1,10)}
      {(earth||charged)&&field('charged','可充能刀刃数',0,10)}
      {(blood||earth||g.id===ids.cry||c.intimidate)&&field('overlap','爆炸 / 喷发 / 震波重叠',1,100)}
      {charged&&field('projectiles','命中主目标的投射物',0,100)}
      {sand&&field('disks','沙盘重叠数',0,3)}
      {sand&&field('contact','沙盘接触时间 %')}
      {!c.simple&&<>
        {has(ids.cry)&&g.id!==ids.cry&&g.id!==ids.banner&&check('intimidate','联动威吓')}
        {(g.id===ids.cry||c.intimidate)&&check('skipCooldown','消耗耐力球跳过冷却')}
        {(g.id===ids.banner||g.id===ids.cry||c.intimidate)&&field('driver',g.id===ids.banner?'每秒攻击命中数':'每秒后续近战次数',0,1000,0.1)}
        {has(ids.banner)&&pick('banner','战旗',['不放置','满荣耀放置','已在光环内'])}
        {has(ids.banner)&&field('glory','起始荣耀')}
      </>}
    </div>
    {charged&&<small>选择「就绪回旋」或「投射物」会预览就绪循环。刀刃联动使用已启用的裂地斩。</small>}
    {earth&&<small>可充能刀刃数表示受到外部闪电连接的数量，默认每把只充能一次。</small>}
    {!c.simple&&c.intimidate&&g.id!==ids.cry&&g.id!==ids.banner&&<small>威吓独立估算冷却和消耗，未扣除战吼占用的主技能时间与魔力。</small>}
    </>}
    <h5>回复与触发</h5>
    <div className="battleFields">
      {check('flasks','连续使用已装备药剂')}
      {field('fireInterval','受到火焰击中的间隔（秒）',0,300,0.1)}
      {field('coldInterval','受到冰霜击中的间隔（秒）',0,300,0.1)}
      {field('lightningInterval','受到闪电击中的间隔（秒）',0,300,0.1)}
      {field('freezeInterval','陷入冻结的间隔（秒）',0,300,0.1)}
      {field('bleedInterval','开始流血的间隔（秒）',0,300,0.1)}
      {field('extraMana','额外每秒回魔',0,10000,0.1)}
    </div>
    <small>间隔设为 0 时不触发对应咒符。击败数用于充能与回复，近期击杀单独控制。</small>
  </details>
}

export function BattlePanel({g,p,choice}:{g:Link,p:Profile,choice:number}){
  const {c,open,dpsLabel}=useContext(Scenario)
  if(c.simple&&g.id===ids.cry)return <div className="battleBox">
    <small>{g.enabled&&c.intimidate?'威吓已开启，震波强化占比 '+c.empowered+'%。':'威吓已关闭。'}简化模式将效果计入输出技能，切换到详细模式可单独估算震波。</small>
    <button onClick={open}>战斗设置与词条收益 →</button>
  </div>
  const sim=battle(g,p,c,choice)
  p=skillProfile(g,p,c)
  const {base,flag,active,boosted}=sim
  if(!base&&g.id!==ids.banner)return null
  const target=base?.target??enemy(p,c)
  const selected=active===1&&boosted?boosted:base
  const bannerOnly=g.id===ids.banner
  const pct=(v:number)=>round(v*100)+'%'
  return <div className="battleBox">
    <div className="battleTitle"><b>{bannerOnly?'战旗循环':'实战估算'}</b><span>{c.seconds} 秒 · {c.targets} 个目标</span></div>
    <div className="battleActions targetLink"><small>{target.level} 级 · {target.name} · {target.power} 威力 · {c.distance} 米</small>
      <button onClick={open}>战斗设置与词条收益 →</button></div>
    {g.weaponSet&&<small>武器组 {sim.mode} 施放 · 起手切换耗时 {sim.swapTime} 秒</small>}
    <Settings g={g} p={p} skillCard/>
    {base&&selected&&<>
      <div className="battleMetrics">
        <div>{dpsLabel}<strong>{sim.total.toFixed(2)}</strong></div>
        <div>技能范围<strong>{areaText(sim.area)}</strong></div>
      </div>
      <MinionSummary total={sim.total} rows={sim.minions}/>
      <small>按整套技能重复使用估算，含命中、抗性、护甲与异常状态。上方游戏面板仍按单次击中显示。</small>
      {sim.exposures.map(e=><small key={e.element}>{e.element}曝露辅助预计覆盖 {pct(e.uptime)}</small>)}
      {sim.swapTime>0&&<small>综合秒伤已计入起手换组耗时，以下分项按开始施放后的速率显示。</small>}
      {active>0&&active<1&&<small>总览按战旗覆盖时间加权，以下分项按光环外显示。</small>}
      {g.id===ids.blood&&choice===1&&!c.frenzy&&!c.parry&&<small>当前循环未触发爆炸。勾选被招架或消耗狂怒球可计入爆炸与流血。</small>}
      {g.id===ids.sand&&choice===1&&!c.frenzy&&<small>当前循环没有沙盘。勾选消耗狂怒球可计入沙盘。</small>}
      <details><summary>伤害构成与技能联动</summary>
        {c.targets>1&&<Value label="主目标秒伤" v={sim.mainDps}/>}
        <Value label="命中几率" v={pct(sim.accuracy)}/>
        <Value label="期间预计伤害" v={round(sim.total*c.seconds)}/>
        {Array.from(selected.breakdown,([name,b])=><Fragment key={name}>
          <Value label={name+' · 每秒命中'} v={b.hits}/>
          <Value label={name+' · 直击秒伤'} v={b.damage}/>
        </Fragment>)}
        <Value label="主目标直击秒伤" v={selected.direct}/>
        <Value label="点燃持续秒伤" v={selected.ignite}/>
        <Value label="流血持续秒伤" v={selected.bleed}/>
        {selected.poison>0&&<Value label="中毒持续秒伤" v={selected.poison}/>}
        <Value label="全部目标直击秒伤" v={selected.packDirect}/>
        {selected.details.map(d=><Value key={d.label} label={d.label} v={d.value}/>)}
        <small>主目标包含在群体直击中。按目标在范围内、指定重叠次数与姿态可持续维持估算。触发资源按需求列出。</small>
      </details>
      <details><summary>命中、晕眩和异常状态</summary>
        <Value label="目标等级 / 护甲 / 闪避" v={[selected.target.level,selected.target.armour,selected.target.evasion].join(' / ')}/>
        <Value label="火 / 冰 / 电 / 混沌抗性（穿透前）" v={Object.values(target.resist).join('% / ')+'%'}/>
        <Value label="生命 / 能量护盾" v={target.life+' / '+target.shield}/>
        <Value label="按平均秒伤折算击杀时间" v={sim.ttk==null?'—':sim.ttk<0.01?'<0.01 秒':sim.ttk} unit=" 秒"/>
        <Value label="异常 / 晕眩阈值" v={selected.target.threshold+' / '+selected.target.poise}/>
        <Value label="每秒尝试击中 / 命中" v={round(selected.attempts)+' / '+round(selected.landed)}/>
        <Value label="每秒重度晕眩积蓄" v={pct(selected.stun)}/>
        <Value label="首次重度晕眩约需" v={selected.firstStun??'—'} unit=" 秒"/>
        {selected.freeze>0&&<Value label="每秒冻结积蓄" v={pct(selected.freeze)}/>}
        <Value label="单次命中平均感电几率" v={pct(selected.shockChance)}/>
        <Value label="感电强度 / 持续时间" v={selected.shockEffect?round(selected.shockEffect)+'% / '+round(selected.shockSeconds)+' 秒':'—'}/>
        <Value label="感电覆盖率" v={pct(selected.shock)}/>
        <Value label={selected.ammo?'观察期最高累计易燃强度':'累计易燃强度'} v={pct(selected.flammable)}/>
        <Value label={selected.ammo?'期间平均点燃几率':'可点燃击中的点燃几率'} v={pct(selected.igniteChance)}/>
        {selected.bleed>0&&<Value label="流血持续时间" v={selected.bleedSeconds} unit=" 秒"/>}
        <small>按平均击中和连续输出时的覆盖率近似。易燃可叠加，点燃和流血分别按生效的最强一层估算。首次晕眩忽略积蓄衰减。</small>
      </details>
      <details><summary>冷却、魔力与生命回复</summary>
        <Value label="单次魔力消耗" v={selected.use.cost}/>
        <Value label="冷却时间" v={selected.use.skip?'耐力球跳过':selected.use.cooldown} unit=" 秒"/>
        <Value label="每秒可用次数 / 期间平均次数" v={round(selected.use.requested)+' / '+round(selected.use.rate)}/>
        <Value label="每秒魔力需求" v={selected.use.demand}/>
        {selected.use.supply.manaOnKill>0&&<Value label="每秒击败回复魔力" v={selected.use.supply.manaOnKill}/>}
        <Value label="每秒回魔（含期间药剂）" v={selected.use.regen}/>
        {!!selected.use.lifeCost&&<Value label="每次生命消耗（未限制施放）" v={selected.use.lifeCost}/>}
        {!!selected.manaOnHit&&<Value label="每秒击中回复魔力" v={selected.manaOnHit}/>}
        {!!selected.manaLeech&&<Value label="每秒魔力偷取" v={selected.manaLeech}/>}
        {!!selected.lifeLeech&&<Value label="每秒生命偷取" v={selected.lifeLeech}/>}
        {!!selected.lifePulse&&<Value label="间隔回复折合每秒生命" v={selected.lifePulse}/>}
        <Value label="魔力预计耗尽时间" v={selected.use.depletion??'期间可维持'} unit=" 秒"/>
        <Value label="期间结束剩余魔力" v={selected.use.manaLeft}/>
        <Value label="每秒击中回复生命" v={selected.lifeOnHit}/>
        <Value label="每秒击败回复生命" v={selected.lifeOnKill}/>
        <Value label="每秒生命净回复" v={selected.life}/>
        <small>{!c.manaLimited&&'魔力不足不降低输出。'}满魔开始，按平均消耗和可用回复估算。生命回复列出潜在总量，溢出部分未扣除。</small>
      </details>
      {!!selected.use.supply.rows.length&&<details><summary>药剂充能与咒符触发</summary>
        {selected.use.supply.rows.map(f=><Fragment key={f.slot}>
          <h5>{f.slot}</h5>
          <Value label="起始可用次数 / 期间使用" v={(f.free?'不限':f.available)+' / '+f.uses}/>
          <Value label="每秒充能 / 期末余量" v={round(f.gain)+' / '+round(f.remaining)}/>
          {f.onKill>0&&<Value label="击败额外获得 1 充能几率" v={pct(f.onKill)}/>}
          {f.charm?<>{f.immune&&<small>当前已免疫{f.element}，不会触发此咒符。</small>}{f.trigger&&<>
            {!!f.resistance&&<Value label={'触发时'+f.element+'抗性（未封顶）'} v={row(p,f.element+'抗性')+f.resistance} unit="%"/>}
            <Value label="生效时间占比" v={pct(f.uptime/c.seconds)}/>
            {!!f.resistance&&<Value label={'期间平均'+f.element+'抗性（未封顶）'} v={row(p,f.element+'抗性')+f.resistance*f.uptime/c.seconds} unit="%"/>}
            {!!f.lifeUsed&&<Value label="触发回复生命" v={f.lifeUsed}/>}
            {!!f.manaUsed&&<Value label="触发回复魔力" v={f.manaUsed}/>}
            {!!f.frenzyGained&&<Value label="获得狂怒球（消耗按技能设置）" v={f.frenzyGained}/>}
            {!!f.freezeImmune&&<Value label="免疫冻结覆盖率" v={pct(f.freezeImmune/c.seconds)}/>}
            {!!f.bleedImmune&&<Value label="免疫流血覆盖率" v={pct(f.bleedImmune/c.seconds)}/>}
          </>}</>:<>
            <Value label="每次回复 / 用时" v={round(f.recovery)+' / '+round(f.seconds)+' 秒'}/>
            <Value label="生效期间每秒回复" v={f.perSecond}/>
            <Value label="观察期内总回复" v={f.rate*c.seconds}/>
            {!!f.lifeLost&&<Value label="期间扣除生命" v={f.lifeLost}/>}
            {!!f.manaLost&&<Value label="期间扣除魔力" v={f.manaLost}/>}
            {f.local>0&&<small>成品面板已含 {f.local}% 本地回复量提高与品质。</small>}
          </>}
          {f.guards.map((guard,i)=><Value key={i} label={'每次获得防卫（持续 '+guard.seconds+' 秒）'} v={guard.amount}/>)}
        </Fragment>)}
        <small>按均匀获得充能、同一药剂效果结束后再使用估算。咒符只在设定的受击时刻尝试触发。</small>
      </details>}
    </>}

    {flag&&(!minionAttack(g.id)&&base?.hit.attack||bannerOnly)&&<details open={bannerOnly}>
      <summary>战旗覆盖与光环收益</summary>
      {c.simple?<Value label="固定战旗效果" v={active?c.bannerEffect+'%':'关闭'}/>:<>
      <Value label="每秒荣耀" v={flag.gain}/>
      <Value label="首次可放置" v={flag.first} unit=" 秒"/>
      <Value label="持续放置间隔" v={flag.interval} unit=" 秒"/>
      <Value label="满荣耀即放置的次数" v={flag.uses}/>
      <Value label="预计覆盖率 / 实际采用" v={pct(flag.coverage)+' / '+pct(active)}/></>}
      {base&&boosted&&<>
        <Value label="光环外主目标秒伤" v={base.total}/>
        <Value label="光环内主目标秒伤" v={boosted.total}/>
        <Value label="光环内每秒攻击次数" v={boosted.hit.panelRate}/>
        <Value label="光环内主手命中值" v={boosted.hit.hands[0].accuracy?.rating??'—'}/>
        <Value label={c.simple?'固定效果秒伤变化':'满覆盖秒伤变化'} v={sim.gain}/>
      </>}
      {!sim.available&&<small>战旗未启用或精魂不足，当前不计入光环。</small>}
      {!c.simple&&<small>{bannerOnly?'按设定的每秒攻击命中数预览。':'按光环外所有目标的每秒命中数估算。'}选择「已在光环内」可单独查看满覆盖效果。</small>}
    </details>}
  </div>
}
