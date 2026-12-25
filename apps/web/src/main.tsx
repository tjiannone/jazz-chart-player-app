import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

// The app keeps itself on the device (see service-worker.js), so that it opens with no connection.
if (import.meta.env.PROD && "serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => {
    setTimeout(() => {
      void navigator.serviceWorker.register("./sw.js").catch(() => undefined);
    }, 1500);
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
