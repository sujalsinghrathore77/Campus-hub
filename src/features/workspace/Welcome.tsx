import {staticBuild} from "../../config/staticDemo";
import { Link } from "react-router-dom";
import "./welcome.css";

export function Welcome() {
  return <main className="campus-welcome">
    <div className="welcome-art" aria-hidden="true"><i/><b/></div>
    <section>
      <span className="welcome-mark" aria-label="CampusEvent">C</span>
      <h1>Book it. Post it.<br/>Prove you were there.</h1>
      <p>One app for venues, club events and volunteering at AIT.</p>
      <Link className="welcome-primary" to="/workspace">Explore demo roles</Link>
      {!staticBuild && <a className="welcome-login" href="/sign-in">College sign-in</a>}
    </section>
  </main>;
}
