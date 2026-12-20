// Older save files and explicit CLI planning limits use this field.
// Character points are derived by passiveBudget, never from this placeholder.
export const defaultTreeBudget=123
export const giantsBloodNode=32349
export const weaponMasterNode=50042
export const aspectOfTheSistersNode=48549
export const supportMilestones={
  node:32976,threshold:10,bonus:5,
  entries:[['红','red','生命上限'],['绿','green','移动速度'],['蓝','blue','魔力上限']]
} as const

// The same node can have a separate, unconditional resistance modifier.
const sockets=/^\+(\d+)% to Maximum (Fire|Cold|Lightning) Resistance if you have at least (\d+) (Red|Green|Blue) Support Gems Socketed$/
const resistances={Fire:'火焰',Cold:'冰霜',Lightning:'闪电'}
const colours={Red:'red',Green:'green',Blue:'blue'} as const
export function supportResistance(line:string){
  const m=sockets.exec(line)
  if(!m)return
  return {bonus:+m[1],stat:resistances[m[2] as keyof typeof resistances]+'抗性上限%',
    threshold:+m[3],color:colours[m[4] as keyof typeof colours]}
}
