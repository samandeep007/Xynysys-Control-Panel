import { companyEmailBase } from '../server/utils/companyEmail.js';
const names=['Saman Singh','Simran Singh','Sahil Singh','Sara Singh'];
for(const name of names){
  if(companyEmailBase(name)!=='s.singh')throw new Error(`Collision namespace failed for ${name}`);
}
if(companyEmailBase('John Smith')!=='j.smith')throw new Error('Base generation failed');
console.log('[verify:email] first-initial + last-name collision namespace verified');
