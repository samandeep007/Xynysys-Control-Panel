import React,{useEffect,useMemo,useState}from'react';
import api from'../services/api';

function WorkDrawerAvatar({ user }) {
  const initials = user?.name
    ? user.name.split(' ').filter(Boolean).map(part => part[0]).slice(0, 2).join('').toUpperCase()
    : '?';

  return (
    <span className="avatar work-drawer-avatar" aria-label={user?.name || 'Employee'}>
      {user?.avatarUrl
        ? <img src={user.avatarUrl} alt="" />
        : <span>{initials}</span>}
    </span>
  );
}

import{CalendarClock,CheckCircle2,Loader2,UsersRound,X}from'lucide-react';
export default function WorkDetailDrawer({taskId,projectId,onClose,onUpdated,user}){
  const[task,setTask]=useState(null);
  const[people,setPeople]=useState([]);
  const[saving,setSaving]=useState(false);
  const[error,setError]=useState('');

  const load=async()=>{
    try{
      const [t,p]=await Promise.all([
        api.get(`/tasks/${taskId}`),
        api.get('/people/directory')
      ]);
      setTask(t.data.task);
      setPeople(p.data.users||[]);
    }catch(e){
      setError(e.response?.data?.message||'Could not open work item.');
    }
  };

  useEffect(()=>{load()},[taskId]);

  const projectPeople=useMemo(()=>{
    return people.filter(p=>p.active!==false);
  },[people]);

  const isLeader=['Admin','Project Manager','Lead'].includes(user.role);

  async function save(patch){
    setSaving(true);setError('');
    try{
      const r=await api.patch(`/tasks/${taskId}`,patch);
      setTask(r.data.task);
      onUpdated?.(r.data.task);
    }catch(e){
      setError(e.response?.data?.message||'Could not update work item.');
    }finally{setSaving(false)}
  }

  if(!task&&!error)return <div className="work-drawer-backdrop" onMouseDown={onClose}>
    <aside className="work-drawer" onMouseDown={e=>e.stopPropagation()}>
      <div className="work-drawer-loading"><Loader2 className="spin"/>Loading work…</div>
    </aside>
  </div>;

  return <div className="work-drawer-backdrop" onMouseDown={onClose}>
    <aside className="work-drawer" onMouseDown={e=>e.stopPropagation()}>
      <button className="work-drawer-close" onClick={onClose}><X/></button>
      {error&&!task?<div className="work-error">{error}</div>:<>
        <div className="eyebrow">WORK ITEM</div>
        <h2>{task.title}</h2>
        <p>{task.description||'No detailed description has been added yet.'}</p>

        <div className="work-detail-grid">
          <div className="work-detail-card">
            <span>Status</span>
            <select value={task.status} onChange={e=>save({status:e.target.value})}>
              {['Backlog','To Do','In Progress','Blocked','In Review','Done'].map(x=><option key={x}>{x}</option>)}
            </select>
          </div>

          <div className="work-detail-card">
            <span>Priority</span>
            <select disabled={!isLeader} value={task.priority||'Medium'} onChange={e=>save({priority:e.target.value})}>
              {['Low','Medium','High','Critical'].map(x=><option key={x}>{x}</option>)}
            </select>
          </div>

          <div className="work-detail-card">
            <span>Due date</span>
            <div className="work-detail-value"><CalendarClock/>{task.dueDate?new Date(task.dueDate).toLocaleDateString():'No deadline'}</div>
          </div>

          <div className="work-detail-card">
            <span>Project</span>
            <div className="work-detail-value">{task.project?.name||'Project'}</div>
          </div>
        </div>

        <section className="work-assignees-section">
          <div className="work-section-head">
            <div>
              <span className="eyebrow">ASSIGNEES</span>
              <h3>People working on this</h3>
            </div>
            <UsersRound/>
          </div>

          <div className="work-assignee-chips">
            {(task.assignees?.length?task.assignees:(task.assignee?[task.assignee]:[])).map(person=><div className="work-assignee-chip" key={person._id}>
              <WorkDrawerAvatar user={person}/>
              <span><b>{person.name}</b><small>{person.title||person.role}</small></span>
            </div>)}
            {!task.assignees?.length&&!task.assignee&&<p>No one assigned yet.</p>}
          </div>

          {isLeader&&<MemberPicker
            people={projectPeople}
            selected={(task.assignees?.length?task.assignees:(task.assignee?[task.assignee]:[])).map(x=>x._id)}
            onSave={ids=>save({assignees:ids})}
            disabled={saving}
          />}
        </section>

        <section className="work-progress-section">
          <div className="work-section-head">
            <div><span className="eyebrow">PROGRESS</span><h3>Execution details</h3></div>
            <CheckCircle2/>
          </div>
          <div className="two">
            <label>Estimate<input disabled={!isLeader} type="number" min="0" value={task.estimate??''} onChange={e=>setTask({...task,estimate:e.target.value})} onBlur={()=>save({estimate:Number(task.estimate||0)})}/></label>
            <label>Actual<input type="number" min="0" value={task.actual??''} onChange={e=>setTask({...task,actual:e.target.value})} onBlur={()=>save({actual:Number(task.actual||0)})}/></label>
          </div>
        </section>

        {saving&&<div className="work-saving"><Loader2 className="spin"/>Saving changes…</div>}
        {error&&<div className="work-error">{error}</div>}
      </>}
    </aside>
  </div>
}

function MemberPicker({people,selected,onSave,disabled}){
  const[value,setValue]=useState(selected);
  useEffect(()=>setValue(selected),[selected.join('|')]);

  const toggle=id=>setValue(v=>v.includes(id)?v.filter(x=>x!==id):[...v,id]);

  return <div className="member-multi-picker">
    <div className="member-picker-grid">
      {people.map(person=><button
        type="button"
        className={`member-option ${value.includes(person._id)?'selected':''}`}
        onClick={()=>toggle(person._id)}
        key={person._id}>
        <WorkDrawerAvatar user={person}/>
        <span><b>{person.name}</b><small>{person.title||person.role} · {person.employeeId||''}</small></span>
        <i>{value.includes(person._id)?'✓':''}</i>
      </button>)}
    </div>
    <button className="btn btn-primary" type="button" disabled={disabled} onClick={()=>onSave(value)}>
      Assign {value.length||0} member{value.length===1?'':'s'}
    </button>
  </div>
}
