import { Component, type ErrorInfo, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AppError, diagnose, unexpectedError } from "../lib/errors";
export class ErrorBoundary extends Component<
  { children: ReactNode },
  { error: AppError | null; attempt: number }
> {
  state: { error: AppError | null; attempt: number } = {
    error: null,
    attempt: 0,
  };
  static getDerivedStateFromError(error: unknown) {
    return {
      error:
        error instanceof AppError
          ? error
          : new AppError(
              "UNEXPECTED",
              "This screen could not be displayed. Your saved data has not been reset.",
              { feature: "app", operation: "render" },
            ),
    };
  }
  componentDidCatch(error: unknown, _info: ErrorInfo) {
    if (error instanceof AppError) diagnose(error);
    else unexpectedError("app", "render");
  }
  render() {
    const { error, attempt } = this.state;
    if (error)
      return (
        <div className="app-surface storage-error">
          <h1>We couldn’t open this screen</h1>
          <p role="alert">{error.message}</p>
          <p className="muted">
            Reference: {error.code}. Retrying preserves your local data.
          </p>
          <button
            className="button"
            onClick={() => this.setState({ error: null, attempt: attempt + 1 })}
          >
            Retry without resetting
          </button>
          <p>
            <Link
              to="/"
              onClick={() =>
                this.setState({ error: null, attempt: attempt + 1 })
              }
            >
              Back to Home
            </Link>
          </p>
        </div>
      );
    return (
      <div key={attempt} className="application-root">
        {this.props.children}
      </div>
    );
  }
}
