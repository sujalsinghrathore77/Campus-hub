import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Button } from "../../components/ui";
import {
  accountClient,
  intendedDestination,
} from "../../services/account/client";
import "../../styles/account.css";
export function SignIn({
  status = 0,
  code = "",
}: {
  status?: number;
  code?: string;
}) {
  const location = useLocation(),
    q = new URLSearchParams(location.search),
    destination = intendedDestination(
      location.pathname === "/sign-in"
        ? q.get("return_to")
        : location.pathname + location.search,
    ),
    [options, setOptions] = useState<{
      ready: boolean;
      path: string;
      synthetic?: boolean;
    } | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    accountClient
      .signInOptions()
      .then((x) => {
        if (active) setOptions(x);
      })
      .catch(() => {
        if (active)
          setError("Sign-in is temporarily unavailable. Please try again.");
      });
    return () => {
      active = false;
    };
  }, []);
  const message =
    code === "ACCOUNT_DELETED"
      ? "This account has been deleted. Contact your college organiser if you need help."
      : status === 403
        ? "Use your college email. This account isn’t allowed to sign in."
        : status === 401
          ? "Your session expired. Sign in again to continue."
          : "";
  return (
    <main className="m5-signin">
      <div className="m5-brand">CampusEvent</div>
      <h1>Book it. Post it. Prove you were there.</h1>
      <p>Your campus, together.</p>
      {message && (
        <p className="m5-signin-error" role="alert">
          {message}
        </p>
      )}
      {error && (
        <p className="m5-signin-error" role="alert">
          {error}
        </p>
      )}
      <Button
        className="m5-google"
        disabled={!options}
        onClick={() => {
          if (!options?.ready) {
            setError(
              "Google sign-in is not connected on this preview yet. You can still explore the demo.",
            );
            return;
          }
          window.location.assign(
            options.path + "?return_to=" + encodeURIComponent(destination),
          );
        }}
      >
        Continue with Google
      </Button>
      <p>Use your college email. Other accounts can't sign in.</p>
      {options?.synthetic && (
        <p className="m5-synthetic">
          Local synthetic sign-in · test accounts only
        </p>
      )}
      <a href="/demo/">Explore the demo</a>
      <footer>
        <Link to="/privacy">Privacy policy</Link>
        <Link to="/terms">Terms</Link>
      </footer>
    </main>
  );
}
