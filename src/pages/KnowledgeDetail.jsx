import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, Pencil, Trash2 } from 'lucide-react';
import api from '../services/api';

function inlineMarkdown(text) {
  const parts = String(text || '').split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g).filter(Boolean);
  return parts.map((part, index) => {
    if (part.startsWith('`') && part.endsWith('`')) return <code key={index}>{part.slice(1, -1)}</code>;
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('*') && part.endsWith('*')) return <em key={index}>{part.slice(1, -1)}</em>;
    return <React.Fragment key={index}>{part}</React.Fragment>;
  });
}

function MarkdownArticle({ source }) {
  const blocks = useMemo(() => {
    const lines = String(source || '').replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let list = [];
    let code = [];
    let inCode = false;
    const flushList = () => { if (list.length) { out.push({ type: 'list', items: list }); list = []; } };
    const flushCode = () => { if (code.length) { out.push({ type: 'code', text: code.join('\n') }); code = []; } };
    for (const line of lines) {
      if (line.trim().startsWith('```')) {
        if (inCode) { inCode = false; flushCode(); } else { flushList(); inCode = true; }
        continue;
      }
      if (inCode) { code.push(line); continue; }
      const heading = line.match(/^(#{1,4})\s+(.+)$/);
      if (heading) { flushList(); out.push({ type: `h${heading[1].length}`, text: heading[2] }); continue; }
      const bullet = line.match(/^\s*[-*]\s+(.+)$/);
      if (bullet) { list.push(bullet[1]); continue; }
      flushList();
      if (!line.trim()) continue;
      if (line.startsWith('> ')) out.push({ type: 'quote', text: line.slice(2) });
      else out.push({ type: 'p', text: line });
    }
    flushList(); flushCode();
    return out;
  }, [source]);

  return <article className="markdown-article">{blocks.map((block, index) => {
    if (block.type === 'h1') return <h2 key={index}>{inlineMarkdown(block.text)}</h2>;
    if (block.type === 'h2') return <h2 key={index}>{inlineMarkdown(block.text)}</h2>;
    if (block.type === 'h3') return <h3 key={index}>{inlineMarkdown(block.text)}</h3>;
    if (block.type === 'h4') return <h4 key={index}>{inlineMarkdown(block.text)}</h4>;
    if (block.type === 'list') return <ul key={index}>{block.items.map((item, i) => <li key={i}>{inlineMarkdown(item)}</li>)}</ul>;
    if (block.type === 'code') return <pre key={index}><code>{block.text}</code></pre>;
    if (block.type === 'quote') return <blockquote key={index}>{inlineMarkdown(block.text)}</blockquote>;
    return <p key={index}>{inlineMarkdown(block.text)}</p>;
  })}</article>;
}

export default function KnowledgeDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [article, setArticle] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get(`/operations/knowledge/${id}`)
      .then((response) => setArticle(response.data.item))
      .catch((err) => setError(err.response?.data?.message || 'Could not load this article.'));
  }, [id]);

  async function remove() {
    if (!window.confirm(`Delete “${article.title}”? This cannot be undone.`)) return;
    try {
      await api.delete(`/operations/knowledge/${id}`);
      navigate('/knowledge');
    } catch (err) {
      setError(err.response?.data?.message || 'Could not delete this article.');
    }
  }

  if (error && !article) return <div className="content-page"><div className="error">{error}</div></div>;
  if (!article) return <div className="section-loader">Loading article…</div>;

  return <div className="knowledge-detail">
    <div className="knowledge-detail-topbar">
      <Link to="/knowledge" className="knowledge-back"><ArrowLeft />Knowledge</Link>
      <div className="knowledge-detail-actions">
        {article.permissions?.canEdit && <Link className="btn-secondary" to={`/knowledge?edit=${article._id}`}><Pencil />Edit</Link>}
        {article.permissions?.canDelete && <button className="btn-secondary danger-secondary" type="button" onClick={remove}><Trash2 />Delete</button>}
      </div>
    </div>
    <span className="section-label">{article.category}</span>
    <h1>{article.title}</h1>
    <p className="knowledge-summary">{article.summary}</p>
    <div className="knowledge-meta"><BookOpen /><span>{article.owner?.name || 'Xynysys'} · {article.project?.name || 'Company knowledge'} · {article.status} · Updated {new Date(article.updatedAt).toLocaleDateString()}</span></div>
    {error && <div className="error">{error}</div>}
    <MarkdownArticle source={article.content} />
  </div>;
}
