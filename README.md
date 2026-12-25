# Ohako

Karaoke night on any computer. One screen plays karaoke and lyric videos from YouTube and
runs your mics through its speakers with reverb and echo. Everyone else picks songs from
their phone.

_Ohako_ (十八番) is Japanese for the song you always sing.

## Run it

You need [Node](https://nodejs.org) 22 or newer and [pnpm](https://pnpm.io/installation).

```sh
pnpm install
pnpm dev
```

The first run asks how to set up the backend ([Convex](https://convex.dev)). Log in to use
your account, or pick the option to run it on this computer with no account. Either works.

Then, on the computer that's plugged into your speakers:

1. Open <http://localhost:5173> in Chrome or Edge and choose **Host on this screen**.
2. Plug in your mics, choose **Turn on the mics**, and pick each one from the list.
3. On your phone, scan the QR code on the screen. Add a song and it starts playing.

Phones need to be on the same Wi-Fi as the computer. If a phone can't open the page, see
[Phones can't connect](#phones-cant-connect).

## Finding songs

Pasting a YouTube link into the search box always works.

To search by name from your phone, give the backend a YouTube API key. It's free:

1. In the [Google Cloud console](https://console.cloud.google.com/apis/library/youtube.googleapis.com),
   create a project and enable **YouTube Data API v3**.
2. Under **Credentials**, create an **API key**.
3. Save it to the backend:

   ```sh
   npx convex env set YOUTUBE_API_KEY your-key-here
   ```

The free quota covers 100 new searches a day. Results are remembered for a week, so
repeat searches don't count.

Karaoke versions (search with **Karaoke** selected) have the singer taken out. **Lyric
videos** keep the original vocals.

## The queue

- **Take turns** is on to start with: everyone sings once before anyone sings twice, however
  many songs they add. Turn it off under **Queue** on any phone and new songs go to the end.
- Between songs, the screen calls the next singer up and counts down ten seconds, so there's
  time to hand over the mic. Anyone can start sooner from their phone.
- **Sung tonight**, under the queue, lists what's been sung. A song skipped by mistake can be
  put back from there.
- If a video won't play, its singer keeps their place: the next song they add within 20
  minutes takes it.

## Mics

Any mic the computer lists as an input works: a USB mic, a wireless set with a USB
receiver, an audio interface, or the mic jack.

- For two separate mic levels you need two inputs, such as two USB receivers. A receiver
  that carries both mics shows up as one input. That works too: pick it as Mic 1.
- Use wired speakers, or a TV over HDMI. Bluetooth speakers and Bluetooth mics each add a
  delay between singing and hearing yourself.
- The mic desk shows the delay the browser can measure. Under about 30 ms you won't notice
  it. Closing other apps that use audio helps.
- If the speakers howl, press **X** on the host screen or **Mute the mics** on a phone, then
  point the mics away from the speakers and turn **Mics** down.
- A mic that's unplugged reconnects by itself when it's plugged back in.
- On Windows, turn off "audio enhancements" for the mic in Sound settings. They're made
  for calls and add delay.

Your voice is mixed on the host computer and never leaves it. Only the song queue and the
sound settings go over the network.

## Singing scores

While a mic is on, a line above the queue rises and falls with your voice. When the song ends,
the handover shows a score from 60 to 100, along with how close your notes were to a true
pitch, how steadily you held the long ones, and your range.

- YouTube doesn't let apps hear the song, so Ohako can't tell whether you sang the _right_
  note. It scores your voice by itself.
- Songs with less than about 8 seconds of singing don't get a score.
- The mics hear the speakers too. Ohako only counts sound well above the quietest the mic has
  been lately, so sing close to the mic and keep it away from the speakers.
- With two mics, each gets its own score.
- Scores stay on the host screen until the next song starts, and aren't saved. Turn them off
  with **Singing scores** on the mic desk.

## On the host screen

| Key   | Does                      |
| ----- | ------------------------- |
| Space | Start, pause or resume    |
| N     | Skip to the next song     |
| X     | Mute or unmute the mics   |
| M     | Show or hide the mic desk |
| F     | Full screen               |

If you reload the page, the room picks up where the song left off. Opening the room on another
screen moves it there, and the first screen stops.

## What it can't do

- Change a song's key or remove its vocals. YouTube's player doesn't give apps access to
  its sound. Search for a karaoke version instead.
- Play every video. Some uploaders don't allow playback outside YouTube. Those are skipped
  and listed under **Couldn't play** in the queue.

## Phones can't connect

- Check the phone is on the same Wi-Fi as the computer, and not on a guest network. Guest
  networks usually stop devices from seeing each other.
- On Windows, the first `pnpm dev` shows a firewall prompt for Node. Allow it on private
  networks.
- Or deploy it (below). The deployed site works from any network.

## Deploy

The repo is set up for [Vercel](https://vercel.com) with a Convex backend. Pushing to
GitHub does not deploy: `vercel.json` turns Git deployments off, so the site changes only
when you run the deploy command.

1. Create the Vercel project from this folder:

   ```sh
   vercel link
   ```

2. Add the **Convex** integration from the Vercel Marketplace and connect it to the
   project. It creates the Convex project and gives Vercel a `CONVEX_DEPLOY_KEY`.
   (Already have a Convex project? Create a production deploy key in its dashboard and
   add it to the Vercel project as `CONVEX_DEPLOY_KEY` instead.)

3. Deploy:

   ```sh
   pnpm deploy:prod
   ```

   This pushes the backend functions to Convex, builds the site against that backend, and
   publishes it.

4. For search on the deployed site, save the YouTube key to the production backend:

   ```sh
   npx convex env set YOUTUBE_API_KEY your-key-here --prod
   ```

Anyone with the site's address can start a room, and anyone with a room's four-letter code
can join it. That suits friends and family. Rooms are deleted three days after their last
song.

## Working on it

| Command            | Does                                             |
| ------------------ | ------------------------------------------------ |
| `pnpm dev`         | Runs the backend and the site, reloading on save |
| `pnpm check`       | Checks formatting, lint and types                |
| `pnpm test`        | Tests the queue and the mic engine               |
| `pnpm build`       | Builds the site into `dist`                      |
| `pnpm build:pitch` | Tests and rebuilds the pitch detector            |

Built with [Vite+](https://viteplus.dev), React, Tailwind and Convex.

The pitch detector is Rust compiled to WebAssembly. The compiled file, `src/audio/pitch.wasm`,
is checked in, so you only need Rust to change it. With [Rust](https://rustup.rs) installed,
run `rustup target add wasm32-unknown-unknown` once, then `pnpm build:pitch` after each edit.

| Folder                                 | Holds                                                 |
| -------------------------------------- | ----------------------------------------------------- |
| `convex/`                              | Rooms, the song queue, playback state, YouTube search |
| `src/audio/`                           | The mic engine and singing scores                     |
| `pitch/`                               | The pitch detector, in Rust                           |
| `src/stage/`, `src/routes/Stage.tsx`   | The host screen and its mic desk                      |
| `src/remote/`, `src/routes/Remote.tsx` | The phone remote                                      |
| `src/components/`                      | Shared pieces: faders, the lyric wipe, the QR code    |
