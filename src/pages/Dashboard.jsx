import React,{useCallback,useEffect,useMemo,useState} from 'react';
import {Link,useNavigate} from 'react-router-dom';
import api from '../services/api';
import {
  ArrowUpRight,BriefcaseBusiness,TriangleAlert,CheckCircle2,Users,Activity,
  TrendingUp,ShieldCheck,CalendarDays,FolderKanban,RefreshCw,Clock3,
  ListChecks,MessageSquareMore,Target,Plus,AlertCircle,ChevronRight,LogIn,LogOut,Coffee,Check
} from 'lucide-react';
import {useAuth} from '../context/AuthContext';

const norm=(values=[])=>{
  if(!values.length)return [];
  const min=Math.min(...values),max=Math.max(...values),span=Math.max(1,max-min);
  return values.map(v=>18+((v-min)/span)*64);
};

function Sparkline({values=[],compact=false}){
  const n=norm(values.length?values:[0,0]);
  const pts=n.map((v,i)=>`${i*(100/Math.max(1,n.length-1))},${100-v}`).join(' ');
  return <svg className={`live-sparkline ${compact?'compact':''}`} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
  </svg>;
}

function AreaChart({rows=[],metric='openWork'}){
  const [hovered,setHovered]=useState(null);
  const values=rows.map(r=>Number(r[metric]||0));
  const normalized=norm(values);
  const points=normalized.map((v,i)=>({x:i*(100/Math.max(1,normalized.length-1)),y:100-v,value:values[i],row:rows[i]}));
  const line=points.map(p=>`${p.x},${p.y}`).join(' ');
  const area=points.length?`0,100 ${line} 100,100`:'';
  const active=hovered==null?null:points[hovered];
  const onMove=e=>{
    if(!points.length)return;
    const rect=e.currentTarget.getBoundingClientRect();
    const ratio=Math.max(0,Math.min(1,(e.clientX-rect.left)/Math.max(1,rect.width)));
    setHovered(Math.round(ratio*(points.length-1)));
  };
  return <div className="delivery-chart-live" onMouseLeave={()=>setHovered(null)}>
    <div className="chart-grid-lines"><i/><i/><i/><i/></div>
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="Live delivery activity trend" onMouseMove={onMove}>
      <defs><linearGradient id="dashArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8b5cf6" stopOpacity=".28"/><stop offset="1" stopColor="#8b5cf6" stopOpacity="0"/></linearGradient></defs>
      <polygon points={area} fill="url(#dashArea)"/>
      <polyline points={line} fill="none" stroke="#8b5cf6" strokeWidth="1.35" vectorEffect="non-scaling-stroke"/>
      {points.map((p,i)=><circle className="chart-data-point" key={i} cx={p.x} cy={p.y} r={hovered===i?1.8:.8} fill={hovered===i?'#fff':'#a78bfa'} opacity={hovered==null?.72:1}/>) }
      {active&&<><line className="chart-hover-line" x1={active.x} x2={active.x} y1="0" y2="100"/><circle className="chart-hover-dot" cx={active.x} cy={active.y} r="2.1"/></>}
    </svg>
    {active&&<div className="chart-tooltip" style={{left:`${active.x}%`}}><strong>{active.value}</strong><span>Open work</span><small>{active.row?.label||'Current point'}</small></div>}
    <div className="chart-axis"><span>{rows[0]?.label||'—'}</span><span>{rows.at(-1)?.label||'—'}</span></div>
  </div>;
}

function MetricCard({label,value,sub,icon:Icon,values=[],tone='violet',suffix=''}){
  return <article className={`cms-metric-card tone-${tone}`}>
    <div className="cms-card-head"><span>{label}</span><span className="metric-icon"><Icon/></span></div>
    <div className="metric-main"><strong>{value}{suffix}</strong></div>
    <div className="metric-foot"><span>{sub}</span>{values.length>1&&<Sparkline values={values} compact/>}</div>
  </article>;
}

