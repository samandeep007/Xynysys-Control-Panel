import { spawnSync } from 'node:child_process';
import { readdirSync,statSync } from 'node:fs';
import path from 'node:path';

function files(dir){
  return readdirSync(dir).flatMap(name=>{
    const full=path.join(dir,name);
    return statSync(full).isDirectory()?files(full):full.endsWith('.js')?[full]:[];
  });
}

let failed=false;
for(const file of files('server')){
  const result=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});
  if(result.status!==0){
    failed=true;
    console.error(result.stderr||`Syntax check failed: ${file}`);
  }
}
if(failed)process.exit(1);
console.log('Server syntax check passed.');
