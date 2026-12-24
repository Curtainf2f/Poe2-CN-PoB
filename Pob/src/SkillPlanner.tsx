import {SectionLinks} from './SectionLinks'
import {supportMilestones} from './passiveRules'
import {NumberBox} from './NumberBox'
import {useContext,useMemo,useState} from 'react'
import {NumberField,Scenario} from './BattlePanel'
import {resolveStep} from './comboSteps'
import {equipped,gemRequirements,manaRegeneration,mod,skillProfile,windDancerBuff,windDancerId,windDancerMax,withPassives} from './battleRules'
import {panelDefences} from './survival'
import {weaponLabel,weaponSlots,type WeaponSet} from './equipment'
import {weaponSkills,setWeaponLinks,supportCounts,type NativeSkill} from './weaponSkills'
import {alternateScene,compareDamage,damagePreview,outputChange} from './assessment'
import {SkillConditions} from './SkillConditions'
import {areaText} from './output'
import {combinedOutput} from './rating'
import {SceneGains,useRating} from './GlobalRating'
import {canReserve,detach,countLimit,isMulti,link,skills,socketed,
  isMagus,isZealot,type SkillReference,type Skill,type Link,type Loadout} from './gems'
import {Change,Finder,GemIcon,Source,note,weapon,type LinkActions} from './GemFinder'
import {editSkillGroup,weaponGroup} from './supportRatings'
import {useGearCalculation} from './useGearCalculation'
import {character,displayMovement,extraArmour,round,selfBlind} from './character'
import {HitCard} from './SkillData'
import {unmodelled} from './totals'
import {effectiveLevel,effectiveQuality,minionAttack,partsOf} from './mechanics'
import {previewHit} from './damage'
import {effects,supportValues} from './reference'
import type {Library,Plan} from './plans'
import {resolve} from './passives'
import {arenaPreview} from './passiveMechanics'
import './skills.css'

