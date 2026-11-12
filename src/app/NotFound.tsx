import { Link } from "react-router-dom";
import { PageHeader } from "../components/communityUI";
export function NotFound() {
  return (
    <div className="community-page">
      <PageHeader title="Page not found" />
      <div className="card empty-state">
        <p>This link doesn’t match a CampusEvent screen.</p>
        <Link to="/">Back to Home</Link>
      </div>
    </div>
  );
}
