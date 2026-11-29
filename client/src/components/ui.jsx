import {useEffect,useId,useRef} from 'react';
import {Link,NavLink} from 'react-router-dom';
import {ArrowLeft,BookOpen,ChartNoAxesColumnIncreasing,CodeXml,LayoutGrid,LockKeyhole,LogOut,Settings,ShieldCheck,Sun,Moon,X} from 'lucide-react';
import {useTheme} from '../services/theme-state.js';

export function Brand(){
  return <Link className="cn-brand" to="/rooms" aria-label="CodeNest rooms"><span className="cn-brand-mark"><CodeXml size={19}/></span><span className="cn-brand-word">CodeNest</span></Link>;
}

export function Avatar({name='',index=0,online,className=''}){
  return <span className={`cn-avatar color-${index%3} ${online?'online':'offline'} ${className}`} title={online===undefined?name:`${name} · ${online?'online':'offline'}`}>{name?.charAt(0).toUpperCase()||'?'}{online!==undefined&&<i/>}</span>;
}

export function IconButton({children,className='',...props}){
  return <button type="button" className={`cn-icon-button ${className}`} {...props}>{children}</button>;
}

export function ThemeToggle({compact=false}){
  const [theme,setTheme]=useTheme(),next=theme==='dark'?'light':'dark';
  return <button className={`cn-theme-toggle ${compact?'compact':''}`} type="button" onClick={()=>setTheme(next)} aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`}>{theme==='dark'?<Sun size={15}/>:<Moon size={15}/>}{!compact&&<span>{next==='dark'?'Dark':'Light'}</span>}</button>;
}

export function Button({children,primary=false,className='',type='button',...props}){
  return <button type={type} className={`cn-button ${primary?'primary':''} ${className}`} {...props}>{children}</button>;
}

export function Alert({children,tone='error'}){
  return children?<div className={`cn-alert ${tone}`} role={tone==='error'?'alert':'status'}>{children}</div>:null;
}

export function StatusDot({state='idle'}){
  return <span className={`cn-status-dot ${state}`} aria-hidden="true"/>;
}

export function PageHeader({children}){
  return <header className="cn-page-header"><Brand/><div className="cn-page-header-actions">{children}<ThemeToggle compact/></div></header>;
}

export function Page({eyebrow,title,intro,children,back='/rooms',wide=false,actions}){
  return <><PageHeader>{back&&<Link className="cn-muted-link" to={back}><ArrowLeft size={14}/>{back==='/rooms'?'Back to rooms':'Back'}</Link>}{actions}</PageHeader><main className={`cn-page ${wide?'wide':''}`}><div className="cn-page-heading"><div><div className="cn-eyebrow">{eyebrow}</div><h1>{title}</h1>{intro&&<p className="cn-intro">{intro}</p>}</div>{actions&&<div className="cn-page-heading-actions">{actions}</div>}</div>{children}</main></>;
}

export function AppSidebar({active='rooms',user,onAccount,onLogout}){
  return <aside className="cn-app-sidebar"><Brand/><div className="cn-sidebar-workspace"><span className="cn-section-label">PERSONAL WORKSPACE</span><div className="cn-sidebar-profile"><Avatar name={user.name}/><div><strong>{user.name}</strong><span>Python learner</span></div></div></div><nav className="cn-sidebar-nav" aria-label="Main navigation"><NavLink to="/rooms" aria-label="Rooms" className={({isActive})=>isActive||active==='rooms'?'active':''}><LayoutGrid size={17}/><span>Rooms</span></NavLink><NavLink to="/progress" aria-label="Learning progress" className={({isActive})=>isActive||active==='progress'?'active':''}><ChartNoAxesColumnIncreasing size={17}/><span>Learning progress</span></NavLink><NavLink to="/privacy" aria-label="Privacy & data"><BookOpen size={17}/><span>Privacy & data</span></NavLink></nav><div className="cn-sidebar-spacer"/><div className="cn-sidebar-local"><span className="cn-sidebar-local-icon"><ShieldCheck size={17}/></span><div><strong>Private by design</strong><p>Invite-only rooms. Optional AI stays on your device.</p><Link to="/privacy">How CodeNest handles data</Link></div></div><div className="cn-sidebar-account"><button type="button" aria-label="Account settings" title="Account settings" onClick={onAccount}><Settings size={16}/><span>Account settings</span></button><button type="button" onClick={onLogout} aria-label="Sign out" title="Sign out"><LogOut size={16}/></button></div></aside>;
}

export function AppTopbar({title,children}){
  return <header className="cn-app-topbar"><div className="cn-app-breadcrumb"><LockKeyhole size={14}/><span>CodeNest</span><i>/</i><strong>{title}</strong></div><div className="cn-app-topbar-actions">{children}<ThemeToggle compact/></div></header>;
}

export function PrivacyNote(){
  return <p className="cn-privacy-note"><ShieldCheck size={13}/><Link to="/privacy">Invite-only rooms · Optional on-device AI · Privacy details</Link></p>;
}

export function Modal({title,eyebrow,children,onClose,wide=false,className=''}){
  const ref=useRef(),titleId=useId();
  useEffect(()=>{
    const dialog=ref.current,prior=document.activeElement;
    dialog.showModal();
    return()=>{dialog.close();prior?.focus?.();};
  },[]);
  return <dialog ref={ref} className={`cn-modal ${wide?'wide':''} ${className}`} aria-labelledby={titleId} onCancel={event=>{event.preventDefault();onClose();}} onClick={event=>{if(event.target===event.currentTarget)onClose();}}><div className="cn-modal-header"><div>{eyebrow&&<div className="cn-eyebrow">{eyebrow}</div>}<h2 id={titleId}>{title}</h2></div><IconButton className="cn-close" aria-label="Close dialog" title="Close" onClick={onClose}><X size={17}/></IconButton></div><div className="cn-modal-body">{children}</div></dialog>;
}

export function download(name,value,type='text/plain'){
  const url=URL.createObjectURL(new Blob([value],{type})),anchor=document.createElement('a');
  anchor.href=url;anchor.download=name;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
