import React,{useRef}from'react';
import{Download,Upload,Search,ChevronDown}from'lucide-react';

function csvEscape(value){const s=value==null?'':String(value);return /[",\n]/.test(s)?`"${s.replaceAll('"','""')}"`:s}
function download(name,text,type){const blob=new Blob([text],{type});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();URL.revokeObjectURL(url)}
export function exportRecords(records,name,format='csv'){
  const rows=records||[];
  if(format==='json')return download(`${name}.json`,JSON.stringify(rows,null,2),'application/json');
  const keys=[...new Set(rows.flatMap(r=>Object.keys(r)))];
  const csv=[keys.map(csvEscape).join(','),...rows.map(r=>keys.map(k=>csvEscape(r[k])).join(','))].join('\n');
  download(`${name}.csv`,csv,'text/csv;charset=utf-8');
}
function parseCsv(text){
  const rows=[];let row=[],cell='',quote=false;
  for(let i=0;i<text.length;i++){const c=text[i],n=text[i+1];if(c==='"'&&quote&&n==='"'){cell+='"';i++;continue}if(c==='"'){quote=!quote;continue}if(c===','&&!quote){row.push(cell);cell='';continue}if((c==='\n'||c==='\r')&&!quote){if(c==='\r'&&n==='\n')i++;row.push(cell);cell='';if(row.some(x=>x!==''))rows.push(row);row=[];continue}cell+=c}
  row.push(cell);if(row.some(x=>x!==''))rows.push(row);if(!rows.length)return[];const headers=rows[0].map(x=>x.trim());return rows.slice(1).map(r=>Object.fromEntries(headers.map((h,i)=>[h,r[i]??''])));
}
export default function DataToolbar({query,onQuery,placeholder='Search records…',children,records=[],exportName='records',onImport,canImport=false}){
  const fileRef=useRef(null);
  async function picked(e){const file=e.target.files?.[0];e.target.value='';if(!file||!onImport)return;const text=await file.text();let rows;if(file.name.toLowerCase().endsWith('.json')){const parsed=JSON.parse(text);rows=Array.isArray(parsed)?parsed:(parsed.records||parsed.items||[])}else rows=parseCsv(text);await onImport(rows,file.name)}
  return <div className="data-toolbar"><label className="data-search"><Search/><input value={query} onChange={e=>onQuery(e.target.value)} placeholder={placeholder}/></label><div className="data-filters">{children}</div><div className="data-toolbar-spacer"/><div className="data-toolbar-actions">{canImport&&<><input ref={fileRef} className="sr-only" type="file" accept=".json,.csv,application/json,text/csv" onChange={picked}/><button type="button" className="btn-secondary" onClick={()=>fileRef.current?.click()}><Upload/>Import</button></>}<details className="export-menu"><summary className="btn-secondary"><Download/>Export<ChevronDown/></summary><div className="export-popover"><button type="button" onClick={e=>{exportRecords(records,exportName,'csv');e.currentTarget.closest('details').removeAttribute('open')}}><span>CSV</span><small>Spreadsheet-compatible</small></button><button type="button" onClick={e=>{exportRecords(records,exportName,'json');e.currentTarget.closest('details').removeAttribute('open')}}><span>JSON</span><small>Structured data</small></button></div></details></div></div>
}
