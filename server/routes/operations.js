import { Router } from 'express';
import { auth, allow } from '../middleware/auth.js';
import Activity from '../models/Activity.js';
import Task from '../models/Task.js';
import Project from '../models/Project.js';
import User from '../models/User.js';
import KnowledgeArticle from '../models/KnowledgeArticle.js';
import { projectFilterFor, canAccessProject } from '../utils/projectAccess.js';
import { audit } from '../utils/audit.js';
import { workforceScopeQuery } from '../utils/workforceAccess.js';
import TimeEntry from '../models/TimeEntry.js';
import TimeOffRequest from '../models/TimeOffRequest.js';

const r = Router();
r.use(auth);

const id = (v) => String(v?._id || v || '');
const KNOWLEDGE_EDITOR_ROLES = ['Admin', 'Project Manager', 'Lead'];
const KNOWLEDGE_AUDIT_ROLES = ['Admin', 'Auditor'];

async function visibleProjects(user) {
  return Project.find({ ...projectFilterFor(user), archived: { $ne: true } })
    .select('_id name code status progress targetDate owner members')
    .lean();
}

function healthFor(p, tasks) {
  const own = tasks.filter((t) => id(t.project) === id(p._id));
  const open = own.filter((t) => t.status !== 'Done');
  const overdue = open.filter((t) => t.dueDate && new Date(t.dueDate) < new Date()).length;
  const blocked = open.filter((t) => t.status === 'Blocked').length;
  let score = Math.round(Number(p.progress || 0));
  if (p.status === 'At Risk') score -= 20;
  if (overdue) score -= Math.min(30, overdue * 6);
  if (blocked) score -= Math.min(25, blocked * 10);
  if (p.targetDate && new Date(p.targetDate) < new Date() && p.status !== 'Completed') score -= 15;
  score = Math.max(0, Math.min(100, score));
  return { score, state: score >= 75 ? 'Healthy' : score >= 50 ? 'At Risk' : 'Critical', open: open.length, overdue, blocked };
}

function isKnowledgeEditor(user) {
  return KNOWLEDGE_EDITOR_ROLES.includes(user.role);
}

function allowedKnowledgeCategories(role) {
  if (role === 'Admin') return ['Company', 'Engineering', 'Operations', 'Security', 'People', 'Project'];
  if (role === 'Project Manager') return ['Engineering', 'Operations', 'Project'];
  if (role === 'Lead') return ['Engineering', 'Project'];
  return [];
}

async function projectWithinKnowledgeScope(user, projectId, { requireOwnedByManager = false } = {}) {
  if (!projectId) return { allowed: true, project: null };
  const access = await canAccessProject(user, projectId);
  if (!access.project || !access.allowed) return { allowed: false, project: access.project };
  if (requireOwnedByManager && user.role === 'Project Manager' && id(access.project.owner) !== id(user._id)) {
    return { allowed: false, project: access.project };
  }
  return access;
}

async function knowledgePermissions(user, article) {
  const isAdmin = user.role === 'Admin';
  const isAuditor = user.role === 'Auditor';
  const owns = id(article.owner) === id(user._id);
  const projectId = article.project?._id || article.project;
  const projectAccess = projectId ? await projectWithinKnowledgeScope(user, projectId) : { allowed: true, project: null };
  const managesProject = user.role === 'Project Manager' && projectAccess.project && id(projectAccess.project.owner) === id(user._id);
  const canReadDraft = isAdmin || isAuditor || (isKnowledgeEditor(user) && (owns || (Boolean(projectId) && projectAccess.allowed)));
  const categoryAllowed = allowedKnowledgeCategories(user.role).includes(article.category);
  const canEdit = isAdmin || (categoryAllowed && user.role === 'Project Manager' && (owns || managesProject)) || (categoryAllowed && user.role === 'Lead' && owns && article.status === 'Draft');
  const canDelete = isAdmin || (categoryAllowed && user.role === 'Project Manager' && (owns || managesProject));
  const canPublish = isAdmin || (categoryAllowed && user.role === 'Project Manager' && (owns || managesProject));
  return { canReadDraft, canEdit, canDelete, canPublish };
}

