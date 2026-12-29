import { mkdtemp, writeFile, rm, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
const root=await mkdtemp(join(tmpdir(),'yh-transfer-proof-'))
try{
  await mkdir(join(root,'src'))
  await writeFile(join(root,'Cargo.toml'),'[package]\nname="yh-transfer-proof-test"\nversion="0.0.0"\nedition="2021"\n[dependencies]\nsha2="=0.10.9"\n')
  await writeFile(join(root,'src','lib.rs'),'include!('+JSON.stringify(resolve('src-tauri/src/transfer_proof.rs'))+');\n')
  // Strip the module-level doc comment only in this temporary include wrapper.
  const {readFile}=await import('node:fs/promises');await writeFile(join(root,'src','lib.rs'),(await readFile('src-tauri/src/transfer_proof.rs','utf8')).replace(/^\/\/!.*\n/,''))
  const child=spawn(process.env.CARGO||'cargo',['test','--offline','--manifest-path',join(root,'Cargo.toml')],{stdio:'inherit',env:{...process.env,CARGO_TARGET_DIR:join(root,'target')}})
  const [code]=await once(child,'exit');if(code!==0)process.exitCode=1
}finally{await rm(root,{recursive:true,force:true})}
