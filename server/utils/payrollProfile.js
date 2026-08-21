export const PAYROLL_FIELD_LABELS={
  legalName:'Legal name',
  sin:'Social Insurance Number (SIN)',
  addressLine1:'Home address',
  city:'City',
  province:'Province',
  postalCode:'Postal code',
  taxProvince:'Province of employment for payroll',
  paymentMethod:'Payment method',
  bankName:'Bank / financial institution',
  institutionNumber:'Institution number',
  transitNumber:'Transit number',
  accountNumber:'Account number',
  accountType:'Account type'
};

export function requiredPayrollFields(data={}){
  const base=['legalName','sin','addressLine1','city','province','postalCode','taxProvince','paymentMethod'];
  if((data.paymentMethod||'Direct deposit')==='Direct deposit')base.push('bankName','institutionNumber','transitNumber','accountNumber','accountType');
  return base;
}
export function missingPayrollFields(data={}){
  return requiredPayrollFields(data).filter(key=>!String(data[key]??'').trim());
}
export function payrollStatus(data={}){
  const missing=missingPayrollFields(data);
  return {completionStatus:missing.length?'Missing':'Complete',missingFields:missing};
}
export function payrollFieldLabels(keys=[]){return keys.map(key=>PAYROLL_FIELD_LABELS[key]||key)}

export function normalizeSin(value=''){return String(value).replace(/\D/g,'')}
export function validSin(value=''){
  const digits=normalizeSin(value);
  if(!/^\d{9}$/.test(digits))return false;
  let sum=0;
  for(let i=0;i<9;i++){
    let n=Number(digits[i])*(i%2?2:1);
    if(n>9)n=Math.floor(n/10)+(n%10);
    sum+=n;
  }
  return sum%10===0;
}
export function normalizePostal(value=''){return String(value).trim().toUpperCase().replace(/\s+/g,' ').replace(/^([A-Z]\d[A-Z])\s?([0-9][A-Z][0-9])$/,'$1 $2')}
export function normalizePayrollPatch(input={}){
  const out={};
  const textFields=['legalName','sin','addressLine1','addressLine2','city','province','postalCode','taxProvince','paymentMethod','bankName','institutionNumber','transitNumber','accountNumber','accountType'];
  for(const key of textFields){
    if(input[key]===undefined||input[key]===null)continue;
    const text=String(input[key]).trim();
    if(text==='')continue; // blank means keep the encrypted value already on file
    out[key]=text;
  }
  if(out.sin)out.sin=normalizeSin(out.sin);
  if(out.postalCode)out.postalCode=normalizePostal(out.postalCode);
  if(out.institutionNumber)out.institutionNumber=out.institutionNumber.replace(/\D/g,'');
  if(out.transitNumber)out.transitNumber=out.transitNumber.replace(/\D/g,'');
  if(out.accountNumber)out.accountNumber=out.accountNumber.replace(/\D/g,'');
  return out;
}
export function validatePayrollData(data={}){
  const errors=[];
  if(data.sin&&!validSin(data.sin))errors.push('Enter a valid 9-digit Canadian SIN.');
  if(data.postalCode&&!/^[A-Z]\d[A-Z] \d[A-Z]\d$/.test(normalizePostal(data.postalCode)))errors.push('Enter a valid Canadian postal code.');
  if(data.paymentMethod&&!['Direct deposit','Cheque'].includes(data.paymentMethod))errors.push('Choose a valid payment method.');
  if(data.institutionNumber&&!/^\d{3}$/.test(data.institutionNumber))errors.push('Institution number must be 3 digits.');
  if(data.transitNumber&&!/^\d{5}$/.test(data.transitNumber))errors.push('Transit number must be 5 digits.');
  if(data.accountNumber&&!/^\d{7,12}$/.test(data.accountNumber))errors.push('Account number must be 7–12 digits.');
  if(data.accountType&&!['Chequing','Savings'].includes(data.accountType))errors.push('Choose a valid account type.');
  return errors;
}
