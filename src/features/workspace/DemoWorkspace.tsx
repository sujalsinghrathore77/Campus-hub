import {StaffNavigation} from "../workflow/StaffChrome";
import { useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { InlineError, PageHeader } from "../../components/communityUI";
import { Badge, Card } from "../../components/ui";
import { demoWorkspace, isSimulatedRole, simulatedRoles, type DemoSession } from "../../services/demo/workspaceSession";
import { staffPreviews } from "../../services/demo/workspacePreviews";

export function DemoWorkspace() {
  const [session, setSession] = useState<DemoSession | null>(() => { try { return demoWorkspace.read(); } catch { return null; } });
  const [error, setError] = useState(session ? "" : "The simulated session could not be read. Saved data has not been reset.");
  const role = session?.role ?? "student";
  const preview = staffPreviews[role];
  const destination = role === "lead" ? "/club" : role === "student" || role === "member" ? "/" : role === "super-admin" ? "/workflow/chains" : role === "resource-admin" ? "/workflow/calendar" : ["faculty","hod"].includes(role) ? "/workflow/queue" : "/workspace/"+role;
  function select(value: string) {
    if (!isSimulatedRole(value)) return;
    try { setSession(demoWorkspace.select(value)); setError(""); } catch(e) { setError((e as Error).message); }
  }
  return <div className="community-page demo-workspace">
    <PageHeader title="Demo workspace" eyebrow="Explore CampusEvent" />
    <div className="demo-workspace-body">
      <p className="demo-disclaimer">Simulated roles · on this device only. Shared accounts and permissions are unchanged.</p>
      <Card className="role-selector-card">
        <label htmlFor="simulated-role">Simulated role</label>
        <select id="simulated-role" value={role} disabled={!session} onChange={e => select(e.target.value)}>
          {simulatedRoles.map(r => <option value={r.id} key={r.id}>{r.label}</option>)}
        </select>
        <InlineError error={error} />
        {error && <button className="button secondary" onClick={() => { try {setSession(demoWorkspace.read());setError("");}catch(e){setError((e as Error).message);} }}>Retry session</button>}
        <p className="muted">Your student registrations, applications and bookings stay saved when you switch.</p>
      </Card>
      <Card className="role-summary">
        <Badge>{preview ? "Booking role · local demo" : "Working local demo"}</Badge>
        <h2>{simulatedRoles.find(r => r.id === role)?.label}</h2>
        <p>{preview?.responsibility ?? (role === "lead" ? "Manage IEEE Student Branch’s demo posts as Isha. Create, edit and preview posts with the existing editor." : role === "member" ? "Explore the student app as Asha, an existing IEEE Student Branch member. Membership does not grant post editing." : "Explore the populated student app with your saved actions.")}</p>
        {session && role === "member" && <p className="muted">Club affiliation: {demoWorkspace.affiliations().map(m => m.clubName).join(", ") || "No recorded club membership"}</p>}
        {session && <Link className="button full link-button" to={destination}>{role === "lead" ? "Open club dashboard" : preview ? (role === "department-reviewer" ? "Open staff preview" : "Open booking workspace") : "Open student app"}</Link>}
      </Card>
      {preview && <p className="muted">Booking decisions update this device’s demo requests only. Attendance and credit remain deferred.</p>}
      <Link className="text-button" to="/" onClick={e => { try { demoWorkspace.select("student"); } catch(err) {e.preventDefault();setError((err as Error).message);} }}>Switch back to Student</Link>
    </div>
  </div>;
}
export function StaffPreview() {
  const { role } = useParams();
  if(["faculty","hod"].includes(role??""))return <Navigate to="/workflow/queue" replace/>;
  if(role==="resource-admin")return <Navigate to="/workflow/calendar" replace/>;
  if(role==="super-admin")return <Navigate to="/workflow/chains" replace/>;
  const preview = isSimulatedRole(role) ? staffPreviews[role] : undefined;
  if (!preview) return <div className="demo-workspace-body"><h1>Preview unavailable</h1><Link to="/workspace">Return to demo workspace</Link></div>;
  const label = simulatedRoles.find(r => r.id === role)?.label;
  return <div className="workflow-page staff-reviewer-preview">
    <header className="workflow-header"><div><Badge>{label}</Badge><h1>{preview.title}</h1><p className="muted">Illustrative sample · evidence not collected</p></div></header>
    <div className="demo-workspace-body">
      <p className="demo-disclaimer">Illustrative sample. No approval, verification or shared update can be made here.</p>
      <p className="muted">{preview.responsibility}</p>
      <Card className="role-summary">
        <Badge tone="amber">Sample request · not live data</Badge>
        <h2>{preview.title}</h2>
        <p>{preview.description}</p>
        <ol className="preview-chain">{preview.chain.map(step => <li key={step}>{step}</li>)}</ol>
        <p className="muted">{preview.next}</p>
      </Card>
      <Link className="button full link-button" to="/workspace">Return to workspace · switch role</Link>
    </div><StaffNavigation role="department-reviewer"/>
  </div>;
}
