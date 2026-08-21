import React,{useEffect,useMemo,useState}from'react';
import api from'../services/api';
import{CalendarDays,ChevronLeft,ChevronRight,Filter,MoreHorizontal,Plus,X}from'lucide-react';
import{useAuth}from'../context/AuthContext';

const monthNames=['January','February','March','April','May','June','July','August','September','October','November','December'];
const types=['Task','Deadline','Meeting','Milestone','Reminder','Other'];
const eventClass=t=>`calendar-event type-${String(t||'Other').toLowerCase()}`;
const pad=n=>String(n).padStart(2,'0');
const localDateInput=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const localTimeInput=d=>`${pad(d.getHours())}:${pad(d.getMinutes())}`;
const combineLocal=(date,time)=>date&&time?`${date}T${time}`:'';
const sameDay=(a,b)=>a.getFullYear()===b.getFullYear()&&a.getMonth()===b.getMonth()&&a.getDate()===b.getDate();

export default function Calendar(){
  const{user}=useAuth();
  const[cursor,setCursor]=useState(new Date());
  const[events,setEvents]=useState([]);
  const[show,setShow]=useState(false);
  const[selectedDate,setSelectedDate]=useState(null);
  const[selectedEvent,setSelectedEvent]=useState(null);
  const[view,setView]=useState('month');
  const[filterOpen,setFilterOpen]=useState(false);
  const[moreOpen,setMoreOpen]=useState(false);
  const[enabledTypes,setEnabledTypes]=useState(types);

  const first=new Date(cursor.getFullYear(),cursor.getMonth(),1);
  const last=new Date(cursor.getFullYear(),cursor.getMonth()+1,0);

  const load=()=>api.get('/calendar',{params:{
    from:new Date(first.getFullYear(),first.getMonth(),1).toISOString(),
    to:new Date(last.getFullYear(),last.getMonth()+1,1).toISOString()
  }}).then(r=>setEvents(r.data.events||[]));

  useEffect(()=>{load()},[cursor.getFullYear(),cursor.getMonth()]);

  const visibleEvents=useMemo(()=>events.filter(e=>enabledTypes.includes(e.type)),[events,enabledTypes]);
  const days=useMemo(()=>{
    const cells=[];const start=first.getDay();
    for(let i=0;i<42;i++)cells.push(new Date(cursor.getFullYear(),cursor.getMonth(),1-start+i));
    return cells;
  },[cursor]);

  const weekDays=useMemo(()=>{
    const base=new Date(cursor);base.setHours(0,0,0,0);base.setDate(base.getDate()-base.getDay());
    return Array.from({length:7},(_,i)=>{const d=new Date(base);d.setDate(base.getDate()+i);return d});
  },[cursor]);

  function createFor(date){if(user.role==='Auditor')return;setSelectedEvent(null);setSelectedDate(date);setShow(true)}
  function editEvent(event){if(user.role==='Auditor')return;setSelectedDate(new Date(event.startAt));setSelectedEvent(event);setShow(true)}
  function move(delta){
    if(view==='week'){const d=new Date(cursor);d.setDate(d.getDate()+delta*7);setCursor(d)}
    else setCursor(new Date(cursor.getFullYear(),cursor.getMonth()+delta,1));
  }
  function toggleType(type){setEnabledTypes(v=>v.includes(type)?v.filter(x=>x!==type):[...v,type])}

  const renderEvent=e=><span className={eventClass(e.type)} key={e._id} role="button" tabIndex={0} onClick={ev=>{ev.stopPropagation();editEvent(e)}} onKeyDown={ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();ev.stopPropagation();editEvent(e)}}}><b>{e.title}</b><small>{e.allDay?'All day':new Date(e.startAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</small></span>;

  return <div className="content-page">
    <header className="page-heading">
      <div>
        <span className="section-label">TIME & DELIVERY</span>
        <h1>Calendar</h1>
        <p>Tasks, deadlines, milestones, meetings and important dates in one company timeline.</p>
      </div>
      <div className="calendar-header-actions">
        <div className="calendar-view-switch">
          {['month','week','agenda'].map(v=><button type="button" key={v} className={view===v?'active':''} onClick={()=>setView(v)}>{v[0].toUpperCase()+v.slice(1)}</button>)}
        </div>
        {user.role!=='Auditor'&&<button className="primary-btn calendar-add-event" onClick={()=>createFor(new Date())}><Plus/>Add event</button>}
      </div>
    </header>

    <section className="calendar-shell calendar-desktop">
      <header className="calendar-toolbar">
        <div className="calendar-nav"><button onClick={()=>move(-1)}><ChevronLeft/></button><h2>{view==='week'?`${weekDays[0].toLocaleDateString([],{month:'short',day:'numeric'})} – ${weekDays[6].toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'})}`:`${monthNames[cursor.getMonth()]} ${cursor.getFullYear()}`}</h2><button onClick={()=>move(1)}><ChevronRight/></button></div>
        <div className="calendar-tools" style={{position:'relative'}}>
          <button className="today-btn" onClick={()=>setCursor(new Date())}>Today</button>
          <button className={filterOpen?'active-tool':''} onClick={()=>{setFilterOpen(v=>!v);setMoreOpen(false)}}><Filter/></button>
          <button className={moreOpen?'active-tool':''} onClick={()=>{setMoreOpen(v=>!v);setFilterOpen(false)}}><MoreHorizontal/></button>
          {filterOpen&&<div className="calendar-popover filter-popover"><strong>Event types</strong>{types.map(t=><label key={t}><input type="checkbox" checked={enabledTypes.includes(t)} onChange={()=>toggleType(t)}/><span>{t}</span></label>)}</div>}
          {moreOpen&&<div className="calendar-popover more-popover"><button type="button" onClick={()=>{setEnabledTypes(types);setMoreOpen(false)}}>Show all event types</button><button type="button" onClick={()=>{setCursor(new Date());setMoreOpen(false)}}>Jump to current date</button></div>}
        </div>
      </header>

      {view==='month'&&<>
        <div className="calendar-weekdays">{['SUN','MON','TUE','WED','THU','FRI','SAT'].map(d=><span key={d}>{d}</span>)}</div>
        <div className="calendar-grid">{days.map(date=>{const outside=date.getMonth()!==cursor.getMonth();const dayEvents=visibleEvents.filter(e=>sameDay(new Date(e.startAt),date));return <button className={`calendar-cell ${outside?'muted':''}`} key={date.toISOString()} onClick={()=>!outside&&createFor(date)}><span className="calendar-day">{date.getDate()}</span><div className="calendar-events">{dayEvents.slice(0,4).map(renderEvent)}{dayEvents.length>4&&<em>+{dayEvents.length-4} more</em>}</div></button>})}</div>
      </>}

      {view==='week'&&<div className="calendar-week-view">{weekDays.map(date=>{const dayEvents=visibleEvents.filter(e=>sameDay(new Date(e.startAt),date));return <div className="calendar-week-column" key={date.toISOString()}><button className="calendar-week-date" onClick={()=>createFor(date)}><span>{date.toLocaleDateString([],{weekday:'short'}).toUpperCase()}</span><strong>{date.getDate()}</strong></button><div className="calendar-week-events">{dayEvents.length?dayEvents.map(renderEvent):<small>No events</small>}</div></div>})}</div>}

      {view==='agenda'&&<div className="calendar-agenda-desktop">{visibleEvents.length?visibleEvents.map(e=><article key={e._id} className="calendar-agenda-row" role="button" tabIndex={0} onClick={()=>editEvent(e)} onKeyDown={ev=>{if(ev.key==='Enter'||ev.key===' ')editEvent(e)}}><time><strong>{new Date(e.startAt).getDate()}</strong><span>{new Date(e.startAt).toLocaleDateString([],{month:'short',weekday:'short'})}</span></time><div className={eventClass(e.type)}><b>{e.title}</b><small>{new Date(e.startAt).toLocaleString()} {e.endAt?`– ${new Date(e.endAt).toLocaleString()}`:''} · {e.type}</small>{e.description&&<p>{e.description}</p>}</div></article>):<div className="calendar-agenda-empty">No matching events this month.</div>}</div>}

      <footer className="calendar-legend"><span>EVENT TYPES</span><i className="meeting"/>Meeting <i className="milestone"/>Milestone <i className="deadline"/>Deadline <i className="other"/>Other <small>All times shown in your local time ◉</small></footer>
    </section>

    <section className="calendar-mobile">
      <header className="calendar-mobile-head"><button onClick={()=>setCursor(new Date(cursor.getFullYear(),cursor.getMonth()-1,1))}><ChevronLeft/></button><div><span className="section-label">MONTH</span><h2>{monthNames[cursor.getMonth()]} {cursor.getFullYear()}</h2></div><button onClick={()=>setCursor(new Date(cursor.getFullYear(),cursor.getMonth()+1,1))}><ChevronRight/></button></header>
      <div className="calendar-agenda">{Array.from({length:last.getDate()},(_,i)=>new Date(cursor.getFullYear(),cursor.getMonth(),i+1)).map(date=>{const dayEvents=visibleEvents.filter(e=>sameDay(new Date(e.startAt),date));if(!dayEvents.length)return null;return <article className="agenda-day" key={date.toISOString()}><button className="agenda-date" onClick={()=>createFor(date)}><strong>{date.getDate()}</strong><span>{date.toLocaleDateString([],{weekday:'short'})}</span></button><div>{dayEvents.map(e=><button className={eventClass(e.type)} key={e._id} onClick={()=>editEvent(e)}><b>{e.title}</b><small>{e.allDay?'All day':new Date(e.startAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})} · {e.type}</small></button>)}</div></article>})}</div>
      {!visibleEvents.length&&<div className="calendar-empty-mobile">No events this month.</div>}
    </section>

    {show&&<EventModal user={user} date={selectedDate} event={selectedEvent} close={()=>{setShow(false);setSelectedEvent(null)}} done={()=>{setShow(false);setSelectedEvent(null);load()}}/>}
  </div>
}