type Props={library:Library,update:(s:Loadout,combat?:Plan['combat'])=>void,panel:boolean,initialGroup?:number,equip:(n:WeaponSet)=>void}
type Profile=ReturnType<typeof character>
function SpiritBar({profile}:{profile:Profile}){
  const {spirit:{used,left,unknown},spiritTotal:spirit}=profile
  return <div className="spiritBar" aria-live="polite">
    <div className="line"><b>已计入 {used} / {spirit}</b>
    <span className={left<0?'loss':unknown?'pending':'gain'}>{left<0?'超出 '+(-left):unknown?'另有 '+unknown+' 组待核对':'剩余 '+left}</span></div>
    <div><i style={{width:(!used?0:Math.min(100,100*used/Math.max(1,spirit)))+'%',background:left<0?'#ed8977':undefined}}/></div>
  </div>
}
function Editor({g,profile:origin,set,remove,links}:{g:Link,profile:Profile,set:(next:Link)=>void,remove:()=>void,links:LinkActions}){
  const scenario=useContext(Scenario)
  const profile=skillProfile(g,origin)
  const active=g===scenario.group&&!scenario.combo.enabled
  const [preview,view]=useState(0)
  const choice=active?scenario.choice:preview
  const output=(scenario.scene==='mapping'?'刷图':'首领')+'输出'
  const s=skills.get(g.id)!,r=profile.reservations.get(g)!,level=g.level-1,req=s.req[level]
  const requirements=gemRequirements(g,origin)
  const levelOf=(mode:WeaponSet)=>requirements.sets.find(s=>s.mode===mode)!.effectiveLevel
  const viewedLevel=levelOf(origin.loadout.mode),castLevel=levelOf(profile.loadout.mode)
  return <section className="skillEditor">
    <nav><GemIcon gem={s}/><h2>{s.name}</h2><label><input type="checkbox" checked={g.enabled}
      onChange={e=>set({...g,enabled:e.target.checked})}/>启用</label><button className="loss" onClick={remove}>移除技能</button></nav>
    {g.enabled&&previewHit(g,profile,choice)&&<div className="line outputChoice">
      {active?<strong className="gain">当前{output}</strong>:<>
        <button onClick={()=>scenario.single(g,choice)}>设为{output}</button>
        <small>{scenario.combo.enabled?'切换为单技能，保留连招步骤':'正在预览，未改变评分'}</small>
      </>}
    </div>}
    <div className="gemIntro"><Source gem={s}/><small>{s.tags.join(' · ')}</small>
      {s.weapon&&<small>需要 {weapon(s)}</small>}
      <div className="line"><label>使用武器组 <select aria-label="技能武器组" value={g.weaponSet??''}
        onChange={e=>set({...g,weaponSet:e.target.value?Number(e.target.value) as WeaponSet:undefined})}>
        <option value="">{origin.sets.length===3?'三组均可':'两组均可'}</option>
        {origin.sets.map(n=><option key={n} value={n}>仅武器组 {weaponLabel(n)}</option>)}
      </select></label>
      <small>{g.weaponSet?'仅在武器组 '+weaponLabel(g.weaponSet)+' 生效，施放时自动切换武器和天赋树。':'可在任一武器组施放，连招可逐步指定。'}</small></div>
      {canReserve(g)&&origin!==profile&&<small>武器组 {weaponLabel(profile.loadout.mode)} 剩余精魂 {profile.spirit.left} / {profile.spiritTotal}</small>}
      <div className="line"><NumberBox label="宝石等级" min={s.tier} max={20} value={g.level} change={level=>set({...g,level})}/>
        <NumberBox label="品质 %" max={20} value={g.quality} change={quality=>set({...g,quality})}/>
        {effectiveQuality(g,profile.skillStats)!==g.quality&&<small>含天赋 {effectiveQuality(g,profile.skillStats)}% 品质</small>}
        {isMulti(s)&&<label><input type="checkbox" checked={r.auto} disabled={g.override!==undefined}
          onChange={e=>set({...g,autoCount:e.target.checked})}/>按精魂自动计算数量</label>}
        {r.auto?<strong>自动 {r.total===null?'待核对':r.count+' 个'}</strong>:
          countLimit(s)>1&&<NumberBox label="数量" min={1} max={countLimit(s)} value={g.count}
            change={count=>set({...g,count,...(isMulti(s)?{autoCount:false}:{})})}/>}</div>
      {r.auto&&<small>先扣除其他固定保留，再按技能组顺序分配剩余精魂。{r.total===null?'请先核对保留未知的技能组。':''}</small>}
      {minionAttack(g.id)&&<small>按持续在场并攻击的数量估算。{g.id==='RaiseZombiePlayer'?'普通魔卫最多 10 个，未计强化和补召耗时。':'按单目标炸弹命中估算，未计指令引爆。'}</small>}
      {(viewedLevel!==g.level||viewedLevel!==castLevel)&&<small>
        面板 {weaponLabel(origin.loadout.mode)} 组 {viewedLevel} 级（宝石 {g.level} 级）
        {origin!==profile&&' · 施放 '+weaponLabel(profile.loadout.mode)+' 组 '+castLevel+' 级'}
      </small>}
      <small><span className={req>profile.loadout.level?'loss':''}>宝石原始需求 · 等级 {requirements.level}</span>
        {requirements.base.map(({name,value})=><span key={name}> · {name} {value}</span>)}
        {s.mana&&' · 宝石原始魔力消耗 '+s.mana[level]}{!!s.crit&&' · 基础暴击率 '+s.crit[level]+'%'}</small>
      {requirements.base.length>0&&<div>
        <small>各组属性 / 减需后估算 · 装备加等级不提高宝石需求</small>
        {requirements.sets.map(({mode,attributes})=><small key={mode}>
          {weaponLabel(mode)}{mode===origin.loadout.mode?'（面板）':''}{g.weaponSet===mode?'（施放）':''}
          {attributes.map(({name,value,current,missing},i)=><span key={i} className={missing?'loss':''}>
            {' · '+name+' '+current+' / '+value+(missing?'，缺 '+missing:'')}</span>)}
        </small>)}
      </div>}
      {g.quality>0&&!s.efficiency&&<small>已按当前品质计算支持的效果。其余属性见下方计算说明。</small>}
    </div>
    <SkillConditions g={g} p={profile}/>
    {canReserve(g)&&<div className="reserveBox">
      <div className="line"><h2>精魂 {r.total??'待核对'}{!g.enabled?' · 未计入':''}</h2>
      <label><input type="checkbox" checked={g.override!==undefined} onChange={e=>set({...g,
        ...(r.auto?{autoCount:false,count:Math.max(1,r.count)}:{}),override:e.target.checked?r.estimate??0:undefined})}/>手填整组</label></div>
      {g.override!==undefined&&<NumberBox label="实际保留" value={g.override} max={99999} change={override=>set({...g,override})}/>}
      <small>{r.each===null?'需要核对嵌入技能和实际保留，可手填整组精魂。':
        '（基础 '+(r.base??0)+' + 辅助 '+r.extra+'）× '+r.multiplier+' ÷ '+(100+r.efficiency)+'% ≈ '+r.each+(isMulti(s)?' / 个，共 '+r.count+' 个':'')}</small>
    </div>}
    <LinkedSupports g={g} set={set} {...links}/>
    <HitCard g={g} profile={origin} choice={choice} choose={n=>active?scenario.select(g,n):view(n)}/>
  </section>
}