function knowledgeCapabilities(user) {
  return {
    canCreate: isKnowledgeEditor(user),
    canImportMarkdown: ['Admin', 'Project Manager'].includes(user.role),
    canReadAllDrafts: KNOWLEDGE_AUDIT_ROLES.includes(user.role),
    categories: allowedKnowledgeCategories(user.role),
    publishOnCreate: ['Admin', 'Project Manager'].includes(user.role),
    requiresProject: user.role === 'Lead',
  };
}

function cleanKnowledgePayload(body = {}, user, { creating = false, canPublish = false } = {}) {
  const allowedCategories = allowedKnowledgeCategories(user.role);
  const category = allowedCategories.includes(body.category) ? body.category : allowedCategories[0];
  const payload = {
    title: String(body.title || '').trim(),
    summary: String(body.summary || '').trim(),
    content: String(body.content || ''),
    category,
    tags: Array.isArray(body.tags)
      ? body.tags.map((x) => String(x).trim()).filter(Boolean).slice(0, 20)
      : String(body.tags || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 20),
    project: body.project || null,
  };

  const requestedStatus = ['Draft', 'Published', 'Archived'].includes(body.status) ? body.status : 'Draft';
  payload.status = canPublish ? requestedStatus : 'Draft';
  if (creating && user.role === 'Lead') payload.status = 'Draft';
  return payload;
}

r.get('/approvals', allow('Admin', 'Project Manager', 'Lead', 'Auditor'), async (req, res) => {
  const projects = await visibleProjects(req.user);
  const ids = projects.map((x) => x._id);
  const tasks = await Task.find({ project: { $in: ids }, 'submissions.status': 'Pending Review' })
    .populate('project', 'name code owner')
    .populate('submissions.assignee', 'name avatarUrl employeeId')
    .populate('reporter', 'name role')
    .sort({ updatedAt: -1 })
    .lean();
  const items = [];
  for (const t of tasks) {
    for (const s of t.submissions || []) {
      if (s.status === 'Pending Review' && id(s.assignee) !== id(req.user._id)) {
        items.push({ _id: `${t._id}:${s._id}`, type: 'Work review', title: t.title, project: t.project, requester: s.assignee, requestedAt: s.submittedAt, priority: t.priority, href: `/work/${t._id}`, taskId: t._id, submissionId: s._id });
      }
    }
  }
  if(req.user.role==='Admin'){
    const [attendance,timeOff]=await Promise.all([
      TimeEntry.find({'corrections.status':'Pending'}).populate('user','name avatarUrl employeeId').sort({updatedAt:-1}).lean(),
      TimeOffRequest.find({status:'Pending'}).populate('user','name avatarUrl employeeId').sort({createdAt:-1}).lean()
    ]);
    for(const entry of attendance)for(const correction of entry.corrections||[])if(correction.status==='Pending')items.push({_id:`attendance:${entry._id}:${correction._id}`,type:'Attendance',title:'Attendance correction',project:null,requester:entry.user,requestedAt:correction.createdAt||entry.updatedAt,priority:'Medium',href:'/attendance'});
    for(const request of timeOff)items.push({_id:`leave:${request._id}`,type:'Time off',title:`${request.type} request`,project:null,requester:request.user,requestedAt:request.createdAt,priority:'Medium',href:'/attendance'});
  }
  items.sort((a,b)=>new Date(b.requestedAt||0)-new Date(a.requestedAt||0));
  res.json({ items, count: items.length });
});

r.get('/activity', allow('Admin', 'Project Manager', 'Lead', 'Auditor'), async (req, res) => {
  const projects = await visibleProjects(req.user);
  const ids = projects.map((x) => x._id);
  const q = String(req.query.q || '').trim();
  const scopeFilter=['Admin','Auditor'].includes(req.user.role)
    ? {$or:[{project:{$in:ids}},{project:null},{project:{$exists:false}}]}
    : {project:{$in:ids}};
  const filter = {...scopeFilter};
  if (q) {
    const text=[{action:{$regex:q,$options:'i'}},{detail:{$regex:q,$options:'i'}},{entityType:{$regex:q,$options:'i'}}];
    if(filter.$or){filter.$and=[{$or:filter.$or},{$or:text}];delete filter.$or}else filter.$or=text;
  }
  const items = await Activity.find(filter)
    .populate('actor', 'name avatarUrl role employeeId')
    .populate('project', 'name code')
    .sort({ createdAt: -1 })
    .limit(150)
    .lean();
  res.json({ items });
});

