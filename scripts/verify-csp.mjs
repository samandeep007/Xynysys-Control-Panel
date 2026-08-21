import fs from 'node:fs';

const source=fs.readFileSync(new URL('../server/index.js',import.meta.url),'utf8');

const required=[
  "contentSecurityPolicy:isProduction?productionCsp:developmentCsp",
  `scriptSrc:["'self'"]`,
  `scriptSrc:["'self'","'unsafe-inline'","'unsafe-eval'"]`,
  "strict-production",
  "vite-development"
];

for(const token of required){
  if(!source.includes(token)){
    console.error(`[verify:csp] missing: ${token}`);
    process.exit(1);
  }
}

// Production definition must not contain unsafe-eval/unsafe-inline in scriptSrc.
const prod=source.slice(source.indexOf('const productionCsp='),source.indexOf('const developmentCsp='));
if(prod.includes("'unsafe-eval'")||/scriptSrc:\[[^\]]*unsafe-inline/.test(prod)){
  console.error('[verify:csp] production script policy was weakened');
  process.exit(1);
}

console.log('[verify:csp] production CSP is strict');
console.log('[verify:csp] development CSP supports Vite React Refresh');
