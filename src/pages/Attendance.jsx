import React,{useEffect,useState}from'react';
import{AlarmClock,Ban,CalendarDays,Check,CheckCircle2,Clock3,Coffee,Download,LogIn,LogOut,Pencil,Plus,RotateCcw,ShieldCheck,TimerReset,UsersRound,X,BookOpen,Presentation,GraduationCap,HeartHandshake}from'lucide-react';
import api from'../services/api';
import{useAuth}from'../context/AuthContext';
import{useRealtime}from'../context/RealtimeContext';

const mins=m=>`${Math.floor((m||0)/60)}h ${String((m||0)%60).padStart(2,'0')}m`;
const dt=v=>v?new Date(v).toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'—';
const day=v=>v?new Date(v).toLocaleDateString([], {month:'short',day:'numeric',year:'numeric'}):'—';
const inputDate=v=>{if(!v)return'';const d=new Date(v);const off=d.getTimezoneOffset();return new Date(d.getTime()-off*60000).toISOString().slice(0,16)};
const dateValue=v=>v?new Date(v).toISOString().slice(0,10):'';
const csvCell=v=>`"${String(v??'').replaceAll('"','""')}"`;

function exportAttendance(entries,name='attendance'){
  const head=['Employee','Employee ID','Date','Clock In','Clock Out','Break Minutes','Worked Minutes','Worked Hours','Activities','Status'];
  const rows=entries.map(e=>[e.user?.name||'',e.user?.employeeId||'',new Date(e.clockIn).toLocaleDateString(),new Date(e.clockIn).toLocaleString(),e.clockOut?new Date(e.clockOut).toLocaleString():'',e.breakMinutes||0,e.netMinutes||0,((e.netMinutes||0)/60).toFixed(2),(e.activities||[]).map(a=>`${a.code||''}:${a.durationMinutes||0}m`).join(' | '),e.status]);
  const csv=[head,...rows].map(row=>row.map(csvCell).join(',')).join('\n');
  const blob=new Blob([csv],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=`${name}.csv`;a.click();URL.revokeObjectURL(url);
}

const ACTIVITY_OPTIONS=[
  {type:'Break',code:'BRK-P',label:'Paid break · 15 min',icon:Coffee,countsAsWork:true},
  {type:'Break',code:'BRK-U',label:'Unpaid break · 15 min',icon:Coffee,countsAsWork:false},
  {type:'Lunch',code:'MEAL',label:'Meal / lunch · 30 min',icon:Coffee,countsAsWork:false},
  {type:'Meeting',code:'MTG',label:'Meeting',icon:Presentation,countsAsWork:true},
  {type:'Training',code:'TRN',label:'Training',icon:GraduationCap,countsAsWork:true},
  {type:'Coaching',code:'COA',label:'Coaching',icon:HeartHandshake,countsAsWork:true},
  {type:'Other',code:'OTH',label:'Other',icon:BookOpen,countsAsWork:true}
];


function localDayBounds(){
  const start=new Date();start.setHours(0,0,0,0);
  const end=new Date();end.setHours(23,59,59,999);
  return {from:start.toISOString(),to:end.toISOString()};
}

function LiveDailyLog({daily}){
  const[,tick]=useState(0);
  useEffect(()=>{const id=setInterval(()=>tick(x=>x+1),1000);return()=>clearInterval(id)},[]);
  const now=Date.now();
  const entries=daily?.entries||[];
  const events=entries.flatMap(entry=>(entry.activities||[]).map(activity=>{
    const duration=activity.endedAt
      ? Number(activity.durationMinutes||Math.max(0,Math.floor((new Date(activity.endedAt)-new Date(activity.startedAt))/60000)))
      : Math.max(0,Math.floor((now-new Date(activity.startedAt).getTime())/60000));
    return {...activity,entryId:entry._id,shiftStatus:entry.status,duration};
  })).sort((a,b)=>new Date(a.startedAt)-new Date(b.startedAt));
  const active=events.find(e=>!e.endedAt);
  const worked=entries.reduce((sum,e)=>{
    if(e.status==='Open'){
      const total=Math.max(0,Math.floor((now-new Date(e.clockIn).getTime())/60000));
      const excluded=(e.activities||[]).filter(a=>a.countsAsWork===false).reduce((n,a)=>{
        const end=a.endedAt?new Date(a.endedAt).getTime():now;
        return n+Math.max(0,Math.floor((end-new Date(a.startedAt).getTime())/60000));
      },0);
      return sum+Math.max(0,total-excluded);
    }
    return sum+Number(e.netMinutes||0);
  },0);
  return <section className="daily-live-log">
    <header className="daily-live-head">
      <div><span className="section-label">TODAY · LIVE LOG</span><h2>Daily activity</h2><p>Updates in real time as your shift and coded events change.</p></div>
      <div className="daily-live-summary"><span><b>{mins(worked)}</b> paid today</span><em className={daily?.current?'live':'closed'}>{daily?.current?(active?`${active.code} active`:'Clocked in'):'No active shift'}</em></div>
    </header>
    <div className="daily-log-list">
      {events.map((event,index)=><div className={`daily-log-row ${!event.endedAt?'active':''}`} key={event._id||`${event.entryId}-${event.startedAt}-${index}`}>
        <div className="daily-log-time"><b>{new Date(event.startedAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</b><span>{event.endedAt?new Date(event.endedAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):'Now'}</span></div>
        <i className="daily-log-dot"/>
        <div className="daily-log-event"><strong>{event.code}</strong><span>{event.note||event.type}</span></div>
        <div className="daily-log-duration"><b>{mins(event.duration)}</b><span>{event.code==='CLK-IN'||event.code==='CLK-OUT'?'Marker':event.countsAsWork===false?'Unpaid':'Paid'}</span></div>
      </div>)}
      {!events.length&&<div className="daily-log-empty"><Clock3/><div><b>No events yet today.</b><span>Clock in to begin your live daily log.</span></div></div>}
    </div>
  </section>;
}

function ClockPanel({current,reload,readOnly}){
  const[,tick]=useState(0);
  const[eventType,setEventType]=useState('Break');
  const[eventCode,setEventCode]=useState('BRK-P');
  const[eventNote,setEventNote]=useState('');
  const[busy,setBusy]=useState(false);
  const[error,setError]=useState('');
  useEffect(()=>{if(!current)return;const i=setInterval(()=>tick(x=>x+1),1000);return()=>clearInterval(i)},[current]);
  const activeActivity=[...(current?.activities||[])].reverse().find(a=>!a.endedAt);
  const legacyBreak=current?.breaks?.find(b=>!b.endedAt);
  const elapsed=current?Math.max(0,Math.floor((Date.now()-new Date(current.clockIn).getTime())/60000)):0;
  const activityElapsed=activeActivity?Math.max(0,Math.floor((Date.now()-new Date(activeActivity.startedAt).getTime())/60000)):legacyBreak?Math.max(0,Math.floor((Date.now()-new Date(legacyBreak.startedAt).getTime())/60000)):0;
  const active=activeActivity||legacyBreak;
  async function act(url,body={}){
    setBusy(true);setError('');
    try{const response=await api.post(url,body);setEventNote('');await reload(response.data?.entry||null)}
    catch(err){setError(err.response?.data?.message||'Attendance action failed.')}
    finally{setBusy(false)}
  }
  function choose(code){
    const item=ACTIVITY_OPTIONS.find(x=>x.code===code)||ACTIVITY_OPTIONS[0];
    setEventType(item.type);setEventCode(item.code);
  }
  return <article className="attendance-clock-card">
    <div className="attendance-clock-head"><span className="section-label">TODAY</span><span className={`attendance-live ${current?'on':'off'}`}><i/>{current?(active?`${active.code||active.type} active`:'Clocked in'):'Clocked out'}</span></div>
    <div className="attendance-clock-time"><strong>{current?mins(elapsed):'Ready'}</strong><span>{current?`Started ${dt(current.clockIn)}`:'Start your shift when you are ready to work.'}</span></div>
    {active&&<div className="active-break-line"><Coffee/><span><b>{active.type||'Break'} · {active.code||'BRK'}</b><small>{mins(activityElapsed)} elapsed{active.countsAsWork===false?' · excluded from worked time':' · counted as worked time'}</small></span></div>}
    {!readOnly&&current&&<div className="attendance-event-composer">
      <div className="attendance-event-row">
        <select value={eventCode} onChange={e=>choose(e.target.value)}>{ACTIVITY_OPTIONS.map(x=><option value={x.code} key={x.code}>{x.label}</option>)}</select>
        <input value={eventCode} onChange={e=>setEventCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g,'').slice(0,20))} aria-label="Activity code" placeholder="Code"/>
        <input value={eventNote} onChange={e=>setEventNote(e.target.value)} placeholder="Optional note"/>
        <button className="secondary-btn" disabled={busy} onClick={()=>act('/attendance/activity/start',{type:eventType,code:eventCode,note:eventNote})}><Plus/>{activeActivity?'Switch event':'Start event'}</button>
      </div>
      <div className="attendance-code-legend">{ACTIVITY_OPTIONS.map(x=><span key={x.code}><b>{x.code}</b>{x.label}</span>)}</div>
    </div>}
    {!readOnly&&<div className="attendance-clock-actions">
      {!current&&<button className="primary-btn" disabled={busy} onClick={()=>act('/attendance/clock-in')}><LogIn/>Clock in</button>}
      {current&&activeActivity&&activeActivity.code!=='WORK'&&<button className="primary-btn" disabled={busy} onClick={()=>act('/attendance/activity/end')}><Check/>Resume work</button>}
      {current&&legacyBreak&&<button className="primary-btn" disabled={busy} onClick={()=>act('/attendance/break/end')}><Check/>End break</button>}
      {current&&<button className="secondary-btn danger-btn" disabled={busy} onClick={()=>act('/attendance/clock-out')}><LogOut/>Clock out</button>}
    </div>}
    {error&&<div className="error">{error}</div>}
  </article>;
}

function ActivityTimeline({entries,showEmployee=false,canEdit=false,onEdit}){
  const items=(entries||[]).flatMap(entry=>(entry.activities||[]).map(activity=>({
    ...activity,entryId:entry._id,employee:entry.user,shiftDate:entry.clockIn,payrollState:entry.payrollState,status:entry.status
  }))).sort((a,b)=>new Date(b.startedAt)-new Date(a.startedAt));
  return <section className="attendance-event-log"><header><div><span className="section-label">EVENT LOG</span><h2>Shift activity timeline</h2><p>Every shift marker and coded event is recorded immediately. Corrections are managed from the employee workday adjustment.</p></div></header>
    <div className={`data-table attendance-events-table ${showEmployee?'with-employee':''} ${canEdit?'editable':''}`}>
      <div className="data-table-head">{showEmployee&&<span>Employee</span>}<span>Event</span><span>Code</span><span>Date</span><span>Start</span><span>End</span><span>Duration</span><span>Time treatment</span>{canEdit&&<span>Action</span>}</div>
      {items.map(a=><div className="data-row" key={a._id||`${a.entryId}-${a.startedAt}`}>{showEmployee&&<span className="event-employee-cell"><strong>{a.employee?.name||'Employee'}</strong><small>{a.employee?.employeeId||a.employee?.role||''}</small></span>}<span className="event-name-cell"><strong>{a.type}</strong>{a.note&&<small>{a.note}</small>}</span><span><em className="activity-code">{a.code}</em></span><span>{day(a.shiftDate)}</span><span>{new Date(a.startedAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</span><span>{a.endedAt?new Date(a.endedAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):'Active'}</span><span className="event-duration">{mins(a.durationMinutes||0)}</span><span className="event-treatment">{a.countsAsWork===false?'Excluded':'Worked time'}</span>{canEdit&&<span>{!['CLK-IN','CLK-OUT'].includes(a.code)&&a.payrollState!=='Locked'?<button className="icon-btn" title="Edit work-day event" onClick={()=>onEdit?.(a)}><Pencil/></button>:<small>{a.payrollState==='Locked'?'Locked':'Shift marker'}</small>}</span>}</div>)}
      {!items.length&&<div className="table-empty">No coded events have been logged in this period.</div>}
    </div>
  </section>;
}

function EventEditModal({event,close,done}){
  const[startedAt,setStartedAt]=useState(inputDate(event.startedAt)),[endedAt,setEndedAt]=useState(event.endedAt?inputDate(event.endedAt):''),[type,setType]=useState(event.type||'Other'),[code,setCode]=useState(event.code||'OTH'),[note,setNote]=useState(event.note||''),[countsAsWork,setCountsAsWork]=useState(event.countsAsWork!==false),[reason,setReason]=useState(''),[error,setError]=useState(''),[saving,setSaving]=useState(false);
  async function submit(e){e.preventDefault();setSaving(true);setError('');try{await api.patch(`/attendance/${event.entryId}/activities/${event._id}`,{startedAt:new Date(startedAt),endedAt:endedAt?new Date(endedAt):null,type,code,note,countsAsWork,reason});done()}catch(err){setError(err.response?.data?.message||'Could not update this work-day event.')}finally{setSaving(false)}}
  return <div className="modal-backdrop" onMouseDown={close}><form className="attendance-modal event-edit-modal" onSubmit={submit} onMouseDown={e=>e.stopPropagation()}><header><div><span className="section-label">WORK-DAY EVENT</span><h2>Edit {event.employee?.name||'employee'} event</h2><p>Correct the event timing or treatment. The change is retained in attendance audit history.</p></div><button type="button" className="modal-close" onClick={close}><X/></button></header><div className="event-edit-grid"><label><span>Event type</span><select value={type} onChange={e=>setType(e.target.value)}>{['Break','Lunch','Meeting','Training','Coaching','Other','Shift'].map(x=><option key={x}>{x}</option>)}</select></label><label><span>Code</span><input value={code} maxLength={20} onChange={e=>setCode(e.target.value.toUpperCase())}/></label><label><span>Start</span><input type="datetime-local" required value={startedAt} onChange={e=>setStartedAt(e.target.value)}/></label><label><span>End</span><input type="datetime-local" value={endedAt} onChange={e=>setEndedAt(e.target.value)}/></label></div><label className="event-work-toggle"><input type="checkbox" checked={countsAsWork} onChange={e=>setCountsAsWork(e.target.checked)}/><span>Counts as paid/worked time</span></label><label><span>Event note</span><input value={note} onChange={e=>setNote(e.target.value)} placeholder="Optional event note"/></label><label><span>Audit reason</span><textarea required minLength={5} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Why is this event being corrected?"/></label>{error&&<div className="error">{error}</div>}<footer><button type="button" className="secondary-btn" onClick={close}>Cancel</button><button className="primary-btn" disabled={saving}>{saving?'Saving…':'Save event correction'}</button></footer></form></div>;
}

function CorrectionModal({entry,close,done}){
  const[clockIn,setClockIn]=useState(inputDate(entry.clockIn)),[clockOut,setClockOut]=useState(inputDate(entry.clockOut)),[reason,setReason]=useState(''),[error,setError]=useState('');
  async function submit(e){e.preventDefault();try{await api.post('/attendance/corrections',{entryId:entry._id,clockIn:new Date(clockIn),clockOut:new Date(clockOut),reason});done()}catch(err){setError(err.response?.data?.message||'Could not request correction.')}}
  return <div className="modal-backdrop" onMouseDown={close}><form className="attendance-modal" onSubmit={submit} onMouseDown={e=>e.stopPropagation()}><header><div><span className="section-label">TIMESHEET CORRECTION</span><h2>Request an adjustment</h2></div><button type="button" className="modal-close" onClick={close}><X/></button></header><label><span>Clock in</span><input type="datetime-local" required value={clockIn} onChange={e=>setClockIn(e.target.value)}/></label><label><span>Clock out</span><input type="datetime-local" required value={clockOut} onChange={e=>setClockOut(e.target.value)}/></label><label><span>Reason</span><textarea required minLength={5} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Explain what should be corrected and why."/></label>{error&&<div className="error">{error}</div>}<footer><button type="button" className="secondary-btn" onClick={close}>Cancel</button><button className="primary-btn">Submit request</button></footer></form></div>;
}

function AdjustmentModal({entry,close,done}){
  const[clockIn,setClockIn]=useState(inputDate(entry.clockIn)),[clockOut,setClockOut]=useState(entry.clockOut?inputDate(entry.clockOut):''),[reason,setReason]=useState(''),[events,setEvents]=useState(()=>(entry.activities||[]).filter(a=>!['CLK-IN','CLK-OUT'].includes(a.code)).map(a=>({...a,startedAt:inputDate(a.startedAt),endedAt:a.endedAt?inputDate(a.endedAt):''}))),[error,setError]=useState(''),[saving,setSaving]=useState(false);
  const locked=entry.payrollState==='Locked';
  function updateEvent(index,patch){setEvents(prev=>prev.map((event,i)=>i===index?{...event,...patch}:event))}
  async function submit(e){
    e.preventDefault();setSaving(true);setError('');
    try{
      const response=await api.patch(`/attendance/${entry._id}/workday`,{
        clockIn:new Date(clockIn),
        clockOut:clockOut?new Date(clockOut):null,
        reason,
        activities:events.map(a=>({
          _id:a._id,
          startedAt:new Date(a.startedAt),
          endedAt:a.endedAt?new Date(a.endedAt):null,
          type:a.type,
          code:a.code,
          note:a.note||'',
          countsAsWork:a.countsAsWork!==false
        }))
      });
      done(response.data?.entry||null,response.data?.message||'Workday adjustment saved.');
    }catch(err){setError(err.response?.data?.message||'Could not adjust this workday.')}finally{setSaving(false)}
  }
  return <div className="modal-backdrop" onMouseDown={close}><form className="attendance-modal workday-adjustment-modal" onSubmit={submit} onMouseDown={e=>e.stopPropagation()}>
    <header><div><span className="section-label">MANAGER ADJUSTMENT</span><h2>Adjust {entry.user?.name||'employee'} workday</h2><p>Correct shift boundaries and the events inside this day from one audited workflow.</p></div><button type="button" className="modal-close" onClick={close}><X/></button></header>
    {locked&&<div className="inline-notice warning"><ShieldCheck/>This day is locked to finalized payroll. Event history cannot be rewritten; shift-time changes create a retro payroll adjustment.</div>}
    <div className="workday-shift-grid"><label><span>Clock in</span><input type="datetime-local" required value={clockIn} onChange={e=>setClockIn(e.target.value)}/></label><label><span>Clock out</span><input type="datetime-local" required value={clockOut} onChange={e=>setClockOut(e.target.value)}/></label></div>
    <section className="workday-event-editor"><div className="workday-event-editor-head"><div><span className="section-label">WORKDAY EVENTS</span><h3>Breaks & activity</h3></div><small>{events.length} editable event{events.length===1?'':'s'}</small></div>
      {!events.length&&<div className="workday-events-empty">No editable events were recorded for this shift.</div>}
      {events.map((event,index)=><article className="workday-event-row" key={event._id||index}>
        <div className="workday-event-title"><em className="activity-code">{event.code}</em><span><strong>{event.type}</strong><small>{event.note||'No note'}</small></span></div>
        <div className="workday-event-fields">
          <label><span>Type</span><select disabled={locked} value={event.type} onChange={e=>updateEvent(index,{type:e.target.value})}>{['Shift','Break','Lunch','Meeting','Training','Coaching','Other'].map(x=><option key={x}>{x}</option>)}</select></label>
          <label><span>Code</span><input disabled={locked} value={event.code||''} maxLength={20} onChange={e=>updateEvent(index,{code:e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g,'')})}/></label>
          <label><span>Start</span><input disabled={locked} type="datetime-local" required value={event.startedAt} onChange={e=>updateEvent(index,{startedAt:e.target.value})}/></label>
          <label><span>End</span><input disabled={locked} type="datetime-local" value={event.endedAt} onChange={e=>updateEvent(index,{endedAt:e.target.value})}/></label>
        </div>
        <div className="workday-event-meta"><label className="event-work-toggle"><input disabled={locked} type="checkbox" checked={event.countsAsWork!==false} onChange={e=>updateEvent(index,{countsAsWork:e.target.checked})}/><span>Counts as worked/paid time</span></label><input disabled={locked} value={event.note||''} onChange={e=>updateEvent(index,{note:e.target.value})} placeholder="Event note"/></div>
      </article>)}
    </section>
    <label><span>Audit reason</span><textarea required minLength={5} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Document why this manual workday adjustment is required."/></label>
    {error&&<div className="error">{error}</div>}<footer><button type="button" className="secondary-btn" onClick={close}>Cancel</button><button className="primary-btn" disabled={saving}>{saving?'Saving…':'Save workday adjustment'}</button></footer>
  </form></div>;
}

function TimeOffModal({close,done}){
  const today=new Date().toISOString().slice(0,10);
  const[type,setType]=useState('Vacation'),[startDate,setStartDate]=useState(today),[endDate,setEndDate]=useState(today),[portion,setPortion]=useState('Full day'),[reason,setReason]=useState(''),[error,setError]=useState(''),[saving,setSaving]=useState(false);
  async function submit(e){e.preventDefault();setSaving(true);setError('');try{await api.post('/attendance/time-off',{type,startDate,endDate,portion,reason});done()}catch(err){setError(err.response?.data?.message||'Could not submit time-off request.')}finally{setSaving(false)}}
  return <div className="modal-backdrop" onMouseDown={close}><form className="attendance-modal timeoff-modal" onSubmit={submit} onMouseDown={e=>e.stopPropagation()}><header><div><span className="section-label">TIME OFF</span><h2>Request time off</h2><p>Your manager will be notified for review.</p></div><button type="button" className="modal-close" onClick={close}><X/></button></header><div className="timeoff-form-grid"><label><span>Leave type</span><select value={type} onChange={e=>setType(e.target.value)}>{['Vacation','Personal','Sick','Bereavement','Unpaid','Other'].map(x=><option key={x}>{x}</option>)}</select></label><label><span>Duration</span><select value={portion} onChange={e=>setPortion(e.target.value)}><option>Full day</option><option>Morning</option><option>Afternoon</option></select></label><label><span>Start date</span><input type="date" required value={startDate} onChange={e=>{setStartDate(e.target.value);if(e.target.value>endDate)setEndDate(e.target.value)}}/></label><label><span>End date</span><input type="date" required min={startDate} value={endDate} onChange={e=>setEndDate(e.target.value)}/></label></div><label><span>Reason / note</span><textarea value={reason} onChange={e=>setReason(e.target.value)} placeholder="Optional for Vacation, Personal, Sick and Unpaid leave."/></label>{portion!=='Full day'&&startDate!==endDate&&<div className="warning">Morning/Afternoon requests must use the same start and end date.</div>}{error&&<div className="error">{error}</div>}<footer><button type="button" className="secondary-btn" onClick={close}>Cancel</button><button className="primary-btn" disabled={saving}>{saving?'Submitting…':'Submit request'}</button></footer></form></div>;
}

function MyTime({data,daily,reload,readOnly,view='day'}){
  const[correct,setCorrect]=useState(null);
  const history=(data.entries||[]).filter(e=>e.status!=='Open');
  if(view==='day')return <>
    <section className="attendance-day-clock"><ClockPanel current={data.current} reload={reload} readOnly={readOnly}/></section>
    <LiveDailyLog daily={daily}/>
  </>;
  if(view==='activity')return <ActivityTimeline entries={history}/>;
  return <>
    <section className="attendance-team-metrics attendance-my-period"><article><Clock3/><strong>{data.summary.hours}</strong><span>Hours in period</span></article><article><AlarmClock/><strong>{data.summary.entries}</strong><span>Completed shifts</span></article><article><Coffee/><strong>{mins(data.summary.breakMinutes)}</strong><span>Break time</span></article></section>
    <section className="attendance-table-card"><header className="attendance-table-header"><div><span className="section-label">MY TIMESHEET</span><h2>Attendance history</h2><p>Closed workdays for the selected date range.</p></div><button className="secondary-btn" type="button" onClick={()=>exportAttendance(history,'xynysys-my-timesheet')}><Download/>Export CSV</button></header><div className="data-table attendance-table"><div className="data-table-head"><span>Date</span><span>Clock in</span><span>Clock out</span><span>Break</span><span>Worked</span><span>Status</span><span>Action</span></div>{history.map(e=><div className="data-row" key={e._id}><span>{day(e.clockIn)}</span><span>{new Date(e.clockIn).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</span><span>{e.clockOut?new Date(e.clockOut).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):'—'}</span><span>{mins(e.breakMinutes)}</span><strong>{mins(e.netMinutes)}</strong><span><em className={`status-badge ${e.status.toLowerCase()}`}>{e.status}</em></span><span>{!readOnly&&e.status!=='Open'?<button className="icon-btn" title="Request correction" onClick={()=>setCorrect(e)}><Pencil/></button>:'—'}</span></div>)}{!history.length&&<div className="table-empty">No attendance records in this period.</div>}</div></section>
    {correct&&<CorrectionModal entry={correct} close={()=>setCorrect(null)} done={()=>{setCorrect(null);reload()}}/>}
  </>;
}

function ManualAttendanceModal({users,close,done}){
  const now=new Date(),start=new Date(now.getTime()-8*60*60*1000);
  const[userId,setUserId]=useState(users?.[0]?._id||'');
  const[clockIn,setClockIn]=useState(inputDate(start)),[clockOut,setClockOut]=useState(inputDate(now)),[reason,setReason]=useState(''),[error,setError]=useState(''),[saving,setSaving]=useState(false);
  async function submit(e){
    e.preventDefault();setSaving(true);setError('');
    try{
      await api.post('/attendance/admin/manual-entry',{userId,clockIn:new Date(clockIn),clockOut:new Date(clockOut),reason});
      done();
    }catch(err){setError(err.response?.data?.message||'Could not create attendance record.')}
    finally{setSaving(false)}
  }
  return <div className="modal-backdrop" onMouseDown={close}><form className="attendance-modal" onSubmit={submit} onMouseDown={e=>e.stopPropagation()}>
    <header><div><span className="section-label">ADMIN ATTENDANCE</span><h2>Add a missed shift</h2><p>Create a closed attendance record with a permanent audit reason.</p></div><button type="button" className="modal-close" onClick={close}><X/></button></header>
    <label><span>Employee</span><select required value={userId} onChange={e=>setUserId(e.target.value)}>{(users||[]).map(u=><option value={u._id} key={u._id}>{u.name} · {u.employeeId||u.role}</option>)}</select></label>
    <label><span>Clock in</span><input type="datetime-local" required value={clockIn} onChange={e=>setClockIn(e.target.value)}/></label>
    <label><span>Clock out</span><input type="datetime-local" required value={clockOut} onChange={e=>setClockOut(e.target.value)}/></label>
    <label><span>Audit reason</span><textarea required minLength={5} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Example: Employee forgot to clock in; verified against manager schedule."/></label>
    {error&&<div className="error">{error}</div>}
    <footer><button type="button" className="secondary-btn" onClick={close}>Cancel</button><button className="primary-btn" disabled={saving}>{saving?'Saving…':'Add attendance'}</button></footer>
  </form></div>;
}

function ForceCloseModal({entry,close,done}){
  const[clockOut,setClockOut]=useState(inputDate(new Date())),[reason,setReason]=useState(''),[error,setError]=useState(''),[saving,setSaving]=useState(false);
  async function submit(e){
    e.preventDefault();setSaving(true);setError('');
    try{
      await api.post(`/attendance/${entry._id}/force-close`,{clockOut:new Date(clockOut),reason});
      done();
    }catch(err){setError(err.response?.data?.message||'Could not close this shift.')}
    finally{setSaving(false)}
  }
  return <div className="modal-backdrop" onMouseDown={close}><form className="attendance-modal" onSubmit={submit} onMouseDown={e=>e.stopPropagation()}>
    <header><div><span className="section-label">ADMIN / MANAGER FIX</span><h2>Close {entry.user?.name||'employee'} shift</h2><p>Use this when an employee forgot to clock out. The change remains auditable.</p></div><button type="button" className="modal-close" onClick={close}><X/></button></header>
    <label><span>Clock out</span><input type="datetime-local" required value={clockOut} onChange={e=>setClockOut(e.target.value)}/></label>
    <label><span>Audit reason</span><textarea required minLength={5} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Explain how the correct end time was verified."/></label>
    {error&&<div className="error">{error}</div>}
    <footer><button type="button" className="secondary-btn" onClick={close}>Cancel</button><button className="primary-btn" disabled={saving}>{saving?'Closing…':'Close & save shift'}</button></footer>
  </form></div>;
}

function TeamTime({data,exceptions,reload,view='team'}){
  const[adjust,setAdjust]=useState(null),[manual,setManual]=useState(false),[forceClose,setForceClose]=useState(null),[message,setMessage]=useState('');
  async function review(item,decision){const note=decision==='Declined'?window.prompt('Reason for declining this correction:')||'Declined by reviewer.':'';await api.post(`/attendance/${item.entryId}/corrections/${item.correction._id}/review`,{decision,note});reload()}
  const liveByUser=new Map((data.live||[]).map(entry=>[String(entry.user?._id||entry.user),entry]));
  const employeeStatus=user=>{
    const live=liveByUser.get(String(user._id));
    if(!live)return {label:'Clocked out',code:'OFF',kind:'off',since:null};
    const active=[...(live.activities||[])].reverse().find(a=>!a.endedAt);
    if(!active)return {label:'Working',code:'WORK',kind:'working',since:live.clockIn};
    const labels={WORK:'Working','BRK-P':'Paid break','BRK-U':'Unpaid break',MEAL:'Lunch',MTG:'Meeting',TRN:'Training',COA:'Coaching',OTH:'Other'};
    return {label:labels[active.code]||active.type||'Working',code:active.code||'WORK',kind:active.code==='WORK'?'working':'activity',since:active.startedAt};
  };
  const modals=<>{manual&&<ManualAttendanceModal users={data.users} close={()=>setManual(false)} done={()=>{setManual(false);setMessage('Manual attendance record added.');reload()}}/>}{forceClose&&<ForceCloseModal entry={forceClose} close={()=>setForceClose(null)} done={()=>{setForceClose(null);setMessage('Open shift closed and saved to attendance history.');reload()}}/>}{adjust&&<AdjustmentModal entry={adjust} close={()=>setAdjust(null)} done={(entry,msg)=>{setAdjust(null);setMessage(msg||'Workday adjustment saved with audit history.');reload(entry)}}/>}</>;

  if(view==='status')return <>
    <section className="attendance-team-metrics"><article><UsersRound/><strong>{data.users.length}</strong><span>Employees in scope</span></article><article><Clock3/><strong>{data.live.length}</strong><span>Clocked in now</span></article><article><TimerReset/><strong>{data.summary.hours}</strong><span>Recorded hours</span></article><article><ShieldCheck/><strong>{data.pending.length}</strong><span>Pending corrections</span></article></section>
    <section className="workforce-live-status"><header><div><span className="section-label">CURRENT STATUS</span><h2>Workforce right now</h2><p>Live attendance state from each employee's active workday event.</p></div><span className="workforce-live-count"><i/>{data.live.length} active</span></header><div className="workforce-status-grid">{data.users.map(user=>{const status=employeeStatus(user);return <article key={user._id} className={`workforce-status-card ${status.kind}`}><span className="record-avatar">{user.avatarUrl?<img src={user.avatarUrl} alt=""/>:user.name?.[0]}</span><div><strong>{user.name}</strong><small>{user.employeeId||user.role}</small></div><span className={`employee-current-status ${status.kind}`}><i/>{status.label}<small>{status.since?`Since ${new Date(status.since).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}`:'Not clocked in'}</small></span></article>})}</div></section>
  </>;

  if(view==='reviews')return <>
    {message&&<div className="inline-notice">{message}</div>}
    {exceptions?.exceptions?.length>0&&<section className="attendance-pending attendance-exceptions"><header><div><span className="section-label">EXCEPTION CENTER</span><h2>Attendance requiring attention</h2><p>Potential problems are surfaced automatically; normal shifts stay out of the way.</p></div><strong>{exceptions.summary?.total||0}</strong></header>{exceptions.exceptions.slice(0,20).map((x,i)=><article key={`${x.type}-${x.entryId||i}`}><div><b>{x.user?.name||x.type}</b><span>{x.message}</span><small>{x.type.replaceAll('_',' ')} · {x.severity}</small></div>{x.entryId&&<span className={`status-badge ${x.severity==='High'?'declined':'pending'}`}>{x.severity}</span>}</article>)}</section>}
    {data.pending.length>0&&<section className="attendance-pending"><header><div><span className="section-label">REQUIRES REVIEW</span><h2>Correction requests</h2></div></header>{data.pending.map(item=><article key={`${item.entryId}-${item.correction._id}`}><div><b>{item.user?.name}</b><span>{item.correction.reason}</span><small>{dt(item.correction.requestedClockIn)} → {dt(item.correction.requestedClockOut)}</small></div>{data.capabilities.canReview&&<div><button className="secondary-btn" onClick={()=>review(item,'Declined')}>Decline</button><button className="primary-btn" onClick={()=>review(item,'Approved')}>Approve</button></div>}</article>)}</section>}
    {!exceptions?.exceptions?.length&&!data.pending.length&&<section className="attendance-empty-tab"><ShieldCheck/><div><h2>Nothing needs attention</h2><p>There are no attendance exceptions or correction requests in the selected period.</p></div></section>}
  </>;

  return <>
    {message&&<div className="inline-notice">{message}</div>}
    <section className="attendance-table-card">
      <header className="attendance-table-header"><div><span className="section-label">WORKFORCE ATTENDANCE</span><h2>Team timesheets</h2><p>Open a workday to correct shift times and its events together.</p></div><div className="attendance-admin-actions">{data.capabilities.canCreate&&<button className="primary-btn" type="button" onClick={()=>setManual(true)}><Plus/>Add attendance</button>}<button className="secondary-btn" type="button" onClick={()=>exportAttendance(data.entries,'xynysys-team-attendance')}><Download/>Export CSV</button></div></header>
      <div className="data-table team-attendance-table"><div className="data-table-head"><span>Employee</span><span>Date</span><span>In</span><span>Out</span><span>Break</span><span>Worked</span><span>Current</span><span>Record</span><span>Action</span></div>{data.entries.map(e=>{const current=employeeStatus(e.user||{});return <div className="data-row" key={e._id}><div className="primary-cell"><span className="record-avatar">{e.user?.avatarUrl?<img src={e.user.avatarUrl} alt=""/>:e.user?.name?.[0]}</span><span><strong>{e.user?.name}</strong><small>{e.user?.employeeId||e.user?.role}</small></span></div><span>{day(e.clockIn)}</span><span>{new Date(e.clockIn).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</span><span>{e.clockOut?new Date(e.clockOut).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):'Live'}</span><span>{mins(e.breakMinutes)}</span><strong>{mins(e.netMinutes)}</strong><span><em className={`employee-status-pill ${current.kind}`}>{current.label}</em></span><span><em className={`status-badge ${e.status.toLowerCase()}`}>{e.status}</em></span><span className="team-attendance-actions">{data.capabilities.canAdjust&&e.status!=='Open'&&<button className="icon-btn" title="Manage workday" onClick={()=>setAdjust(e)}><Pencil/></button>}{data.capabilities.canCloseOpen&&e.status==='Open'&&<button className="row-action" title="Close forgotten open shift" onClick={()=>setForceClose(e)}>Close</button>}</span></div>})}{!data.entries.length&&<div className="table-empty">No attendance records in this period.</div>}</div>
    </section>
    {modals}
  </>;
}

function TimeOff({mine,team,reload,readOnly,view='mine'}){
  const[requesting,setRequesting]=useState(false),[message,setMessage]=useState('');
  const canReview=team?.capabilities?.canReview;
  async function cancel(id){if(!window.confirm('Cancel this time-off request?'))return;try{await api.post(`/attendance/time-off/${id}/cancel`);setMessage('Time-off request cancelled.');reload()}catch(err){setMessage(err.response?.data?.message||'Could not cancel request.')}}
  async function review(id,decision){const note=decision==='Declined'?window.prompt('Reason for declining this request:')||'Declined by reviewer.':window.prompt('Optional approval note:')||'';try{await api.post(`/attendance/time-off/${id}/review`,{decision,note});setMessage(`Time off ${decision.toLowerCase()}.`);reload()}catch(err){setMessage(err.response?.data?.message||'Could not review request.')}}
  const teamReview=<>{team?.pending?.length>0&&<section className="attendance-pending timeoff-review"><header><div><span className="section-label">TIME-OFF REVIEW</span><h2>Pending team time off</h2></div></header>{team.pending.map(r=><article key={r._id}><div className="timeoff-review-person"><span className="record-avatar">{r.user?.avatarUrl?<img src={r.user.avatarUrl} alt=""/>:r.user?.name?.[0]}</span><span><b>{r.user?.name}</b><small>{r.user?.employeeId||r.user?.role}</small></span></div><div className="timeoff-review-detail"><b>{r.type} · {r.requestedDays} day{r.requestedDays===1?'':'s'}</b><span>{day(r.startDate)}{dateValue(r.startDate)!==dateValue(r.endDate)?` → ${day(r.endDate)}`:''}</span><small>{r.portion}{r.reason?` · ${r.reason}`:''}</small></div>{canReview?<div><button className="secondary-btn" onClick={()=>review(r._id,'Declined')}>Decline</button><button className="primary-btn" onClick={()=>review(r._id,'Approved')}>Approve</button></div>:<em className="status-badge pending">Review only</em>}</article>)}</section>}</>;
  if(view==='reviews')return teamReview;
  return <>
    <section className="timeoff-summary-grid"><article><CalendarDays/><strong>{mine.pto?.availableHours??0}h</strong><span>Available PTO</span></article><article><TimerReset/><strong>{mine.summary.pending}</strong><span>Pending requests</span></article><article><CheckCircle2/><strong>{mine.summary.approved}</strong><span>Upcoming approvals</span></article>{team&&<article><UsersRound/><strong>{team.pending.length}</strong><span>Team requests to review</span></article>}</section>
    <section className="attendance-table-card timeoff-card"><header className="attendance-table-header"><div><span className="section-label">YOUR LEAVE</span><h2>Time-off requests</h2></div>{!readOnly&&<button className="primary-btn" onClick={()=>setRequesting(true)}><Plus/>Request time off</button>}</header>{message&&<div className="inline-notice">{message}</div>}<div className="data-table timeoff-table"><div className="data-table-head"><span>Type</span><span>Dates</span><span>Days</span><span>Status</span><span>Reviewed by</span><span>Action</span></div>{mine.requests.map(r=><div className="data-row" key={r._id}><div className="primary-cell"><span className="record-avatar"><CalendarDays/></span><span><strong>{r.type}</strong><small>{r.portion}{r.reason?` · ${r.reason}`:''}</small></span></div><span>{day(r.startDate)}{dateValue(r.startDate)!==dateValue(r.endDate)?` → ${day(r.endDate)}`:''}</span><strong>{r.requestedDays}</strong><span><em className={`status-badge ${r.status.toLowerCase()}`}>{r.status}</em></span><span>{r.reviewedBy?.name||'—'}</span><span>{!readOnly&&['Pending','Approved'].includes(r.status)?<button className="icon-btn danger-icon-btn" title="Cancel request" onClick={()=>cancel(r._id)}><Ban/></button>:'—'}</span></div>)}{!mine.requests.length&&<div className="table-empty">No time-off requests yet.</div>}</div></section>
    {requesting&&<TimeOffModal close={()=>setRequesting(false)} done={()=>{setRequesting(false);setMessage('Time-off request submitted.');reload()}}/>}
  </>;
}

const localDateInput=d=>{const x=new Date(d),off=x.getTimezoneOffset();return new Date(x.getTime()-off*60000).toISOString().slice(0,10)};
export default function Attendance(){
  const{user}=useAuth(),today=localDateInput(new Date()),defaultFrom=localDateInput(new Date(Date.now()-13*86400000));
  const initialTab=()=>{const requested=new URLSearchParams(window.location.search).get('tab');return ['day','timesheet','activity','leave','status','team','reviews'].includes(requested)?requested:'day'};
  const[from,setFrom]=useState(defaultFrom),[to,setTo]=useState(today),[tab,setTab]=useState(initialTab),[mine,setMine]=useState(null),[daily,setDaily]=useState(null),[team,setTeam]=useState(null),[exceptions,setExceptions]=useState(null),[leave,setLeave]=useState(null),[teamLeave,setTeamLeave]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const{socket}=useRealtime()||{};
  const teamAllowed=['Admin','Project Manager','Auditor'].includes(user.role);
  const historyTabs=['timesheet','activity','team','reviews'];
  const showRange=historyTabs.includes(tab);
  const tabs=[
    {id:'day',label:'My day',icon:AlarmClock},
    {id:'timesheet',label:'My timesheet',icon:Clock3},
    {id:'activity',label:'Activity log',icon:BookOpen},
    {id:'leave',label:'Time off',icon:CalendarDays,badge:leave?.summary?.pending||0},
    ...(teamAllowed?[
      {id:'status',label:'Team status',icon:UsersRound,badge:team?.live?.length||0},
      {id:'team',label:'Team timesheets',icon:TimerReset},
      {id:'reviews',label:'Reviews',icon:ShieldCheck,badge:(team?.pending?.length||0)+(exceptions?.summary?.total||0)+(teamLeave?.pending?.length||0)}
    ]:[])
  ];
  function commitEntry(entry){
    if(!entry)return;
    setMine(prev=>{
      if(!prev)return prev;
      const entries=[...(prev.entries||[])];
      const index=entries.findIndex(x=>String(x._id)===String(entry._id));
      if(index>=0)entries[index]=entry;else entries.unshift(entry);
      return {...prev,entries,current:entry.status==='Open'?entry:null};
    });
    setDaily(prev=>{
      if(!prev)return prev;
      const entries=[...(prev.entries||[])];
      const index=entries.findIndex(x=>String(x._id)===String(entry._id));
      if(index>=0)entries[index]=entry;else entries.push(entry);
      entries.sort((a,b)=>new Date(a.clockIn)-new Date(b.clockIn));
      return {...prev,entries,current:entry.status==='Open'?entry:null};
    });
  }
  async function refreshDaily(){
    const bounds=localDayBounds();
    const response=await api.get('/attendance/today',{params:bounds});
    setDaily(response.data);
    setMine(prev=>prev?{...prev,current:response.data.current}:prev);
    return response.data;
  }
  async function load(committedEntry=null){
    if(committedEntry)commitEntry(committedEntry);
    setLoading(true);setError('');
    try{
      const params={from,to},bounds=localDayBounds();
      const calls=[api.get('/attendance/me',{params}),api.get('/attendance/time-off/me'),api.get('/attendance/today',{params:bounds})];
      if(teamAllowed){calls.push(api.get('/attendance/team',{params}),api.get('/attendance/time-off/team'));if(user.role==='Admin')calls.push(api.get('/attendance/exceptions',{params}))}
      const results=await Promise.all(calls);
      setMine(results[0].data);setLeave(results[1].data);setDaily(results[2].data);
      if(teamAllowed){setTeam(results[3].data);setTeamLeave(results[4].data);if(user.role==='Admin')setExceptions(results[5]?.data||null)}
    }catch(err){setError(err.response?.data?.message||'Could not load attendance.')}
    finally{setLoading(false)}
  }
  useEffect(()=>{load()},[]);
  useEffect(()=>{const url=new URL(window.location.href);if(tab==='day')url.searchParams.delete('tab');else url.searchParams.set('tab',tab);window.history.replaceState({},'',`${url.pathname}${url.search}${url.hash}`)},[tab]);
  useEffect(()=>{
    if(tab!=='day')return;
    const id=setInterval(()=>refreshDaily().catch(()=>{}),5000);
    const onFocus=()=>refreshDaily().catch(()=>{});
    window.addEventListener('focus',onFocus);
    return()=>{clearInterval(id);window.removeEventListener('focus',onFocus)}
  },[tab]);
  useEffect(()=>{if(!socket)return;const updated=payload=>{if(payload?.entry)commitEntry(payload.entry);refreshDaily().catch(()=>{});if(['Admin','Project Manager'].includes(user.role)&&['status','team','reviews'].includes(tab))load().catch(()=>{})};socket.on('attendance:updated',updated);return()=>socket.off('attendance:updated',updated)},[socket,tab,from,to]);
  if(loading&&!mine)return <div className="section-loader">Loading attendance…</div>;
  return <div className="content-page attendance-page">
    <header className="page-heading"><div><span className="section-label">TIME & ATTENDANCE</span><h1>Clock & timesheets</h1><p>Clock shifts, review workdays, manage time off, and keep corrections auditable.</p></div><div className="attendance-heading-actions">{user.role!=='Auditor'&&<button className="primary-btn" onClick={()=>setTab('leave')}><CalendarDays/>Time off</button>}<button className="secondary-btn" onClick={()=>load()}><RotateCcw/>Refresh</button></div></header>

    <nav className="attendance-section-tabs" aria-label="Clock and timesheets sections">
      {tabs.map(item=>{const Icon=item.icon;return <button key={item.id} type="button" className={tab===item.id?'active':''} aria-current={tab===item.id?'page':undefined} onClick={()=>setTab(item.id)}><Icon/><span>{item.label}</span>{item.badge>0&&<em>{item.badge>99?'99+':item.badge}</em>}</button>})}
    </nav>

    {showRange&&<div className="attendance-tab-toolbar"><div><strong>{tabs.find(x=>x.id===tab)?.label}</strong><span>Choose the period you want to review.</span></div><div className="attendance-range"><label><span>From</span><input type="date" value={from} max={to} onChange={e=>setFrom(e.target.value)}/></label><label><span>To</span><input type="date" value={to} min={from} onChange={e=>setTo(e.target.value)}/></label><button className="secondary-btn" type="button" onClick={()=>load()}>Apply</button></div></div>}

    {error&&<div className="error">{error}</div>}
    <div className="attendance-tab-panel">
      {tab==='day'&&mine&&<MyTime data={mine} daily={daily} reload={load} readOnly={user.role==='Auditor'} view="day"/>}
      {tab==='timesheet'&&mine&&<MyTime data={mine} daily={daily} reload={load} readOnly={user.role==='Auditor'} view="timesheet"/>}
      {tab==='activity'&&mine&&<MyTime data={mine} daily={daily} reload={load} readOnly={user.role==='Auditor'} view="activity"/>}
      {tab==='leave'&&leave&&<TimeOff mine={leave} team={teamLeave} reload={load} readOnly={user.role==='Auditor'}/>} 
      {tab==='status'&&team&&<TeamTime data={team} exceptions={exceptions} reload={load} view="status"/>}
      {tab==='team'&&team&&<TeamTime data={team} exceptions={exceptions} reload={load} view="team"/>}
      {tab==='reviews'&&team&&<><TeamTime data={team} exceptions={exceptions} reload={load} view="reviews"/>{teamLeave?.pending?.length>0&&<TimeOff mine={leave} team={teamLeave} reload={load} readOnly={user.role==='Auditor'} view="reviews"/>}</>}
    </div>
  </div>;
}
