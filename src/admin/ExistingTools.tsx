import { Assignments } from "../features/records/Screens";
import { ChainEditor } from "../features/workflow/ChainEditor";
import {
  WorkflowProvider,
  useWorkflow,
} from "../features/workflow/WorkflowScreens";
function Chains() {
  const { view, error } = useWorkflow();
  if (error && !view) return <p role="alert">{error}</p>;
  if (!view) return <p role="status">Loading venue approvals…</p>;
  return <ChainEditor standalone />;
}
export default function ExistingTools({ tool }: { tool: string }) {
  return (
    tool === "mentors" ? (
        <Assignments />
      ) : (
        <WorkflowProvider>
          <Chains />
        </WorkflowProvider>
      )
  );
}
