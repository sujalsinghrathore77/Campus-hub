import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Badge, Card } from "../../components/ui";
import { PosterImage } from "../publishing/PosterImage";

type Header = { initials?: string; club: string; byline: string; status: string; muted?: boolean; shared?: boolean };
function ClubHeader({ initials, club, byline, status, muted, shared, volunteer }: Header & { volunteer?: boolean }) {
  const Heading = shared ? "strong" : "h3";
  return <div className="club-row">
    {initials && <div className={volunteer ? "avatar dark-lime" : "avatar"}>{initials}</div>}
    <div className="club-copy"><Heading>{club}</Heading><p className="muted">{byline}</p></div>
    <Badge tone={muted ? "neutral" : volunteer ? "dark-lime" : "indigo"}>{status}</Badge>
  </div>;
}

type CardProps = { id: string; title: string; header: Header; when: string; venue: string; action: ReactNode };
export function CompactEvent({ id,title,header,when,venue,action,going,poster,alt,studentPolish = false }: CardProps & { going?: number; poster?: string | null; alt?: string; studentPolish?: boolean }) {
  const navigate = useNavigate();
  return <Card className="event-card demo-feed-card">
    <ClubHeader {...header}/>
    <button className="event-poster" aria-label={'Open ' + title} onClick={() => navigate('/events/' + id)}>
      {poster ? <PosterImage id={poster} alt={alt || title}/> : <><span className="art-indigo"/><span className="art-lime"/><h2>{title}</h2></>}
    </button>
    <div className="event-footer"><div><strong>{when}</strong>{studentPolish ? <p className="muted student-compact-meta">
      <span title={venue}>{venue}</span>
      {going !== undefined && going > 0 && <span>{going} going</span>}
    </p> : <p className="muted">{going === undefined ? venue : <>{venue} · {going} going</>}</p>}</div>{action}</div>
  </Card>;
}

export function CompactCall({ id,title,header,when,venue,filled,total,credit,action,error }: CardProps & { filled: number; total: number; credit?: string; error?: string }) {
  return <Card className="recruit-card demo-feed-card">
    <ClubHeader {...header} volunteer/>
    <div className="detail-title"><h2><Link to={'/events/' + id}>{title}</Link></h2><p>{when} · {venue}</p></div>
    <div><div className="capacity-labels"><span>{filled} of {total} filled</span>{credit && <span>{credit}</span>}</div>
      <div className="capacity-bar" role="progressbar" aria-label="Volunteer places filled" aria-valuenow={filled} aria-valuemin={0} aria-valuemax={total}><span style={{width: Math.min(100, filled / total * 100) + '%'}}/></div>
    </div>{action}{error && <p role="alert" className="error">{error}</p>}
  </Card>;
}
