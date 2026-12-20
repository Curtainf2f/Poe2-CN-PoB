import {baseline,type Assessment} from './assessment.ts'
import {withPassives,type Profile} from './battleRules.ts'
import {weaponLabel,type WeaponSet} from './equipment.ts'
import {skills} from './gems.ts'
import {partsOf} from './mechanics.ts'
import {fields,monsterFields,scenes} from './monster.ts'
import {passiveLabels,passiveValue} from './passiveConditions.ts'
import {resolve} from './passives.ts'
import {unmodelled} from './totals.ts'
import {passiveBudget,pointWarnings} from './weaponTrees.ts'

type Start=ReturnType<typeof baseline>
export const categories=['检查失败','数据缺失','尚未模拟','条件未满足','依赖手填'] as const
type Category=typeof categories[number]
type Finding={kind:Category,source:string,metric:string,reason:string}
const impact=(line:string)=>/抗性|格挡|护甲|护盾|闪避|偏转|生命|承受/.test(line)?'生存':
  /移动速度/.test(line)?'跑图':/伤害|攻击|施法|命中|暴击|范围|点燃|投射物/.test(line)?'输出':'属性与评分'

// Use the same profiles and selected rotation as the assessment. Do not scan inactive inventory.
export function diagnostics(start:Start,result?:Assessment|null){
  const warnings=pointWarnings(passiveBudget(start.plan))
  return [start,start.other].flatMap(view=>{
    if(!view)return []
    const {c,active,rotation,before,target}=view
    const findings:Finding[]=[]
    function add(kind:Category,source:string,metric:string,reason:string){
      findings.push({kind,source,metric,reason})
    }
    const modes=new Set<WeaponSet>([before.loadout.mode])
    if(active)modes.add(active.sim.mode)
    for(const r of rotation?.rows??[])if(r.enabled&&r.mode)modes.add(r.mode)
    for(const r of rotation?.timeline??[])modes.add(r.mode)
    const skill=active?skills.get(active.g.id)!.name+' · '+(partsOf(active.g.id)[active.selected]?.name??'默认')+' · 第 '+(active.index+1)+' 组':
      rotation?rotation.rows.filter(r=>r.enabled).map(r=>r.name).join(' → ')||'技能连招':'输出技能'
    if(view.notice||view.dps==null)add('数据缺失',skill,'输出',view.notice||'未配置可计算的输出技能，仍可核对防御与跑图。')
    for(const s of active?.sim.base?.hit.ignored??[])add('尚未模拟',skill,'输出','辅助未完整计入 · '+s)
    for(const note of rotation?.notes??[]){
      const kind=/失败|抢火风险/.test(note)?'检查失败':/不足|未放置|未生效/.test(note)?'条件未满足':
        /缺少/.test(note)?'数据缺失':/未计|未完整|不计|暂不折算/.test(note)?'尚未模拟':
        /假设|手动/.test(note)?'依赖手填':undefined
      if(kind)add(kind,'技能连招','输出',note)
    }
    for(const s of view.combo?.enabled?view.combo.steps:[])if(s.enabled&&s.effect)
      add('依赖手填','技能连招','输出',s.effect+' '+s.amount+'% · '+s.seconds+' 秒')
    for(const key of fields)if(c[key]!=null)add('依赖手填',target.name,key==='level'?'输出与防御':'输出',monsterFields[key][0]+' '+c[key])
    for(const [key,value] of Object.entries(c)){
      const [type,id]=key.split(':')
      if(!id)continue
      if(type==='passiveMore')add('依赖手填','天赋 #'+id,'输出',key+' = '+value)
      else if(skills.has(id))add('依赖手填',skills.get(id)!.name,'输出',type+' = '+value)
    }
    if(c.rageEnabled)add('依赖手填','怒火','输出与防御',(c.dynamicRage?'初始':'固定')+' '+c.rage+' 层')
    for(const s of warnings)add('检查失败','天赋点数','属性与评分',s)
    for(const note of before.campaign.notes)add('尚未模拟','剧情奖励',impact(note),note)
    if(!start.plan.skills)add('数据缺失','角色等级','穿戴需求','未设置角色等级')
    function collect(p:Profile){
      const prefix='武器组 '+weaponLabel(p.loadout.mode)+' · '
      for(const e of p.failures)add('检查失败',prefix+e.slot,'穿戴与属性',e.message)
      for(const e of p.conditional)if(!passiveValue(e,c))
        add('条件未满足',prefix+(e.slot||'天赋 #'+e.id)+' · '+e.name,impact(e.stat),passiveLabels[e.key]+' · '+e.stat)
      for(const e of p.excluded)if(unmodelled(e)||e.code==='bonded')
        add(e.code==='bonded'?'条件未满足':['unknown','missing','hiddenPrefix','hiddenSuffix'].includes(e.code)?'数据缺失':'尚未模拟',
          prefix+e.slot,impact(e.raw),e.raw+' · '+e.reason)
      for(const e of p.extra)for(const line of e.lines)
        add('尚未模拟',prefix+'天赋 #'+e.id+' · '+resolve(p.route,e.id).name,impact(line),line)
      for(const t of p.trials)
        add('尚未模拟',prefix+'天赋 #'+t.id+' · '+resolve(p.route,t.id).name,impact(t.line),t.line+'（独立试算，未直接计分）')
      if(p.loadout.spirit)add('依赖手填',prefix+'技能保留','剩余精魂','精魂总量 '+p.loadout.spirit)
      for(const [i,g] of p.loadout.groups.entries())if(g.enabled&&g.override!=null&&(!g.weaponSet||g.weaponSet===p.loadout.mode))
        add('依赖手填',prefix+'第 '+(i+1)+' 组 · '+skills.get(g.id)?.name,'剩余精魂','手填保留 '+g.override)
      if(p.spirit.unknown)add('数据缺失',prefix+'技能保留','剩余精魂','有未确定的精魂保留')
      if(p.spirit.left<0)add('检查失败',prefix+'技能保留','剩余精魂','缺少 '+(-p.spirit.left))
    }
    // Keep shared findings once and identify which side of the swap has a problem.
    function inspect(profile:Profile){
      const offset=findings.length
      for(const mode of modes)if(profile.sets.includes(mode))
        collect(withPassives(mode===profile.loadout.mode?profile:profile.alternate(mode),c))
      return new Map(findings.splice(offset).map(v=>[JSON.stringify(v),v]))
    }
    const old=inspect(before),next=result&&inspect(result.after)
    for(const [key,v] of old)findings.push(next&&!next.has(key)?{...v,source:'原装 · '+v.source}:v)
    if(next)for(const [key,v] of next)if(!old.has(key))findings.push({...v,source:'试穿 · '+v.source})
    const damage=view===start?result?.damage:result?.dual?.alternate
    if(damage?.to===null)add('检查失败',skill,'输出','试穿后无法计算，请核对武器、技能与连招。')
    return [{scene:c.scene,title:scenes[c.scene],target:target.name,level:target.level,skill,
      modes:[...modes].map(weaponLabel),from:damage?.from??view.dps,to:damage?.to,findings}]
  })
}
