import {Contribution} from "../features/records/Screens";
import { useEffect, useState, lazy, Suspense } from "react";
import { Welcome } from "../features/workspace/Welcome";
import { CompleteProfile, SignIn } from "../features/account/SignIn";
const Profile = lazy(() =>
  import("../features/account/AccountScreens").then((m) => ({
    default: m.Profile,
  })),
);
const NotificationsCentre = lazy(() =>
  import("../features/account/AccountScreens").then((m) => ({
    default: m.NotificationsCentre,
  })),
);
const PublicAccountPage = lazy(() =>
  import("../features/account/AccountScreens").then((m) => ({
    default: m.PublicAccountPage,
  })),
);
import { BusyStatus } from "../components/BusyStatus";
import { VolunteerLead } from "../features/volunteering/RealVolunteering";
const WorkflowRoot = lazy(() =>
  import("../features/workflow/WorkflowScreens").then((m) => ({
    default: m.WorkflowRoot,
  })),
);
import { subscribeBookingRefresh } from "./bookingSubscriptions";
import {
  DemoWorkspace,
  StaffPreview,
} from "../features/workspace/DemoWorkspace";
import { StaffNavigation } from "../features/workflow/StaffChrome";
import { useMentees } from "../features/workflow/useMentees";
const StaffProfile=lazy(()=>import("../features/workflow/FacultyScreens").then(module=>({default:module.StaffProfile})));
import {demoWorkspace} from "../services/demo/workspaceSession";
import { sharedMode,session } from "../services/shared/runtime";
import { Link, Route, Routes, useLocation } from "react-router-dom";
import { DemoToolbar } from "../components/communityUI";
import { Modal, Navigation, type Overlay } from "../components/ui";
import type { DemoState } from "../data/models";
import { readState } from "../features/bookings/bookingService";
import {LeadWorkspace,LeadNav} from "../features/clubs/LeadWorkspace";
import {Attendance} from "../features/attendance/Attendance";
import {Navigate} from "react-router-dom";
import { ManageEvent } from "../features/clubs/ManageEvent";
import { EventDetail, HistoricalSample } from "../features/events/EventScreens";
import { StudentFeed } from "../features/feed/FeedScreen";
import {loadPostEditor,readyPostEditor} from "../features/publishing/loadPostEditor";
const LazyPostEditor = lazy(loadPostEditor);
function PostEditorRoute({show}:{show:(overlay:Overlay|null)=>void}) {
  const [Editor]=useState(()=>readyPostEditor()??LazyPostEditor);
  return <Editor show={show}/>;
}
import "../styles/base.css";
import "../styles/community.css";
import "../styles/staff.css";
import { NotFound } from "./NotFound";
import { CommunityProvider } from "./providers/CommunityProvider";
import { NavigationGuard } from "./providers/NavigationGuard";

