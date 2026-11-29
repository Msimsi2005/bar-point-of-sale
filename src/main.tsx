
  import { createRoot } from "react-dom/client";
  import App from "./app/App.tsx";
  import { TillErrorBoundary } from "./app/Feedback.tsx";
  import "./styles/index.css";

  createRoot(document.getElementById("root")!).render(
    <TillErrorBoundary>
      <App />
    </TillErrorBoundary>,
  );
  