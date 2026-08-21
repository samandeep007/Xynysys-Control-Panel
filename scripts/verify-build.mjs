import { existsSync,statSync } from 'node:fs';
const required=['dist/index.html','dist/assets'];
for(const item of required){
  if(!existsSync(item))throw new Error(`Production build missing ${item}`);
}
if(statSync('dist/index.html').size<100)throw new Error('dist/index.html is unexpectedly small.');
console.log('Production build verified.');
