import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const required=['package.json','server/index.js','render.yaml','.env.example','DEPLOYMENT.md'];
for(const item of required){
  if(!existsSync(item))throw new Error(`Missing deployment file: ${item}`);
}
const syntax=spawnSync(process.execPath,['scripts/check-server.mjs'],{stdio:'inherit'});
if(syntax.status!==0)process.exit(syntax.status||1);
console.log('Deployment structure verified. Run npm run build before release.');
