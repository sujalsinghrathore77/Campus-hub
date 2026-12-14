import { useEffect, useRef, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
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
