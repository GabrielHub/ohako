import { useMutation } from "convex/react";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { api } from "../../convex/_generated/api";
import { Wipe } from "../components/Wipe";
import { CODE_LENGTH, normalizeCode } from "../lib/room";

/** The front door: host a room on this screen, or join one with its code. */
export function Home() {
  const navigate = useNavigate();
  const createRoom = useMutation(api.rooms.create);
  const [code, setCode] = useState("");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function host() {
    setStarting(true);
    setError(null);
    try {
      const created = await createRoom({});
      void navigate(`/stage/${created}`);
    } catch {
      setError("The room didn't start. Check the connection and try again.");
      setStarting(false);
    }
  }

  function join(event: FormEvent) {
    event.preventDefault();
    if (code.length === CODE_LENGTH) void navigate(`/r/${code}`);
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col px-6 py-8 sm:px-10">
      <header>
        <p className="lyric text-wipe text-2xl">ohako</p>
      </header>

      <main className="flex flex-1 flex-col justify-center py-10">
        <h1 className="text-[clamp(2.1rem,8.6vw,6.4rem)] whitespace-nowrap">
          <span className="block">
            <Wipe once delay={0.3} duration={1.3} text="Sing anything" />
          </span>
          <span className="block">
            <Wipe once delay={1.6} duration={1.3} text="on YouTube" />
          </span>
        </h1>

        <div className="mt-10 grid items-start gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <section>
            <p className="text-haze max-w-[46ch] text-lg">
              One screen plays the videos and runs your mics through its speakers, with reverb and
              echo. Everyone else picks songs from their phone.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
              <button
                type="button"
                onClick={() => void host()}
                disabled={starting}
                className="bg-wipe text-dusk h-14 rounded-full px-8 text-lg font-extrabold disabled:opacity-60"
              >
                {starting ? "Starting the room" : "Host on this screen"}
              </button>
              <p className="text-haze text-sm">Best on the computer plugged into your speakers.</p>
            </div>
            {error && (
              <p role="alert" className="text-wipe mt-4 font-bold">
                {error}
              </p>
            )}
          </section>

          <section className="bg-screen rounded-[1.25rem] p-6 max-lg:order-first">
            <h2 className="text-lg font-extrabold">Joining a room?</h2>
            <p className="mt-1 text-sm">Enter the four letters on the big screen.</p>
            <form onSubmit={join} className="mt-4 flex gap-2">
              <label htmlFor="room-code" className="sr-only">
                Room code
              </label>
              <input
                id="room-code"
                inputMode="text"
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={CODE_LENGTH}
                placeholder="ABCD"
                value={code}
                onChange={(event) => setCode(normalizeCode(event.target.value))}
                className="bg-dusk font-display placeholder:text-haze/40 h-14 min-w-0 flex-1 rounded-full px-6 text-2xl tracking-[0.2em] text-white"
              />
              <button
                type="submit"
                disabled={code.length !== CODE_LENGTH}
                className="bg-wipe text-dusk disabled:bg-dusk disabled:text-haze/60 h-14 rounded-full px-6 font-extrabold"
              >
                Join
              </button>
            </form>
          </section>
        </div>
      </main>

      <footer>
        <p className="text-haze text-sm">
          Ohako (十八番) is Japanese for the song you always sing.
        </p>
      </footer>
    </div>
  );
}
