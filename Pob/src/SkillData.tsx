import {Fragment,type ReactNode} from 'react'
import {reservation,skills,socketed,type Link} from './gems'
import {type character,round} from './character'
import {at,mechanics,minionAttack,statLines,partsOf,effectiveLevel,effectiveQuality,extraQuality,skillValue} from './mechanics'
import {previewHit} from './damage'
import {unmodelled} from './totals'
import {skillProfile} from './battleRules'
import {BattlePanel} from './BattlePanel'
import {effects,supportValues} from './reference'

type Profile=ReturnType<typeof character>

export function DataNotes({id,level}:{id:string,level:number}){
  const info=mechanics[id]
  const lines=statLines(id,level)
  return <div className="skillData">
    {info.sets.map(set=>set.addedAttackTimeMs?<small key={set.label}>打击额外攻击时间 +{decimal(set.addedAttackTimeMs/1000)} 秒，按国服样本校准。</small>:null)}
    {info.lines?.map(([title,rows],i)=><div key={i}>
      {title&&<h4>{title}</h4>}{rows.map((row,j)=><small key={j}>{row}</small>)}
    </div>)}
    {!!lines.length&&<details><summary>资料原始属性 · 社区 PoB</summary>
      <small>按资料中的内部单位和字段列出，含标记与条件。伤害估算只采用已支持的部分。</small>
      <pre>{lines.join('\n')}</pre>
    </details>}
  </div>
}

function Row({label,children}:{label:string,children:ReactNode}){
  return <div className="breakdownRow"><span>{label}</span><strong>{children}</strong></div>
}
const decimal=(n:number)=>round(n).toFixed(2)
function Usage({g,level,children}:{g:Link,level:number,children?:ReactNode}){
  const s=skills.get(g.id)!,info=mechanics[g.id]
  const cost=at(info.Mana,level)
  const multiplier=socketed(g).reduce((n,s)=>n*(1+s.cost/100),1)
  const cooldown=at(info.cooldown,level),uses=at(info.storedUses,level)
  const perSecond=at(info.ManaPerMinute,level)/60
  return <div className="breakdown">
    <h4>使用</h4>
    <Row label="有效技能等级">{level}{level!==g.level?'（宝石 '+g.level+'）':''}</Row>
    {children}
    {cost>0&&<Row label="基础魔力消耗">{cost}</Row>}
    {perSecond>0&&<Row label="基础每秒魔力消耗">{round(perSecond)}</Row>}
    {(cost>0||perSecond>0)&&multiplier!==1&&<Row label="辅助消耗倍率">×{round(multiplier)}</Row>}
    {cooldown>0&&<Row label="基础冷却时间">{cooldown} 秒</Row>}
    {uses>1&&<Row label="基础储存使用次数">{uses}</Row>}
    {s.types.includes('Warcry')&&<Row label="基础战吼时间">{s.time} 秒</Row>}
    {g.id==='IntimidatePlayer'&&<>
      <Row label="战吼范围">{at(info.sets[0].stats.active_skill_base_area_of_effect_radius,level)/10} 米</Row>
      <Row label="威吓持续时间">{at(info.sets[0].stats.warcry_intimidate_for_ms,level)/1000} 秒</Row>
      <Row label="每次强化所需怪物威力">{at(info.sets[0].stats.warcry_empowers_per_X_monster_power,level)}</Row>
      <Row label="计入的怪物威力上限">{at(info.sets[0].stats.warcry_empowers_per_X_monster_power_mp_cap,level)}</Row>
      <Row label="每次攻击震波上限">{at(info.sets[0].stats.insulting_cry_max_triggered_shockwaves_per_action,level)}</Row>
    </>}
    {s.spirit&&<Row label="基础精魂保留">{reservation(g,s.types.includes('Minion')?level:g.level).base??'待核对'}</Row>}
  </div>
}

