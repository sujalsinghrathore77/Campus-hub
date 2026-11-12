import { Link } from "react-router-dom";
import { PageHeader } from "../../components/communityUI";
import { Card } from "../../components/ui";
export function AccessDenied() {
  return (
    <div className="community-page">
      <PageHeader title="Club access required" />
      <Card className="empty-state">
        <p>
          Only a club's authorised demo lead can open this workspace or manage
          its posts.
        </p>
        <p className="muted">
          Use the visibly labelled demo role switch to explore a lead account.
          This is not secure authentication.
        </p>
        <Link to="/">Back to student feed</Link>
      </Card>
    </div>
  );
}
