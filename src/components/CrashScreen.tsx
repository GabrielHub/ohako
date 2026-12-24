import { Component, type ReactNode } from "react";

/** Catches a crash in the page, which would otherwise leave a blank screen mid-party. */
export class CrashScreen extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <main className="grid min-h-dvh place-items-center p-8 text-center">
        <div>
          <h1 className="lyric text-4xl">This page stopped working</h1>
          <p className="text-haze mx-auto mt-4 max-w-[38ch]">
            Reload it to carry on. The room and its queue are safe.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="bg-wipe text-dusk mt-8 h-14 rounded-full px-8 text-lg font-extrabold"
          >
            Reload
          </button>
        </div>
      </main>
    );
  }
}
