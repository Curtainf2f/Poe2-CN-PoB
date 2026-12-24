// Follow the server's static imports. Browser code and the dev-only dynamic
// import of Vite belong to the build machine, not the portable service.
import {copyFileSync,mkdirSync,readFileSync} from 'node:fs'
import {isBuiltin} from 'node:module'
import {dirname,extname,isAbsolute,relative,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import ts from 'typescript'

const root=fileURLToPath(new URL('../',import.meta.url))
const destination=resolve(process.argv[2])
const visited=new Set()
function copy(source){
  if(visited.has(source))return
  const name=relative(root,source)
  if(name.startsWith('..')||isAbsolute(name)||!['.ts','.mjs','.json','.txt'].includes(extname(source)))
    throw Error('不支持的运行依赖 '+name)
  visited.add(source)
  const target=resolve(destination,name)
  mkdirSync(dirname(target),{recursive:true})
  copyFileSync(source,target)
  if(!/\.(ts|mjs)$/.test(source))return
  const file=ts.createSourceFile(name,readFileSync(source,'utf8'),ts.ScriptTarget.Latest)
  for(const node of file.statements){
    if(!ts.isImportDeclaration(node)&&!ts.isExportDeclaration(node))continue
    if(node.isTypeOnly||node.importClause?.isTypeOnly)continue
    const spec=node.moduleSpecifier?.text
    if(!spec||isBuiltin(spec)||spec==='zod')continue
    if(!spec.startsWith('.'))throw Error(name+' 缺少运行依赖 '+spec)
    copy(resolve(dirname(source),spec))
  }
}
// WeGame reads these two text samples via readFileSync.
for(const entry of ['server.mjs','service.mjs','src/batch.txt','src/gloves.txt'])copy(resolve(root,entry))
console.log('Portable service files:',visited.size)
