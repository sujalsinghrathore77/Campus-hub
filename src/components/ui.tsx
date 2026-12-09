import {sharedMode} from '../services/shared/runtime';
import { CalendarDays, Heart, House, UserRound, X } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { NavLink } from "react-router-dom";
export function Button({
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...props} className={`button ${className}`} />;
}
export function Badge({
  tone = "indigo",
  children,
}: {
  tone?: string;
  children: ReactNode;
}) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <section className={`card ${className}`}>{children}</section>;
}
export function Chips<T extends string>({
  values,
  selected,
  onSelect,
  label,
}: {
  values: readonly T[];
  selected: T;
  onSelect: (value: T) => void;
  label: string;
}) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {values.map((v) => (
        <button
          className={`chip ${v === selected ? "selected" : ""}`}
          aria-pressed={v === selected}
          onClick={() => onSelect(v)}
          key={v}
        >
          {v}
        </button>
      ))}
    </div>
  );
}
export function Navigation({ profile }: { profile: () => void }) {
  return (
    <nav className="bottom-nav" aria-label="Main navigation">
      {[
        { to: sharedMode?"/home":"/", label: "Home", Icon: House },
        { to: "/book", label: "Book", Icon: CalendarDays },
        { to: "/volunteer", label: "Volunteer", Icon: Heart },
      ].map(({ to, label, Icon }) => (
        <NavLink
          key={to}
          end={to === "/"}
          to={to}
          onClick={() =>
            document.getElementById("main-content")?.scrollTo(0, 0)
          }
          className={({ isActive }) => (isActive ? "active" : "")}
        >
          <span>
            <Icon size={19} strokeWidth={1.8} />
          </span>
          {label}
        </NavLink>
      ))}
      {sharedMode?<NavLink to="/profile" className={({isActive})=>isActive?"active":""}><span><UserRound size={19} strokeWidth={1.8}/></span>Profile</NavLink>:<button onClick={profile}>
        <span>
          <UserRound size={19} strokeWidth={1.8} />
        </span>
        Profile
      </button>}
    </nav>
  );
}
export interface Overlay {
  title: string;
  body: ReactNode;
  action?: () => void;
  actionLabel?: string;
  dismissLabel?: string;
  sheet?: boolean;
}
export function Modal({
  overlay,
  close,
}: {
  overlay: Overlay;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>("h2")?.focus();
    return () => {
      dialog?.close();
      previous?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={overlay.sheet ? "modal sheet" : "modal"}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="modal-inner">
        <div className="modal-heading">
          <h2 id={id} tabIndex={-1}>
            {overlay.title}
          </h2>
          <button
            className="icon-button"
            onClick={close}
            aria-label="Close dialog"
          >
            <X size={19} />
          </button>
        </div>
        <div className="modal-body">{overlay.body}</div>
        {overlay.action && (
          <Button className="full" onClick={overlay.action}>
            {overlay.actionLabel ?? "Confirm"}
          </Button>
        )}
        <button className="text-button close-action" onClick={close}>
          {overlay.dismissLabel ?? (overlay.action ? "Cancel" : "Done")}
        </button>
      </div>
    </dialog>
  );
}
