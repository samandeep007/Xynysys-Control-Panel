import React, { useEffect, useState } from 'react';
import { ArrowLeft, BriefcaseBusiness, Building2, CheckCircle2, Github, MapPin, Pencil, Send, Trash2, UsersRound, X } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import JobEditor from '../components/JobEditor';

export default function CareerDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [apply, setApply] = useState(false);
  const [edit, setEdit] = useState(false);
  const [notice, setNotice] = useState('');

  const load = () => api.get(`/careers/${id}`).then((response) => setData(response.data));
  useEffect(() => { load(); }, [id]);

  if (!data) return <div className="section-loader">Opening role…</div>;
  const job = data.job;
  const isAdmin = user.role === 'Admin';

  async function removeJob() {
    if (!isAdmin || !window.confirm(`Delete “${job.title}”? This cannot be undone.`)) return;
    try {
      await api.delete(`/careers/${job._id}`);
      navigate('/careers');
    } catch (err) {
      setNotice(err.response?.data?.message || 'Could not delete this job.');
    }
  }

  return <div className="content-page">
    <Link className="career-back" to="/careers"><ArrowLeft />Internal careers</Link>

    <header className="career-detail-head">
      <div>
        <span className="section-label">{job.code} · INTERNAL ROLE</span>
        <h1>{job.title}</h1>
        <div className="career-tags">
          <span><Building2 />{job.department}</span>
          <span><MapPin />{job.location}</span>
          <span><BriefcaseBusiness />{job.employmentType}</span>
        </div>
      </div>
      <aside>
        <span className={`career-status ${job.status.toLowerCase()}`}>{job.status}</span>
        {isAdmin && <div className="career-admin-actions">
          <button className="secondary-btn" type="button" onClick={() => setEdit(true)}><Pencil />Edit role</button>
          <button className="secondary-btn danger-btn" type="button" onClick={removeJob}><Trash2 />Delete</button>
        </div>}
        {!isAdmin && user.role !== 'Auditor' && job.status === 'Open' && !data.myApplication && <button className="primary-btn" onClick={() => setApply(true)}><Send />Apply internally</button>}
        {data.myApplication && <div className="application-state"><CheckCircle2 /><span><b>{data.myApplication.status}</b><small>Applied {new Date(data.myApplication.createdAt).toLocaleDateString()}</small></span></div>}
      </aside>
    </header>

    {notice && <div className="inline-notice">{notice}</div>}

    <section className="career-detail-grid">
      <article className="job-document"><div className="job-rich-content" dangerouslySetInnerHTML={{ __html: job.contentHtml }} /></article>
      <aside className="career-side">
        <div><span className="section-label">ROLE</span><strong>{job.level}</strong><small>Level</small></div>
        <div><span className="section-label">TEAM</span><strong>{job.department}</strong><small>Department</small></div>
        {job.hiringManager && <div><span className="section-label">HIRING MANAGER</span><strong>{job.hiringManager.name}</strong><small>{job.hiringManager.title}</small></div>}
      </aside>
    </section>

    {isAdmin && <Applications items={data.applications || []} reload={load} />}
    {apply && <ApplyModal job={job} close={() => setApply(false)} done={() => { setApply(false); load(); }} />}
    {edit && <JobEditor job={job} close={() => setEdit(false)} done={(message) => { setEdit(false); setNotice(message); load(); }} />}
  </div>;
}

function Applications({items,reload}){async function status(id,value){await api.patch(`/careers/applications/${id}`,{status:value});reload()}return <section className="career-applications"><header><span className="section-label">APPLICANTS</span><h2>Internal candidates</h2></header><div className="application-list">{items.map(a=><article key={a._id}><div className="application-person">{a.applicant?.avatarUrl?<img src={a.applicant.avatarUrl}/>:<span>{a.applicant?.name?.split(' ').map(x=>x[0]).slice(0,2).join('')}</span>}<div><Link to={`/people/${a.applicant?._id}`}><b>{a.applicant?.name}</b></Link><small>{a.applicant?.title} · {a.applicant?.employeeId}</small>{a.applicant?.githubUrl&&<a href={a.applicant.githubUrl} target="_blank" rel="noreferrer"><Github/>GitHub</a>}</div></div><p>{a.note||'No application note.'}</p><select value={a.status} onChange={e=>status(a._id,e.target.value)}>{['Applied','Under Review','Interview','Selected','Not Selected','Withdrawn'].map(x=><option key={x}>{x}</option>)}</select></article>)}</div>{!items.length&&<p className="quiet">No internal applications yet.</p>}</section>}
function ApplyModal({job,close,done}){const[note,setNote]=useState(''),[error,setError]=useState('');async function submit(e){e.preventDefault();try{await api.post(`/careers/${job._id}/apply`,{note});done()}catch(err){setError(err.response?.data?.message||'Could not submit application.')}}return <div className="modal-backdrop" onMouseDown={close}><form className="modal-sheet apply-modal" onSubmit={submit} onMouseDown={e=>e.stopPropagation()}><button className="modal-close" type="button" onClick={close}><X/></button><span className="section-label">INTERNAL APPLICATION</span><h2>Apply for {job.title}</h2><p>Your employee profile is attached automatically.</p><label><span>Why are you interested?</span><textarea value={note} onChange={e=>setNote(e.target.value)} placeholder="Share context for the hiring team…"/></label>{error&&<div className="error">{error}</div>}<button className="primary-btn"><Send/>Submit application</button></form></div>}