const clockDuration=m=>`${Math.floor((m||0)/60)}h ${String((m||0)%60).padStart(2,'0')}m`;
function OverviewClockWidget({attendance,onReload,readOnly=false}){const[,tick]=useState(0),current=attendance?.current;useEffect(()=>{if(!current)return;const id=setInterval(()=>tick(x=>x+1),1000);return()=>clearInterval(id)},[current]);const activeActivity=current?.activities?.find(a=>!a.endedAt),legacyBreak=current?.breaks?.find(b=>!b.endedAt),activeBreak=activeActivity||legacyBreak,elapsed=current?Math.max(0,Math.floor((Date.now()-new Date(current.clockIn).getTime())/60000)):0;async function act(url,body={}){await api.post(url,body);await onReload()}return <article className={`overview-clock-widget ${current?'is-live':''}`}><div className="overview-clock-copy"><span className="section-label">TIME & ATTENDANCE</span><div className="overview-clock-state"><i/><b>{current?(activeActivity?`${activeActivity.code} · ${activeActivity.type}`:activeBreak?'On break':'Clocked in'):'Clocked out'}</b></div><strong>{current?clockDuration(elapsed):'Ready to start'}</strong><small>{current?`Shift started ${new Date(current.clockIn).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}`:'Clock in when your workday begins.'}</small></div><div className="overview-clock-actions">{!readOnly&&!current&&<button className="primary-btn" onClick={()=>act('/attendance/clock-in')}><LogIn/>Clock in</button>}{!readOnly&&current&&!activeBreak&&<button className="secondary-btn" onClick={()=>act('/attendance/activity/start',{type:'Break',code:'BRK-P'})}><Coffee/>BRK</button>}{!readOnly&&current&&activeBreak&&<button className="primary-btn" onClick={()=>act(activeActivity?'/attendance/activity/end':'/attendance/break/end')}><Check/>End {activeActivity?.code||'break'}</button>}{!readOnly&&current&&<button className="secondary-btn danger-btn" onClick={()=>act('/attendance/clock-out')}><LogOut/>Clock out</button>}<Link className="overview-timesheet-link" to="/attendance?tab=timesheet">Timesheet <ArrowUpRight/></Link><Link className="overview-timesheet-link" to="/attendance?tab=leave">Time off <CalendarDays/></Link></div></article>}

const relativeTime=(date)=>{
  const diff=Math.max(0,Date.now()-new Date(date).getTime());
  const mins=Math.floor(diff/60000); if(mins<1)return'just now'; if(mins<60)return`${mins}m ago`;
  const hrs=Math.floor(mins/60); if(hrs<24)return`${hrs}h ago`;
  const days=Math.floor(hrs/24); return`${days}d ago`;
};

