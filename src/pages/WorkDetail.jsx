import React,{useEffect,useMemo,useRef,useState}from'react';
import{
  ArrowLeft,ArrowUpRight,CalendarDays,CheckCircle2,Clock3,Download,FileCheck2,
  FileText,FolderKanban,GraduationCap,MessageSquareWarning,Paperclip,ShieldCheck,
  Target,UploadCloud,UsersRound,XCircle
}from'lucide-react';
import{Link,useParams}from'react-router-dom';
import api from'../services/api';
import{useAuth}from'../context/AuthContext';

const allTabs=['Overview','Submissions','Compliance','Coaching'];

export default function WorkDetail(){
  const{id}=useParams(),{user}=useAuth();
  const[task,setTask]=useState(null),[permissions,setPermissions]=useState({}),[people,setPeople]=useState([]);
  const[tab,setTab]=useState('Overview'),[error,setError]=useState(''),[saving,setSaving]=useState(false);
  const[submission,setSubmission]=useState(''),[submissionFiles,setSubmissionFiles]=useState([]);
  const[complianceNote,setComplianceNote]=useState(''),[coaching,setCoaching]=useState('');
  const[reviewDrafts,setReviewDrafts]=useState({});
  const submissionFileRef=useRef();

  const load=async()=>{
    try{
      const[r,p]=await Promise.all([api.get(`/tasks/${id}`),api.get('/people/directory')]);
      setTask(r.data.task);
      setPermissions(r.data.permissions||{});
      setPeople(r.data.permissions?.canManageAssignees?(p.data.users||[]):[]);
      setError('');
    }catch(e){
      setError(e.response?.data?.message||'Could not open work item.');
    }
  };

  useEffect(()=>{load()},[id]);

  const assignees=useMemo(
    ()=>task?(task.assignees?.length?task.assignees:(task.assignee?[task.assignee]:[])):[],
    [task]
  );
  const selected=useMemo(()=>assignees.map(x=>String(x._id||x)),[assignees]);
  const mySubmissions=useMemo(
    ()=>task?(task.submissions||[]).filter(x=>String(x.assignee?._id||x.assignee)===String(user._id)).sort((a,b)=>new Date(b.submittedAt)-new Date(a.submittedAt)):[],
    [task,user._id]
  );

  async function patch(body){
    setSaving(true);setError('');
    try{await api.patch(`/tasks/${id}`,body);await load()}
    catch(e){setError(e.response?.data?.message||'Could not update work.')}
    finally{setSaving(false)}
  }

  async function submitWork(){
    if(submission.trim().length<20){
      setError('Submission details must be at least 20 characters.');
      return;
    }
    setSaving(true);setError('');
    try{
      const fd=new FormData();
      fd.append('description',submission.trim());
      submissionFiles.forEach(file=>fd.append('files',file));
      await api.post(`/tasks/${id}/submission`,fd);
      setSubmission('');
      setSubmissionFiles([]);
      if(submissionFileRef.current)submissionFileRef.current.value='';
      await load();
    }catch(e){
      setError(e.response?.data?.message||'Could not submit work for review.');
    }finally{setSaving(false)}
  }

  async function post(endpoint,body,clear){
    setSaving(true);setError('');
    try{await api.post(`/tasks/${id}/${endpoint}`,body);clear?.();await load()}
    catch(e){setError(e.response?.data?.message||'Could not complete this action.')}
    finally{setSaving(false)}
  }

  async function review(item){
    const d=reviewDrafts[item._id]||{action:'Approve',reason:'',coachingNote:''};
    await post(`submissions/${item._id}/review`,d);
  }

  if(error&&!task)return <div className="content-page"><div className="error">{error}</div></div>;
  if(!task)return <div className="section-loader">Opening work item…</div>;

  const tabs=allTabs.filter(x=>{
    if(x==='Compliance')return permissions.canCompliance||(task.complianceReviews||[]).length>0;
    if(x==='Coaching')return permissions.canRequestCoaching||permissions.canGiveCoaching||(task.coachingRequests||[]).length>0;
    return true;
  });

  return <div className="content-page work-system-page">
    <Link className="system-back" to={task.project?._id?`/projects/${task.project._id}`:'/my-work'}>
      <ArrowLeft/>{task.project?.name||'My work'}
    </Link>

    <header className="work-system-head">
      <div>
        <span className="section-label">WORK · {task.project?.code||'PROJECT'}</span>
        <h1>{task.title}</h1>
        <p>{task.description||'No description added.'}</p>
      </div>
      <div className="work-head-side">
        <span className={`work-status-pill ${task.status.toLowerCase().replaceAll(' ','-')}`}>{task.status}</span>
        <small>Assigned by {task.reporter?.name||'—'} · {task.reporter?.role||''}</small>
      </div>
    </header>

    <nav className="work-system-tabs">
      {tabs.map(x=><button type="button" className={tab===x?'active':''} onClick={()=>setTab(x)} key={x}>
        {x}
        {x==='Submissions'&&<em>{task.submissions?.length||0}</em>}
      </button>)}
    </nav>

    {error&&<div className="error compact-error">{error}</div>}

    {tab==='Overview'&&<section className="work-system-grid">
      <main className="panel work-definition">
        <div className="panel-title">
          <div>
            <span className="section-label">WORK DEFINITION</span>
            <h2>{permissions.canEditDetails?'Authority controls':'Read-only assignment'}</h2>
            <p>{permissions.canEditDetails
              ?'You have authority to change the assigned work definition.'
              :'As an assignee, the work definition is read-only. Submit evidence or request coaching instead.'}</p>
          </div>
          {saving&&<span className="saving-state">Saving…</span>}
        </div>

        <div className="work-control-grid">
          <label><span>Status</span><select disabled={!permissions.canEditDetails} value={task.status} onChange={e=>patch({status:e.target.value})}>{['Backlog','Todo','In Progress','Review','Blocked','Done'].map(x=><option key={x}>{x}</option>)}</select></label>
          <label><span>Priority</span><select disabled={!permissions.canEditDetails} value={task.priority||'Medium'} onChange={e=>patch({priority:e.target.value})}>{['Low','Medium','High','Critical'].map(x=><option key={x}>{x}</option>)}</select></label>
          <label><span>Estimate hours</span><input disabled={!permissions.canEditDetails} type="number" value={task.estimate??task.estimateHours??0} onChange={e=>setTask({...task,estimate:Number(e.target.value)})} onBlur={()=>permissions.canEditDetails&&patch({estimate:task.estimate??0})}/></label>
          <label><span>Actual hours</span><input disabled={!permissions.canEditDetails} type="number" value={task.actual??task.actualHours??0} onChange={e=>setTask({...task,actual:Number(e.target.value)})} onBlur={()=>permissions.canEditDetails&&patch({actual:task.actual??0})}/></label>
        </div>

        <div className="work-facts-row">
          <span><CalendarDays/>{task.dueDate?new Date(task.dueDate).toLocaleDateString():'No deadline'}</span>
          <span><Target/>{task.priority||'Medium'} priority</span>
          <span><Clock3/>{new Date(task.updatedAt).toLocaleString()}</span>
        </div>
      </main>

      <aside className="work-side-stack">
        <article className="panel compact-panel">
          <span className="section-label">ASSIGNEES</span>
          <div className="compact-assignees">
            {assignees.map(p=><Link to={`/people/${p._id}`} key={p._id}>
              <span className="mini-person-avatar">{p.avatarUrl?<img src={p.avatarUrl} alt=""/>:p.name?.split(' ').map(x=>x[0]).slice(0,2).join('')}</span>
              <span><b>{p.name}</b><small>{p.title||p.role}</small></span><ArrowUpRight/>
            </Link>)}
          </div>
          {permissions.canManageAssignees&&<details className="assignee-picker">
            <summary>Manage assignees</summary>
            <div>{people.filter(p=>p.active!==false&&!['Admin','Auditor'].includes(p.role)).map(p=>{
              const checked=selected.includes(String(p._id));
              return <label key={p._id}>
                <input type="checkbox" checked={checked} onChange={()=>patch({assignees:checked?selected.filter(x=>x!==String(p._id)):[...selected,String(p._id)]})}/>
                <span>{p.name}<small>{p.title||p.role}</small></span>
              </label>
            })}</div>
          </details>}
        </article>

        <article className="panel compact-panel">
          <span className="section-label">PROJECT</span>
          {task.project&&<Link className="context-link" to={`/projects/${task.project._id}`}>
            <FolderKanban/><span><b>{task.project.name}</b><small>Open project</small></span><ArrowUpRight/>
          </Link>}
        </article>
      </aside>
    </section>}

    {tab==='Submissions'&&<section className="submission-workspace">
      {permissions.canSubmit&&<article className="panel submit-work-v2">
        <div className="submission-compose-head">
          <div><span className="section-label">SUBMIT FOR REVIEW</span><h2>Send a new work version.</h2><p>Every submission is retained with its own timestamp and files.</p></div>
          <span className="submission-version-count">{mySubmissions.length} previous</span>
        </div>

        <textarea value={submission} onChange={e=>setSubmission(e.target.value)} placeholder="Describe what you completed, what you validated, and what the reviewer should verify…"/>

        <div className="submission-file-row">
          <input ref={submissionFileRef} hidden type="file" multiple accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip,.json,.csv" onChange={e=>setSubmissionFiles(Array.from(e.target.files||[]))}/>
          <button type="button" className="secondary-btn" onClick={()=>submissionFileRef.current?.click()}><Paperclip/>Attach evidence</button>
          <span>{submissionFiles.length?`${submissionFiles.length} file${submissionFiles.length===1?'':'s'} selected`:'Up to 8 files · 25 MB each'}</span>
        </div>

        {submissionFiles.length>0&&<div className="submission-file-chips">
          {submissionFiles.map((file,i)=><span key={`${file.name}-${i}`}><FileText/>{file.name}<button type="button" onClick={()=>setSubmissionFiles(v=>v.filter((_,x)=>x!==i))}>×</button></span>)}
        </div>}

        <button type="button" className="primary-btn submit-review-btn" disabled={saving||submission.trim().length<20} onClick={submitWork}>
          <UploadCloud/>{saving?'Submitting…':'Submit for review'}
        </button>
      </article>}

      <div className="assignee-submission-groups">
        {assignees.map(person=>{
          const versions=(task.submissions||[])
            .filter(s=>String(s.assignee?._id||s.assignee)===String(person._id))
            .sort((a,b)=>new Date(b.submittedAt)-new Date(a.submittedAt));

          return <section className="panel assignee-submission-group" key={person._id}>
            <header>
              <span className="mini-person-avatar">{person.avatarUrl?<img src={person.avatarUrl} alt=""/>:person.name?.split(' ').map(x=>x[0]).slice(0,2).join('')}</span>
              <div><h3>{person.name}</h3><p>{person.title||person.role} · {versions.length} submission{versions.length===1?'':'s'}</p></div>
            </header>

            {!versions.length&&<div className="not-submitted-copy">No submission yet.</div>}

            <div className="submission-version-list">
              {versions.map((item,index)=>{
                const draft=reviewDrafts[item._id]||{action:'Approve',reason:'',coachingNote:''};
                return <article className="submission-version" key={item._id}>
                  <div className="submission-version-head">
                    <div><b>Version {versions.length-index}</b><time>{new Date(item.submittedAt).toLocaleString()}</time></div>
                    <span className={`submission-badge ${item.status.toLowerCase().replaceAll(' ','-')}`}>{item.status}</span>
                  </div>
                  <p>{item.description}</p>

                  {item.attachments?.length>0&&<div className="submission-attachments">
                    {item.attachments.map(a=><a href={a.url} target="_blank" rel="noreferrer" key={a._id||a.url}>
                      <Paperclip/><span>{a.name}</span><Download/>
                    </a>)}
                  </div>}

                  {item.reviewReason&&<div className="review-note danger-note"><b>Review reason</b><p>{item.reviewReason}</p></div>}
                  {item.coachingNote&&<div className="review-note coaching-note"><b>Coaching note</b><p>{item.coachingNote}</p></div>}
                  {item.reviewedBy&&<small className="reviewed-at">Reviewed by {item.reviewedBy.name}{item.reviewedAt?` · ${new Date(item.reviewedAt).toLocaleString()}`:''}</small>}

                  {permissions.canReviewSubmissions&&String(person._id)!==String(user._id)&&<div className="manager-review-control">
                    <label><span>Review action</span><select value={draft.action} onChange={e=>setReviewDrafts({...reviewDrafts,[item._id]:{...draft,action:e.target.value}})}>
                      <option>Approve</option><option>Decline</option><option>Request Coaching</option><option>Coaching Note</option>
                    </select></label>
                    {draft.action==='Decline'&&<label><span>Reason</span><textarea value={draft.reason} onChange={e=>setReviewDrafts({...reviewDrafts,[item._id]:{...draft,reason:e.target.value}})} placeholder="Reason for declining…"/></label>}
                    {['Request Coaching','Coaching Note'].includes(draft.action)&&<label><span>Coaching note</span><textarea value={draft.coachingNote} onChange={e=>setReviewDrafts({...reviewDrafts,[item._id]:{...draft,coachingNote:e.target.value}})} placeholder="Specific coaching direction…"/></label>}
                    <button type="button" className="primary-btn" disabled={saving} onClick={()=>review(item)}>Apply review</button>
                  </div>}
                </article>
              })}
            </div>
          </section>
        })}
      </div>
    </section>}

    {tab==='Compliance'&&<section className="work-system-grid">
      {permissions.canCompliance&&<article className="panel workflow-panel">
        <span className="section-label">AUTHORITY COMPLIANCE</span>
        <h2>Review the work definition.</h2>
        <p>Compliance is controlled by the assigning authority. Assignees can view the result but cannot approve their own work definition.</p>
        <textarea value={complianceNote} onChange={e=>setComplianceNote(e.target.value)} placeholder="Required for decline or suggested changes…"/>
        <div className="compliance-actions">
          <button type="button" onClick={()=>post('compliance',{decision:'Approved',note:complianceNote},()=>setComplianceNote(''))}><CheckCircle2/>Approve</button>
          <button type="button" onClick={()=>post('compliance',{decision:'Changes Suggested',note:complianceNote},()=>setComplianceNote(''))}><MessageSquareWarning/>Suggest changes</button>
          <button type="button" className="danger" onClick={()=>post('compliance',{decision:'Declined',note:complianceNote},()=>setComplianceNote(''))}><XCircle/>Decline</button>
        </div>
      </article>}

      <article className="panel">
        <span className="section-label">COMPLIANCE HISTORY</span>
        <div className="timeline-list">
          {(task.complianceReviews||[]).slice().reverse().map(r=><div key={r._id}>
            <i/><div><b>{r.decision}</b><small>{r.reviewer?.name} · {new Date(r.createdAt).toLocaleString()}</small>{r.note&&<p>{r.note}</p>}</div>
          </div>)}
          {!task.complianceReviews?.length&&<p className="quiet">No compliance decision yet.</p>}
        </div>
      </article>
    </section>}

    {tab==='Coaching'&&<section className="support-grid">
      {permissions.canRequestCoaching&&<article className="panel workflow-panel">
        <span className="section-label">REQUEST COACHING</span>
        <h2>Ask the assigning authority for help.</h2>
        <p>You cannot change the assignment or give yourself coaching. Request support here.</p>
        <textarea value={coaching} onChange={e=>setCoaching(e.target.value)} placeholder="Explain the blocker, uncertainty, or area where you need guidance…"/>
        <button type="button" className="secondary-btn" disabled={saving||coaching.trim().length<5} onClick={()=>post('coaching',{note:coaching},()=>setCoaching(''))}>
          <GraduationCap/>Request coaching
        </button>
      </article>}

      <article className="panel support-history">
        <span className="section-label">COACHING THREAD</span>
        {(task.coachingRequests||[]).slice().reverse().map(r=><div className="support-item" key={r._id}>
          <b>{r.requestedBy?.name} · {r.status}</b>
          <small>{new Date(r.createdAt).toLocaleString()}</small>
          <p>{r.note}</p>
          {r.managerNote&&<blockquote>{r.managerNote}</blockquote>}
          {permissions.canGiveCoaching&&!r.managerNote&&<QuickCoach request={r} taskId={id} reload={load}/>}
        </div>)}
        {!task.coachingRequests?.length&&<p className="quiet">No coaching requests yet.</p>}
      </article>
    </section>}
  </div>
}

function QuickCoach({request,taskId,reload}){
  const[note,setNote]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function send(){
    setBusy(true);setError('');
    try{
      await api.post(`/tasks/${taskId}/coaching/${request._id}/respond`,{managerNote:note,status:'Acknowledged'});
      setNote('');reload();
    }catch(e){setError(e.response?.data?.message||'Could not send coaching note.')}
    finally{setBusy(false)}
  }
  return <div className="quick-coach">
    <textarea value={note} onChange={e=>setNote(e.target.value)} placeholder="Give specific coaching notes…"/>
    {error&&<small className="inline-error">{error}</small>}
    <button type="button" className="secondary-btn" disabled={busy||note.trim().length<5} onClick={send}>{busy?'Sending…':'Send coaching note'}</button>
  </div>
}