import { StudentVenues, isStudentVenueView } from "../features/bookings/StudentVenues";
import { Book, Slot } from "../features/bookings/BookingScreens";
import { Volunteer } from "../features/volunteering/VolunteerScreen";
function AppScreens() {
  const [state, setState] = useState<DemoState>(readState);
  const [bookingError, setBookingError] = useState("");
  const refreshBookings = () => {
    try {
      setState(readState());
      setBookingError("");
    } catch (e) {
      setBookingError((e as Error).message);
    }
  };
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const location = useLocation();
  useEffect(() => {
    setOverlay(null);
    document.querySelector(".screen-scroll")?.scrollTo(0, 0);
  }, [location.pathname]);
  useEffect(() => {
    return subscribeBookingRefresh(window, refreshBookings);
  }, []);
  const show = (o: Overlay | null) => setOverlay(o);
  const workflowPage = location.pathname.startsWith("/workflow/");
  const role=sharedMode?session?.bookingRole:demoWorkspace.read().role;
  const staff=!!role&&["faculty","hod","resource-admin","super-admin","department-reviewer"].includes(role);
  const mentorNav=useMentees(!workflowPage&&staff?role!:"");
  const hasStaffHeader=sharedMode && ["faculty","hod","resource-admin"].includes(role??"");
  const staffPage = (staff && !(sharedMode && location.pathname==="/home" && !session?.externalStaffOnly)) ||
    workflowPage ||
    location.pathname.startsWith("/admin") ||
    location.pathname === "/workspace/department-reviewer";
  const compactStudentHome = sharedMode && ["/", "/home"].includes(location.pathname);
  const wideWorkflow =
    (!["faculty","hod"].includes(role??"")&&/workflow\/(calendar|chains)/.test(location.pathname)) ||
    location.pathname.startsWith("/admin");
  const slot = /^\/book\/[^/]+\/slot/.test(location.pathname);
  const studentPolish = sharedMode && isStudentVenueView() && !staffPage && !location.pathname.startsWith("/club/");
  const studentVenues = studentPolish && (location.pathname === "/book" || slot);
  return (
    <div
      className={`app-surface ${studentPolish ? "student-live" : ""} ${studentVenues ? "student-venue-surface" : ""} ${sharedMode && !compactStudentHome && !studentVenues ? "real-mode" : ""} ${!sharedMode || compactStudentHome ? "demo-surface" : ""} ${slot ? "slot-surface" : ""} ${wideWorkflow ? "workflow-wide" : ""} ${staffPage ? "staff-surface" : ""}`}
    >
      <main
        className="screen-scroll"
        id="main-content"
        onFocusCapture={
          sharedMode
            ? (event) => {
                const target = event.target;
                if (
                  !(target instanceof HTMLElement) ||
                  target.closest('dialog,[role="dialog"]')
                )
                  return;
                const host = event.currentTarget,
                  box = host.getBoundingClientRect(),
                  rect = target.getBoundingClientRect(),
                  nav = document
                    .querySelector(".bottom-nav")
                    ?.getBoundingClientRect(),
                  bottom = nav?.height
                    ? Math.min(box.bottom, nav.top)
                    : box.bottom;
                if (rect.bottom > bottom - 12)
                  host.scrollTop += rect.bottom - bottom + 12;
                else if (rect.top < box.top + 12)
                  host.scrollTop -= box.top + 12 - rect.top;
              }
            : undefined
        }
      >
        {!studentPolish && !hasStaffHeader && !(sharedMode && location.pathname.startsWith("/club/")) && <DemoToolbar show={show} staff={staffPage} compact={compactStudentHome} />}
        {sharedMode && <BusyStatus />}
        {bookingError && !studentVenues && (
          <div className="recovery-banner" role="alert">
            <p>{bookingError}</p>
            <button className="button" onClick={refreshBookings}>
              Retry booking data
            </button>
          </div>
        )}
        <Suspense fallback={<p role="status">Loading this page…</p>}>
          <Routes>
            {sharedMode && (
              <Route path="/admin/*" element={<section className="workflow-body"><h1>The admin console runs on a computer</h1><a href="/admin/">Open admin console</a></section>} />
            )}
            {!sharedMode&&staff&&["notices","privacy","terms","delete-account"].map(key=><Route key={key} path={"/profile/"+key} element={<section className="workflow-body faculty"><h1>{{notices:"Notifications",privacy:"Privacy policy",terms:"Terms of use","delete-account":"Delete account"}[key]}</h1><p>{{notices:"No personal staff notifications in the local demo.",privacy:"The demo stores simulated activity in this browser.",terms:"This workspace uses simulated accounts for testing.", "delete-account":"Simulated roles have no account to delete. Use Reset demo data in the workspace to clear local changes."}[key]}</p><Link to="/profile">Back to profile</Link></section>}/>)}
            {<Route path="/profile" element={staff?(role==="department-reviewer"?<><h1>Profile</h1><StaffProfile role={role}/></>:<Navigate to="/workflow/profile" replace/>):<Contribution studentPolish={studentPolish} />} />}
            <Route path="/record" element={<Contribution full studentPolish={studentPolish}/>}/>{sharedMode&&<Route path="/account/settings" element={<Profile studentPolish={studentPolish}/>}/>}
            <Route path="/notifications" element={<NotificationsCentre />} />
            <Route
              path="/workflow/*"
              element={
                <Suspense
                  fallback={<p role="status">Loading booking workspace…</p>}
                >
                  <WorkflowRoot />
                </Suspense>
              }
            />
            {!sharedMode && (
              <Route path="/workspace" element={<DemoWorkspace />} />
            )}
            {!sharedMode && (
              <Route path="/workspace/:role" element={<StaffPreview />} />
            )}
            <Route path="/" element={<StudentFeed show={show} compact={compactStudentHome} studentPolish={studentPolish} />} />
            {sharedMode && (
              <Route path="/home" element={<StudentFeed show={show} compact={compactStudentHome} studentPolish={studentPolish} />} />
            )}
            <Route
              path="/sample/srujana"
              element={<HistoricalSample show={show} />}
            />
            <Route
              path="/saved"
              element={<StudentFeed show={show} savedOnly studentPolish={studentPolish} />}
            />
            <Route
              path="/events/:eventId"
              element={<EventDetail show={show} studentPolish={studentPolish} />}
            />
              <Route
                path="/club/volunteering"
                element={<VolunteerLead show={show} />}
              />
              <Route
                path="/club/volunteering/:roleId"
                element={<VolunteerLead show={show} />}
              />
            <Route path="/club" element={<Navigate to="/club/overview" replace/>}/>
            {["overview","events","bookings","volunteers"].map(page=><Route key={page} path={"/club/"+page} element={<LeadWorkspace show={show}/>}/>)}
            <Route path="/club/volunteers/attendance/:id/:view/*" element={<Attendance/>}/>
            <Route
              path="/club/posts/:eventId/edit"
              element={
                <Suspense fallback={<p role="status">Loading post editor…</p>}>
                  <PostEditorRoute show={show} />
                </Suspense>
              }
            />
            <Route
              path="/club/posts/:eventId"
              element={<ManageEvent show={show} />}
            />
            <Route path="/book" element={studentVenues ? <StudentVenues /> : <Book state={state} show={show} />} />
            <Route
              path="/book/:venueId/slot"
              element={studentVenues ? <StudentVenues /> : <Slot state={state} update={setState} show={show} />}
            />
            <Route path="/volunteer" element={<Volunteer show={show} studentPolish={studentPolish} />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </main>
      {sharedMode && location.pathname === "/club/bookings" && <div id="lead-slot-actions"/>}
      {location.pathname.startsWith("/club/") && !location.pathname.startsWith("/club/volunteers/attendance/") && <LeadNav/>}
      {staff&&staffPage&&!workflowPage&&!location.pathname.startsWith("/club/")&&location.pathname!=="/workspace/department-reviewer"&&<StaffNavigation role={role!} hasMentees={mentorNav.total>0}/>}
      {!location.pathname.startsWith("/club/") && !slot && !staffPage && (
        <Navigation/>
      )}{" "}
      {overlay && (
        <Modal
          key={overlay.title}
          overlay={overlay}
          close={() => setOverlay(null)}
        />
      )}
    </div>
  );
}
export default function App() {
  const location = useLocation();
  if (!sharedMode && location.pathname === "/start") return <Welcome />;
  if (sharedMode && location.pathname === "/auth/profile") return <CompleteProfile />;
  if (sharedMode && location.pathname === "/sign-in") return <SignIn />;
  if (
    sharedMode &&
    ["/delete-account", "/account-deleted", "/privacy", "/terms"].includes(
      location.pathname,
    )
  )
    return (
      <Suspense fallback={<p role="status">Loading this page…</p>}>
        <PublicAccountPage />
      </Suspense>
    );
  return (
    <NavigationGuard>
      <CommunityProvider>
        <AppScreens />
      </CommunityProvider>
    </NavigationGuard>
  );
}
