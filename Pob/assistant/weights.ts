import {z} from 'zod'
import {elements} from '../src/affixes.ts'
import type {Loadout} from '../src/gems.ts'
import {movementSkills,preferences} from '../src/rating.ts'
import {name} from './common.ts'

const weight=z.int().min(0).max(100).optional()
export const weightInput=z.strictObject({
  affixWeights:z.record(z.string(),z.int().min(0).max(200)).optional().describe('按市集 effect 标识设置词条贡献百分比，攻速单独用 attackSpeedAffix'),
  attackSpeedAffix:z.int().min(0).max(200).optional().describe('换装综合评分中的攻速词条贡献百分比，默认 100，0 忽略，200 加倍。保留实际秒伤。'),
  dps:weight,area:weight.describe('输出中技能范围的占比 0–100，剩余为首领秒伤，默认各 50%'),defence:weight,travel:weight,oneShot:weight,walk:weight,dash:weight,blink:weight,
  element:z.enum(['全部',...elements]).optional(),hit:z.int().min(0).max(1e9).optional(),avoid:z.boolean().optional(),
  attackSkill:name.optional().describe('攻击位移用 pob_build 返回的 movementKey，省略按通用攻速')
}).optional().describe('输出 dps、生存 defence、跑图 travel 默认 50/35/15。各项 0 到 100，其他条件见 pob_list')

export function checkedWeights(input:z.infer<typeof weightInput>,loadout?:Loadout){
  const weights=preferences(input)
  if(weights.attackSkill&&(!loadout||!movementSkills(loadout).some(s=>s.key===weights.attackSkill)))
    throw Error('攻击位移组无效，请用 pob_build 核对 movementKey')
  return weights
}
