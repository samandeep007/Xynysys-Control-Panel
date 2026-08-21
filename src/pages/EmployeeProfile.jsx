import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, ArrowUpRight, BriefcaseBusiness, CalendarDays, CheckCircle2, Clock3,
  Github, IdCard, KeyRound, Mail, MapPin, MessageSquareMore, Network, Phone,
  ShieldCheck, Target, TimerReset, UserRound, Landmark, Eye, EyeOff, AlertTriangle
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';

function fmtDate(value, fallback = 'Not set') {
  if (!value) return fallback;
  return new Date(value).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' });
}


function AdminPayrollProfile({employeeId,status}) {
  const [details,setDetails]=useState(null);
  const [visible,setVisible]=useState(false);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  async function reveal(){
    if(visible){setVisible(false);setDetails(null);return}
    setLoading(true);setError('');
    try{const response=await api.get(`/payroll/profile/${employeeId}`);setDetails(response.data.details);setVisible(true)}
    catch(err){setError(err.response?.data?.message||'Could not load payroll details.')}finally{setLoading(false)}
  }
  const row=(label,value)=><div><span>{label}</span><strong>{visible?(value||'Not provided'):'••••••••'}</strong></div>;
  return <section className="panel admin-payroll-profile">
    <div className="panel-title"><div><span className="section-label">PAYROLL IDENTITY · ADMIN ONLY</span><h2>Secure payroll profile</h2><p>SIN, home address and banking information are encrypted at rest and never included in normal employee profile responses.</p></div><span className={`status-badge ${status?.completionStatus==='Complete'?'active':'pending'}`}>{status?.completionStatus==='Complete'?'Complete':`Missing ${status?.missingCount??13}`}</span></div>
    {status?.missingLabels?.length>0&&<div className="payroll-missing-callout"><AlertTriangle/><div><b>Missing payroll details</b><p>{status.missingLabels.join(' · ')}</p></div></div>}
    <div className="secure-payroll-gate">
      <div><Landmark/><span><b>{visible?'Sensitive details revealed':'Sensitive details protected'}</b><small>{visible?'This access has been written to the audit log.':'Reveal only when payroll administration requires it.'}</small></span></div>
      <button className="secondary-btn" type="button" onClick={reveal} disabled={loading}>{visible?<EyeOff/>:<Eye/>}{loading?'Loading…':visible?'Hide details':'Reveal payroll details'}</button>
    </div>
    {error&&<div className="error">{error}</div>}
    {visible&&<div className="admin-payroll-detail-grid">
      {details? <>
        {row('Legal name',details.legalName)}{row('SIN',details.sin)}{row('Payment method',details.paymentMethod)}{row('Tax province',details.taxProvince)}
        {row('Home address',[details.addressLine1,details.addressLine2,details.city,details.province,details.postalCode].filter(Boolean).join(', '))}
        {row('Bank / institution',details.bankName)}{row('Institution number',details.institutionNumber)}{row('Transit number',details.transitNumber)}{row('Account number',details.accountNumber)}{row('Account type',details.accountType)}
      </>:<div className="employee-soft-empty"><AlertTriangle/><span><b>No payroll profile submitted</b><small>The employee needs to complete Payroll & direct deposit from their profile.</small></span></div>}
    </div>}
  </section>;
}

function fmtDateTime(value, fallback = 'Not recorded') {
  if (!value) return fallback;
  return new Date(value).toLocaleString('en-CA', {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'
  });
}

