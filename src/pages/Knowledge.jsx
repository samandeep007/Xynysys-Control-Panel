import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, FileText, Pencil, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../services/api';

const EMPTY = { title: '', summary: '', content: '', category: 'Company', status: 'Draft', tags: '', project: '' };

function parseMarkdownFile(text, filename) {
  const normalized = String(text || '').replace(/\r\n/g, '\n');
  let body = normalized;
  const meta = {};
  if (normalized.startsWith('---\n')) {
    const end = normalized.indexOf('\n---\n', 4);
    if (end !== -1) {
      const frontmatter = normalized.slice(4, end).split('\n');
      for (const line of frontmatter) {
        const idx = line.indexOf(':');
        if (idx > 0) meta[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '');
      }
      body = normalized.slice(end + 5).trim();
    }
  }
  const heading = body.match(/^#\s+(.+)$/m)?.[1]?.trim();
  const withoutHeading = heading ? body.replace(/^#\s+.+\n?/, '').trim() : body;
  const firstParagraph = withoutHeading.split(/\n\s*\n/).find((p) => p.trim() && !p.trim().startsWith('#')) || '';
  return {
    title: meta.title || heading || filename.replace(/\.md$/i, '').replace(/[-_]+/g, ' '),
    summary: meta.summary || firstParagraph.replace(/[#*_`>\[\]]/g, '').trim().slice(0, 280),
    content: body,
    category: meta.category || 'Company',
    status: meta.status || 'Draft',
    tags: meta.tags || '',
    project: meta.project || '',
  };
}

export default function Knowledge() {
  const [data, setData] = useState({ items: [], capabilities: {} });
  const [projects, setProjects] = useState([]);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('All');
  const [status, setStatus] = useState('All');
  const [editor, setEditor] = useState(null);
  const [notice, setNotice] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  const mdRef = useRef(null);

  const load = async () => {
    const response = await api.get('/operations/knowledge');
    setData(response.data);
  };

  useEffect(() => {
    load();
    api.get('/projects').then((r) => setProjects(r.data.projects || [])).catch(() => setProjects([]));
  }, []);

  useEffect(() => {
    const editId = searchParams.get('edit');
    if (!editId || !data.items?.length) return;
    const article = data.items.find((x) => x._id === editId);
    if (article?.permissions?.canEdit) setEditor({ mode: 'edit', article });
    setSearchParams({}, { replace: true });
  }, [data.items, searchParams, setSearchParams]);

  const categories = useMemo(() => ['All', ...new Set((data.items || []).map((x) => x.category).filter(Boolean))], [data.items]);
  const rows = useMemo(() => (data.items || []).filter((x) =>
    (category === 'All' || x.category === category) &&
    (status === 'All' || x.status === status) &&
    `${x.title} ${x.summary} ${x.category} ${(x.tags || []).join(' ')}`.toLowerCase().includes(q.toLowerCase())
  ), [data.items, q, category, status]);

  async function importMarkdown(event) {
    const files = [...(event.target.files || [])];
    event.target.value = '';
    if (!files.length) return;
    let imported = 0;
    let failed = 0;
    for (const file of files) {
      try {
        const parsed = parseMarkdownFile(await file.text(), file.name);
        const allowed = data.capabilities?.categories || [];
        if (!allowed.includes(parsed.category)) throw new Error(`Your role cannot import the ${parsed.category} knowledge category.`);
        if (parsed.project) {
          const wanted = String(parsed.project).toLowerCase();
          const project = projects.find((p) => p._id === parsed.project || String(p.code || '').toLowerCase() === wanted || String(p.name || '').toLowerCase() === wanted);
          parsed.project = project?._id || '';
        }
        if (parsed.category === 'Project' && !parsed.project) throw new Error('Project Markdown requires a valid project frontmatter value.');
        if (!data.capabilities?.publishOnCreate) parsed.status = 'Draft';
        await api.post('/operations/knowledge', parsed);
        imported += 1;
      } catch {
        failed += 1;
      }
    }
    setNotice(`${imported} Markdown article${imported === 1 ? '' : 's'} imported${failed ? `; ${failed} failed` : ''}.`);
    load();
  }

  async function removeArticle(article) {
    if (!window.confirm(`Delete “${article.title}”? This cannot be undone.`)) return;
    try {
      await api.delete(`/operations/knowledge/${article._id}`);
      setNotice('Knowledge article deleted.');
      load();
    } catch (err) {
      setNotice(err.response?.data?.message || 'Could not delete this article.');
    }
  }

  const caps = data.capabilities || {};
  return (
    <div className="content-page knowledge-page">
      <header className="page-heading">
        <div>
          <span className="section-label">COMPANY KNOWLEDGE</span>
          <h1>Knowledge</h1>
          <p>Policies, engineering standards, SOPs and operational guidance in one governed system.</p>
        </div>
        {caps.canCreate && <button className="primary-btn" onClick={() => setEditor({ mode: 'create', article: EMPTY })}><Plus />New article</button>}
      </header>

      <div className="data-toolbar knowledge-toolbar">
        <label className="data-search"><Search /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search knowledge…" /></label>
        <div className="data-filters">
          <select value={category} onChange={(e) => setCategory(e.target.value)}>{categories.map((x) => <option key={x}>{x === 'All' ? 'All categories' : x}</option>)}</select>
          <select value={status} onChange={(e) => setStatus(e.target.value)}><option>All</option><option>Published</option><option>Draft</option><option>Archived</option></select>
        </div>
        <div className="data-toolbar-spacer" />
        <div className="data-toolbar-actions">
          {caps.canImportMarkdown && <>
            <input ref={mdRef} className="sr-only" type="file" accept=".md,text/markdown,text/plain" multiple onChange={importMarkdown} />
            <button className="btn-secondary" type="button" onClick={() => mdRef.current?.click()}><Upload />Import .md</button>
          </>}
        </div>
      </div>

      {notice && <div className="inline-notice">{notice}</div>}

      <div className="data-table knowledge-table-wrap">
        <div className="data-table-head knowledge-table"><span>Article</span><span>Category</span><span>Status</span><span>Owner</span><span>Updated</span><span>Actions</span></div>
        {rows.map((article) => <div className="data-row knowledge-table" key={article._id}>
          <div className="primary-cell">
            <span className="record-avatar"><FileText /></span>
            <span><strong>{article.title}</strong><small>{article.summary || `${article.project?.name || 'Company'} knowledge article`}</small></span>
          </div>
          <span>{article.category}</span>
          <div><span className={`status-badge ${String(article.status || '').toLowerCase()}`}>{article.status}</span></div>
          <span>{article.owner?.name || 'Xynysys'}</span>
          <span>{new Date(article.updatedAt).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })}</span>
          <div className="row-actions">
            <Link className="row-action" to={`/knowledge/${article._id}`}>Open <ArrowUpRight /></Link>
            {article.permissions?.canEdit && <button className="icon-btn" type="button" onClick={() => setEditor({ mode: 'edit', article })} aria-label={`Edit ${article.title}`}><Pencil /></button>}
            {article.permissions?.canDelete && <button className="icon-btn danger-icon-btn" type="button" onClick={() => removeArticle(article)} aria-label={`Delete ${article.title}`}><Trash2 /></button>}
          </div>
        </div>)}
        {!rows.length && <div className="table-empty">No knowledge articles match the current filters.</div>}
      </div>

      {editor && <KnowledgeEditor
        mode={editor.mode}
        article={editor.article}
        projects={projects}
        capabilities={caps}
        close={() => setEditor(null)}
        done={(message) => { setEditor(null); setNotice(message); load(); }}
      />}
    </div>
  );
}

function KnowledgeEditor({ mode, article, projects, capabilities, close, done }) {
  const [form, setForm] = useState({
    title: article.title || '', summary: article.summary || '', content: article.content || '',
    category: article.category || capabilities.categories?.[0] || 'Project', status: article.status || 'Draft',
    tags: Array.isArray(article.tags) ? article.tags.join(', ') : (article.tags || ''), project: article.project?._id || article.project || '',
  });
  const [error, setError] = useState('');
  const canPublish = mode === 'edit' ? article.permissions?.canPublish : capabilities.publishOnCreate;

  async function save(event) {
    event.preventDefault();
    setError('');
    try {
      const payload = { ...form, project: form.project || null };
      if (mode === 'edit') await api.patch(`/operations/knowledge/${article._id}`, payload);
      else await api.post('/operations/knowledge', payload);
      done(mode === 'edit' ? 'Knowledge article updated.' : 'Knowledge article created.');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not save this article.');
    }
  }

  return <div className="modal-backdrop" onMouseDown={close}>
    <form className="ops-modal knowledge-editor-modal" onSubmit={save} onMouseDown={(e) => e.stopPropagation()}>
      <header><div><span className="section-label">KNOWLEDGE EDITOR</span><h2>{mode === 'edit' ? 'Edit article' : 'Create article'}</h2></div><button type="button" onClick={close}><X /></button></header>
      <label>Title<input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
      <label>Summary<input value={form.summary} onChange={(e) => setForm({ ...form, summary: e.target.value })} /></label>
      <div className="form-two">
        <label>Category<select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{(capabilities.categories || []).map((x) => <option key={x}>{x}</option>)}</select></label>
        <label>Status<select value={canPublish ? form.status : 'Draft'} disabled={!canPublish} onChange={(e) => setForm({ ...form, status: e.target.value })}><option>Draft</option>{canPublish && <option>Published</option>}{canPublish && <option>Archived</option>}</select></label>
      </div>
      <div className="form-two">
        <label>Project<select required={capabilities.requiresProject || form.category === 'Project'} value={form.project} onChange={(e) => setForm({ ...form, project: e.target.value })}><option value="">Company-wide / none</option>{projects.map((p) => <option value={p._id} key={p._id}>{p.code} — {p.name}</option>)}</select></label>
        <label>Tags<input value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} placeholder="security, deployment, policy" /></label>
      </div>
      <label>Markdown content<textarea required rows="18" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} placeholder="# Heading\n\nWrite the article in Markdown…" /></label>
      {error && <div className="error">{error}</div>}
      <footer><button type="button" className="secondary-btn" onClick={close}>Cancel</button><button className="primary-btn">{mode === 'edit' ? 'Save changes' : 'Create article'}</button></footer>
    </form>
  </div>;
}
