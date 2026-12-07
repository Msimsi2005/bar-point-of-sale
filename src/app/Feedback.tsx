import { Component, type ReactNode, useEffect, useState } from "react";
import { Toaster } from "sonner";
import { publicError } from "../lib/feedback";

export class TillErrorBoundary extends Component<{ children: ReactNode }, { message: string }> {
  declare context: unknown;
  declare props: { children: ReactNode };
  declare setState: (state: { message: string }) => void;
  declare forceUpdate: () => void;
  state = { message: "" };

  static getDerivedStateFromError(error: unknown) {
    return { message: publicError(error, "The till hit a problem. Reload to continue.") };
  }

  render() {
    if (!this.state.message) return this.props.children;
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
        <div className="max-w-md text-center">
          <p className="text-lg font-bold" style={{ fontFamily: "'Barlow Condensed', sans-serif" }}>The till needs a reload</p>
          <p className="mt-2 text-sm text-foreground/80">{this.state.message}</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground">Reload</button>
        </div>
      </div>
    );
  }
}

export function useOnline() {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const mark = () => setOnline(navigator.onLine);
    window.addEventListener("online", mark);
    window.addEventListener("offline", mark);
    return () => {
      window.removeEventListener("online", mark);
      window.removeEventListener("offline", mark);
    };
  }, []);
  return online;
}

export function TillToaster() {
  return <Toaster theme="dark" position="top-right" offset={{ top: 68, right: 16 }} mobileOffset={{ top: 68, right: 12 }} duration={2500} visibleToasts={3} closeButton={false} hotkey={["F20"]} style={{ zIndex: 30, pointerEvents: "none" }} toastOptions={{ duration: 2500, className: "pos-toast", style: { pointerEvents: "none", background: "#2a0c12", color: "#f0e6d3", border: "1px solid rgba(240, 230, 211, 0.28)" } }} />;
}

export function TillPhoto({ src, className }: { src: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <div className={className} role="img" aria-label="Picture unavailable" />;
  return <img src={src} alt="" className={className} onError={() => setFailed(true)} />;
}
