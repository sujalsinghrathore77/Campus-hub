import { useCallback, useEffect } from "react";
import { useBeforeUnload, useBlocker } from "react-router-dom";
import { useNavigationGuard } from "../../app/providers/NavigationGuard";
import { Modal } from "../../components/ui";
export function useUnsavedChanges(dirty: boolean, includeRegistrationNavigation = false) {
  const { setUnsaved } = useNavigationGuard();
  useEffect(() => {
    setUnsaved(dirty);
    return () => setUnsaved(false);
  }, [dirty, setUnsaved]);
  useBeforeUnload(
    useCallback(
      (event: BeforeUnloadEvent) => {
        if (dirty) {
          event.preventDefault();
          event.returnValue = "";
        }
      },
      [dirty],
    ),
  );
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && (currentLocation.pathname !== nextLocation.pathname ||
        includeRegistrationNavigation &&
        new URLSearchParams(currentLocation.search).has("registration") !== new URLSearchParams(nextLocation.search).has("registration")),
  );
  return blocker.state === "blocked" ? (
    <Modal
      overlay={{
        title: "Leave without saving?",
        sheet: true,
        body: (
          <p>
            Your unsaved edits will be lost. Stay here to save your draft first.
          </p>
        ),
        actionLabel: "Leave without saving",
        dismissLabel: "Keep editing",
        action: () => blocker.proceed(),
      }}
      close={() => blocker.reset()}
    />
  ) : null;
}