export default function Dashboard(){
  const {user}=useAuth(); const nav=useNavigate();
  const [d,setD]=useState(null); const [me,setMe]=useState(null); const [attendance,setAttendance]=useState(null); const [days,setDays]=useState(7); const [syncing,setSyncing]=useState(false);

  const load=useCallback(async(silent=false)=>{
    if(!silent)setSyncing(true);
    try{
      const [a,b,c]=await Promise.all([api.get(`/dashboard?days=${days}`),api.get('/people/me'),api.get('/attendance/me')]);
      setD(a.data);setMe(b.data);setAttendance(c.data);
    }finally{setSyncing(false)}
  },[days]);

  useEffect(()=>{load();const id=setInterval(()=>load(true),15000);return()=>clearInterval(id)},[load]);
  useEffect(()=>{const refresh=()=>load(true);window.addEventListener('focus',refresh);return()=>window.removeEventListener('focus',refresh)},[load]);

  if(!d||!me)return <div className="section-loader">Loading your operating picture…</div>;
  const executive=['Admin','Project Manager','Auditor'].includes(user.role);
  if(!executive)return <EmployeeDashboard me={me} attendance={attendance} reloadAttendance={()=>load(true)}/>;

  const greeting=new Date().getHours()<12?'Good morning':new Date().getHours()<17?'Good afternoon':'Good evening';
  const trends=d.trends||[];
  const latest=trends.at(-1)||{};
  const previous=trends.at(-2)||latest;
  const delta=(key)=>Number(latest[key]||0)-Number(previous[key]||0);
  const openTrend=trends.map(x=>x.openWork||0), healthTrend=trends.map(x=>x.portfolioHealth||0), governanceTrend=trends.map(x=>x.governance||0), riskTrend=trends.map(x=>x.priorityRisk||0), doneTrend=trends.map(x=>x.done||0);
  const attention=d.attention||[];
  const activities=d.activities||[];
  const upcoming=d.upcoming||[];

  return <div className="dash-page cms-dashboard-scale">
    <section className="cms-overview-head">
      <div><span className="section-label">COMPANY OPERATING PICTURE</span><h1>{greeting}, {user.name.split(' ')[0]}.</h1><p>The whole company, without the noise. Delivery, people, risk and governance—connected into one executive signal.</p></div>
      <div className="overview-head-actions">
        <div className="live-state"><i/><span>Live workspace</span><small>{syncing?'Syncing…':`Updated ${relativeTime(d.generatedAt)}`}</small></div>
        <button className="icon-refresh" onClick={()=>load()} title="Refresh dashboard"><RefreshCw className={syncing?'spin':''}/></button>
      </div>
    </section>

    <OverviewClockWidget attendance={attendance} onReload={()=>load(true)} readOnly={user.role==='Auditor'}/>

    <section className="cms-metric-grid">
      <MetricCard label="Portfolio Health" value={d.health} suffix="%" sub={`${d.counts.projects} active initiatives`} icon={Activity} values={healthTrend}/>
      <MetricCard label="Open Work" value={d.counts.openTasks} sub={`${delta('openWork')>0?'+':''}${delta('openWork')} vs prior day`} icon={BriefcaseBusiness} values={openTrend}/>
      <MetricCard label="Governance" value={d.counts.signoffs} sub={`${delta('governance')>=0?'+':''}${delta('governance')} approvals`} icon={ShieldCheck} values={governanceTrend} tone="green"/>
      <MetricCard label="Priority Risk" value={d.counts.highRisks} sub={d.counts.highRisks?'Needs review':'Within tolerance'} icon={TriangleAlert} values={riskTrend} tone={d.counts.highRisks?'amber':'green'}/>
      <MetricCard label="Delivery Velocity" value={d.deliveryVelocity} suffix="%" sub={`${d.counts.completedTasks} completed`} icon={TrendingUp} values={doneTrend}/>
    </section>

    <section className="cms-activity-row">
      <article className="cms-dashboard-card delivery-activity-card">
        <div className="cms-panel-head"><div><h2>Delivery Activity</h2><span>Live project execution signal</span></div><div className="range-switch">{[7,30,90].map(x=><button key={x} onClick={()=>setDays(x)} className={days===x?'active':''}>{x}D</button>)}</div></div>
        <div className="activity-summary"><strong>{d.counts.openTasks}</strong><span>Total open work</span><em className={delta('openWork')<=0?'positive':'negative'}>{delta('openWork')>0?'+':''}{delta('openWork')} today</em></div>
        <AreaChart rows={trends} metric="openWork"/>
      </article>
      <article className="cms-dashboard-card attention-card">
        <div className="cms-panel-head"><div><h2>Needs Your Attention</h2><span>Live exceptions from delivery</span></div><Link to="/my-work">View work <ArrowUpRight/></Link></div>
        <div className="attention-list">{attention.length?attention.slice(0,4).map((a,i)=><Link key={`${a.type}-${i}`} to={a.href||'/projects'} className={`attention-item ${a.severity||''}`}><span className="attention-symbol">{a.type==='risk'?<TriangleAlert/>:<AlertCircle/>}</span><span><b>{a.title}</b><small>{a.detail}</small></span><ChevronRight/></Link>):<div className="attention-empty"><CheckCircle2/><b>Everything is within tolerance.</b><span>No blocked, overdue, or priority-risk items right now.</span></div>}</div>
      </article>
    </section>

    <section className="cms-three-grid">
      <article className="cms-dashboard-card recent-live-card"><div className="cms-panel-head"><div><h2>Recent Activity</h2><span>Latest project movement</span></div><Link to="/projects">View all</Link></div><div className="compact-feed">{activities.length?activities.slice(0,4).map(a=><Link to={a.project?`/projects/${a.project._id}`:'/projects'} key={a._id}><span className="feed-dot"/><span><b>{a.action}</b><small>{a.project?.name||'Xynysys'} · {a.actor?.name||'System'}</small></span><time>{relativeTime(a.createdAt)}</time></Link>):<span className="empty-line">No recent project activity.</span>}</div></article>
      <article className="cms-dashboard-card upcoming-live-card"><div className="cms-panel-head"><div><h2>Upcoming</h2><span>Next 30 days</span></div><Link to="/calendar">View calendar</Link></div><div className="compact-upcoming">{upcoming.length?upcoming.slice(0,4).map(e=>{const dt=new Date(e.startAt);return <Link to="/calendar" key={e._id}><span className="mini-date"><small>{dt.toLocaleDateString(undefined,{month:'short'}).toUpperCase()}</small><b>{dt.getDate()}</b></span><span><b>{e.title}</b><small>{dt.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'})}{e.project?` · ${e.project.code}`:''}</small></span></Link>}):<span className="empty-line">No upcoming events.</span>}</div></article>
      <article className="cms-dashboard-card command-center-card"><div className="cms-panel-head"><div><h2>Command Center</h2><span>Common actions</span></div></div><div className="command-shortcuts"><button onClick={()=>nav('/projects')}><Plus/><span><b>New project</b><small>Create an initiative</small></span></button><button onClick={()=>nav('/my-work')}><ListChecks/><span><b>My work</b><small>Execution queue</small></span></button><button onClick={()=>nav('/calendar')}><CalendarDays/><span><b>Calendar</b><small>Dates & meetings</small></span></button><button onClick={()=>nav('/messages')}><MessageSquareMore/><span><b>Messages</b><small>Team communication</small></span></button></div></article>
    </section>

    <section className="cms-dashboard-card portfolio-strip-card"><div className="cms-panel-head"><div><h2>Portfolio Pulse</h2><span>Live progress across active initiatives</span></div><Link to="/projects">Open portfolio <ArrowUpRight/></Link></div><div className="portfolio-lines compact">{d.projects.slice(0,5).map(p=><Link key={p._id} to={`/projects/${p._id}`}><span className="project-code">{p.code||'INIT'}</span><div><b>{p.name}</b><small>{p.owner?.name||'Unassigned'} · {p.status}</small></div><div className="line-progress"><i style={{width:`${p.progress||0}%`}}/></div><strong>{p.progress||0}%</strong></Link>)}</div></section>
  </div>;
}

function EmployeeDashboard({me,attendance,reloadAttendance}){
  const {user}=useAuth();const k=me.kpis||[];const avg=k.length?Math.round(k.reduce((a,x)=>a+Math.min(100,x.actual/Math.max(x.target,1)*100),0)/k.length):0;
  return <div className="employee-simple-dashboard"><section className="page-heading"><div><span className="section-label">YOUR WORKSPACE</span><h1>Work with clarity.</h1><p>Priorities, progress and performance in one clear workspace.</p></div></section><OverviewClockWidget attendance={attendance} onReload={reloadAttendance} readOnly={user.role==='Auditor'}/><section className="three-cards"><article><BriefcaseBusiness/><strong>{me.summary.active}</strong><span>Active assignments</span></article><article><CheckCircle2/><strong>{me.summary.done}</strong><span>Completed work</span></article><article><Target/><strong>{avg}%</strong><span>KPI attainment</span></article></section></div>;
}
