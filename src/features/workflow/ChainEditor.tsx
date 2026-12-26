import {ArrowUp,ArrowDown,Plus} from "lucide-react";
import {useState,type ReactNode} from "react";
import {Link} from "react-router-dom";
import {Badge,Card} from "../../components/ui";
import {useWorkflow,freshKey,ist} from "./WorkflowScreens";
import {bookingReviewers,bookingRouteWarning,missingBookingReviewers,type WorkflowVenue} from "../../services/workflow/engine";
import type {ApprovalStep,StaffRole} from "../../services/contracts/staff";
import {sharedMode} from "../../services/shared/runtime";
export function ChainEditor({standalone=false}:{standalone?:boolean}={}){
  const{view}=useWorkflow(),[venueId,setVenue]=useState(standalone?new URLSearchParams(location.search).get("venue")??"":"");
  if(!view)return null;
  if(view.actor.role!=="super-admin")return <p className="workflow-body" role="alert">Only the assigned super admin can edit chains.</p>;
  const v=view.venues.find(v=>v.id===venueId)??view.venues[0];
  if(!v)return <p className="workflow-body">No college venues are configured.</p>;
  return <div className="resource-layout">
    {!standalone&&<aside className="resource-sidebar"><strong><i className="staff-brand-dot"/>CampusEvent</strong><p>Super admin</p><span className="selected">Approval chains</span><Link to={sharedMode?"/":"/workspace"}>Return to workspace</Link></aside>}
    <div className="workflow-body">
      <ChainForm key={v.id+"-"+v.version} venue={v} configure={standalone && sharedMode} selector={<label className="staff-venue-select">Venue approval chain<select value={v.id} onChange={e=>setVenue(e.target.value)}>{view.venues.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label>}/>
      <Card className="workflow-card"><h2>Requests keep their original chain</h2>{view.requests.filter(b=>b.venueId===v.id).map(b=><p key={b.id}>{standalone?<strong>{b.eventName}</strong>:<Link to={"/workflow/requests/"+b.id}>{b.eventName}</Link>} · submitted {ist(b.createdAt)} · chain v{b.chainVersion}: {b.chain.map(x=>x.label).join(" → ")}</p>)}</Card>
      <Card className="workflow-card"><h2>Configuration audit</h2>{view.audit.filter(a=>a.requestId===v.id&&a.action==="chain").map(a=><p key={a.id}>{ist(a.occurredAt)} · {view.reviewers.find(r=>r.id===a.actorId)?.name??a.actorId} · {a.reason}</p>)}</Card>
    </div>
  </div>;
}
function ChainForm({venue,selector,configure}:{venue:WorkflowVenue;selector:ReactNode;configure:boolean}){
  const{view,run,busy,error}=useWorkflow();
  const[steps,setSteps]=useState<ApprovalStep[]>(structuredClone(venue.steps)),[preview,setPreview]=useState(false);
  function move(index:number,delta:number){const next=[...steps];[next[index],next[index+delta]]=[next[index+delta],next[index]];setSteps(next);setPreview(false);}
  function add(role:StaffRole){setSteps([...steps,{id:role,role,label:role==="faculty"?"Faculty coordinator":role==="hod"?"HOD":venue.id==="main-auditorium"?"Resource admin":"Block in-charge",position:steps.length}]);setPreview(false);}
  if(!view)return null;
  function setReviewer(id:string,reviewerId:string) {
    setSteps(old=>old.map(step=>{
      if(step.id!==id) return step;
      const {reviewerId:_previous,...role}=step;
      return reviewerId ? {...role,reviewerId} : role;
    }));
    setPreview(false);
  }
  const missing=configure ? missingBookingReviewers(view.reviewers,{...venue,steps},"") : [];
  return <Card className="workflow-card">
    <div className="staff-chain-heading"><h2>Approval chain</h2>{selector}</div><div className="workflow-card-top"><h3>Ordered approval chain</h3><Badge>Version {venue.version}</Badge></div>
    <ol className="chain-editor-list">{steps.map((s,i)=><li key={s.id}><strong><span className="staff-step-number">{i+1}</span>{s.label}</strong><div className="workflow-actions">
      <button className="button secondary" disabled={i===0||busy} onClick={()=>move(i,-1)} aria-label={"Move "+s.label+" up"}><ArrowUp size={16}/></button>
      <button className="button secondary" disabled={i===steps.length-1||busy} onClick={()=>move(i,1)} aria-label={"Move "+s.label+" down"}><ArrowDown size={16}/></button>
      <button className="button secondary" disabled={busy} onClick={()=>{setSteps(steps.filter((_,n)=>n!==i));setPreview(false);}} aria-label={"Remove "+s.label}>Remove</button>
    </div>{configure && <label className="staff-venue-select">Reviewer for {s.label}
      <select value={s.reviewerId??""} onChange={e=>setReviewer(s.id,e.target.value)} disabled={busy}>
        <option value="">{s.role==="faculty"?"Use the club’s coordinator or an eligible faculty member":"Use an eligible reviewer for this venue"}</option>
        {s.reviewerId && !bookingReviewers(view.reviewers,venue,"",s.role).some(person=>person.id===s.reviewerId) &&
          <option value={s.reviewerId}>Previously selected reviewer is no longer eligible</option>}
        {bookingReviewers(view.reviewers,venue,"",s.role).map(person=><option key={person.id} value={person.id}>{person.name}</option>)}
      </select></label>}</li>)}</ol>
    <label className="staff-add-step"><span><Plus size={15}/> Add step</span><select aria-label="Add approval step" value="" onChange={e=>{if(e.target.value)add(e.target.value as StaffRole);}}><option value="">Choose a step…</option>{(["faculty","hod","resource-admin"] as const).filter(r=>!steps.some(s=>s.role===r)).map(r=><option key={r} value={r}>{r==="hod"?"HOD":r==="faculty"?"Faculty coordinator":"Resource admin / Block in-charge"}</option>)}</select></label>
    <p className="muted">Changes apply to new requests. No redeploy needed.</p>
    <p className="muted">Use Faculty, then HOD or the venue’s Resource admin / Block in-charge. Resource admin can follow HOD. Reviewers must be assigned.</p>
    {configure && !!missing.length && <p className="muted">{bookingRouteWarning(missing)} Add active reviewers with matching scopes in People.</p>}
    {configure && error && <p role="alert">{error}</p>}
    <button className="button secondary" onClick={()=>setPreview(true)}>Preview chain change</button>
    {preview&&<div className="demo-disclaimer"><strong>For new requests only:</strong><p>{steps.map(s=>s.label).join(" → ")||"No steps selected"}</p><p>Pending and confirmed requests keep their captured chain. Saving creates version {venue.version+1}.</p><button className="button full" disabled={busy} onClick={()=>void run({kind:"chain",key:freshKey(),venueId:venue.id,expectedVersion:venue.version,steps})}>Save new chain version</button></div>}
  </Card>;
}