r.get('/project-health', async (req, res) => {
  const projects = await visibleProjects(req.user);
  const ids = projects.map((x) => x._id);
  const tasks = await Task.find({ project: { $in: ids } }).select('project status dueDate').lean();
  res.json({ items: projects.map((p) => ({ ...p, health: healthFor(p, tasks) })).sort((a, b) => a.health.score - b.health.score) });
});

r.get('/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ results: [] });
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(escaped, 'i');
  const projects = await visibleProjects(req.user);
  const ids = projects.map((x) => x._id);
  const knowledgeFilter = KNOWLEDGE_AUDIT_ROLES.includes(req.user.role)
    ? { $or: [{ title: rx }, { summary: rx }, { tags: rx }] }
    : { status: 'Published', $or: [{ title: rx }, { summary: rx }, { tags: rx }] };
  const peopleScope=await workforceScopeQuery(req.user);
  const taskScope={project:{$in:ids},$or:[{title:rx},{description:rx}]};
  if(req.user.role==='Lead')taskScope.$and=[{$or:[{reporter:req.user._id},{assignee:req.user._id},{assignees:req.user._id}]}];
  if(['Member','Intern'].includes(req.user.role))taskScope.$and=[{$or:[{assignee:req.user._id},{assignees:req.user._id}]}];
  const [pp, people, tasks, knowledge] = await Promise.all([
    Project.find({ _id: { $in: ids }, $or: [{ name: rx }, { code: rx }] }).limit(6).lean(),
    User.find({...peopleScope,active:true,$or:[{name:rx},{employeeId:rx},{title:rx}]}).select('name employeeId title avatarUrl').limit(6).lean(),
    Task.find(taskScope).populate('project', 'name code').limit(8).lean(),
    KnowledgeArticle.find(knowledgeFilter).limit(6).lean(),
  ]);
  const visibleKnowledge = [];
  for (const article of knowledge) {
    if (!article.project || KNOWLEDGE_AUDIT_ROLES.includes(req.user.role)) {
      visibleKnowledge.push(article);
      continue;
    }
    const access = await projectWithinKnowledgeScope(req.user, article.project);
    if (access.allowed || id(article.owner) === id(req.user._id)) visibleKnowledge.push(article);
  }
  res.json({ results: [
    ...pp.map((x) => ({ type: 'PROJECT', title: x.name, meta: x.code, href: `/projects/${x._id}` })),
    ...people.map((x) => ({ type: 'PERSON', title: x.name, meta: `${x.employeeId || ''} · ${x.title || ''}`, href: `/people/${x._id}` })),
    ...tasks.map((x) => ({ type: 'WORK', title: x.title, meta: x.project?.name || '', href: `/work/${x._id}` })),
    ...visibleKnowledge.map((x) => ({ type: 'KNOWLEDGE', title: x.title, meta: x.category, href: `/knowledge/${x._id}` })),
  ] });
});

r.get('/knowledge', async (req, res) => {
  const capabilities = knowledgeCapabilities(req.user);
  let candidates;
  if (capabilities.canReadAllDrafts) {
    candidates = await KnowledgeArticle.find({}).populate('owner', 'name avatarUrl role').populate('project', 'name code owner members').sort({ updatedAt: -1 }).lean();
  } else if (isKnowledgeEditor(req.user)) {
    candidates = await KnowledgeArticle.find({}).populate('owner', 'name avatarUrl role').populate('project', 'name code owner members').sort({ updatedAt: -1 }).lean();
  } else {
    candidates = await KnowledgeArticle.find({ status: 'Published' }).populate('owner', 'name avatarUrl role').populate('project', 'name code owner members').sort({ updatedAt: -1 }).lean();
  }

  const items = [];
  for (const article of candidates) {
    const permissions = await knowledgePermissions(req.user, article);
    if (article.status !== 'Published' && !permissions.canReadDraft) continue;
    if (article.project && !KNOWLEDGE_AUDIT_ROLES.includes(req.user.role)) {
      const access = await projectWithinKnowledgeScope(req.user, article.project._id || article.project);
      if (!access.allowed && id(article.owner) !== id(req.user._id)) continue;
    }
    items.push({ ...article, permissions });
  }
  res.json({ items, capabilities });
});