function LinkedSupports({g,native,set,choose,replace,ratings}:LinkActions&{g:Link,native?:NativeSkill,set:(next:Link)=>void}){
  const limit=native?.limit??5
  function focusSlot(index?:number){
    choose(index)
    document.querySelector('.gemFinder')?.scrollIntoView?.({block:'nearest'})
  }
  return <>
    <nav><h2>辅助宝石</h2><small>{g.supports.length} / {limit}</small>
      <button onClick={()=>focusSlot()} disabled={g.supports.length>=limit}>＋ 连接</button></nav>
    {!g.supports.length&&<footer>在宝石库选择辅助。列表会按技能类型和已连接的辅助筛选。</footer>}
    {socketed(g).map((item,i)=>{
      const removal=ratings?.removals[i]
      return <div key={item.id} className="gemRow linkedSupport" data-selected={i===replace}><GemIcon gem={item}/>
      <span>{item.name} <Source gem={item}/>{i>=limit&&<small className="loss">孔位未解锁，未计入</small>}<small>{[note(item),supportValues[item.id]?.join(' · ')||effects[item.id]].filter(Boolean).join(' · ')}</small>
        {removal&&<small>移除后综合分 <Change value={removal.rating.score}/>
          {removal.count>1&&' · 含连带移除 '+(removal.count-1)+' 颗'}
          {removal.rating.warnings.length>0&&' · '+removal.rating.warnings.join(' · ')}</small>}
      </span>
      <div>{i<limit&&<button aria-label={'替换'+item.name} aria-pressed={i===replace} onClick={()=>focusSlot(i===replace?undefined:i)}>替换</button>}
      <button aria-label={'移除'+item.name} onClick={()=>{
        const next=detach(g,item.id,native?.skill)
        if(next.supports.length===g.supports.length-1||confirm('依赖该辅助的连接也会移除，继续吗？')) set(next)
      }}>移除</button></div></div>
    })}
  </>
}

function SocketRow({row}:{row:NativeSkill}){
  const gems=socketed(row)
  return <span className="nativeSockets" aria-label={'已连接 '+gems.length+' / '+row.limit}>
    {Array.from({length:row.limit},(_,i)=><i key={i} title={gems[i]?.name??'空孔'}>
      {gems[i]&&<GemIcon gem={gems[i]}/>}
    </i>)}
  </span>
}

function SupportMeter({profile}:{profile:Profile}){
  const {colors,route}=profile
  const ordinary=supportCounts(profile.loadout,[])
  const withGrants=supportCounts(profile.loadout,profile.grantedSkills)
  const {node,entries,threshold,bonus}=supportMilestones
  const active=route.ids.includes(node)&&(!route.weapons[node]||route.weapons[node]===profile.loadout.mode)
  return <section className="supportMeter" aria-label="辅助宝石统计" aria-live="polite">
    <div><b>宝石爱好者</b><small>{active?'已点亮':'当前组未点亮'} · 普通技能 + 天赋 + 当前组武器</small></div>
    {entries.map(([label,key,stat],i)=>{
      const count=colors[key]
      return <div key={key} className={'meterColor c'+(i+1)}>
        <div className="line"><b>{label}　{count} / {threshold}</b><small>技能 {ordinary[key]} · 天赋 {withGrants[key]-ordinary[key]} · 武器 {count-withGrants[key]}</small></div>
        <small className={active&&count>=threshold?'gain':''}>{stat} +{bonus}% · {count<threshold?'还差 '+(threshold-count)+' 颗':active?'已生效':'已达标'}</small>
        <span><i style={{width:Math.min(100,count*100/threshold)+'%'}}/></span>
      </div>
    })}
  </section>
}

