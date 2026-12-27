import {readFileSync} from 'node:fs'
import {z} from 'zod'
import pkg from './package.json' with {type:'json'}
import {search,detail} from './assistant/reference.ts'
import {build,items} from './assistant/saves.ts'
import {list,battle,gains} from './assistant/combat.ts'
import {swap,upgrades} from './assistant/gear.ts'
import {links} from './assistant/supports.ts'
import {planning} from './assistant/tree.ts'
import {filter} from './assistant/filter.ts'
import {planTools} from './assistant/plans.ts'
import {compareTool} from './assistant/compare.ts'
import {trade} from './assistant/trade.ts'
import {craft} from './assistant/crafting.ts'
import {restartService} from './assistant/service.ts'

const tools={list,search,detail,build,items,battle,gains,swap,upgrades,supports:links,tree:planning,filter,trade,craft,compare:compareTool(),...planTools(),restart_service:restartService}
const entries=Object.entries(tools)

// Keep CLI and stdio results identical. Preserve integers (including IDs)
// and round only the final floating-point output, never intermediate scores.
function encode(value){
  return JSON.stringify(value,(_,v)=>typeof v==='number'&&!Number.isInteger(v)?Number(v.toFixed(4)):v)
}
async function serve(){
  const {McpServer}=await import('@modelcontextprotocol/sdk/server/mcp.js')
  const {StdioServerTransport}=await import('@modelcontextprotocol/sdk/server/stdio.js')
  const server=new McpServer({name:'pob_cn',version:pkg.version})
  for(const [key,{description,inputSchema,run}] of entries){
    const writes=key==='save_plan'||key==='save_weights'||key==='restart_service'
    const annotations={readOnlyHint:!writes,destructiveHint:key==='save_weights'||key==='restart_service',idempotentHint:!writes,openWorldHint:key==='trade'}
    server.registerTool('pob_'+key,{description,inputSchema,annotations},async(args,extra)=>{
      const text=encode(await run(args,extra.signal))
      return {content:[{type:'text',text}],structuredContent:JSON.parse(text)}
    })
  }
  await server.connect(new StdioServerTransport())
}
function cli(cmd,arg){
  if(!cmd||cmd==='help'||cmd==='--help'||cmd==='-h'){
    if(arg&&Object.hasOwn(tools,arg))return z.toJSONSchema(tools[arg].inputSchema)
    return {usage:'node Pob/pob.mjs <命令> [JSON 参数或 - 从 stdin 读取] | help <命令> | --mcp',
      commands:Object.fromEntries(entries.map(([k,t])=>[k,t.description]))}
  }
  if(!Object.hasOwn(tools,cmd))throw Error('未知命令，请用 help 查看')
  const t=tools[cmd]
  const input=arg==='-'?readFileSync(0,'utf8').replace(/^\uFEFF/,''):arg??'{}'
  return t.run(t.inputSchema.parse(JSON.parse(input)))
}
try{
  const [cmd,arg,...extra]=process.argv.slice(2)
  if(extra.length)throw Error('请将参数合并为一个 JSON 对象')
  if(cmd==='--mcp')await serve()
  else console.log(encode(await cli(cmd,arg)))
}catch(error){
  console.error(encode({error:error instanceof z.ZodError?z.prettifyError(error):error.message}))
  process.exitCode=1
}
