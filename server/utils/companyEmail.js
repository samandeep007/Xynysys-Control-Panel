import User from '../models/User.js';

const DOMAIN='xynysys.com';

function asciiSlug(value=''){
  return String(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g,'')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g,'')
    .trim();
}

export function companyEmailBase(fullName=''){
  const parts=String(fullName).trim().split(/\s+/).filter(Boolean);
  if(parts.length<2)throw new Error('Enter the employee’s first and last name to generate a company email.');

  const first=asciiSlug(parts[0]);
  const last=asciiSlug(parts[parts.length-1]);
  if(!first||!last)throw new Error('The employee name cannot be converted into a company email.');

  return `${first[0]}.${last}`;
}

export async function nextCompanyEmail(fullName=''){
  const base=companyEmailBase(fullName);
  const expression=new RegExp(`^${base.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}(\\d+)?@${DOMAIN.replace('.','\\.')}$`,'i');
  const existing=await User.find({email:expression}).select('email').lean();

  const used=new Set();
  for(const row of existing){
    const local=String(row.email||'').split('@')[0];
    if(local===base)used.add(0);
    else{
      const suffix=local.slice(base.length);
      if(/^\d+$/.test(suffix))used.add(Number(suffix));
    }
  }

  // The namespace belongs to the generated base, not the person's exact name.
  // Therefore Saman Singh, Simran Singh, Sahil Singh, etc. all share `s.singh`.
  // The first available address in that namespace is allocated.
  if(!used.has(0))return `${base}@${DOMAIN}`;
  let suffix=1;
  while(used.has(suffix))suffix+=1;
  return `${base}${suffix}@${DOMAIN}`;
}