export default function EmployeeProfile() {
  const { id } = useParams();
  const { user: me } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get(`/people/profile/${id}`)
      .then((response) => setData(response.data))
      .catch((err) => setError(err.response?.data?.message || 'Could not load employee.'));
  }, [id]);

  if (error) return <div className="content-page"><div className="error">{error}</div></div>;
  if (!data) return <div className="section-loader">Opening employee profile…</div>;

  const user = data.user;
  const summary = data.workSummary || {};
  const kpis = data.kpiSummary || {};
  const goalItems = data.canViewWorkHistory ? (data.kpis || []).slice(0, 4) : [];
  const completion = summary.total ? Math.round(((summary.completed || 0) / summary.total) * 100) : 0;
  const initials = user.name.split(' ').filter(Boolean).map((x) => x[0]).slice(0, 2).join('');

  async function message() {
    try {
      const response = await api.post('/messages/direct', { userId: user._id });
      navigate(`/messages/${response.data.conversation._id}`);
    } catch (err) {
      setError(err.response?.data?.message || 'Could not start conversation.');
    }
  }

  return <div className="content-page employee-profile-page">
    <Link className="system-back" to="/people"><ArrowLeft />People</Link>

    <header className="employee-profile-hero">
      <div className="employee-profile-avatar">
        {user.avatarUrl ? <img src={user.avatarUrl} alt={user.name} /> : <span>{initials}</span>}
      </div>
      <div className="employee-profile-copy">
        <span className="section-label">EMPLOYEE OVERVIEW</span>
        <h1>{user.name}</h1>
        <p>{user.title || user.role} · {user.team?.name || user.department}</p>
        <div className="profile-tags">
          <span><IdCard />{user.employeeId || 'ID pending'}</span>
          <span><Mail />{user.email}</span>
          <span><MapPin />{user.location || 'Not set'}</span>
          {data.payrollProfileStatus&&<span className={data.payrollProfileStatus.completionStatus==='Complete'?'payroll-ready-tag':'payroll-missing-tag'}><Landmark />Payroll {data.payrollProfileStatus.completionStatus==='Complete'?'complete':`missing ${data.payrollProfileStatus.missingCount}`}</span>}
        </div>
      </div>
      <div className="employee-profile-actions">
        {String(user._id) !== String(me._id) && me.role !== 'Auditor' && <button className="primary-btn" onClick={message}><MessageSquareMore />Message</button>}
        <Link className="secondary-btn" to={`/performance/${user._id}`}><Target />Performance</Link>
      </div>
    </header>

    <section className="employee-overview-metrics">
      <article><span><BriefcaseBusiness />Employment</span><strong>{user.employmentStatus || (user.active ? 'Active' : 'Inactive')}</strong><small>{user.employmentType || 'Employment type not set'}</small></article>
      <article><span><CalendarDays />Joined</span><strong>{fmtDate(user.startDate, 'Not recorded')}</strong><small>{user.department || 'Department not set'}</small></article>
      <article><span><Network />Team</span><strong>{user.team?.name || 'Unassigned'}</strong><small>{user.manager?.name ? `Reports to ${user.manager.name}` : 'No reporting manager'}</small></article>
      {data.canViewWorkHistory
        ? <article><span><Clock3 />Current work</span><strong>{summary.active || 0}</strong><small>{summary.overdue ? `${summary.overdue} overdue` : `${completion}% completion rate`}</small></article>
        : <article><span><ShieldCheck />Work access</span><strong>Private</strong><small>Restricted by organization scope</small></article>}
    </section>

    <section className="employee-overview-board">
      <article className="panel employee-role-card">
        <div className="panel-title">
          <div><span className="section-label">ROLE & ORGANIZATION</span><h2>Where this employee fits</h2></div>
          <span className={`employee-state ${user.active ? 'active' : 'inactive'}`}>{user.active ? 'Active' : 'Inactive'}</span>
        </div>
        <div className="employee-role-grid">
          <div><span>Title</span><strong>{user.title || 'Team Member'}</strong></div>
          <div><span>Access role</span><strong>{user.role}</strong></div>
          <div><span>Department</span><strong>{user.department || 'Unassigned'}</strong></div>
          <div><span>Team</span><strong>{user.team?.name || 'Unassigned'}</strong></div>
          <div><span>Reports to</span><strong>{user.manager?.name || 'No manager assigned'}</strong></div>
          <div><span>Employee ID</span><strong>{user.employeeId || 'Pending'}</strong></div>
        </div>
      </article>

      <article className="panel employee-contact-card">
        <span className="section-label">WORK CONTEXT</span>
        <h2>Contact & access</h2>
        <div className="employee-contact-list">
          <div><Mail /><span><b>{user.email}</b><small>Company email</small></span></div>
          <div><Phone /><span><b>{user.phone || 'Not provided'}</b><small>Phone</small></span></div>
          <div><MapPin /><span><b>{user.location || 'Not set'}</b><small>Work location</small></span></div>
          <div><TimerReset /><span><b>{user.timezone || 'America/Toronto'}</b><small>Timezone</small></span></div>
          <div><KeyRound /><span><b>{fmtDateTime(user.lastLoginAt)}</b><small>Last login</small></span></div>
        </div>
      </article>
    </section>

    {me.role==='Admin'&&<AdminPayrollProfile employeeId={user._id} status={data.payrollProfileStatus}/>}

    <section className="employee-system-grid">
      <article className="panel employee-about">
        <span className="section-label">PROFESSIONAL CONTEXT</span>
        <h2>Profile & capabilities</h2>
        <p>{user.bio || `${user.name} is currently part of ${user.team?.name || user.department || 'the organization'} as ${user.title || user.role}. Add a profile bio to capture specialties, responsibilities, and working context.`}</p>

        <div className="employee-facts">
          <div><BriefcaseBusiness /><span><b>{user.employmentType || 'Full-time'}</b><small>Employment type</small></span></div>
          <div><Network /><span><b>{user.team?.name || user.department || 'Unassigned'}</b><small>Team / department</small></span></div>
          <div><UserRound /><span><b>{user.manager?.name || 'No manager assigned'}</b><small>Reporting manager</small></span></div>
          <div><CalendarDays /><span><b>{fmtDate(user.startDate, 'Not recorded')}</b><small>Start date</small></span></div>
        </div>

        <span className="section-label employee-skills-label">CAPABILITIES</span>
        {user.skills?.length > 0
          ? <div className="skill-cloud">{user.skills.map((skill) => <span key={skill}>{skill}</span>)}</div>
          : <div className="employee-soft-empty"><Target /><span><b>No skills listed</b><small>Skills can be added from the employee profile settings.</small></span></div>}

        {user.githubUrl && <a className="github-profile-link" href={user.githubUrl} target="_blank" rel="noreferrer"><Github />GitHub profile <ArrowUpRight /></a>}
      </article>

      <article className="panel employee-work-panel">
        <div className="panel-title">
          <div><span className="section-label">DELIVERY OVERVIEW</span><h2>Current contribution</h2></div>
          {data.canViewWorkHistory && <span className="work-count">{summary.active || 0} active</span>}
        </div>

        {data.canViewWorkHistory ? <>
          <div className="employee-delivery-summary">
            <div><strong>{summary.total || 0}</strong><span>Assigned</span></div>
            <div><strong>{summary.completed || 0}</strong><span>Completed</span></div>
            <div><strong>{summary.overdue || 0}</strong><span>Overdue</span></div>
            <div><strong>{kpis.onTrack || 0}</strong><span>KPIs on track</span></div>
          </div>
          <div className="connected-work-list">
            {(data.recentWork || []).slice(0, 5).map((task) => <Link to={`/work/${task._id}`} key={task._id}>
              <span className={`status-dot ${String(task.status || '').toLowerCase().replaceAll(' ', '-')}`} />
              <div><b>{task.title}</b><small>{task.project?.code || 'PROJECT'} · {task.status}</small></div>
              <ArrowUpRight />
            </Link>)}
            {!(data.recentWork || []).length && <div className="employee-contained-empty"><CheckCircle2 /><span><b>No active assignments</b><small>New project work will appear here automatically when assigned.</small></span></div>}
          </div>
        </> : <div className="private-work-history"><ShieldCheck /><h3>Private delivery history</h3><p>Work history is visible only to the employee, Admin, and the employee's Project Manager.</p></div>}
      </article>
    </section>

    <section className="employee-secondary-grid">
      <article className="panel employee-goals-panel">
        <div className="panel-title"><div><span className="section-label">GOALS & EXPECTATIONS</span><h2>Performance focus</h2></div>{data.canViewWorkHistory && <Link to={`/performance/${user._id}`}>View performance <ArrowUpRight /></Link>}</div>
        {data.canViewWorkHistory ? <div className="employee-goal-list">
          {goalItems.map((goal) => {
            const target = Number(goal.target) || 0;
            const actual = Number(goal.actual) || 0;
            const pct = target > 0 ? Math.min(100, Math.round((actual / target) * 100)) : 0;
            return <div className="employee-goal-row" key={goal._id}>
              <div><b>{goal.objective || goal.name}</b><small>{goal.project?.name || goal.scope || 'Individual'} · {goal.status || 'Active'}</small></div>
              <div className="employee-goal-progress"><span><i style={{ width: `${pct}%` }} /></span><strong>{pct}%</strong></div>
            </div>;
          })}
          {!goalItems.length && <div className="employee-contained-empty"><Target /><span><b>No goals assigned yet</b><small>Goals created through Performance will appear here automatically.</small></span></div>}
        </div> : <div className="private-work-history compact"><ShieldCheck /><h3>Performance details restricted</h3><p>Goal and KPI visibility follows employee performance permissions.</p></div>}
      </article>

      <article className="panel employee-lifecycle-panel">
        <span className="section-label">EMPLOYMENT LIFECYCLE</span>
        <h2>Employee timeline</h2>
        <div className="employee-timeline">
          <div className="complete"><i /><span><b>Employee profile created</b><small>{fmtDate(user.createdAt)}</small></span></div>
          <div className={user.startDate ? 'complete' : ''}><i /><span><b>Joined Xynysys</b><small>{fmtDate(user.startDate, 'Start date not recorded')}</small></span></div>
          <div className={user.active ? 'current' : 'complete'}><i /><span><b>{user.title || user.role}</b><small>{user.department || 'Organization'} · {user.employmentStatus || 'Active'}</small></span></div>
        </div>
      </article>
    </section>
  </div>;
}