function DamagePreview({profile,other,items}:{profile:Profile,other:Profile|null,items:Library['items']}){
  const [editing,edit]=useState(false)
  const {c,group,choice,combo,select,open,scene,settings}=useContext(Scenario)
  const current=useMemo(()=>damagePreview(profile,c,group,choice,combo),[profile,c,group,choice,combo])
  const {active,target,dps,notice,available}=current
  const peer=useMemo(()=>other&&dps!=null?compareDamage(current,other):null,[current,other,dps])
  const {opts}=useRating()
  const mapping=scene==='mapping'
  const alternate=useMemo(()=>other&&settings&&alternateScene(settings,settings.plans[settings.active],profile,mapping,'rounds'),
    [other,settings,profile,mapping])
  const compared=useMemo(()=>alternate&&other&&compareDamage(alternate,withPassives(other,alternate.c)),[alternate,other])
  const {output,scenes}=combinedOutput({damage:outputChange(peer,current),dual:other&&settings?{
    mapping,bossArea:settings.weights?.area,alternate:outputChange(compared,alternate)
  }:undefined},opts)
  const delta=peer?.dps!=null&&dps!=null?round(dps-peer.dps):null
  const groups=profile.loadout.groups
  const parts=active?partsOf(active.g.id):[]
  const minions=current.rotation?.minions??active?.sim.minions??[]
  const minionDps=minions.reduce((sum,s)=>sum+s.dps,0)
  const mode=active?[skills.get(active.g.id)?.name,parts.length>1&&parts[active.selected]?.name].filter(Boolean).join(' · '):
    combo.enabled?'技能连招':'单技能'
  return <section className="damagePreview">
    <div className="damageOverview">
      <div><h2>伤害预览 · {mode}</h2><small>{target.name} Lv.{target.level} · {c.distance} 米</small></div>
      {dps!=null?<div className="damageNumbers" aria-live="polite">
        <div><small>{scene==='mapping'?'群体':'首领'}综合秒伤</small><strong>{dps.toFixed(2)}</strong>
          {!!minions.length&&<small>角色 {round(dps-minionDps)} · 召唤物 {round(minionDps)}</small>}</div>
        <div><small>技能范围{peer?.area!=null?' · 对比 '+areaText(peer.area):''}</small><strong>{areaText(current.area)}</strong></div>
        {peer?.dps!=null&&delta!=null&&<div>
          <small>对比方案秒伤 {round(peer.dps)}</small>
          <strong className={delta>0?'gain':delta<0?'loss':''}>当前 {delta>0?'+':''}{delta}
            {peer.dps>0&&'（'+(delta>0?'+':'')+round((dps-peer.dps)*100/peer.dps)+'%）'}</strong>
        </div>}
        {output!=null&&<div><small>综合输出收益</small><strong className={output>0?'gain':output<0?'loss':''}>{output>0?'+':''}{round(output)}%</strong></div>}
      </div>:!notice&&<small>请在「技能」页启用输出技能，并核对武器要求。</small>}
      <SceneGains values={scenes}/>
      <div className="line">
        {!combo.enabled&&active&&<button aria-expanded={editing} onClick={()=>edit(!editing)}>{editing?'收起技能设置':'设置技能使用'}</button>}
        <button onClick={open}>战斗设置 →</button>
      </div>
    </div>
    <div className="setDamage" aria-label="武器组秒伤对比">
      {profile.sets.map(n=>{
        const selected=profile.loadout.mode===n
        const currentProfile=selected?profile:profile.alternate(n)
        const profileGear=currentProfile.gear
        const value=selected?current:damagePreview(currentProfile,c,active?.g??group,active?.selected??choice,combo)
        return <div key={n} data-current={selected}>
          <strong>武器组 {weaponLabel(n)}{selected?' · 当前':''}</strong>
          <b>{value.dps!=null?value.dps.toFixed(2)+' 秒伤':'无法计算'}</b>
          <small>{weaponSlots.map(s=>{
            const id=profileGear[s],item=items[id!]
            return s+' '+(item?'#'+(id!+1)+' '+(item.name||item.base)+(currentProfile.activeGear[s]==null?'（未生效）':''):'空')
          }).join('　')}</small>
          {value.active?.g.weaponSet&&<small>{value.active.sim.mode===n?'本组施放':'自动切换至武器组 '+weaponLabel(value.active.sim.mode)+' 施放 · '+value.active.sim.swapTime+' 秒'}</small>}
          {!selected&&value.notice&&<small>{value.notice}</small>}
          {!active&&value.active&&<small>{skills.get(value.active.g.id)?.name}</small>}
        </div>
      })}
      {combo.enabled&&combo.steps.some(s=>s.enabled&&resolveStep(groups,s).mode)&&<small>分别从各组起手，技能限定的武器组优先。</small>}
    </div>
    {(notice||peer?.error)&&<footer role="status">{notice||'对比方案无法比较，'+peer?.error}</footer>}
    {editing&&!combo.enabled&&active&&<div className="ratingPage usageSettings">
      <div className="comboPanel">
        <div className="line">
            <label>输出技能<select aria-label="输出技能" value={active.index} onChange={e=>select(groups[+e.target.value],0)}>
              {available.map(i=><option key={i} value={i}>第 {i+1} 组 · {skills.get(groups[i].id)?.name}</option>)}
            </select></label>
            {parts.length>1&&<label>形态<select aria-label="输出技能形态" value={active.selected}
              onChange={e=>select(active.g,+e.target.value)}>
              {parts.map((part,i)=><option key={i} value={i}>{part.name}</option>)}
            </select></label>}
            <NumberField k="seconds" title="观察秒数" min={1} max={300}/>
        </div>
      </div>
    </div>}
  </section>
}

function DefenceNotes({profile:p}:{profile:Profile}){
  const {level,itemArmour,itemEvasion,evade,deflect,prevented,applied}=panelDefences(p)
  const blind=selfBlind(p.skillStats),wind=equipped(p,windDancerId)
  const bonus=wind&&windDancerBuff(wind,p.skillStats,mod(p,'风舞者层数'))
  const extra=extraArmour(p.rows.find(r=>r.name==='护甲')!,p.skillStats)
  return <footer className="movementNote defenceNotes">
    {wind&&bonus&&<div className="line">
      <NumberField k="windDancerStages" title="风舞者层数" min={0} max={windDancerMax}/>
      {p.spirit.left<0?'精魂不足，未生效':<>闪避值总增 {bonus.more}% · 受击清零，每 {bonus.seconds} 秒恢复一层</>}
    </div>}
    {!!blind&&<small>{blind>0?'反转致盲':'自身致盲'}使闪避值和命中值{blind>0?'总增':'总降'} {Math.abs(blind)}%。</small>}
    {!!extra&&<small>按基础闪避值的 {mod(p,'闪避提供护甲%')}% 获得额外护甲，计入护甲加成后为 +{extra}。闪避值的提高和总增不放大这部分护甲。</small>}
    <small>物品护甲 {itemArmour} · 物品闪避 {itemEvasion} · 每秒魔力再生 {manaRegeneration(p).toFixed(1)}</small>
    {applied.some(x=>x.type!=='物理'&&x.armour>0)&&<small>各类击中生效护甲　{applied.map(x=>x.type+' '+x.armour).join(' · ')}</small>}
    <small>面板参考（{level} 级怪物）　闪避 {round(evade)}% · 偏转 {round(deflect)}% · 偏转阻挡 {prevented}%。生存评分按战斗目标另算。</small>
  </footer>
}