r.post('/knowledge', allow(...KNOWLEDGE_EDITOR_ROLES), async (req, res) => {
  const categories = allowedKnowledgeCategories(req.user.role);
  if (!categories.includes(req.body.category)) return res.status(403).json({ message: 'You cannot create articles in this knowledge category.' });
  if ((req.user.role === 'Lead' || req.body.category === 'Project') && !req.body.project) return res.status(400).json({ message: 'Project knowledge must be attached to an authorized project.' });
  if (req.body.project) {
    const access = await projectWithinKnowledgeScope(req.user, req.body.project);
    if (!access.project) return res.status(404).json({ message: 'Project not found.' });
    if (!access.allowed) return res.status(403).json({ message: 'This project is outside your authorized scope.' });
  }
  const canPublish = ['Admin', 'Project Manager'].includes(req.user.role);
  const payload = cleanKnowledgePayload(req.body, req.user, { creating: true, canPublish });
  if (!payload.title) return res.status(400).json({ message: 'Article title is required.' });
  const item = await KnowledgeArticle.create({ ...payload, owner: req.user._id });
  await audit({ req, project: item.project, action: 'Knowledge article created', detail: item.title, entityType: 'Knowledge', entityId: item._id });
  res.status(201).json({ item });
});

r.patch('/knowledge/:id', allow(...KNOWLEDGE_EDITOR_ROLES), async (req, res) => {
  const item = await KnowledgeArticle.findById(req.params.id).populate('project', 'owner members');
  if (!item) return res.status(404).json({ message: 'Article not found.' });
  const permissions = await knowledgePermissions(req.user, item);
  if (!permissions.canEdit) return res.status(403).json({ message: 'You do not have permission to edit this article.' });
  if (req.body.category && !allowedKnowledgeCategories(req.user.role).includes(req.body.category)) return res.status(403).json({ message: 'You cannot move this article into that knowledge category.' });
  if (req.body.project) {
    const access = await projectWithinKnowledgeScope(req.user, req.body.project);
    if (!access.project) return res.status(404).json({ message: 'Project not found.' });
    if (!access.allowed) return res.status(403).json({ message: 'This project is outside your authorized scope.' });
  }
  const payload = cleanKnowledgePayload(req.body, req.user, { canPublish: permissions.canPublish });
  if ((req.user.role === 'Lead' || payload.category === 'Project') && !payload.project) return res.status(400).json({ message: 'Project knowledge must be attached to an authorized project.' });
  Object.assign(item, payload);
  await item.save();
  await audit({ req, project: item.project, action: 'Knowledge article updated', detail: item.title, entityType: 'Knowledge', entityId: item._id });
  res.json({ item });
});

r.delete('/knowledge/:id', allow('Admin', 'Project Manager'), async (req, res) => {
  const item = await KnowledgeArticle.findById(req.params.id).populate('project', 'owner members');
  if (!item) return res.status(404).json({ message: 'Article not found.' });
  const permissions = await knowledgePermissions(req.user, item);
  if (!permissions.canDelete) return res.status(403).json({ message: 'You do not have permission to delete this article.' });
  await audit({ req, project: item.project, action: 'Knowledge article deleted', detail: item.title, entityType: 'Knowledge', entityId: item._id });
  await item.deleteOne();
  res.json({ ok: true });
});

r.get('/knowledge/:id', async (req, res) => {
  const item = await KnowledgeArticle.findById(req.params.id)
    .populate('owner', 'name avatarUrl title role')
    .populate('project', 'name code owner members');
  if (!item) return res.status(404).json({ message: 'Article not found.' });
  const permissions = await knowledgePermissions(req.user, item);
  if (item.status !== 'Published' && !permissions.canReadDraft) return res.status(404).json({ message: 'Article not found.' });
  if (item.project && !KNOWLEDGE_AUDIT_ROLES.includes(req.user.role)) {
    const access = await projectWithinKnowledgeScope(req.user, item.project._id || item.project);
    if (!access.allowed && id(item.owner) !== id(req.user._id)) return res.status(403).json({ message: 'This article is outside your authorized project scope.' });
  }
  res.json({ item: { ...item.toObject(), permissions }, capabilities: knowledgeCapabilities(req.user) });
});

export default r;
