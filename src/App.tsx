import { ConvexProvider, ConvexReactClient } from "convex/react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { CrashScreen } from "./components/CrashScreen.tsx";
import { Home } from "./routes/Home.tsx";
import { Remote } from "./routes/Remote.tsx";
import { Stage } from "./routes/Stage.tsx";

/**
 * Where the backend is. A backend running on the host computer (the no-account setup) has
 * an address that only means something on that computer, so a phone goes through the dev
 * server it loaded the page from, which passes the traffic along (see vite.config.ts).
 */
function convexAddress(): string | undefined {
  const configured = import.meta.env.VITE_CONVEX_URL as string | undefined;
  if (!configured) return undefined;
  const backendIsLocal = /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(configured);
  const pageIsLocal = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  return backendIsLocal && !pageIsLocal ? window.location.origin : configured;
}

const convexUrl = convexAddress();
const convex = convexUrl ? new ConvexReactClient(convexUrl) : null;

export function App() {
  if (!convex) return <NotConnected />;
  return (
    <CrashScreen>
      <ConvexProvider client={convex}>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/stage/:code" element={<Stage />} />
            <Route path="/r/:code" element={<Remote />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </ConvexProvider>
    </CrashScreen>
  );
}

/** Shown when the app was started without its backend address. */
function NotConnected() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-xl content-center p-8">
      <h1 className="lyric text-4xl">Not connected yet</h1>
      <p className="text-haze mt-4">
        The app doesn't know where its backend is. Stop this server and start it with{" "}
        <code className="bg-dusk rounded px-2 py-1 text-white">pnpm dev</code>, which connects
        Convex and writes the address to <code className="text-white">.env.local</code>.
      </p>
    </main>
  );
}
