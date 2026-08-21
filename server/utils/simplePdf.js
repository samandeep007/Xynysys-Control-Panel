const esc=s=>String(s??'').replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)').replace(/[\r\n]+/g,' ');
const ascii=s=>String(s??'').normalize('NFKD').replace(/[^\x20-\x7E]/g,'-');
const num=n=>Number(n||0);
const fmtHours=n=>`${num(n).toFixed(2).replace(/\.00$/,'')} h`;
const date=v=>{const d=new Date(v);return Number.isNaN(d.getTime())?'-':d.toLocaleDateString('en-CA',{year:'numeric',month:'short',day:'2-digit'})};
const money=(n,c='CAD')=>`${c} ${num(n).toLocaleString('en-CA',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
const estWidth=(text,size)=>ascii(text).length*size*.50;
function rgb(hex){const h=hex.replace('#','');const n=parseInt(h.length===3?h.split('').map(x=>x+x).join(''):h,16);return[((n>>16)&255)/255,((n>>8)&255)/255,(n&255)/255]}
function fill(hex){const [r,g,b]=rgb(hex);return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`}
function stroke(hex){const [r,g,b]=rgb(hex);return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG`}
function rect(x,y,w,h,{fillColor=null,strokeColor=null,lineWidth=1,radius=0}={}){const c=[];if(fillColor)c.push(fill(fillColor));if(strokeColor)c.push(stroke(strokeColor),`${lineWidth} w`);if(radius<=0)c.push(`${x} ${y} ${w} ${h} re`);else{const r=Math.min(radius,w/2,h/2),k=.5522848,kr=r*k;c.push(`${x+r} ${y} m`,`${x+w-r} ${y} l`,`${x+w-r+kr} ${y} ${x+w} ${y+r-kr} ${x+w} ${y+r} c`,`${x+w} ${y+h-r} l`,`${x+w} ${y+h-r+kr} ${x+w-r+kr} ${y+h} ${x+w-r} ${y+h} c`,`${x+r} ${y+h} l`,`${x+r-kr} ${y+h} ${x} ${y+h-r+kr} ${x} ${y+h-r} c`,`${x} ${y+r} l`,`${x} ${y+r-kr} ${x+r-kr} ${y} ${x+r} ${y} c`)}c.push(fillColor&&strokeColor?'B':fillColor?'f':'S');return c.join('\n')}
function line(x1,y1,x2,y2,color='#d9d9dc',width=.7){return `${stroke(color)}\n${width} w\n${x1} ${y1} m ${x2} ${y2} l S`}
function text(value,x,y,{size=10,bold=false,color='#171719',align='left'}={}){const s=ascii(value);let tx=x;if(align==='right')tx=x-estWidth(s,size);if(align==='center')tx=x-estWidth(s,size)/2;const [r,g,b]=rgb(color);return `BT /${bold?'F2':'F1'} ${size} Tf ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg ${tx} ${y} Td (${esc(s)}) Tj ET`}
function pill(value,x,y,{fillColor='#edf7ef',textColor='#267a3f'}={}){const w=Math.max(54,estWidth(value,8)+18);return `${rect(x-w,y-4,w,20,{fillColor,radius:10})}\n${text(value,x-w/2,y+2,{size:8,bold:true,color:textColor,align:'center'})}`}
function labelValue(label,value,x,y,w){return `${text(label.toUpperCase(),x,y,{size:7,bold:true,color:'#73737b'})}\n${text(value,x,y-16,{size:10,bold:true,color:'#171719'})}`}
function sectionTitle(title,x,y){return `${text(title.toUpperCase(),x,y,{size:8,bold:true,color:'#696970'})}\n${line(x,y-7,558,y-7,'#d7d7da',.6)}`}

function buildPayslipStream(page){
  const {run,line:l,ytd={},employer={}}=page,c=run.currency||'CAD',s=run.settingsSnapshot||{};const out=[];
  // Header / brand
  out.push(rect(0,690,612,102,{fillColor:'#0a0a0b'}));
  out.push(text((employer.companyName||s.companyName||'Xynysys Corporation').toUpperCase(),54,754,{size:17,bold:true,color:'#ffffff'}));
  out.push(text('EARNINGS STATEMENT',54,730,{size:8,bold:true,color:'#a4a4aa'}));
  out.push(text(`PAY DATE  ${date(run.payoutDate)}`,558,750,{size:8,bold:true,color:'#c8c8cc',align:'right'}));
  out.push(pill(String(run.status||'Finalized').toUpperCase(),558,719,{fillColor:run.status==='Paid'?'#16351f':'#25252b',textColor:run.status==='Paid'?'#7de39b':'#d7d7de'}));

  // Employee/employer information
  out.push(rect(42,604,528,68,{fillColor:'#f7f7f8',strokeColor:'#e0e0e3',radius:9}));
  out.push(labelValue('Employee',l.employeeName||'-',56,651,180));
  out.push(labelValue('Employee ID',l.employeeId||'-',246,651,110));
  out.push(labelValue('Pay period',`${date(run.periodStart)} - ${date(run.periodEnd)}`,368,651,180));
  out.push(text([employer.address||s.employerAddress,employer.phone||s.employerPhone,employer.email||s.employerEmail].filter(Boolean).join('  |  '),56,618,{size:7,color:'#77777f'}));

  // Net pay hero
  out.push(rect(42,536,528,50,{fillColor:'#ffffff',strokeColor:'#d7d7da',radius:9}));
  out.push(text('NET PAY',56,565,{size:8,bold:true,color:'#6d6d74'}));
  out.push(text(money(l.netPay,c),558,554,{size:22,bold:true,color:'#0b0b0c',align:'right'}));

  // Earnings table
  out.push(sectionTitle('Earnings',42,510));
  out.push(text('DESCRIPTION',50,486,{size:7,bold:true,color:'#73737b'}));out.push(text('HOURS',330,486,{size:7,bold:true,color:'#73737b',align:'right'}));out.push(text('RATE',430,486,{size:7,bold:true,color:'#73737b',align:'right'}));out.push(text('AMOUNT',558,486,{size:7,bold:true,color:'#73737b',align:'right'}));
  const earningRows=[
    ['Regular earnings',l.regularHours,l.hourlyRate,l.regularPay],
    ['Overtime earnings',l.overtimeHours,l.overtimeRate||num(l.hourlyRate)*num(s.overtimeMultiplier||1.5),l.overtimePay],
    ['Paid time off',l.ptoHours,l.hourlyRate,l.ptoPay]
  ].filter(r=>num(r[1])>0||num(r[3])!==0);
  let y=465;for(const r of earningRows){out.push(text(r[0],50,y,{size:9,color:'#202024'}),text(fmtHours(r[1]),330,y,{size:9,color:'#3a3a40',align:'right'}),text(money(r[2],c),430,y,{size:9,color:'#3a3a40',align:'right'}),text(money(r[3],c),558,y,{size:9,bold:true,color:'#171719',align:'right'}));y-=25;}
  if(!earningRows.length){out.push(text('No earnings recorded',50,y,{size:9,color:'#77777f'}));y-=25;}
  out.push(line(50,y+9,558,y+9,'#e2e2e4',.6));out.push(text('Gross pay',430,y-7,{size:9,bold:true,color:'#55555b',align:'right'}),text(money(l.grossPay,c),558,y-7,{size:10,bold:true,align:'right'}));

  // Deductions
  y-=42;out.push(sectionTitle('Deductions',42,y));y-=24;
  if(l.deductions?.length){for(const d of l.deductions){out.push(text(`${d.label||d.code}${d.rate?` (${d.rate}%)`:''}`,50,y,{size:9}),text(`-${money(d.amount,c)}`,558,y,{size:9,bold:true,align:'right'}));y-=23;}}
  else{out.push(text('No deductions recorded for this pay run',50,y,{size:9,color:'#77777f'}));y-=23;}
  out.push(line(50,y+8,558,y+8,'#e2e2e4',.6));out.push(text('Total deductions',430,y-7,{size:9,bold:true,color:'#55555b',align:'right'}),text(`-${money(l.totalDeductions,c)}`,558,y-7,{size:10,bold:true,align:'right'}));

  // YTD summary
  y-=48;out.push(sectionTitle('Year-to-date summary',42,y));y-=26;
  const ytdCards=[['Gross',money(ytd.grossPay??l.grossPay,c)],['Net',money(ytd.netPay??l.netPay,c)],['Paid hours',fmtHours(ytd.totalPaidHours??l.totalPaidHours)],['Overtime',fmtHours(ytd.overtimeHours??l.overtimeHours)]];
  const cw=124,gap=8;for(let i=0;i<4;i++){const x=42+i*(cw+gap);out.push(rect(x,y-36,cw,43,{fillColor:'#f7f7f8',strokeColor:'#e4e4e6',radius:7}),text(ytdCards[i][0].toUpperCase(),x+10,y-10,{size:6.5,bold:true,color:'#77777e'}),text(ytdCards[i][1],x+10,y-27,{size:10,bold:true,color:'#171719'}));}

  // Footer / statutory statement cues
  out.push(line(42,82,570,82,'#d9d9dc',.7));
  out.push(text('PAY STATEMENT DETAILS',42,63,{size:7,bold:true,color:'#6d6d74'}));
  out.push(text(`Total paid hours: ${fmtHours(l.totalPaidHours)}   |   Gross: ${money(l.grossPay,c)}   |   Deductions: ${money(l.totalDeductions,c)}   |   Net: ${money(l.netPay,c)}`,42,47,{size:7.5,color:'#3e3e44'}));
  out.push(text('This electronic wage statement is intended to be retained by the employee. Amounts reflect the finalized payroll record in Xynysys Control.',42,30,{size:6.5,color:'#77777f'}));
  return out.join('\n');
}

function buildCompanyStream(page){
  const {run,lines,employer={}}=page,c=run.currency||'CAD',s=run.settingsSnapshot||{},out=[];
  out.push(rect(0,700,612,92,{fillColor:'#0a0a0b'}));out.push(text((employer.companyName||s.companyName||'Xynysys Corporation').toUpperCase(),42,752,{size:17,bold:true,color:'#fff'}));out.push(text('COMPANY PAYROLL REGISTER',42,728,{size:8,bold:true,color:'#aaaab0'}));out.push(text(`PAY DATE  ${date(run.payoutDate)}`,570,747,{size:8,bold:true,color:'#d0d0d4',align:'right'}));
  out.push(rect(42,624,528,58,{fillColor:'#f7f7f8',strokeColor:'#e1e1e3',radius:8}));out.push(labelValue('Pay period',`${date(run.periodStart)} - ${date(run.periodEnd)}`,54,664,190));out.push(labelValue('Employees',String(lines.length),270,664,90));out.push(labelValue('Status',String(run.status||'-'),390,664,90));
  const cards=[['Gross payroll',run.totals?.grossPay],['Deductions',run.totals?.deductions],['Net payroll',run.totals?.netPay]];for(let i=0;i<3;i++){const x=42+i*176;out.push(rect(x,558,168,48,{fillColor:'#fff',strokeColor:'#dedee1',radius:8}),text(cards[i][0].toUpperCase(),x+11,588,{size:6.5,bold:true,color:'#77777e'}),text(money(cards[i][1],c),x+11,570,{size:12,bold:true}));}
  out.push(sectionTitle('Employee register',42,532));out.push(text('EMPLOYEE',50,507,{size:7,bold:true,color:'#73737b'}),text('REG',310,507,{size:7,bold:true,color:'#73737b',align:'right'}),text('OT',360,507,{size:7,bold:true,color:'#73737b',align:'right'}),text('GROSS',442,507,{size:7,bold:true,color:'#73737b',align:'right'}),text('NET',558,507,{size:7,bold:true,color:'#73737b',align:'right'}));
  let y=484;for(const l of lines.slice(0,17)){out.push(text(`${l.employeeName}  ${l.employeeId?`(${l.employeeId})`:''}`,50,y,{size:8.5}),text(fmtHours(l.regularHours),310,y,{size:8.5,align:'right'}),text(fmtHours(l.overtimeHours),360,y,{size:8.5,align:'right'}),text(money(l.grossPay,c),442,y,{size:8.5,align:'right'}),text(money(l.netPay,c),558,y,{size:8.5,bold:true,align:'right'}));out.push(line(50,y-9,558,y-9,'#ededee',.45));y-=25;}
  out.push(text('Generated from finalized Xynysys Control payroll records.',42,32,{size:7,color:'#77777f'}));return out.join('\n');
}

function buildPdf(streams){const objects=[];const add=s=>{objects.push(s);return objects.length};const font=add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),fontBold=add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');const contentIds=streams.map(stream=>add(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`));const pagesId=objects.length+streams.length+1,pageIds=[];for(let i=0;i<streams.length;i++)pageIds.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R /F2 ${fontBold} 0 R >> >> /Contents ${contentIds[i]} 0 R >>`));const actualPages=add(`<< /Type /Pages /Kids [${pageIds.map(id=>`${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`),catalog=add(`<< /Type /Catalog /Pages ${actualPages} 0 R >>`);let pdf='%PDF-1.4\n';const offsets=[0];objects.forEach((obj,i)=>{offsets[i+1]=Buffer.byteLength(pdf);pdf+=`${i+1} 0 obj\n${obj}\nendobj\n`});const xref=Buffer.byteLength(pdf);pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;for(let i=1;i<=objects.length;i++)pdf+=`${String(offsets[i]).padStart(10,'0')} 00000 n \n`;pdf+=`trailer\n<< /Size ${objects.length+1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF`;return Buffer.from(pdf,'binary')}

export function createTextPdf(pages){return buildPdf((pages||[]).map(p=>p.kind==='company'?buildCompanyStream(p):buildPayslipStream(p)))}
export function payrollSlipPages(run,lines,{company=false,ytdByEmployee={},employer={}}={}){if(company){const chunks=[];for(let i=0;i<(lines||[]).length;i+=17)chunks.push({kind:'company',run,lines:lines.slice(i,i+17),employer,pageNumber:Math.floor(i/17)+1,totalPages:Math.ceil((lines||[]).length/17)});return chunks.length?chunks:[{kind:'company',run,lines:[],employer,pageNumber:1,totalPages:1}]}return(lines||[]).map(line=>({kind:'payslip',run,line,ytd:ytdByEmployee[String(line.employee?._id||line.employee||line._id)]||line.ytd||{},employer}))}
