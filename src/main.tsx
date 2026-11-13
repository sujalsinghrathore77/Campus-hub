import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { modeBase } from "./services/shared/runtime";
import App from "./app/App";
import { ErrorBoundary } from "./app/ErrorBoundary";

const router = createBrowserRouter(
  [
    {
      path: "*",
      element: (
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
      ),
    },
  ],
  { basename: modeBase },
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
