import React,{useEffect,useMemo,useState}from'react';import{useAuth}from'../context/AuthContext';import ProjectDrive from'../components/ProjectDrive';import WorkDetailDrawer from'../components/WorkDetailDrawer';import{Link,useNavigate,useParams}from'react-router-dom';import api from'../services/api';import{Check,Plus,ShieldAlert,ClipboardCheck,FileText,Gavel,Activity,ArrowUpRight,GitBranch,Github,Target,X,UploadCloud,CalendarDays,Flag,UserRoundCheck,Sparkles,Users,UserPlus,Search,Settings2,Cloud}from'lucide-react';
const tabs=['Overview','SDLC','Work','Risks','Decisions','Artifacts','Shared drive','Sign-offs','Activity'];
export default function ProjectDetail(){const{user}=useAuth();const navigate=useNavigate();const{id}=useParams(),[data,setData]=useState(null),[tab,setTab]=useState('Overview'),[repoEdit,setRepoEdit]=useState(false),[memberEdit,setMemberEdit]=useState(false);const load=()=>api.get(`/projects/${id}`).then(r=>setData(r.data));useEffect(()=>{load()},[id]);if(!data)return <div className="center dark">Opening project control room…</div>;const p=data.project;return <>
<section className="project-hero-v2 project-branded-hero" style={p.coverImageUrl?{backgroundImage:`linear-gradient(90deg,rgba(0,0,0,.97),rgba(0,0,0,.76)),url(${p.coverImageUrl})`}:{}}><div className="hero-gridlines"/><div className="project-hero-copy">{p.profileImageUrl&&<img className="project-profile-image" src={p.profileImageUrl} alt={p.name}/>}<div className="project-badges"><span>{p.code}</span><em>{p.status}</em></div><h1>{p.name}</h1><p>{p.description||'Strategic Xynysys initiative.'}</p><div className="project-meta"><span><Target/>Owner <b>{p.owner?.name||'Unassigned'}</b></span><span><GitBranch/>Current phase <b>{p.phases?.find(x=>x.status==='In Progress')?.name||'Governance'}</b></span><span><ShieldAlert/>Visibility <b>{p.visibility||'Private'}</b></span></div><div className="project-repo-row">{p.githubRepoUrl?<a className="repo-pill" href={p.githubRepoUrl} target="_blank" rel="noreferrer"><Github/>Repository<ArrowUpRight/></a>:<span className="repo-empty"><Github/>No repository</span>}{p.deploymentUrl&&<a className="repo-pill deployment" href={p.deploymentUrl} target="_blank" rel="noreferrer"><Cloud/>Deployment<ArrowUpRight/></a>}{(user.role==='Admin'||(user.role==='Project Manager'&&String(p.owner?._id||p.owner)===String(user._id)))&&<Link className="repo-manage settings-link" to={`/projects/${id}/settings`} aria-label={`Open settings for ${p.name}`}><Settings2/>Project settings</Link>}</div></div><div className="hero-delivery"><div className="radial-progress large" style={{'--p':`${p.progress*3.6}deg`}}><div><strong>{p.progress}%</strong><span>delivery</span></div></div></div></section>
<ProjectTeam project={p} actor={user} manage={()=>setMemberEdit(true)}/>
<nav className="control-tabs-v2">{tabs.map(t=><button className={tab===t?'active':''} onClick={()=>setTab(t)} key={t}>{t}</button>)}</nav>
{tab==='Overview'&&<Overview data={data}/>} {tab==='SDLC'&&<Phases project={p} reload={load} canManage={user.role==='Admin'||user.role==='Lead'||(user.role==='Project Manager'&&String(p.owner?._id||p.owner)===String(user._id))}/>} {tab==='Work'&&<Records type="tasks" projectId={id} rows={data.tasks} reload={load} canAdd={['Admin','Project Manager','Lead'].includes(user.role)}/>} {tab==='Risks'&&<Records type="risks" projectId={id} rows={data.risks} reload={load} canAdd={['Admin','Project Manager','Lead'].includes(user.role)}/>} {tab==='Decisions'&&<Records type="decisions" projectId={id} rows={data.decisions} reload={load} canAdd={['Admin','Project Manager','Lead'].includes(user.role)}/>} {tab==='Shared drive'&&<ProjectDrive projectId={id}/>} {tab==='Artifacts'&&<Records type="artifacts" projectId={id} rows={data.artifacts} reload={load} canAdd={['Admin','Project Manager','Lead','Member'].includes(user.role)}/>} {tab==='Sign-offs'&&<Records type="signoffs" projectId={id} rows={data.signoffs} reload={load} canAdd={['Admin','Project Manager','Lead'].includes(user.role)}/>} {tab==='Activity'&&<GithubTimeline rows={data.activity} repo={p.githubRepoUrl}/>} {repoEdit&&<RepoModal project={p} close={()=>setRepoEdit(false)} done={()=>{setRepoEdit(false);load()}}/>}{memberEdit&&<ProjectMembersModal project={p} actor={user} close={()=>setMemberEdit(false)} done={()=>{setMemberEdit(false);load()}}/>}</>}
function Overview({data}){const p=data.project;const open=data.tasks.filter(x=>x.status!=='Done').length,high=data.risks.filter(x=>x.impact==='High'||x.impact==='Critical').length,approved=data.artifacts.filter(x=>x.status==='Approved').length;return <div className="overview-grid"><article className="overview-feature"><span className="eyebrow">PROJECT PULSE</span><h2>Where the work stands.</h2><div className="pulse-bars">{p.phases.map((ph,i)=><div key={ph._id}><span>{String(i+1).padStart(2,'0')}</span><i className={ph.status==='Signed Off'?'done':ph.status==='In Progress'?'live':''}/><small>{ph.name}</small></div>)}</div></article><article className="overview-side"><div><ClipboardCheck/><strong>{open}</strong><span>Open work</span></div><div><ShieldAlert/><strong>{high}</strong><span>Priority risks</span></div><div><FileText/><strong>{approved}</strong><span>Approved artifacts</span></div><div><UserRoundCheck/><strong>{data.signoffs.length}</strong><span>Sign-offs</span></div></article><article className="overview-activity"><span className="eyebrow">LATEST SIGNALS</span><h2>Recent movement</h2>{data.activity.slice(0,5).map(a=><div className="activity-row" key={a._id}><i/><div><b>{a.action}</b><p>{a.detail}</p></div><small>{new Date(a.createdAt).toLocaleDateString()}</small></div>)}</article></div>}