function Panel({library,profile}:{library:Library,profile:Profile}){
  const [comparison,compare]=useState(-1)
  const {c}=useContext(Scenario)
  const other=useMemo(()=>comparison>=0&&comparison!==library.active&&library.plans[comparison]?
    withPassives(character(library,comparison),c):null,[comparison,library,c])
  const {rows,extra}=profile
  const excluded=profile.excluded.filter(unmodelled)
  return <div className="panelGrid">
    <DamagePreview profile={profile} other={other} items={library.items}/>
    <section>
    <nav><h2>基础属性估算</h2>
      <select aria-label="对比方案" value={comparison} onChange={e=>compare(+e.target.value)}>
        <option value={-1}>选择对比方案</option>
        {library.plans.map((p,i)=>i!==library.active&&<option key={i} value={i}>{p.name}</option>)}
      </select></nav>
    {profile.failures.map(({message})=><small key={message}>未生效 · {message}</small>)}
    {!!profile.conditional.length&&<small>本表含当前场景的天赋加成。技能页的单次击中仅计常驻属性。</small>}
    {!!(profile.skillStats.get('闪避获得偏转%')||profile.skillStats.get('护甲获得偏转%'))&&
      <small>偏转基础值由最终闪避值的 {profile.skillStats.get('闪避获得偏转%')??0}% 和最终护甲的 {profile.skillStats.get('护甲获得偏转%')??0}% 相加，不扣除原属性。</small>}
    <div className="statScroll" role="region" tabIndex={0} aria-label="角色属性对照，可左右滚动"><table className="characterStats"><thead>
      <tr><th>属性</th><th>基础</th><th>装备</th><th>天赋</th><th>剧情奖励</th><th>主线惩罚</th><th>总提高</th><th>当前</th>
      {other&&<><th>对比</th><th>差值</th></>}</tr></thead>
      <tbody>{rows.map((r,i)=>{
        const delta=round(r.value-(other?.rows[i].value??0))
        if(r.name==='移动速度修正')return <tr key={r.name} className="movementStat">
          <td>{r.name}</td><td>{r.base}%</td><td>{r.gear}%</td><td>{r.flat}%</td><td>{r.story}%</td>
          <td>—</td><td>{r.inc}%</td><td><strong>{displayMovement(r.value)}</strong></td>
          {other&&<><td>{displayMovement(other.movement.value)}</td><td className={delta>0?'gain':delta<0?'loss':''}>{displayMovement(delta)}</td></>}
        </tr>
        return <tr key={r.name}><td>{r.name}</td><td>{r.base}</td><td>{r.gear}</td><td>{r.flat}</td><td>{r.story||!r.storyInc?r.story+(r.percent?'%':''):''}{r.storyInc?(r.story?' / ':'')+'提高 '+r.storyInc+'%':''}</td>
          <td className={r.penalty?'loss':''}>{r.penalty?r.penalty+'%':'—'}</td>
          <td>{r.percent?'—':(r.inc+r.storyInc)+'%'}</td><td><strong>{r.value}{r.percent?'%':''}</strong></td>
          {other&&<><td>{other.rows[i].value}{r.percent?'%':''}</td><td className={delta>0?'gain':delta<0?'loss':''}>{delta>0?'+':''}{delta}{r.percent?'%':''}</td></>}
        </tr>
      })}</tbody></table></div>
    <DefenceNotes profile={profile}/>
    <footer className="movementNote">
      移动速度修正 <strong>{displayMovement(profile.movement.value)}</strong>　胸甲 −{profile.movement.chest}% · 盾牌 −{profile.movement.shield}%
      {profile.movement.ignore?'（已免除惩罚）':''}。基础速度 {100-profile.movement.penalty}% × 提高后的倍率 {100+profile.movement.increased}%，取整前修正 {displayMovement(profile.movement.raw)}。
    </footer>
    {other&&<footer>差值为当前减去对比方案，抗性差值按百分点显示。对比角色为 {other.role.name}，主线 {other.campaign.stage}（元素抗性 {other.campaign.penalty}%），等级 {other.loadout.level}，武器组 {other.loadout.mode}，已计入精魂 {other.spirit.used} / {other.spiritTotal}{other.spirit.unknown?'，另有待核对的保留':''}。</footer>}
    <details><summary>属性算法与主线惩罚 · 元素抗性 {profile.campaign.penalty}%</summary>
      <small>基础生命 = 16 + 等级 × 12 + 力量 × {profile.giant?1:2}。基础魔力 = 30 + 等级 × 4{!profile.skillStats.has('无智慧加成')&&' + 智慧 × 2'}。天赋提供的额外加成另计。</small>
      <small>力量、敏捷、智慧、生命上限和魔力上限四舍五入，其他常规属性向下取整。抗性已扣除「{profile.campaign.stage}」的主线惩罚，表中保留超出上限的部分。</small>
    </details>
    <details><summary>更多属性与加成</summary>
      <div className="breakdown">
        <div className="breakdownRow"><span>每秒生命再生</span><strong>{round(profile.regen)}</strong></div>
        {profile.equipment.pulse&&<div className="breakdownRow"><span>每 {profile.equipment.pulse.seconds} 秒回复生命</span><strong>{round(profile.pulseLife)}</strong></div>}
        {[...profile.skillStats].filter(([k])=>k!=='移动速度%'&&!rows.some(r=>r.name===k)).map(([key,n])=>
          <div className="breakdownRow" key={key}><span>{key.replace(/^(命中值|晕眩阈值)%$/,'$1提高').replace(/%$/,'').replace('技能等级:','技能等级 · ')}</span>
            <strong>{n>0?'+':''}{round(n)}{key.endsWith('%')?'%':''}</strong></div>)}
      </div>
      <small>列出装备与当前武器组天赋的固定加成和提高值。需要满足特定技能类型的加成仅用于相符的技能。</small>
    </details>
    <details><summary>含未计入效果的装备词条和天赋 · {excluded.length+extra.length}</summary>
      {excluded.map((e,i)=><small key={i}>{e.slot} · {e.raw}（{e.reason}）</small>)}
      {extra.map(e=><small key={e.id}>{resolve(profile.route,e.id).name} · {e.lines.join('，')}</small>)}
      <small>武器与防具局部词缀以成品面板为准。珠宝只计入已镶嵌且能识别的词条。触发效果和条件增益未作为常驻属性。</small>
    </details>
  </section></div>
}

