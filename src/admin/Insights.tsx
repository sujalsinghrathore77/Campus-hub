import { useState } from "react";

// Illustrative reporting periods for the explicitly labelled sample report.
const periods = {
  "7 days": { caption: "Last 7 days", events: 12, registrations: 304, applications: 54, accepted: 15, median: 1.8, previous: 3.1, use: [70, 44], wait: [31, 20, 9] },
  "30 days": { caption: "Last 30 days", events: 37, registrations: 1204, applications: 219, accepted: 41, median: 2.1, previous: 3.4, use: [68, 48], wait: [33, 23, 11] },
  Semester: { caption: "This semester", events: 148, registrations: 4720, applications: 812, accepted: 234, median: 2.6, previous: 3.7, use: [64, 41], wait: [39, 27, 14] },
};
type Period = keyof typeof periods;
const weeklyUsers = [358, 462, 531, 634, 736, 712, 815, 891, 993, 1142];
const steps = ["Faculty coordinator", "HOD", "Resource admin"];
const format = (value: number) => value.toLocaleString("en-IN");

function Metric({ label, value, max, unit = "" }: { label: string; value: number; max: number; unit?: string }) {
  return <div className="insight-metric">
    <div><span>{label}</span><strong>{format(value)}{unit}</strong></div>
    <div className="insight-track" aria-hidden="true"><i style={{ width: (100 * value / max) + "%" }} /></div>
  </div>;
}

export default function Insights() {
  const [period, select] = useState<Period>("7 days");
  const data = periods[period];
  const activity = [
    ["Events published", data.events], ["Registrations", data.registrations],
    ["Volunteer applications", data.applications], ["Accepted", data.accepted],
  ] as const;
  return <div className="insights">
    <header className="heading">
      <div><small>Overview</small><h1>Insights</h1></div>
      <div className="filters" role="group" aria-label="Reporting period">
        {(Object.keys(periods) as Period[]).map(p => <button key={p} aria-pressed={p === period} onClick={() => select(p)}>{p}</button>)}
        <span className="pill">Sample data</span>
      </div>
    </header>
    <div className="insights-grid">
      <section><h2>Adoption</h2><p>Weekly active users, last 10 weeks</p>
        <ol className="insights-weeks" aria-label="Weekly active users">
          {weeklyUsers.map((n, i) => <li key={i} style={{ height: (100 * n / Math.max(...weeklyUsers)) + "%" }} title={'Week ' + (i + 1) + ': ' + format(n)}><span>Week {i + 1}, {format(n)} active users</span></li>)}
        </ol>
        <div className="insights-totals"><span>Registered <b>2,184</b></span><span>Return next week <b>61%</b></span></div>
      </section>
      <section><h2>Events and volunteering</h2><p>{data.caption}</p>
        {activity.map(([label, value]) => <Metric key={label} label={label} value={value} max={data.registrations} />)}
      </section>
      <section><h2>Booking speed</h2><p>Time from request to final decision</p>
        <strong className="insights-median">{data.median} days</strong><p>Median, down from {data.previous} days</p>
        {["Main Auditorium use", "Seminar halls use"].map((label, i) => <Metric key={label} label={label} value={data.use[i]} max={100} unit="%" />)}
      </section>
      <section className="insights-wait"><h2>Where requests wait</h2><p>Average hours at each step</p>
        {steps.map((label, i) => <Metric key={label} label={label} value={data.wait[i]} max={48} unit=" h" />)}
      </section>
      <section className="insights-performance"><h2>App performance</h2>
        <p>Uptime, response time and crash reports come from a monitoring tool. They appear here once one is connected.</p>
        <details><summary>How to connect monitoring</summary><p>Configure an uptime check for the deployed site and collect request latency and crash counts in your monitoring service. Connecting that service to Insights requires a server-side integration.</p></details>
      </section>
    </div>
  </div>;
}