function Phases({project,reload,canManage}){const update=async(ph,status)=>{await api.patch(`/projects/${project._id}/phases/${ph._id}`,{status});reload()};return <div className="phase-roadmap">{project.phases.map((ph,i)=><article className={`phase-card ${ph.status==='Signed Off'?'done':ph.status==='In Progress'?'live':''}`} key={ph._id}><div className="phase-number">{String(i+1).padStart(2,'0')}</div><div className="phase-copy"><span>{ph.status}</span><h3>{ph.name}</h3><p>{ph.description}</p></div><div className="phase-visual"><div className="phase-line"/><div className="phase-dot">{ph.status==='Signed Off'?<Check/>:null}</div></div>{canManage&&<div className="phase-actions">{['Not Started','In Progress','In Review','Signed Off'].map(s=><button className={ph.status===s?'selected':''} onClick={()=>update(ph,s)} key={s}>{s}</button>)}</div>}</article>)}</div>}
const config={tasks:{icon:<ClipboardCheck/>,title:'Work',subtitle:'Execution without the spreadsheet.',fields:['title','status','priority','dueDate']},risks:{icon:<ShieldAlert/>,title:'Risks',subtitle:'Surface uncertainty before it becomes impact.',fields:['title','probability','impact','mitigation']},decisions:{icon:<Gavel/>,title:'Decisions',subtitle:'Keep the why attached to the what.',fields:['title','decision','rationale','status']},artifacts:{icon:<FileText/>,title:'Artifacts',subtitle:'Evidence, deliverables and working files.',fields:['name','type','status']},signoffs:{icon:<Check/>,title:'Sign-offs',subtitle:'Turn approvals into permanent evidence.',fields:['subject','signerName','decision','notes']}};
function Records({type,projectId,rows,reload,canAdd}){
  const c=config[type],[open,setOpen]=useState(false);
  return <section className="register-v2"><div className="section-head"><div><span className="eyebrow">CONTROL REGISTER</span><h2>{c.title}</h2><p>{c.subtitle}</p></div>{canAdd&&<button className="primary-action compact" onClick={()=>setOpen(true)}><Plus/>Add</button>}</div><div className="record-cards">{rows.length?rows.map((r,i)=>{
    const card=<><div className="record-icon">{c.icon}</div><div className="record-copy"><div className="record-kicker"><span>{String(i+1).padStart(2,'0')}</span>{r.status&&<em>{r.status}</em>}</div><h3>{r.title||r.name||r.subject}</h3><p>{r.description||r.decision||r.mitigation||r.notes||r.rationale||r.type||'No additional context.'}</p><div className="record-tags">{r.priority&&<span><Flag/>{r.priority}</span>}{r.probability&&<span>P / {r.probability}</span>}{r.impact&&<span>I / {r.impact}</span>}{r.signerName&&<span>{r.signerName}</span>}{(r.assignees?.length?r.assignees:[r.assignee].filter(Boolean)).slice(0,3).map(person=><span key={person._id}><UserRoundCheck/>{person.name}</span>)}{r.dueDate&&<span><CalendarDays/>{new Date(r.dueDate).toLocaleDateString()}</span>}</div></div><ArrowUpRight className="record-open"/></>;
    return type==='tasks'?<Link className="record-card connected-record" to={`/work/${r._id}`} key={r._id}>{card}</Link>:r.url?<a className="record-card" href={r.url} target="_blank" rel="noreferrer" key={r._id}>{card}</a>:<article className="record-card" key={r._id}>{card}</article>
  }):<div className="empty-visual"><Sparkles/><b>Nothing here yet.</b><span>Add the first record when the work creates evidence.</span></div>}</div>{open&&<RecordModal type={type} projectId={projectId} fields={c.fields} close={()=>setOpen(false)} done={()=>{setOpen(false);reload()}}/>}</section>
}
function RecordModal({type,projectId,fields,close,done}){const[f,setF]=useState({}),[file,setFile]=useState(null),[busy,setBusy]=useState(false),[people,setPeople]=useState([]);React.useEffect(()=>{if(type==='tasks')api.get('/people/directory').then(r=>setPeople(r.data.users)).catch(()=>{})},[type]);const submit=async e=>{e.preventDefault();setBusy(true);try{if(type==='artifacts'&&file){const fd=new FormData();fd.append('file',file);fd.append('project',projectId);Object.entries(f).forEach(([k,v])=>fd.append(k,v));await api.post('/artifacts/upload',fd,{headers:{'Content-Type':'multipart/form-data'}})}else await api.post(`/${type}`,{...f,project:projectId});done()}finally{setBusy(false)}};return <div className="modal-backdrop" onMouseDown={close}><form className="modal-sheet" onSubmit={submit} onMouseDown={e=>e.stopPropagation()}><button type="button" className="modal-close" onClick={close}><X/></button><div className="modal-icon">{config[type].icon}</div><span className="eyebrow">NEW {type.toUpperCase()}</span><h2>Add the signal, not the paperwork.</h2><p>Capture only what the team needs to act, govern or prove.</p>{fields.map(x=>{const options=x==='status'?(type==='tasks'?['Backlog','Todo','In Progress','Blocked','Review','Done']:type==='artifacts'?['Draft','In Review','Approved','Superseded']:type==='decisions'?['Proposed','Accepted','Rejected']:[]):x==='priority'?['Low','Medium','High','Critical']:x==='probability'?['Low','Medium','High']:x==='impact'?['Low','Medium','High','Critical']:x==='decision'?['Approved','Rejected','Needs Changes']:x==='type'?['Document','Design','Code','Report','Contract','Other']:null;return <label key={x}><span>{x.replace(/([A-Z])/g,' $1').toUpperCase()}</span>{options?.length?<select required={['status','priority','probability','impact','decision'].includes(x)} value={f[x]||''} onChange={e=>setF({...f,[x]:e.target.value})}><option value="">Select {x}</option>{options.map(o=><option key={o}>{o}</option>)}</select>:<input type={x==='dueDate'?'date':'text'} required={['title','name','subject','signerName'].includes(x)} value={f[x]||''} onChange={e=>setF({...f,[x]:e.target.value})}/>}</label>})}{type==='tasks'&&<details className="task-assignee-dropdown"><summary>Assign members <span>{(f.assignees||[]).length||0} selected</span></summary><div>{people.map(u=>{const checked=(f.assignees||[]).includes(u._id);return <label key={u._id}><input type="checkbox" checked={checked} onChange={()=>setF({...f,assignees:checked?(f.assignees||[]).filter(id=>id!==u._id):[...(f.assignees||[]),u._id]})}/><span>{u.name}<small>{u.title||u.role} · {u.employeeId||''}</small></span></label>})}</div></details>}{type==='artifacts'&&<label className="file-drop"><UploadCloud/><b>{file?file.name:'Drop in a project file'}</b><span>Cloudinary-backed persistence</span><input type="file" onChange={e=>setFile(e.target.files?.[0]||null)}/></label>}<button className="primary-action" disabled={busy}>{busy?'Saving…':'Save to control'} <ArrowUpRight/></button></form></div>}


