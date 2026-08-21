import React,{useState}from'react';
import{useAuth}from'../context/AuthContext';
import{ArrowUpRight,LockKeyhole,ShieldCheck,ScanLine}from'lucide-react';

export default function Login(){
  const{login}=useAuth();
  const[email,setEmail]=useState(''),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const submit=async e=>{
    e.preventDefault();setBusy(true);setError('');
    try{await login(email.trim(),password)}
    catch(err){setError(err.response?.data?.message||'Unable to sign in')}
    finally{setBusy(false)}
  };
  return <div className="login-screen">
    <div className="login-grid" aria-hidden="true"/><div className="login-noise" aria-hidden="true"/>
    <section className="login-stage">
      <div className="login-brand"><img src="/xynysys-corporation-logo.png" alt="Xynysys Corporation"/></div>
      <div className="login-hero-copy">
        <span className="eyebrow"><ScanLine/> INTERNAL OPERATING SYSTEM</span>
        <h1>Command every project.<br/><span>Prove every decision.</span></h1>
        <p>A private control plane for delivery, SDLC governance, risk, evidence and executive sign-off across Xynysys Corporation.</p>
      </div>
      <div className="login-assurance"><span><ShieldCheck/> Private workspace</span><span><LockKeyhole/> Role controlled</span><span className="signal"><i/> Production ready</span></div>
    </section>
    <aside className="login-panel">
      <div className="login-panel-top"><span>SECURE GATEWAY</span><b>01 / AUTH</b></div>
      <div className="auth-card">
        <div className="auth-heading"><small>AUTHORIZED PERSONNEL</small><h2>Enter Control.</h2><p>Use the company credentials configured for this environment.</p></div>
        <form onSubmit={submit} autoComplete="on">
          <label><span>WORK EMAIL</span><input value={email} onChange={e=>setEmail(e.target.value)} type="email" autoComplete="username" placeholder="name@xynysys.com" required/></label>
          <label><span>PASSWORD</span><input value={password} onChange={e=>setPassword(e.target.value)} type="password" autoComplete="current-password" placeholder="••••••••••••" required minLength="8"/></label>
          {error&&<div className="error">{error}</div>}
          <button className="primary-action" disabled={busy}><span>{busy?'Authenticating…':'Enter workspace'}</span><ArrowUpRight/></button>
        </form>
      </div>
      <div className="login-foot"><span>XYNYSYS // CONTROL</span><span>AUTHORIZED PERSONNEL ONLY</span></div>
    </aside>
  </div>
}
