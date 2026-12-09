import {sharedMode} from "../../services/shared/runtime";
import {useEffect,useRef,type ReactNode} from "react";
import {NavLink} from "react-router-dom";
import {CalendarDays,Clock3,Heart,House,ListFilter,UserRound,X} from "lucide-react";
export function StaffNavigation({role}:{role:string}){
  const lead=role==="lead",reviewer=role==="department-reviewer";
  const baseItems=lead?[{label:"Home",to:"/club",Icon:House},{label:"Bookings",to:"/workflow/bookings",Icon:CalendarDays},{label:"Volunteers",Icon:Heart},{label:"Club",to:"/club",Icon:UserRound}]:reviewer?[{label:"Lists",to:"/workspace/department-reviewer",Icon:ListFilter},{label:"Flagged",Icon:CalendarDays},{label:"Audit",Icon:Clock3},{label:"Profile",Icon:UserRound}]:[{label:"Queue",to:"/workflow/queue",Icon:ListFilter},{label:"Calendar",to:role==="resource-admin"?"/workflow/calendar":undefined,Icon:CalendarDays},{label:"History",to:"/workflow/queue/history",Icon:Clock3},{label:"Profile",Icon:UserRound}];
  const items=baseItems.map(x=>sharedMode&&x.label==="Profile"?{...x,to:"/profile"}:x);
  if(role==="super-admin")return null;
  return <nav className="bottom-nav staff-bottom-nav" aria-label="Staff navigation">{items.map(({label,to,Icon})=>to?<NavLink key={label} to={to} end className={({isActive})=>isActive?"active":""}><span><Icon size={20} strokeWidth={1.8}/></span>{label}</NavLink>:<button key={label} disabled title={`${label} is not available in this milestone`}><span><Icon size={20} strokeWidth={1.8}/></span>{label}</button>)}</nav>;
}
export function StaffSheet({title,children,close}:{title:string;children:ReactNode;close:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const before=document.activeElement as HTMLElement|null;const dialog=ref.current;dialog?.showModal();dialog?.querySelector<HTMLElement>("h2")?.focus();return()=>{dialog?.close();before?.focus();};},[]);
  return <dialog ref={ref} className="staff-sheet" aria-label={title} onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===e.currentTarget)close();}}><div className="staff-sheet-inner"><div className="sheet-grabber"/><button className="sheet-close" aria-label="Close sheet" onClick={close}><X size={18}/></button>{children}</div></dialog>;
}
export function ChainProgress({steps,current,status}:{steps:number;current:number;status:string}){return <div className="staff-chain-progress" role={sharedMode?"progressbar":undefined} aria-valuemin={sharedMode?0:undefined} aria-valuemax={sharedMode?steps:undefined} aria-valuenow={sharedMode?current:undefined} aria-label={`Approval progress: ${current} of ${steps} steps completed`} >{Array.from({length:steps},(_,i)=><span key={i} className={i<current?"done":i===current&&status==="pending"?"current":"waiting"}/>)}</div>;}
