import { createRoot } from "react-dom/client";
import { lazy, Suspense } from "react";
import "./style.css";
import { BrowserRouter } from "react-router-dom";
const Console = lazy(() => import("./Console"));
createRoot(document.getElementById("root")!).render(
  <Suspense fallback={<main>Opening admin console…</main>}>
    <BrowserRouter><Console /></BrowserRouter>
  </Suspense>,
);
