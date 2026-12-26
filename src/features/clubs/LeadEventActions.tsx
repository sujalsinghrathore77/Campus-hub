import { Ellipsis } from "lucide-react";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { InlineError, TextActionForm, type Show } from "../../components/communityUI";
import { Button } from "../../components/ui";
import type { EventPost } from "../../data/models";
import { community } from "../../services/communityService";
import { acceptsRegistrations, eventEnded } from "../events/eventQueries";

export const leadEventFilters = ["All","Published","Drafts","Closed","Archived"] as const;

export function leadEventBucket(event: EventPost, now: number) {
  const details=event.details;
  if (details.draftDeletedAt) return null;
  if (details.leadArchivedAt || details.status==="archived") return "Archived";
  if (details.status==="draft") return "Drafts";
  if (details.status==="cancelled" || eventEnded(event,now)) return "Closed";
  return "Published";
}

export function matchesLeadEvent(event: EventPost, filter: string, now: number) {
  const bucket=leadEventBucket(event,now);
  return filter==="All" ? bucket!==null && bucket!=="Archived" : bucket===filter;
}

export function LeadEventActions({event,now,show}: {event:EventPost;now:number;show:Show}) {
  const bucket=leadEventBucket(event,now);
  const announcement=!acceptsRegistrations(event.details);
  const registration=announcement?"Add registration":"Manage registration";
  const post="/club/posts/"+encodeURIComponent(event.id);
  const details="/events/"+encodeURIComponent(event.id);
  const close=()=>show(null);
  function confirm(action:"delete-draft"|"archive") {
    const deleting=action==="delete-draft";
    const label=deleting?"Delete draft":"Archive event";
    show({title:label+"?",sheet:true,dismissLabel:"Keep event",body:<EventConfirmation label={label}
      description={deleting
        ? event.details.linkedBookingId ? "This removes the draft. Its approved venue booking and audit history stay intact." : "This removes the unpublished draft from your club’s events."
        : "This moves the event to Archived for club leads. Student history and participant records stay intact."}
      submit={async()=>{await community.lifecycle(event.id,action,deleting ? String(event.details.revision) : "");close();}}/>});
  }
  function cancel() {
    show({title:announcement?"Withdraw announcement?":"Cancel event?",sheet:true,dismissLabel:announcement?"Keep announcement":"Keep event",body:<>
      {!announcement && <p>Registered and waitlisted students keep their records and receive an in-app cancellation notice.</p>}
      <TextActionForm label="Cancellation reason" min={5} max={500} submitLabel={announcement?"Confirm withdrawal":"Confirm event cancellation"}
        onSubmit={async reason=>{await community.lifecycle(event.id,"cancel",reason);close();}}/>
    </>});
  }
  return <button type="button" className="icon-button lead-event-more" onClick={()=>show({
    title:event.title,sheet:true,body:<div className="lead-event-actions">
      {bucket==="Drafts" ? <>
        <Link to={post+"/edit"} onClick={close}>Edit</Link>
        <Link to={post+"/edit?registration=1"} onClick={close}>{registration}</Link>
        <Link to={details+"?preview=1"} onClick={close}>Preview</Link>
        <button className="danger-text" onClick={()=>confirm("delete-draft")}>Delete draft</button>
      </> : bucket==="Published" ? <>
        <Link to={post} onClick={close}>{announcement?"Manage announcement":"Manage event"}</Link>
        <Link to={post+"/edit"} onClick={close}>Edit post</Link>
        <Link to={post+"/edit?registration=1"} onClick={close}>{registration}</Link>
        <button className="danger-text" onClick={cancel}>{announcement?"Withdraw announcement":"Cancel event"}</button>
      </> : <>
        <Link to={details+"?view=lead"} onClick={close}>View event</Link>
        {!announcement && <Link to={post+"?view=participants"} onClick={close}>View participants</Link>}
        {bucket==="Closed" && <button onClick={()=>confirm("archive")}>Archive event</button>}
      </>}
    </div>,
  })} aria-label={"Actions for "+event.title} aria-haspopup="dialog"><Ellipsis size={20} aria-hidden="true"/></button>;
}

function EventConfirmation({label,description,submit}:{label:string;description:string;submit:()=>Promise<void>}) {
  const lock=useRef(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  return <div className="lead-event-actions">
    <p>{description}</p>
    <InlineError error={error}/>
    <Button className="full" disabled={busy} onClick={async()=>{
      if (lock.current) return;
      lock.current=true;
      setBusy(true);
      setError("");
      try {await submit();}
      catch (err) {setError((err as Error).message);}
      finally {lock.current=false;setBusy(false);}
    }}>{label}</Button>
  </div>;
}