const parameters:[string,string,number,string][]=[
  ['active_skill_base_area_of_effect_radius','基础范围半径',10,' 米'],
  ['base_skill_effect_duration','基础持续时间',1000,' 秒'],
  ['base_secondary_skill_effect_duration','次要效果持续时间',1000,' 秒'],
  ['base_minimum_channel_time_ms','最短吟唱时间',1000,' 秒'],
  ['base_number_of_projectiles','基础投射物数量',1,''],
  ['base_number_of_crossbow_bolts','基础弩箭数量',1,''],
  ['number_of_chains','连锁次数',1,''],
  ['melee_range_+','额外近战范围',10,' 米'],
  ['active_skill_shock_chance_+%_final','感电几率总增',1,'%'],
  ['shock_effect_+%','感电强度提高',1,'%'],
  ['global_chance_to_blind_on_hit_%','击中致盲几率',1,'%'],
  ['active_skill_hit_damage_stun_multiplier_+%_final','晕眩积蓄总增',1,'%'],
  ['stun_threshold_+%_while_channelling','吟唱时晕眩阈值提高',1,'%'],
  ['sand_disk_hit_frequency_ms','沙盘击中间隔',1000,' 秒'],
  ['sand_disk_base_number_of_disks_to_create','沙盘数量',1,''],
  ['sand_disk_final_area_of_effect_+%_final','沙盘范围最多总增',1,'%'],
  ['base_maximum_number_of_blade_pillars_allowed','剑刃数量上限',1,''],
  ['blade_pillar_number_of_beams_to_create','电击目标数',1,''],
  ['blade_pillar_beam_frequency_ms','电击间隔',1000,' 秒']
]
function Parameters({g,index,level,profile}:{g:Link,index:number,level:number,profile:Profile}){
  const part=partsOf(g.id)[index],set=part.set
  const values=parameters.flatMap(([key,label,scale,unit])=>{
    if(set.flags.includes('never_shock')&&key.includes('shock'))return []
    const n=skillValue(g,set,level,key,profile.skillStats)
    if(!n)return []
    return [<Row key={key} label={label}>{round(n/scale)}{unit}</Row>]
  })
  if(!values.length)return null
  return <div className="breakdown"><h4>形态基础属性</h4>{values}</div>
}

const handledQuality=new Set(['active_skill_bleeding_effect_+%_final','active_skill_hit_damage_stun_multiplier_+%_final',
  'ignite_duration_+%_per_shotgun_pellet_hit','maximum_number_of_crossbow_heat_stacks','base_number_of_crossbow_bolts',
  'active_skill_base_all_damage_%_to_gain_as_chaos','active_skill_base_physical_damage_%_to_gain_as_cold',
  'shock_effect_+%','number_of_chains','base_reservation_efficiency_+%','base_skill_area_of_effect_+%',
  'base_cooldown_speed_+%','attack_speed_+%','active_skill_cast_speed_+%_final','dummy_stat_display_nothing',
  'eviscerate_number_of_flickers_per_frenzy_charges_consumed','base_frenzy_charge_skip_consume_chance_%'])
function Pending({g,profile,hit}:{g:Link,profile:Profile,hit:ReturnType<typeof previewHit>}){
  const items:string[]=[]
  if(hit?.reason===null){
    if(g.id==='DuplicityPlayer')items.push('双面诡诈需敌人即将击中才可反制，连续输出按每次都能触发估算。')
    if(hit.ignored.length)items.push('未完整计入的辅助　'+hit.ignored.join('、'))
    if(!hit.panelRate&&!['IntimidatePlayer','EarthrendPlayer','ChannelledBloodiedBladePlayer','ChannelledSandScourPlayer'].includes(g.id))
      items.push('该形态没有独立动作频率，未推断触发次数。')
    if(hit.attack)items.push('实际走位、动作中断、敌人格挡与晕眩积蓄衰减。')
    else items.push('敌人格挡和移动导致的未命中。')
  }else if(g.id!=='WarBannerReservationPlayer')items.push(hit?.reason??'此技能的实际战斗效果')
  if(effectiveQuality(g,profile.skillStats))for(const k of Object.keys({...mechanics[g.id].quality,...extraQuality(g,profile.skillStats)})){
    if(!handledQuality.has(k)&&!/^active_skill_(physical|fire|cold|lightning|chaos)_damage_/.test(k))
      items.push('未完整换算品质属性　'+k)
  }
  const passives=profile.extra.flatMap(p=>p.lines)
  const equipment=profile.excluded.filter(unmodelled)
  return <details className="pending"><summary>未计算的条目</summary>
    {items.map(x=><small key={x}>{x}</small>)}
    {!!passives.length&&<small>未满足条件或未纳入的天赋　{passives.join('、')}</small>}
    {!!equipment.length&&<details><summary>方案未计入的装备效果（{equipment.length}）</summary>
      {equipment.map((e,i)=><small key={i}>{e.slot} · {e.raw}（{e.reason}）</small>)}
    </details>}
    {!items.length&&!passives.length&&!equipment.length&&<small>当前方案未发现额外遗漏。战斗结果依赖上方条件。</small>}
    <small>单次击中按常驻属性计算。条件增益、多段命中和持续伤害见「战斗设置」。</small>
  </details>
}

