import React, { useState } from 'react';
import { X } from 'lucide-react';
import RichTextEditor from './RichTextEditor';
import api from '../services/api';

const DEFAULT_CONTENT = '<h2>About the role</h2><p></p><h2>What you will do</h2><ul><li></li></ul><h2>What we are looking for</h2><ul><li></li></ul>';

export const EMPTY_JOB = {
  title: '',
  code: '',
  department: 'Engineering',
  location: 'Internal',
  employmentType: 'Full-time',
  level: 'Open',
  summary: '',
  contentHtml: DEFAULT_CONTENT,
  status: 'Draft',
};

export default function JobEditor({ job, close, done }) {
  const editing = Boolean(job?._id);
  const [form, setForm] = useState({
    ...EMPTY_JOB,
    ...(job || {}),
    hiringManager: job?.hiringManager?._id || job?.hiringManager || '',
    closesAt: job?.closesAt ? String(job.closesAt).slice(0, 10) : '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    const payload = {
      title: form.title,
      code: form.code,
      department: form.department,
      location: form.location,
      employmentType: form.employmentType,
      level: form.level,
      summary: form.summary,
      contentHtml: form.contentHtml,
      status: form.status,
      hiringManager: form.hiringManager || null,
      closesAt: form.closesAt || null,
    };
    try {
      if (editing) await api.patch(`/careers/${job._id}`, payload);
      else await api.post('/careers', payload);
      done(editing ? 'Job updated.' : 'Job created.');
    } catch (err) {
      setError(err.response?.data?.message || `Could not ${editing ? 'update' : 'create'} this role.`);
    } finally {
      setSaving(false);
    }
  }

  return <div className="modal-backdrop career-editor-backdrop" onMouseDown={close}>
    <form className="career-editor" onSubmit={save} onMouseDown={(e) => e.stopPropagation()}>
      <header>
        <div>
          <span className="section-label">INTERNAL JOB EDITOR</span>
          <h2>{editing ? 'Edit role' : 'Create the role exactly as employees will see it.'}</h2>
        </div>
        <button type="button" className="modal-close" onClick={close} aria-label="Close job editor"><X /></button>
      </header>

      <div className="career-editor-grid">
        <aside>
          <label><span>Job title</span><input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
          <label><span>Job code</span><input required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} /></label>
          <label><span>Department</span><select value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })}>{['Engineering','Product','Design','Delivery','Sales','Marketing','Operations','Finance','People','Security','Data'].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label><span>Employment type</span><select value={form.employmentType} onChange={(e) => setForm({ ...form, employmentType: e.target.value })}>{['Full-time','Part-time','Contract','Internal Transfer','Temporary'].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label><span>Location</span><input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Internal / Remote / Hamilton, Ontario" /></label>
          <label><span>Level</span><select value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })}>{['Open','Junior','Intermediate','Senior','Lead','Manager','Director'].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label><span>Status</span><select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option>Draft</option><option>Open</option><option>Closed</option></select></label>
          <label><span>Close date</span><input type="date" value={form.closesAt || ''} onChange={(e) => setForm({ ...form, closesAt: e.target.value })} /></label>
          <label><span>Short summary</span><textarea value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} /></label>
        </aside>

        <main>
          <RichTextEditor value={form.contentHtml} onChange={(contentHtml) => setForm({ ...form, contentHtml })} />
          <div className="career-live-preview">
            <span className="section-label">LIVE PREVIEW</span>
            <div className="job-rich-content" dangerouslySetInnerHTML={{ __html: form.contentHtml }} />
          </div>
        </main>
      </div>

      {error && <div className="error">{error}</div>}
      <footer>
        <button type="button" className="secondary-btn" onClick={close} disabled={saving}>Cancel</button>
        <button className="primary-btn" disabled={saving}>{saving ? 'Saving…' : form.status === 'Open' ? (editing ? 'Save & publish' : 'Publish role') : (editing ? 'Save changes' : 'Save role')}</button>
      </footer>
    </form>
  </div>;
}
