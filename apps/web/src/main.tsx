import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { insideClaude } from "./lib/api";
import "./styles.css";

// The app on its own (a phone's Home Screen, an ordinary web address) keeps itself, to open with no
// connection. Inside claude.ai there is nothing to keep it for, and it is left alone.
if (import.meta.env.PROD && "serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => {
    setTimeout(() => {
      if (!insideClaude()) void navigator.serviceWorker.register("./sw.js").catch(() => undefined);
    }, 1500);
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
