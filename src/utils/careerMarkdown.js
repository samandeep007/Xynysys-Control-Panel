function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function inline(value = '') {
  return escapeHtml(value)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

export function markdownToCareerHtml(markdown = '') {
  const lines = String(markdown).replace(/\r\n/g, '\n').split('\n');
  const output = [];
  let list = null;

  const closeList = () => {
    if (list) {
      output.push(`</${list}>`);
      list = null;
    }
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      closeList();
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      closeList();
      const level = Math.min(4, heading[1].length + 1);
      output.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      continue;
    }
    const bullet = line.match(/^[-*]\s+(.+)$/);
    if (bullet) {
      if (list !== 'ul') {
        closeList();
        list = 'ul';
        output.push('<ul>');
      }
      output.push(`<li>${inline(bullet[1])}</li>`);
      continue;
    }
    const numbered = line.match(/^\d+\.\s+(.+)$/);
    if (numbered) {
      if (list !== 'ol') {
        closeList();
        list = 'ol';
        output.push('<ol>');
      }
      output.push(`<li>${inline(numbered[1])}</li>`);
      continue;
    }
    if (line.startsWith('> ')) {
      closeList();
      output.push(`<blockquote>${inline(line.slice(2))}</blockquote>`);
      continue;
    }
    closeList();
    output.push(`<p>${inline(line)}</p>`);
  }
  closeList();
  return output.join('');
}

export function parseCareerMarkdown(text, filename = 'job.md') {
  const normalized = String(text || '').replace(/\r\n/g, '\n');
  let body = normalized;
  const meta = {};

  if (normalized.startsWith('---\n')) {
    const end = normalized.indexOf('\n---\n', 4);
    if (end !== -1) {
      for (const line of normalized.slice(4, end).split('\n')) {
        const index = line.indexOf(':');
        if (index > 0) {
          const key = line.slice(0, index).trim().toLowerCase();
          meta[key] = line.slice(index + 1).trim().replace(/^['"]|['"]$/g, '');
        }
      }
      body = normalized.slice(end + 5).trim();
    }
  }

  const titleFromHeading = body.match(/^#\s+(.+)$/m)?.[1]?.trim();
  const bodyWithoutTitle = titleFromHeading ? body.replace(/^#\s+.+\n?/, '').trim() : body;
  const firstParagraph = bodyWithoutTitle.split(/\n\s*\n/).find((part) => part.trim() && !part.trim().startsWith('#')) || '';

  const fallbackCode = filename.replace(/\.md$/i, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 18).toUpperCase() || `JOB-${Date.now()}`;

  return {
    title: meta.title || titleFromHeading || filename.replace(/\.md$/i, '').replace(/[-_]+/g, ' '),
    code: String(meta.code || fallbackCode).toUpperCase(),
    department: meta.department || 'Engineering',
    location: meta.location || 'Internal',
    employmentType: meta.employmenttype || meta['employment-type'] || 'Full-time',
    level: meta.level || 'Open',
    status: ['Draft', 'Open', 'Closed'].includes(meta.status) ? meta.status : 'Draft',
    summary: meta.summary || firstParagraph.replace(/[#*_`>\[\]]/g, '').trim().slice(0, 280),
    contentHtml: markdownToCareerHtml(bodyWithoutTitle || body),
  };
}