export function SkillPlanner({library,update,panel,initialGroup=0,equip}:Props){
  const scenario=useContext(Scenario)
  // Skill previews use the unconditioned character. BattlePanel applies its own scenario.
  const profile=useMemo(()=>character(library),[library]),plan=profile.loadout,groups=plan.groups
  const weapons=useMemo(()=>panel?[]:weaponSkills(library.plans[library.active],library.items,n=>profile.alternate(n).activeGear),
    [panel,library,profile])
  const granted=profile.grantedSkills
  const [index,select]=useState(groups[initialGroup]?initialGroup:0),[pick,toggle]=useState(!groups.length&&!weapons.length&&!granted.length)
  const [selected,chooseWeapon]=useState<string|undefined>(groups.length?undefined:granted[0]?.key??weapons[0]?.key)
  const native=granted.find(w=>w.key===selected)??weapons.find(w=>w.key===selected)
  const arena=native?.id==='WeaponmasterBloodLossReservationPlayer'&&'node' in native?
    arenaPreview(plan.level,100,0,0,native.effectiveLevel-native.level):undefined
  const g=native?weaponGroup(native):groups[index]
  const [replace,slot]=useState<number>(),[trialMode,simulate]=useState<WeaponSet>()
  const mode=native?.mode??trialMode??plan.mode
  const {c,group,choice,combo}=scenario,{opts}=useRating()
  const inputs=useMemo(()=>({library,c,group,choice,combo,opts,index,weapon:native?.key,mode,replace}),
    [library,c,group,choice,combo,opts,index,native?.key,mode,replace])
  const result=useGearCalculation('supports',inputs,!panel&&!pick&&!!g)
  function choose(i?:number){slot(i);toggle(false)}
  const links={replace:pick?undefined:replace,choose,ratings:result?.value}
  function jumpTo(target:'.gemFinder'|'.skillEditor'){
    if(window.matchMedia?.('(max-width:740px)').matches)
      window.requestAnimationFrame?.(()=>document.querySelector(target)?.scrollIntoView?.({block:'start'}))
  }
  function addSkill(s:Skill){
    jumpTo('.skillEditor')
    chooseWeapon(undefined)
    const next=link(s)
    update({...plan,groups:[...groups,next]})
    select(groups.length);choose()
  }
  function edit(next:Link){
    if(next.supports!==g.supports)slot(undefined)
    if(native){update(setWeaponLinks(plan,native,next.supports));return}
    const {skills,combat}=editSkillGroup(library.plans[library.active],index,next)
    update(skills,combat)
  }
  function editReference(index:number,patch:Partial<SkillReference>){
    update({...plan,references:plan.references?.map((row,i)=>i===index?{...row,...patch}:row)})
  }
  function remove(){
    if(!confirm('移除「'+skills.get(g.id)!.name+'」和其辅助宝石？'))return
    const updated=groups.filter((_,i)=>i!==index)
    scenario.select(g===scenario.group?undefined:scenario.group,scenario.choice,updated)
    update({...plan,groups:updated})
    select(Math.max(0,index-1));slot(undefined);toggle(groups.length===1)
  }
  return <div className="skillPage">
    <section className="skillTools line">
      <strong>{profile.role.name}{profile.asc?' · '+profile.asc.name:''}</strong>
      <select aria-label="面板武器组" value={plan.mode} onChange={e=>{simulate(undefined);update({...plan,mode:+e.target.value as WeaponSet})}}>
        {profile.sets.map(n=><option key={n} value={n}>武器组 {weaponLabel(n)}</option>)}
      </select>
      <NumberBox label="手动指定精魂" value={plan.spirit||undefined} max={99999} change={spirit=>update({...plan,spirit})}/>
      {plan.spirit>0&&<button type="button" onClick={()=>update({...plan,spirit:0})}>恢复自动计算（{profile.autoSpirit}）</button>}
      <SpiritBar profile={profile}/>
      {scenario.notice&&(!panel||!scenario.combo.enabled)&&<em role="status">{scenario.notice}</em>}
      <small>剧情精魂 +{profile.storySpirit} · 装备 +{profile.equipment.bonuses.get('精魂')??0} · 自动总量 {profile.autoSpirit}
        {plan.spirit>0&&<strong className={plan.spirit<profile.autoSpirit?'loss':undefined}> · 已手动指定 {plan.spirit}，不随剧情和装备更新</strong>}
      </small>
    </section>
    {profile.route.ids.includes(supportMilestones.node)?<SupportMeter profile={profile}/>:
      <details className="supportFold"><summary>辅助宝石统计 · 宝石爱好者未点亮</summary><SupportMeter profile={profile}/></details>}
    {!!plan.references?.length&&<section>
      <strong>WeGame 召唤物</strong>
      {plan.references.map((row,i)=><div key={i}>
        <div className="line"><b>第 {groups.length+i+1} 组 · {row.name} Lv.{row.level}</b>
          {isMagus(row)?<label><input type="checkbox" checked={row.count!==0}
            onChange={e=>editReference(i,{count:e.target.checked?1:0})}/>启用 · 升华赠予，保留 0 精魂</label>:
            row.source==='技能槽'&&<>
              <NumberBox label="在场数量" value={row.count??1} max={99} change={count=>editReference(i,{count})}/>
              <NumberBox label="每只实际保留" value={row.reserve} max={99999} change={reserve=>editReference(i,{reserve})}/>
              {row.reserve!==undefined&&<span>合计 {(row.count??1)*row.reserve} 精魂</span>}
            </>}
        </div>
        <div className="line">{row.sockets.map((name,j)=>isMagus(row)?
          <NumberBox key={j} label={name+'等级'} min={1} max={40} value={row.levels?.[j]||undefined}
            change={n=>editReference(i,{levels:row.sockets.map((_,k)=>j===k?n:row.levels?.[k]??0)})}/>:
          <span key={j}>{name}</span>)}
          {isZealot(row)&&<>
            <label><input type="checkbox" checked={!!row.spark} onChange={e=>editReference(i,{spark:e.target.checked})}/>混沌试炼 · 电火花型</label>
            {row.spark&&<NumberBox label="每次施法单体命中" value={row.hits??1} min={1} max={20} change={hits=>editReference(i,{hits})}/>}
          </>}
        </div>
        {isMagus(row)?<small>按瘟疫、精华吸取轮流施放估算。缺少法术等级时请补填。</small>:
          <small>{row.spark?'额外投射物不自动折算为同一目标的命中数。':'未确认支持的灵体变体，仅记录保留。'}</small>}
      </div>)}
    </section>}
    {!panel&&<SectionLinks sections={[['技能组','.groupList'],[g?'当前技能':'选择技能',g?'.skillEditor':'.gemStart'],['宝石库','.gemFinder']]}/>}
    {panel?<Panel library={library} profile={withPassives(profile,scenario.c)}/>:<div className="skillGrid">
      <section className="groupList">
        <nav><h2>技能组 · {groups.length}</h2><button onClick={()=>{toggle(true);jumpTo('.gemFinder')}}>＋ 添加</button></nav>
        {!!granted.length&&<details className="weaponFold" open>
          <summary>天赋授予技能 · {granted.length}</summary>
          {granted.map(row=><button key={row.key} className="weaponSkillRow" aria-pressed={row===native}
            aria-label={'天赋授予 '+row.skill.name} onClick={()=>{chooseWeapon(row.key);choose();jumpTo('.skillEditor')}}>
            <b>赋</b><span>{row.skill.name} <small>等级 {row.effectiveLevel} · {row.source}</small>
              <SocketRow row={row}/></span>
          </button>)}
        </details>}
        {(!!weapons.length||profile.sets.length===3)&&<details className="weaponFold" open={!!native&&'slot' in native}>
          <summary>武器自带技能 · {weapons.length}</summary>
          {weapons.map(row=><button key={row.key} className="weaponSkillRow" aria-pressed={row===native}
            aria-label={'武器组 '+weaponLabel(row.mode)+' '+row.slot+' '+row.skill.name}
            onClick={()=>{chooseWeapon(row.key);choose();jumpTo('.skillEditor')}}>
            <b>{weaponLabel(row.mode)}</b>
            <span>{row.skill.name} <small>等级 {row.level} · {row.slot}{!row.enabled?' · 未生效':''}</small>
              <SocketRow row={row}/></span>
          </button>)}
          {profile.sets.length===3&&profile.sets.filter(n=>!weapons.some(w=>w.mode===n)).map(n=>
            <button key={n} className="weaponSkillRow" onClick={()=>equip(n)}>
              <b>{weaponLabel(n)}</b><span>{profile.alternate(n).gear.主手==null?'未装备主手':'未识别自带技能'}<small>前往装备 →</small></span>
            </button>)}
        </details>}
        {!groups.length&&<footer>从宝石库添加技能。可按中文、英文、武器和标签搜索。</footer>}
        {groups.map((entry,i)=>{
          const s=skills.get(entry.id)!
          const choice=entry===scenario.group?scenario.choice:0
          const cast=skillProfile(entry,profile)
          const r=cast.reservations.get(entry)!
          const hit=previewHit(entry,cast,choice)
          const level=hit?.level??effectiveLevel(entry,cast.skillStats)
          const summary=hit?.reason===null&&!hit.triggered?
            (hit.dps==null?'平均击中 '+hit.average.toFixed(2):'每秒伤害 '+hit.dps.toFixed(2)):null
          return <button key={i} className="gemRow" style={{order:!scenario.combo.enabled&&entry===scenario.group?0:1}} aria-pressed={!native&&i===index} onClick={()=>{chooseWeapon(undefined);select(i);choose();jumpTo('.skillEditor')}}>
            <GemIcon gem={s}/><span>{s.name}{entry===scenario.group&&!scenario.combo.enabled&&<small className="gain">{scenario.scene==='mapping'?'刷图':'首领'}输出</small>}<small>等级 {level}{entry.level!==level&&'（宝石 '+entry.level+'）'} · 辅助 {entry.supports.length}
            {entry.weaponSet&&' · 仅 '+weaponLabel(entry.weaponSet)}
            {!entry.enabled?' · 已停用':canReserve(entry)?' · 精魂 '+(r.total??'待定'):''}</small>
            {entry.enabled&&summary&&<small className="skillSummary">{minionAttack(entry.id)&&(r.auto?'自动 ':'')+r.count+' 个 · 每个'}{summary}</small>}</span>
          </button>
        })}
      </section>
      {native?<section className="skillEditor">
        {'node' in native?<>
          <nav><h2>{native.skill.name}</h2><small>天赋授予 · {native.source}</small></nav>
          <div className="gemIntro">
            <strong>技能等级 {native.effectiveLevel}{native.effectiveLevel!==native.level&&'（基础 '+native.level+'）'}
              {' · 精魂 '+(profile.reservations.get(native.group)?.total??'待核对')}</strong>
            <SocketRow row={native}/>
            {arena&&<small>物理击中额外造成 {arena.loss}% 失血。按消耗失血量的 {arena.usePct}% 偷取生命，击杀时按剩余失血量的 {arena.killPct}% 偷取生命。</small>}
            <small>孔数按角色等级估算。洗掉来源天赋后保留辅助配置，停用其效果。授予技能的触发和伤害未单独加入连招。</small>
          </div>
        </>:<>
        <nav><h2>{native.skill.name}</h2><small>武器组 {weaponLabel(native.mode)} · {native.slot}</small></nav>
        <div className="gemIntro">
          <strong>{native.item.name||native.item.base} · 技能等级 {native.level}</strong>
          <SocketRow row={native}/>
          <small>辅助按武器组和技能分别保存，计入镶嵌总数。这里的连接不改变主技能、连招或弹药伤害。</small>
          {!native.enabled&&<small className="loss">该武器未生效，辅助暂不计入。</small>}
          {native.id.startsWith('Melee')&&<small>角色达到 36、64、90 级时分别解锁第 3、4、5 孔。</small>}
        </div>
        </>}
        <LinkedSupports g={g} native={native} set={edit} {...links}/>
      </section>:g?<Editor key={index+g.id} g={g} profile={profile} set={edit} remove={remove} links={links}/>:
      <section className="gemStart"><nav><h2>选择第一颗技能宝石</h2></nav>
        <footer>下列法术可以预览单次击中。也可以在宝石库搜索其他技能。</footer>
        {Array.from(skills.values()).filter(s=>s.hits).map(s=><button className="gemRow" key={s.id} onClick={()=>addSkill(s)}>
          <GemIcon gem={s}/><span>{s.name}<small>{s.en}</small></span><small>{s.element} · 阶 {s.tier}　＋</small></button>)}
      </section>}
      <Finder current={g} native={native} pick={pick} toggle={toggle} addSkill={addSkill} connect={edit}
        {...links} error={result?.error} mode={mode} sets={profile.sets} simulate={simulate}/>
    </div>}
    <details className="skillHelp"><summary>技能数据来源与使用说明</summary>
      <small>参考社区 PoB 1.0 和 PoE2DB，国服数值、孔数和触发条件需核对。更换武器组时同步切换主副手和分组天赋。停用技能仍计入已镶嵌的辅助数量。</small>
    </details>
  </div>
}