function ProjectTeam({project,actor,manage}){
  const people=[],seen=new Set(),roleById=new Map((project.projectMembers||[]).map(row=>[String(row.user?._id||row.user),row.role]));
  if(project.owner){people.push({...project.owner,isOwner:true,projectRole:'Project Manager'});seen.add(String(project.owner._id))}
  for(const member of project.members||[])if(!seen.has(String(member._id))){people.push({...member,projectRole:roleById.get(String(member._id))||'Member'});seen.add(String(member._id))}
  return <section className="project-team-strip"><div className="project-team-heading"><div><span className="section-label">PROJECT TEAM</span><h3>{people.length} people connected</h3></div>{(actor.role==='Admin'||(actor.role==='Project Manager'&&String(project.owner?._id||project.owner)===String(actor._id)))&&<button className="team-manage-btn" onClick={manage}><UserPlus/>Manage members</button>}</div><div className="project-member-row">{people.map(person=><Link className="project-member-pill" to={`/people/${person._id}`} key={person._id}><span className="project-member-avatar">{person.avatarUrl?<img src={person.avatarUrl} alt={person.name}/>:person.name?.split(' ').map(x=>x[0]).slice(0,2).join('')}</span><span><b>{person.name}</b><small>{person.projectRole}</small></span></Link>)}</div></section>
}
function ProjectMembersModal({project,actor,close,done}){
  const initialRoles=Object.fromEntries((project.projectMembers||[]).map(row=>[String(row.user?._id||row.user),row.role]));
  const initialSelected=(project.members||[]).map(x=>String(x._id||x));
  const[people,setPeople]=useState([]),[selected,setSelected]=useState(initialSelected),[roles,setRoles]=useState(initialRoles),[q,setQ]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{api.get('/people/directory').then(r=>setPeople((r.data.users||[]).filter(x=>x.active))).catch(e=>setError(e.response?.data?.message||'Could not load employees.'))},[]);
  const visible=people.filter(person=>`${person.name} ${person.title||''} ${person.employeeId||''}`.toLowerCase().includes(q.toLowerCase()));
  const ownerId=String(project.owner?._id||project.owner||'');
  const selectedLead=Object.entries(roles).find(([id,role])=>selected.includes(id)&&role==='Team Lead')?.[0]||'';
  function toggle(id){id=String(id);if(id===ownerId)return;setSelected(v=>{if(v.includes(id)){setRoles(r=>{const n={...r};delete n[id];return n});return v.filter(x=>x!==id)}setRoles(r=>({...r,[id]:'Member'}));return[...v,id]})}
  function setProjectRole(id,role){
    id=String(id);
    if(role==='Team Lead'&&selectedLead&&selectedLead!==id){setError('A project can have only one Team Lead. Change the existing Team Lead first.');return}
    setError('');
    setRoles(r=>({...r,[id]:role}));
  }
  async function save(){
    setBusy(true);setError('');
    try{
      const assignments=selected.filter(id=>id!==ownerId).map(user=>({user,role:roles[user]||'Member'}));
      await api.patch(`/projects/${project._id}/members`,{assignments});
      done();
    }catch(e){setError(e.response?.data?.message||'Could not update project members.')}finally{setBusy(false)}
  }
  return <div className="modal-backdrop" onMouseDown={close}><div className="modal-sheet project-members-modal project-role-manager" onMouseDown={e=>e.stopPropagation()}><button type="button" className="modal-close" onClick={close}><X/></button><div className="member-manager-heading"><div><span className="section-label">PROJECT MEMBERSHIP</span><h2>Build the project crew.</h2><p>Select the people and choose their role inside this project. Each project can have only one Team Lead.</p></div><span className="member-selection-count">{selected.length} connected</span></div><div className="member-search"><Search/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="Search employee, title or ID…"/></div><div className="project-member-picker">{visible.map(person=>{const id=String(person._id),checked=selected.includes(id),owner=id===ownerId,currentRole=roles[id]||'Member';return <div className={`project-member-option project-role-option ${checked?'selected':''}`} key={id}><button type="button" className="member-identity-button" onClick={()=>toggle(id)} disabled={owner}><span className="project-member-avatar">{person.avatarUrl?<img src={person.avatarUrl} alt={person.name}/>:person.name.split(' ').map(x=>x[0]).slice(0,2).join('')}</span><span><b>{person.name}</b><small>{person.title||person.role} · {person.employeeId||''}</small></span><i>{owner?'Owner':checked?'✓':''}</i></button>{checked&&!owner&&<label className="project-role-select"><span>Project role</span><select value={currentRole} onChange={e=>setProjectRole(id,e.target.value)}><option value="Member">Member</option><option value="Team Lead" disabled={Boolean(selectedLead&&selectedLead!==id)}>Team Lead</option>{person.role==='Intern'&&<option value="Intern">Intern</option>}</select></label>}</div>})}</div>{selectedLead&&<div className="project-lead-note">One Team Lead assigned. To choose another, change the current lead to Member first.</div>}{error&&<div className="error">{error}</div>}<div className="modal-actions"><button className="secondary-btn" onClick={close}>Cancel</button><button className="primary-btn" disabled={busy} onClick={save}>{busy?'Updating…':'Save project team'}</button></div></div></div>
}
function GithubTimeline({rows,repo}){
  const grouped=rows.reduce((acc,item)=>{
    const key=new Date(item.createdAt).toLocaleDateString(undefined,{month:'long',day:'numeric',year:'numeric'});
    (acc[key]??=[]).push(item);
    return acc;
  },{});
  const iconFor=a=>{
    const s=(a.action||'').toLowerCase();
    if(s.includes('repository')||s.includes('github'))return <Github/>;
    if(s.includes('work')||s.includes('task'))return <ClipboardCheck/>;
    if(s.includes('risk'))return <ShieldAlert/>;
    if(s.includes('artifact'))return <FileText/>;
    if(s.includes('decision'))return <Gavel/>;
    if(s.includes('phase'))return <GitBranch/>;
    return <Activity/>;
  };
  return <section className="github-activity">
    <header className="github-activity-head"><div><span className="section-label">PROJECT ACTIVITY</span><h2>Contribution timeline</h2><p>Every meaningful change in this project, ordered like a repository activity feed.</p></div>{repo&&<a href={repo} target="_blank" rel="noreferrer"><Github/>Repository<ArrowUpRight/></a>}</header>
    {Object.entries(grouped).map(([date,items])=><section className="github-day" key={date}><h3>{date}</h3><div className="github-event-list">{items.map(item=><article className="github-event" key={item._id}><div className="github-event-rail"><span>{iconFor(item)}</span><i/></div><div className="github-event-body"><div className="github-event-title">{item.actor?._id?<Link to={`/people/${item.actor._id}`}><b>{item.actor.name}</b></Link>:<b>System</b>}<span>{item.action}</span><time>{new Date(item.createdAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</time></div>{item.detail&&<p>{item.detail}</p>}<div className="github-event-meta">{item.actor?.avatarUrl?<img src={item.actor.avatarUrl} alt=""/>:<span className="mini-initials">{(item.actor?.name||'S').split(' ').map(x=>x[0]).slice(0,2).join('')}</span>}<small>{item.actor?.title||item.actor?.role||item.entityType||'Project activity'}</small>{item.actor?.employeeId&&<em>{item.actor.employeeId}</em>}</div></div></article>)}</div></section>)}
    {!rows.length&&<div className="github-empty"><Activity/><h3>No activity yet</h3><p>Project actions will appear here as the team works.</p></div>}
  </section>
}

function RepoModal({project,close,done}){
  const[url,setUrl]=useState(project.githubRepoUrl||''),[error,setError]=useState(''),[saving,setSaving]=useState(false);

  async function save(e){
    e.preventDefault();
    setSaving(true);
    setError('');
    try{
      await api.patch(`/projects/${project._id}/github`,{githubRepoUrl:url.trim()});
      done();
    }catch(err){
      setError(err.response?.data?.message||'Could not save repository.');
    }finally{
      setSaving(false);
    }
  }

  return <div className="modal-backdrop" onMouseDown={close}>
    <form className="modal-sheet repo-modal" onSubmit={save} onMouseDown={e=>e.stopPropagation()}>
      <button className="modal-close" type="button" onClick={close}><X/></button>
      <span className="section-label">GITHUB REPOSITORY</span>
      <h2>Connect the project repository.</h2>
      <p>Paste the GitHub repository URL. It will be normalized and recorded in project activity.</p>
      <label>
        <span>Repository URL</span>
        <div className="input-with-icon"><Github/><input value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://github.com/xynysys/project"/></div>
      </label>
      {error&&<div className="error">{error}</div>}
      <div className="modal-actions">
        <button type="button" className="secondary-btn" disabled={saving} onClick={()=>setUrl('')}>Clear</button>
        <button className="primary-btn" disabled={saving}>{saving?'Connecting…':'Save repository'}</button>
      </div>
    </form>
  </div>
}