function EventModal({user,date,event,close,done}){
  const editing=Boolean(event?._id);
  const initial=new Date(event?.startAt||date||Date.now());
  if(!editing&&date){const now=new Date();initial.setHours(now.getHours(),Math.ceil(now.getMinutes()/15)*15%60,0,0);if(Math.ceil(now.getMinutes()/15)*15>=60)initial.setHours(initial.getHours()+1)}
  const existingEnd=event?.endAt?new Date(event.endAt):null;
  const defaultEnd=existingEnd||new Date(initial.getTime()+60*60*1000);
  const[f,setF]=useState({
    title:event?.title||'',description:event?.description||'',type:event?.type||'Task',
    startDate:localDateInput(initial),startTime:localTimeInput(initial),
    endDate:event&& !event.endAt?'':localDateInput(defaultEnd),endTime:event&&!event.endAt?'':localTimeInput(defaultEnd),
    visibility:event?.visibility||(['Admin','Project Manager','Lead'].includes(user.role)?'team':'private')
  });
  const[err,setErr]=useState('');
  const[busy,setBusy]=useState(false);

  function payload(){
    const startAt=combineLocal(f.startDate,f.startTime);const endAt=combineLocal(f.endDate,f.endTime);
    if(!startAt)throw new Error('Start date and time are required.');
    if((f.endDate&&!f.endTime)||(!f.endDate&&f.endTime))throw new Error('Choose both an end date and end time, or clear both.');
    if(endAt&&new Date(endAt)<=new Date(startAt))throw new Error('End time must be after the start time.');
    return {title:f.title,description:f.description,type:f.type,startAt,endAt:endAt||null,visibility:f.visibility};
  }

  async function submit(e){
    e.preventDefault();setErr('');setBusy(true);
    try{const body=payload();if(editing)await api.patch(`/calendar/${event._id}`,body);else await api.post('/calendar',body);done()}catch(x){setErr(x.response?.data?.message||x.message||(editing?'Could not update event':'Could not create event'))}finally{setBusy(false)}
  }

  async function remove(){
    if(!editing||busy)return;
    if(!window.confirm(`Delete “${event.title}”? This cannot be undone.`))return;
    setErr('');setBusy(true);
    try{await api.delete(`/calendar/${event._id}`);done()}catch(x){setErr(x.response?.data?.message||'Could not delete event')}finally{setBusy(false)}
  }

  return <div className="modal-backdrop" onMouseDown={close}><form className="modal-sheet calendar-event-modal" onSubmit={submit} onMouseDown={e=>e.stopPropagation()}><button className="modal-close" type="button" onClick={close}><X/></button><span className="section-label">{editing?'EDIT CALENDAR ITEM':'NEW CALENDAR ITEM'}</span><h2>{editing?'Update the schedule.':'Put time on the system.'}</h2>
    <div className="two-fields"><label><span>Title</span><input required value={f.title} onChange={e=>setF({...f,title:e.target.value})}/></label><label><span>Type</span><select value={f.type} onChange={e=>setF({...f,type:e.target.value})}>{types.map(x=><option key={x}>{x}</option>)}</select></label></div>
    <div className="two-fields"><fieldset className="calendar-date-field"><legend>Starts</legend><div><input aria-label="Start date" type="date" required value={f.startDate} onChange={e=>setF({...f,startDate:e.target.value})}/><input aria-label="Start time" type="time" required value={f.startTime} onChange={e=>setF({...f,startTime:e.target.value})}/></div></fieldset><fieldset className="calendar-date-field"><legend>Ends</legend><div><input aria-label="End date" type="date" value={f.endDate} min={f.startDate} onChange={e=>setF({...f,endDate:e.target.value})}/><input aria-label="End time" type="time" value={f.endTime} onChange={e=>setF({...f,endTime:e.target.value})}/></div></fieldset></div>
    <label><span>Visibility</span><select value={f.visibility} onChange={e=>setF({...f,visibility:e.target.value})}>{['Admin','Project Manager','Lead'].includes(user.role)&&<option value="team">My team</option>}<option value="private">Private</option>{user.role==='Admin'&&<option value="organization">Whole organization</option>}</select></label>
    <label><span>Details</span><textarea value={f.description} onChange={e=>setF({...f,description:e.target.value})}/></label>{err&&<div className="error">{err}</div>}
    <div className="calendar-modal-actions"><button className="primary-btn" disabled={busy}><CalendarDays/>{busy?(editing?'Saving…':'Adding…'):(editing?'Save changes':'Add to calendar')}</button>{editing&&<button className="calendar-delete-btn" type="button" disabled={busy} onClick={remove}>Delete event</button>}</div>
  </form></div>
}
