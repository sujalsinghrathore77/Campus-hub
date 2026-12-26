import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { Badge } from "../../components/ui";
import { clearSharedSession, session } from "../../services/shared/runtime";
import { BookingBell } from "../notifications/BookingBell";
import {
  CalendarDays,
  Clock3,
  Heart,
  House,
  ListFilter,
  UserRound,
  Users,
  X,
} from "lucide-react";
export function StaffHeader({title,role,name}:{title:string;role:string;name:string}) {
  const [menu,setMenu]=useState<"account"|"signout"|null>(null);
  const initials=name.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join("").toUpperCase();
  return <header className="workflow-header staff-compact-header">
    <div><Badge>{role}</Badge><h1>{title}</h1></div>
    <div className="staff-header-actions">
      <BookingBell allNotices/>
      <button className="icon-button staff-avatar" type="button" aria-label={"Account menu "+initials} aria-haspopup="dialog"
        onClick={()=>setMenu("account")}><span aria-hidden="true">{initials}</span></button>
    </div>
    {menu && <StaffSheet key={menu} title={menu==="account"?"Account":"Sign out?"} close={()=>setMenu(null)}>
      <div className="staff-account-actions">
        {menu==="account" ? <>
          <Link className="button secondary" to="/workflow/profile" onClick={()=>setMenu(null)}>Profile</Link>
          {session?.externalStaffOnly
            ? <><button className="button secondary" disabled>Student view</button>
              <p className="muted">This invited account has access to its staff workspace.</p></>
            : <Link className="button secondary" to="/home" onClick={()=>setMenu(null)}>Student view</Link>}
          <button className="button secondary" type="button" onClick={()=>setMenu("signout")}>Sign out</button>
        </> : <>
          <p>Sign out of Campus Hub on this device?</p>
          <button className="button" type="button" onClick={()=>{
            clearSharedSession();
            window.location.assign("/signout-with-chatgpt?return_to=/sign-in");
          }}>Sign out</button>
          <button className="button secondary" type="button" onClick={()=>setMenu(null)}>Stay signed in</button>
        </>}
      </div>
    </StaffSheet>}
  </header>;
}
export function StaffNavigation({
  role,
  hasMentees = false,
}: {
  role: string;
  hasMentees?: boolean;
}) {
  const lead = role === "lead",
    reviewer = role === "department-reviewer";
  const baseItems = lead
    ? [
        { label: "Home", to: "/club", Icon: House },
        { label: "Bookings", to: "/workflow/bookings", Icon: CalendarDays },
        { label: "Volunteers", Icon: Heart },
        { label: "Club", to: "/club", Icon: UserRound },
      ]
    : reviewer
      ? [
          {
            label: "Lists",
            to: "/workspace/department-reviewer",
            Icon: ListFilter,
          },
          { label: "Flagged", Icon: CalendarDays },
          { label: "Audit", Icon: Clock3 },
          { label: "Profile", Icon: UserRound },
        ]
      : [
          { label: "Queue", to: "/workflow/queue", Icon: ListFilter },
          {
            label: "Calendar",
            to: role === "resource-admin" ? "/workflow/calendar" : undefined,
            Icon: CalendarDays,
          },
          { label: "History", to: "/workflow/queue/history", Icon: Clock3 },
          { label: "Profile", Icon: UserRound },
        ];
  const academic = ["faculty", "hod"].includes(role);
  const items = academic
    ? [
        { label: "Approvals", to: "/workflow/queue", Icon: ListFilter },
        { label: "Calendar", to: "/workflow/calendar", Icon: CalendarDays },
        ...(role === "faculty" && hasMentees
          ? [{ label: "Mentees", to: "/workflow/mentees", Icon: Users }]
          : []),
        { label: "History", to: "/workflow/queue/history", Icon: Clock3 },
        { label: "Profile", to: "/workflow/profile", Icon: UserRound },
      ]
    : role === "super-admin"
      ? [
          { label: "College setup", to: "/workflow/chains", Icon: ListFilter },
          { label: "Profile", to: "/workflow/profile", Icon: UserRound },
        ]
      : baseItems.map((x) =>
          x.label === "Profile"
            ? { ...x, to: reviewer ? "/profile" : "/workflow/profile" }
            : x,
        );
  return (
    <nav
      className="bottom-nav staff-bottom-nav"
      style={{ gridTemplateColumns: `repeat(${items.length},1fr)` }}
      aria-label="Staff navigation"
    >
      {items.map(({ label, to, Icon }) =>
        to ? (
          <NavLink
            key={label}
            to={to}
            end
            className={({ isActive }) => (isActive ? "active" : "")}
          >
            <span>
              <Icon size={20} strokeWidth={1.8} />
            </span>
            {label}
          </NavLink>
        ) : (
          <button
            key={label}
            disabled
            title={`${label} is not available in this milestone`}
          >
            <span>
              <Icon size={20} strokeWidth={1.8} />
            </span>
            {label}
          </button>
        ),
      )}
    </nav>
  );
}
export function StaffSheet({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>("h2")?.focus();
    return () => {
      dialog?.close();
      before?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="staff-sheet"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="staff-sheet-inner">
        <div className="sheet-grabber" />
        <button
          className="sheet-close"
          aria-label="Close sheet"
          onClick={close}
        >
          <X size={18} />
        </button>
        {children}
      </div>
    </dialog>
  );
}
export function ChainProgress({
  steps,
  current,
  status,
}: {
  steps: number;
  current: number;
  status: string;
}) {
  return (
    <div
      className="staff-chain-progress"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={steps}
      aria-valuenow={current}
      aria-label={`Approval progress: ${current} of ${steps} steps completed`}
    >
      {Array.from({ length: steps }, (_, i) => (
        <span
          key={i}
          className={
            i < current
              ? "done"
              : i === current && status === "pending"
                ? "current"
                : "waiting"
          }
        />
      ))}
    </div>
  );
}
