import { sharedMode } from "../../services/shared/runtime";
import { Link } from "react-router-dom";
import { PageHeader } from "../../components/communityUI";
import { Card } from "../../components/ui";
export function AccessDenied() {
  return (
    <div className="community-page">
      <PageHeader title="Club access required" />
      <Card className="empty-state">
        <p>
          {sharedMode
            ? "Only an assigned lead for this club can open its workspace or manage its posts."
            : "Only a club's authorised demo lead can open this workspace or manage its posts."}
        </p>
        <p className="muted">
          {sharedMode
            ? "Ask the pilot operator to assign your authenticated account to the correct club. Accounts start with student access."
            : "Use the visibly labelled demo role switch to explore a lead account. This is not secure authentication."}
        </p>
        <Link to="/">Back to student feed</Link>
      </Card>
    </div>
  );
}
