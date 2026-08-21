import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, BriefcaseBusiness, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import DataToolbar from '../components/DataToolbar';
import JobEditor from '../components/JobEditor';
import { parseCareerMarkdown } from '../utils/careerMarkdown';

export default function Careers() {
  const { user } = useAuth();
  const [jobs, setJobs] = useState([]);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('All');
  const [department, setDepartment] = useState('All');
  const [editor, setEditor] = useState(null);
  const [notice, setNotice] = useState('');
  const mdRef = useRef(null);

  const isAdmin = user.role === 'Admin';
  const load = () => api.get('/careers').then((r) => setJobs(r.data.jobs || []));
  useEffect(() => { load(); }, []);

  const departments = useMemo(() => ['All', ...new Set(jobs.map((job) => job.department).filter(Boolean))], [jobs]);
  const shown = useMemo(() => jobs.filter((job) =>
    (status === 'All' || job.status === status) &&
    (department === 'All' || job.department === department) &&
    `${job.title} ${job.department} ${job.code}`.toLowerCase().includes(q.toLowerCase())
  ), [jobs, q, status, department]);

  const exported = shown.map((job) => ({
    title: job.title,
    code: job.code,
    department: job.department,
    status: job.status,
    location: job.location,
    employmentType: job.employmentType,
    level: job.level,
    summary: job.summary || '',
  }));

  async function importRows(rows) {
    if (!isAdmin) return;
    let ok = 0;
    let fail = 0;
    for (const row of rows) {
      try {
        if (!row.title || !row.code) { fail += 1; continue; }
        await api.post('/careers', {
          title: row.title,
          code: String(row.code).toUpperCase(),
          department: row.department || 'Engineering',
          location: row.location || 'Internal',
          employmentType: row.employmentType || 'Full-time',
          level: row.level || 'Open',
          summary: row.summary || '',
          contentHtml: row.contentHtml || '<h2>About the role</h2><p></p>',
          status: row.status || 'Draft',
        });
        ok += 1;
      } catch {
        fail += 1;
      }
    }
    setNotice(`${ok} role${ok === 1 ? '' : 's'} imported${fail ? `; ${fail} skipped` : ''}.`);
    load();
  }

  async function importMarkdown(event) {
    if (!isAdmin) return;
    const files = [...(event.target.files || [])];
    event.target.value = '';
    if (!files.length) return;

    let ok = 0;
    let fail = 0;
    for (const file of files) {
      try {
        const payload = parseCareerMarkdown(await file.text(), file.name);
        await api.post('/careers', payload);
        ok += 1;
      } catch {
        fail += 1;
      }
    }
    setNotice(`${ok} Markdown job${ok === 1 ? '' : 's'} imported${fail ? `; ${fail} failed` : ''}.`);
    load();
  }

  async function remove(job) {
    if (!isAdmin || !window.confirm(`Delete “${job.title}”? Existing applications for this job must be resolved first.`)) return;
    try {
      await api.delete(`/careers/${job._id}`);
      setNotice('Job deleted.');
      load();
    } catch (err) {
      setNotice(err.response?.data?.message || 'Could not delete this job.');
    }
  }

  return <div className="content-page">
    <header className="page-heading">
      <div>
        <span className="section-label">INTERNAL MOBILITY</span>
        <h1>Careers</h1>
        <p>Manage internal opportunities and employee applications.</p>
      </div>
      {isAdmin && <button className="primary-btn" onClick={() => setEditor({ mode: 'create' })}><Plus />New position</button>}
    </header>

    <DataToolbar
      query={q}
      onQuery={setQ}
      placeholder="Search careers…"
      records={exported}
      exportName="xynysys-careers"
      canImport={isAdmin}
      onImport={importRows}
    >
      <select value={department} onChange={(e) => setDepartment(e.target.value)}>{departments.map((x) => <option key={x}>{x === 'All' ? 'All departments' : x}</option>)}</select>
      <select value={status} onChange={(e) => setStatus(e.target.value)}><option>All</option>{isAdmin && <option>Draft</option>}<option>Open</option>{isAdmin && <option>Closed</option>}</select>
      {isAdmin && <>
        <input ref={mdRef} className="sr-only" type="file" accept=".md,text/markdown,text/plain" multiple onChange={importMarkdown} />
        <button type="button" className="btn-secondary career-md-import" onClick={() => mdRef.current?.click()}><Upload />Import .md</button>
      </>}
    </DataToolbar>

    {notice && <div className="inline-notice">{notice}</div>}

    <div className="data-table">
      <div className="data-table-head careers-table"><span>Position</span><span>Department</span><span>Status</span><span>Type</span><span>Location</span><span>Actions</span></div>
      {shown.map((job) => <div className="data-row careers-table" key={job._id}>
        <div className="primary-cell">
          <span className="record-avatar"><BriefcaseBusiness /></span>
          <span><strong>{job.title}</strong><small>{job.code} · {job.level}</small></span>
        </div>
        <span>{job.department}</span>
        <div><span className={`status-badge ${String(job.status).toLowerCase()}`}>{job.status}</span></div>
        <span>{job.employmentType}</span>
        <span>{job.location}</span>
        <div className="row-actions">
          <Link className="row-action" to={`/careers/${job._id}`}>Open <ArrowUpRight /></Link>
          {isAdmin && <button className="icon-btn" type="button" onClick={() => setEditor({ mode: 'edit', job })} aria-label={`Edit ${job.title}`}><Pencil /></button>}
          {isAdmin && <button className="icon-btn danger-icon-btn" type="button" onClick={() => remove(job)} aria-label={`Delete ${job.title}`}><Trash2 /></button>}
        </div>
      </div>)}
      {!shown.length && <div className="table-empty">No positions match the current filters.</div>}
    </div>

    {editor && <JobEditor
      job={editor.mode === 'edit' ? editor.job : null}
      close={() => setEditor(null)}
      done={(message) => { setEditor(null); setNotice(message); load(); }}
    />}
  </div>;
}
