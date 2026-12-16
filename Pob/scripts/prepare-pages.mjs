import {createHash} from 'node:crypto'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

// Publish the exact offline build. Relative, content-addressed URLs work
// under a repository subpath and keep the entry page small on slow links.
export function preparePages(output){
  const html=readFileSync(new URL('../装备解析器.html',import.meta.url),'utf8')
  const root='<div id="root"></div>'
  if(!html.includes(root))throw Error('未找到静态页面挂载点')
  mkdirSync(output,{recursive:true})
  function asset(contents,ext){
    const hash=createHash('sha256').update(contents).digest('hex').slice(0,16)
    const name='pob-'+hash+'.'+ext
    writeFileSync(resolve(output,name),contents)
    return './'+name
  }
  const module=html.match(/<script type="module">([\s\S]+?)<\/script>/)
  const styles=html.match(/<style>([\s\S]+?)<\/style>/)
  if(!module||!styles)throw Error('离线网页缺少内嵌脚本或样式，请先执行 pnpm build')
  const script=asset(module[1],'js'),css=asset(styles[1],'css')
  const loading=[
    '<div id="root"><div style="padding:12vh 7vw;font:16px/1.8 system-ui;color:#e2e8f0;background:#121920;min-height:100vh">',
    '<strong>国服 PoB</strong><p id="progress" role="status">正在载入配装工具和本地词条库…</p>',
    '<noscript>此工具需要浏览器启用 JavaScript。</noscript>',
    '<a style="color:#e7c185" href="">重新加载</a>　',
    '<a style="color:#e7c185" href="https://github.com/Curtainf2f/Poe2-CN-PoB/releases/latest">下载免安装版</a>',
    '</div></div>',
    '<script type="module">import("'+script+'").catch(error=>{',
    'const status=document.getElementById("progress");',
    'if(status)status.textContent="载入失败，请检查网络后重新加载，或下载离线版。";',
    'console.error(error)})</script>'
  ].join('')
  const page=html.replace(module[0],'<link rel="modulepreload" href="'+script+'">')
    .replace(styles[0],'<link rel="stylesheet" href="'+css+'">').replace(root,loading)
  writeFileSync(resolve(output,'index.html'),page)
  return {page,script,css}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  if(!process.argv[2])throw Error('请指定静态站点输出目录')
  preparePages(resolve(process.argv[2]))
}
