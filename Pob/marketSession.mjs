import {spawnSync} from 'node:child_process'
import {mkdirSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'

// Only the fixed script goes on the command line. Both inputs use a private pipe.
function dpapi(operation,input){
  const script=`
    $ErrorActionPreference='Stop'
    Add-Type -AssemblyName System.Security
    $bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd())
    $out=[Security.Cryptography.ProtectedData]::${operation}($bytes,$null,'CurrentUser')
    [Console]::Out.Write([Convert]::ToBase64String($out))
  `
  const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
  const result=spawnSync(exe,['-NoProfile','-NonInteractive','-Command',script],{
    input:input.toString('base64'),encoding:'utf8',windowsHide:true,timeout:15000
  })
  if(result.status!==0||!result.stdout)throw Error('Windows 会话加解密失败')
  return Buffer.from(result.stdout,'base64')
}

export function marketSession(directory){
  if(process.platform!=='win32')return
  const folder=directory??join(process.env.LOCALAPPDATA,'Poe2CN')
  const file=join(folder,'market-session.dpapi')
  return {
    load(){
      try{return dpapi('Unprotect',readFileSync(file)).toString('utf8')}
      catch{return ''}
    },
    save(value){
      const encrypted=dpapi('Protect',Buffer.from(value))
      mkdirSync(folder,{recursive:true})
      const temp=file+'.'+randomUUID()
      try{
        writeFileSync(temp,encrypted,{flag:'wx'})
        renameSync(temp,file)
      }finally{rmSync(temp,{force:true})}
    },
    remove(){rmSync(file,{force:true})}
  }
}
