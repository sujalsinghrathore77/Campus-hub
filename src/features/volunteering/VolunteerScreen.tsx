import { sharedMode } from "../../services/shared/runtime";
import { Badge, Button, Card, type Overlay } from "../../components/ui";
import { certificates, volunteerSummary } from "../../data/fixtures";
import type { Certificate } from "../../data/models";
import "../../styles/base.css";
import "../../styles/community.css";

type Show = (overlay: Overlay) => void;
export function Volunteer({ show }: { show: Show }) {
  function certificate(c: Certificate) {
    show({
      title: c.title,
      sheet: true,
      body: (
        <>
          <Badge tone={c.status === "Approved" ? "green" : "amber"}>
            {c.status}
          </Badge>
          <p>{c.month}</p>
          <p>{c.description}</p>
          <p className="muted">
            Seeded demo data. This is not an issued certificate.
          </p>
        </>
      ),
    });
  }
  if (sharedMode)
    return (
      <div className="volunteer-screen">
        <h1>Volunteering</h1>
        <Card>
          <h2>Your campus contribution</h2>
          <p>
            Volunteer calls are available in the feed. Verified hours,
            attendance and certificates will be added in a later phase.
          </p>
        </Card>
      </div>
    );
  return (
    <div className="volunteer-screen">
      <header>
        <h1>Volunteering</h1>
      </header>
      <section
        className="volunteer-summary"
        aria-label="Seeded demo volunteering summary"
      >
        <svg
          viewBox="0 0 120 120"
          role="img"
          aria-label="34 of 40 hours verified, seeded demo"
        >
          <circle
            cx="60"
            cy="60"
            r="52"
            fill="none"
            stroke="#2B2F3A"
            strokeWidth="12"
          />
          <circle
            cx="60"
            cy="60"
            r="52"
            fill="none"
            stroke="#C8F169"
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray="278 327"
            transform="rotate(-90 60 60)"
          />
          <text
            x="60"
            y="66"
            textAnchor="middle"
            fill="#fff"
            fontSize="26"
            fontWeight="700"
          >
            {volunteerSummary.hours}h
          </text>
        </svg>
        <div>
          <p>Verified this semester</p>
          <h2>
            {volunteerSummary.goal - volunteerSummary.hours} hours to goal
          </h2>
          <Badge tone="dark-lime">
            {volunteerSummary.points} activity points
          </Badge>
        </div>
      </section>
      <h2 className="section-label">Next shift</h2>
      <Card className="shift-card">
        <div className="shift-heading">
          <div>
            <h3>Stage manager</h3>
            <p className="muted">TechFest · Main Auditorium · Sat 2–6 PM</p>
          </div>
          <Badge tone="amber">Opens in 2h 10m</Badge>
        </div>
        <Button
          className="full"
          onClick={() =>
            show({
              title: "Open check-in",
              body: <p>Attendance check-in is coming later.</p>,
              sheet: true,
            })
          }
        >
          Open check-in
        </Button>
        <p className="muted">
          You need a registered device and fingerprint to check in.
        </p>
      </Card>
      <div className="certificate-heading">
        <h2>Certificates</h2>
        <button
          className="text-button"
          onClick={() =>
            show({
              title: "Certificates",
              sheet: true,
              body: (
                <>
                  <p className="muted">Seeded demo certificates</p>
                  <div className="certificate-list">
                    {certificates.map((c) => (
                      <button
                        className="card"
                        key={c.id}
                        onClick={() => certificate(c)}
                      >
                        <strong>{c.title}</strong>
                        <p className="muted">{c.month}</p>
                        <Badge
                          tone={c.status === "Approved" ? "green" : "amber"}
                        >
                          {c.status}
                        </Badge>
                      </button>
                    ))}
                  </div>
                </>
              ),
            })
          }
        >
          View all
        </button>
      </div>
      <div className="certificate-grid">
        {certificates.map((c) => (
          <button
            key={c.id}
            className="card certificate-card"
            onClick={() => certificate(c)}
          >
            <p className="muted">{c.month}</p>
            <h3>{c.title}</h3>
            <Badge tone={c.status === "Approved" ? "green" : "amber"}>
              {c.status}
            </Badge>
          </button>
        ))}
      </div>
      <p className="demo-note volunteer-demo">
        Seeded demo · hours, points, shift and certificates
      </p>
    </div>
  );
}
