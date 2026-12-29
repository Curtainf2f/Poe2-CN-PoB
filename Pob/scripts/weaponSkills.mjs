// Support compatibility only. Keep native skills out of the active gem catalogue.
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import manifest from '../data/manifest.json' with {type:'json'}
const cache=new URL('../../.tmp/weapon-skills/',import.meta.url)
const target=new URL('../data/weaponSkills.json',import.meta.url)
const names={
  MeleeBow:'弓射击',MeleeCrossbow:'战弩射击',Melee1HMace:'锤打击',MeleeMaceMace:'锤打击',
  MeleeDagger:'匕首突刺',MeleeDaggerDagger:'匕首突刺',Melee1HSword:'剑挥砍',MeleeSpear:'战矛突刺',
  MeleeQuarterstaff:'节杖打击',MeleeUnarmed:'拳击',SpearThrow:'战矛飞掷',ParrySword:'招架',Parry:'招架',ShieldBlock:'架盾',
  BoneBlast:'针刺爆发',WeaponGrantedChaosbolt:'混沌箭',CorpseCloud:'降解',Discipline:'纪律',FeastOfFlesh:'血肉盛宴',
  Firebolt:'火焰弹',FreezingShards:'急冻碎片',Fulmination:'轰鸣烈焰',GalvanicFieldBuff:'电流场',HeartOfIce:'冰雪之心',
  Impurity:'不净',LightningBolt:'闪电',Malice:'怨毒',ManaDrain:'魔力吸取',PowerSiphon:'力量抽取',
  PurityOfFire:'火焰净化',PurityOfIce:'冰霜净化',PurityOfLightning:'闪电净化',SigilOfPower:'威能法印',
  SummonSkeletalWarriors:'魔侍武士',SolarOrb:'日曜球',MetaSpellslinger:'法术节魔',SummonSpiralingConspiracy:'鸦群密谋',
  Unleash:'释出',VolatileDead:'灵体火球',Wither:'死亡凋零',IceFragments:'冰霜碎片',Icestorm:'冰风暴',
  TriggeredSandDiskBloodGround:'鲜血地面'
}
const sources={},skills={}
mkdirSync(cache,{recursive:true})
for(const file of ['other','act_int']){
  const url='https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/'+manifest.commit+'/src/Data/Skills/'+file+'.lua'
  const path=new URL(file+'.lua',cache)
  if(process.argv.includes('--fetch')&&!existsSync(path))execFileSync('curl',['-fsSL',url,'-o',fileURLToPath(path)])
  const text=readFileSync(path,'utf8')
  sources[file]={url,sha256:createHash('sha256').update(text).digest('hex')}
  for(const [,key,body] of text.matchAll(/^skills\["(\w+)Player"\] = \{([\s\S]*?)^\}/gm)){
    if(!Object.hasOwn(names,key))continue
    const types=label=>[...(body.match(new RegExp(label+' = \\{(.*?)\\}'))?.[1]??'').matchAll(/SkillType\.(\w+)/g)].map(m=>m[1])
    skills[key]={name:names[key],types:types('skillTypes'),minions:types('minionSkillTypes')}
  }
}
for(const key of Object.keys(names))if(!skills[key]?.types.length)throw Error(key)
const result=JSON.stringify({sources,skills},null,2)+'\n'
if(process.argv.includes('--check')){
  if(result!==readFileSync(target,'utf8').replaceAll('\r\n','\n'))throw Error('武器技能快照不同')
}else writeFileSync(target,result)
