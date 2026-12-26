import { Badge } from "../../components/ui";

export function VolunteerSummary({ hours, points, goal }: { hours: number; points: number; goal?: number }) {
  return (
    <section
        className="volunteer-summary"
        aria-label={goal ? "Seeded demo volunteering summary" : "Volunteering summary"}
      >
        <svg
          viewBox="0 0 120 120"
          role="img"
          aria-label={goal ? hours + " of " + goal + " hours verified, seeded demo" : hours + " verified hours"}
        >
          <circle
            cx="60"
            cy="60"
            r="52"
            fill="none"
            stroke="#2B2F3A"
            strokeWidth="12"
          />
          {goal && hours > 0 && <circle
            cx="60"
            cy="60"
            r="52"
            fill="none"
            stroke="#C8F169"
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={Math.round(327 * Math.min(hours / goal, 1)) + " 327"}
            transform="rotate(-90 60 60)"
          />}
          <text
            x="60"
            y="66"
            textAnchor="middle"
            fill="#fff"
            fontSize="26"
            fontWeight="700"
          >
            {hours}h
          </text>
        </svg>
        <div>
          <p>{goal ? "Verified this semester" : "Your campus contribution"}</p>
          <h2>
            {goal ? (goal - hours) + " hours to goal" : "Verified hours"}
          </h2>
          <Badge tone="dark-lime">
            {points} activity points
          </Badge>
        </div>
      </section>
  );
}
