import React,{useEffect,useState}from'react';
import{ArrowLeft,Cloud,ExternalLink,FolderGit2,Image as ImageIcon,Save,Settings2,ShieldCheck,UploadCloud,Users}from'lucide-react';
import{Link,useParams}from'react-router-dom';
import api from'../services/api';
import{useAuth}from'../context/AuthContext';

export default function ProjectSettings(){
  const{id}=useParams(),{user}=useAuth(),[data,setData]=useState(null),[form,setForm]=useState({}),[saving,setSaving]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const load=async()=>{
    setLoading(true);setError('');
    try{
      const r=await api.get(`/projects/${id}`);
      setData(r.data);
      const p=r.data.project;
      setForm({
        name:p.name||'',description:p.description||'',status:p.status||'Active',
        githubRepoUrl:p.githubRepoUrl||'',deploymentUrl:p.deploymentUrl||'',
        startDate:p.startDate?String(p.startDate).slice(0,10):'',
        targetDate:p.targetDate?String(p.targetDate).slice(0,10):''
      });
    }catch(e){
      setError(e.response?.data?.message||'Could not open project settings.');
    }finally{setLoading(false)}
  };
  useEffect(()=>{load()},[id]);
  if(loading)return <div className="section-loader">Opening project settings…</div>;
  if(!data)return <div className="content-page"><Link className="system-back" to={`/projects/${id}`}><ArrowLeft/>Project</Link><div className="error">{error||'Project settings are unavailable.'}</div></div>;
  const p=data.project;
  const ownerId=String(p.owner?._id||p.owner||'');
  const canManage=user.role==='Admin'||(user.role==='Project Manager'&&ownerId===String(user._id));
  if(!canManage)return <div className="content-page"><Link className="system-back" to={`/projects/${id}`}><ArrowLeft/>Project</Link><div className="panel"><ShieldCheck/><h2>Manager-controlled settings</h2><p>Only Admin or the Project Manager who owns this project can change project settings.</p></div></div>;

  async function save(){
    setSaving(true);setError('');
    try{await api.patch(`/projects/${id}/settings`,form);await load()}
    catch(e){setError(e.response?.data?.message||'Could not save project settings.')}
    finally{setSaving(false)}
  }
  async function upload(kind,file){
    if(!file)return;
    const fd=new FormData();fd.append('file',file);
    try{await api.post(`/projects/${id}/media/${kind}`,fd);await load()}
    catch(e){setError(e.response?.data?.message||'Could not upload project image.')}
  }

  return <div className="content-page">
    <Link className="system-back" to={`/projects/${id}`}><ArrowLeft/>Back to project</Link>
    <header className="page-heading"><div><span className="section-label">PROJECT SETTINGS</span><h1>{p.name}</h1><p>Governed control for project identity, integrations, deployment and presentation.</p></div><button className="primary-btn" onClick={save} disabled={saving}><Save/>{saving?'Saving…':'Save settings'}</button></header>

    {error&&<div className="error" style={{marginBottom:14}}>{error}</div>}

    <section className="project-settings-grid">
      <main className="project-settings-main">
        <article className="panel settings-section"><div className="settings-heading"><Settings2/><div><span className="section-label">GENERAL</span><h2>Project details</h2></div></div><div className="edit-grid">
          <label><span>Name</span><input value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
          <label><span>Status</span><select className="settings-select" value={form.status} onChange={e=>setForm({...form,status:e.target.value})}>{['Planned','Active','At Risk','On Hold','Completed'].map(x=><option key={x}>{x}</option>)}</select></label>
          <label><span>Start date</span><input type="date" value={form.startDate} onChange={e=>setForm({...form,startDate:e.target.value})}/></label>
          <label><span>Target date</span><input type="date" value={form.targetDate} onChange={e=>setForm({...form,targetDate:e.target.value})}/></label>
          <label className="wide"><span>Description</span><textarea value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label>
        </div></article>

        <article className="panel settings-section"><div className="settings-heading"><FolderGit2/><div><span className="section-label">INTEGRATIONS</span><h2>Engineering & deployment</h2></div></div><div className="settings-link-fields">
          <label><span>GitHub repository</span><div className="input-with-icon"><FolderGit2/><input value={form.githubRepoUrl} onChange={e=>setForm({...form,githubRepoUrl:e.target.value})} placeholder="https://github.com/org/repository"/></div>{p.githubRepoUrl&&<a href={p.githubRepoUrl} target="_blank" rel="noreferrer">Open repository <ExternalLink/></a>}</label>
          <label><span>Deployment URL</span><div className="input-with-icon"><Cloud/><input value={form.deploymentUrl} onChange={e=>setForm({...form,deploymentUrl:e.target.value})} placeholder="https://app.example.com"/></div>{p.deploymentUrl&&<a href={p.deploymentUrl} target="_blank" rel="noreferrer">Open deployment <ExternalLink/></a>}</label>
        </div></article>

        <article className="panel settings-section"><div className="settings-heading"><ImageIcon/><div><span className="section-label">BRANDING</span><h2>Project identity</h2></div></div><div className="project-branding-editor">
          <label className="project-image-uploader profile"><div>{p.profileImageUrl?<img src={p.profileImageUrl} alt="Project profile"/>:<ImageIcon/>}</div><span><b>Project profile picture</b><small>Square identity used in project surfaces.</small><em><UploadCloud/>Upload image</em></span><input hidden type="file" accept="image/*" onChange={e=>upload('profile',e.target.files?.[0])}/></label>
          <label className="project-image-uploader cover"><div>{p.coverImageUrl?<img src={p.coverImageUrl} alt="Project cover"/>:<ImageIcon/>}</div><span><b>Project cover image</b><small>Wide visual used in the project control room.</small><em><UploadCloud/>Upload image</em></span><input hidden type="file" accept="image/*" onChange={e=>upload('cover',e.target.files?.[0])}/></label>
        </div></article>
      </main>

      <aside className="project-settings-side">
        <article className="panel"><span className="section-label">GOVERNANCE</span><div className="settings-rule"><ShieldCheck/><span><b>Manager-owned</b><small>Only you can alter project details and timeline.</small></span></div><div className="settings-rule"><Users/><span><b>{p.members?.length||0} connected people</b><small>Membership is managed from the project control room.</small></span></div></article>
      </aside>
    </section>
  </div>
}