export function HitCard({g,profile:origin,choice,choose}:{g:Link,profile:Profile,choice:number,choose:(n:number)=>void}){
  const profile=skillProfile(g,origin)
  const s=skills.get(g.id)!,parts=partsOf(g.id)
  const part=parts[choice]
  const level=effectiveLevel(g,profile.skillStats)
  const hit=previewHit(g,profile,choice)
  const showDps=!!hit&&hit.reason===null&&hit.dps!=null
  const summon=minionAttack(g.id)
  const banner=mechanics[g.id].extra.find(e=>e.id==='WarBannerPlayer')?.sets[0]
  return <div className="hitCard" data-skill={g.id}>
    <div className="line"><h2>{s.name}{summon?' · 单个召唤物 · '+part.name:part?' · 单次击中估算':' · 技能效果'}</h2>
      {!g.enabled&&<small>已停用，仅预览</small>}
      {parts.length>1&&<select aria-label={s.name+'伤害形态'} value={choice} onChange={e=>choose(+e.target.value)}>
        {parts.map((p,i)=><option key={i} value={i}>{p.name}{p.triggered?'（触发）':''}</option>)}
      </select>}
    </div>
    {!hit||hit.reason!==null?<><small>{effects[g.id]}</small>
      <Usage g={g} level={level}/>
      {banner&&<div className="breakdown"><h4>放置后的光环</h4>
        <Row label="荣耀需求">{at(banner.stats.active_skill_requires_X_glory,level)}</Row>
        <Row label="击中获得荣耀占怪物威力比例">{at(banner.stats['active_skill_generates_mp_%_glory_per_attack_hit'],level)}%</Row>
        <Row label="传奇怪物荣耀修正">{at(banner.stats['glory_generated_from_unique_monsters_+%_final'],level)}%</Row>
        <Row label="光环范围">{at(banner.stats.active_skill_base_area_of_effect_radius,level)/10} 米</Row>
        <Row label="持续时间">{at(banner.stats.base_skill_effect_duration,level)/1000} 秒</Row>
        <Row label="攻击伤害总增">{at(banner.stats['base_skill_buff_attack_damage_+%_final_to_apply'],level)}%</Row>
        <Row label="攻击速度提高">{at(banner.stats['base_skill_buff_banner_attack_speed_+%_to_apply'],level)}%</Row>
        <Row label="命中值提高">{at(banner.stats['base_skill_buff_banner_accuracy_+%_to_apply'],level)}%</Row>
      </div>}
      <small className="pending">{hit?.reason??(banner?'在「战斗设置」中调整战旗效果。':'此技能未计算直接击中，请查阅下方效果资料。')}</small>
    </>:<>
      <div className="breakdown">
        <h4>伤害</h4>
        {hit.dps!=null&&<Row label="每秒伤害">{decimal(hit.dps)}</Row>}
        <Row label="每次击中平均伤害">{decimal(hit.average)}</Row>
        {hit.hands.map(h=><Fragment key={h.name}>
          <Row label={h.name+'总伤害'}>{h.min} – {h.max}</Row>
          {h.ranges.map(d=><Row key={d.element} label={h.name+d.element+'伤害'}>{Math.round(d.min)} – {Math.round(d.max)}</Row>)}
        </Fragment>)}
      </div>
      <Usage g={g} level={level}>
        {hit.time!=null&&<Row label={hit.attack?'攻击时间':'施法时间'}>{s.types.includes('CrossbowAmmoSkill')?Math.floor(Math.round(hit.time*1000)/10)/100:decimal(hit.time)} 秒</Row>}
        {hit.ammo&&<>
          <Row label="每匣弩箭">{hit.ammo.capacity} 发</Row>
          <Row label="装填时间">{decimal(hit.ammo.reload)} 秒{hit.ammo.estimated?'（估计）':''}</Row>
          <Row label="含装填的持续射速">{decimal(hit.ammo.rate)} 发/秒</Row>
        </>}
        {s.types.includes('Grenade')&&profile.skillStats.has('榴弹冷却使用次数')&&
          <Row label="天赋额外储存使用次数">+{profile.skillStats.get('榴弹冷却使用次数')}</Row>}
        {hit.rate!=null&&<Row label={hit.attack?'每秒攻击次数':'每秒施放'}>{decimal(hit.rate)}</Row>}
        {!part.triggered&&part.set.flags.includes('display_statset_hide_usage_stats')&&<Row label="附加伤害">仅计算单次击中</Row>}
        {part.triggered&&<Row label="触发伤害">仅计算单次击中</Row>}
      </Usage>
      {s.types.includes('CrossbowAmmoSkill')&&part.set.stats.base_number_of_projectiles!=null&&<div className="breakdown">
        <h4>投射物</h4>
        <Row label="基础投射物数量">{skillValue(g,part.set,level,'base_number_of_projectiles',profile.skillStats)}</Row>
        <Row label="弩箭速度提高">{profile.skillStats.get('弩箭速度%')??0}%</Row>
      </div>}
      <div className="breakdown critical">
        <h4>暴击</h4>
        {hit.hands.map(h=><Row key={h.name} label={h.name+'暴击几率'}>{decimal(h.crit)}%</Row>)}
        {hit.hands.map(h=><Row key={h.name} label={h.name+'暴击伤害加成'}>{h.criticalBonus>=0?'+':''}{round(h.criticalBonus)}%</Row>)}
      </div>
      {summon?<small>召唤物攻击按必定命中估算。下方实战估算按技能组数量计算。</small>:hit.attack&&<div className="breakdown">
        <h4>命中</h4>
        {hit.hands.map(h=><Row key={h.name} label={h.name+'命中值'}>{h.accuracy!.rating}</Row>)}
        {hit.hands.map(h=>h.accuracy!.chances.map(c=><Row key={h.name+c.distance} label={'在 '+c.distance+' 米处的预期'+h.name+'命中几率'}>{c.chance}%</Row>))}
        {hit.hands.map(h=>h.accuracy?.alwaysHit?<small key={h.name}>{h.name}必定命中。</small>:
          h.accuracy?.ignoreDistance?<small key={h.name}>{h.name}不受远距离命中惩罚，仍需判定目标闪避。</small>:null)}
        <small>以 {profile.loadout.level} 级普通怪物为例，距离为取样点。</small>
      </div>}
      {hit.hands.some(h=>h.ignite)&&<div className="breakdown">
        <h4>异常状态</h4>
        {hit.hands.map(h=>h.ignite&&<Fragment key={h.name}>
          <Row label={'预期'+h.name+'易燃强度'}>{h.ignite.low}% – {h.ignite.high}%</Row>
          <Row label={h.name+'预期每秒点燃伤害'}>{h.ignite.min} – {h.ignite.max}</Row>
        </Fragment>)}
        <Row label="点燃持续时间">{round(hit.igniteSeconds)} 秒</Row>
        <small>按同级普通怪物和单次非暴击火焰伤害估算。{s.tags.includes('融合')?'面板为单碎片，实战按设置的碎片数融合。':''}</small>
      </div>}
      <div className="breakdown">
        <h4>击中效果</h4>
        {hit.hands.map(h=>h.stun.map(d=><Row key={h.name+d.element} label={h.name+d.element+'晕眩积蓄修正'}>{d.modifier}%</Row>))}
      </div>
      {!summon&&<div className="breakdown">
        <h4>击败效果</h4>
        <Row label="击败的怪物掉落物品的稀有度修正">{round(hit.rarity)}%</Row>
      </div>}
      <Parameters g={g} index={choice} level={level} profile={profile}/>
      {!!hit.ignored.length&&<small className="pending">未完整计入的辅助　{hit.ignored.join('、')}</small>}
      <small>技能面板只按常驻属性估算直接击中。移动、用药、怒火等条件仅计入实战模拟。{showDps?'每秒伤害未扣除敌人防御、命中损失及冷却时间。':''}</small>
      <details><summary>查看计算过程</summary>
        <small>晕眩积蓄提高 {round(hit.stunInc)}%，技能和辅助倍率 ×{round(hit.stunMore)}。物理伤害与近战伤害各乘 1.5。{hit.hands.filter(h=>h.localStun).map(h=>h.name+'局部提高 '+h.localStun+'%。')}</small>
        {!summon&&profile.equipment.details.filter(x=>x.raw.includes('稀有度')).map((x,i)=><small key={i}>{x.slot} · {x.raw}</small>)}
        {summon?<small>按有效等级 {level} 的召唤物基础攻击计算，伤害系数 {summon.damage}。{hit.conversionText.join('、')}</small>:
          hit.attack&&<small>武器面板加装备点伤，技能倍率 {round(hit.multiplier*100)}%。{hit.conversionText.join('、')}</small>}
        <small>通用及适用类型伤害合计提高 {round(hit.increased)}%，共同伤害倍率 ×{round(hit.more)}。各元素的提高和总增另算。</small>
        {hit.attack&&<small>各类伤害上下限分别取整，合计后按各手暴击率计算期望。{hit.hands.map(h=>h.name+' '+decimal(h.average)).join('，')}。</small>}
        {hit.hands.length>1&&<small>双持攻速修正 {hit.dualSpeed}%，伤害修正 {hit.dualDamage}%，均已计入。{hit.withBoth?'两手各击中一次，合计为双手平均值 × 2。':'每次击中取双手平均。'}</small>}
        {hit.time!=null&&<small>{hit.hands.length>1?'双持平均攻击间隔':'基础动作时间'} {hit.baseTime.toFixed(4)} 秒{hit.addedTime>0&&'，加上额外攻击时间 '+decimal(hit.addedTime)+' 秒'}。速度提高 {round(hit.speed)}%，再乘 {round(hit.speedMore)}。</small>}
        {hit.attack&&hit.time!=null&&<small>{s.types.includes('CrossbowAmmoSkill')?`射击间隔按 ${Math.round(hit.time*1000)} 毫秒估算，不含装填时间。面板秒数截取到百分位。`:'每秒攻击次数先保留两位小数，再取倒数计算攻击时间。'}</small>}
        {hit.attack&&hit.dps!=null&&<small>每秒伤害 = {decimal(hit.average)} × {decimal(hit.rate!)}{hit.withBoth&&' × 2'} = {decimal(hit.dps)}</small>}
        {!summon&&profile.equipment.added.filter(a=>a.scope===(hit.attack?'attack':'spell')).map((a,i)=><small key={i}>{a.raw}</small>)}
        {socketed(g).map(s=><small key={s.id}>{s.name}　{supportValues[s.id]?.join(' · ')??effects[s.id]}</small>)}
      </details>
    </>}
    <BattlePanel g={g} p={origin} choice={choice}/>
    <Pending g={g} profile={profile} hit={hit}/>
    <details><summary>技能效果与词条资料</summary>
      {hit&&hit.reason===null&&<small>{effects[g.id]}</small>}<DataNotes id={g.id} level={level}/>
    </details>
  </div>
}
