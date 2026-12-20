import { ActionCache } from "@convex-dev/action-cache";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import { action, env, internalAction } from "./_generated/server";

export type Video = {
  videoId: string;
  title: string;
  channel: string;
  durationSec?: number;
};

export type SearchResponse =
  | { ok: true; videos: Video[] }
  | { ok: false; reason: "no_key" | "quota" | "failed" };

export type LookupResponse =
  | { ok: true; video: Video }
  | { ok: false; reason: "blocked" | "not_found" | "failed" };

const API = "https://www.googleapis.com/youtube/v3";
const VIDEO_ID = /^[\w-]{11}$/;

// A YouTube search costs 100 of the 10,000 daily quota units, so repeat searches are
// served from the cache for a week.
const searchCache = new ActionCache(components.actionCache, {
  action: internal.youtube.fetchSearch,
  name: "youtube-search-v1",
  ttl: 7 * 24 * 60 * 60 * 1000,
});

export const search = action({
  args: {
    query: v.string(),
    flavor: v.union(v.literal("karaoke"), v.literal("lyrics"), v.literal("any")),
  },
  handler: async (ctx, { query, flavor }): Promise<SearchResponse> => {
    if (!env.YOUTUBE_API_KEY) return { ok: false, reason: "no_key" };
    const words = query.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 120);
    if (!words) return { ok: true, videos: [] };
    const q = flavor === "any" || words.includes(flavor) ? words : `${words} ${flavor}`;
    try {
      const videos: Video[] = await searchCache.fetch(ctx, { q });
      return { ok: true, videos };
    } catch (error) {
      console.error("YouTube search failed", error);
      return { ok: false, reason: String(error).includes("quota") ? "quota" : "failed" };
    }
  },
});

export const fetchSearch = internalAction({
  args: { q: v.string() },
  handler: async (_ctx, { q }): Promise<Video[]> => {
    const key = env.YOUTUBE_API_KEY;
    if (!key) throw new Error("YOUTUBE_API_KEY is not set");

    const searchUrl = new URL(`${API}/search`);
    searchUrl.search = new URLSearchParams({
      part: "id",
      type: "video",
      videoEmbeddable: "true",
      videoSyndicated: "true",
      maxResults: "20",
      q,
      key,
    }).toString();
    const found = await getJson(searchUrl);
    const ids: string[] = (found.items ?? [])
      .map((item: { id?: { videoId?: string } }) => item.id?.videoId)
      .filter((id: string | undefined): id is string => typeof id === "string");
    if (ids.length === 0) return [];

    return await describe(ids, key);
  },
});

/** Looks up one video from a pasted link. Works without an API key. */
export const lookup = action({
  args: { videoId: v.string() },
  handler: async (_ctx, { videoId }): Promise<LookupResponse> => {
    if (!VIDEO_ID.test(videoId)) return { ok: false, reason: "not_found" };
    try {
      if (env.YOUTUBE_API_KEY) {
        const [video] = await describe([videoId], env.YOUTUBE_API_KEY, { keepBlocked: true });
        if (!video) return { ok: false, reason: "not_found" };
        if (video.blocked) return { ok: false, reason: "blocked" };
        return { ok: true, video: video };
      }

      const url = new URL("https://www.youtube.com/oembed");
      url.search = new URLSearchParams({
        url: `https://www.youtube.com/watch?v=${videoId}`,
        format: "json",
      }).toString();
      const response = await fetch(url);
      // oEmbed answers 401 or 403 when the uploader has turned embedding off.
      if (response.status === 401 || response.status === 403) {
        return { ok: false, reason: "blocked" };
      }
      if (!response.ok) return { ok: false, reason: "not_found" };
      const data: { title?: string; author_name?: string } = await response.json();
      return {
        ok: true,
        video: { videoId, title: data.title ?? "Untitled video", channel: data.author_name ?? "" },
      };
    } catch (error) {
      console.error("YouTube lookup failed", error);
      return { ok: false, reason: "failed" };
    }
  },
});

type Described = Video & { blocked?: boolean };

async function describe(
  ids: string[],
  key: string,
  options: { keepBlocked?: boolean } = {},
): Promise<Described[]> {
  const url = new URL(`${API}/videos`);
  url.search = new URLSearchParams({
    part: "snippet,contentDetails,status",
    id: ids.join(","),
    key,
  }).toString();
  const data = await getJson(url);

  type Item = {
    id: string;
    snippet?: { title?: string; channelTitle?: string };
    contentDetails?: { duration?: string };
    status?: { embeddable?: boolean };
  };
  const byId = new Map<string, Item>((data.items ?? []).map((item: Item) => [item.id, item]));

  const videos: Described[] = [];
  for (const id of ids) {
    const item = byId.get(id);
    if (!item) continue;
    const blocked = item.status?.embeddable === false;
    if (blocked && !options.keepBlocked) continue;
    const video: Described = {
      videoId: id,
      title: item.snippet?.title ?? "Untitled video",
      channel: item.snippet?.channelTitle ?? "",
    };
    const durationSec = parseDuration(item.contentDetails?.duration);
    if (durationSec !== undefined) video.durationSec = durationSec;
    if (blocked) video.blocked = true;
    videos.push(video);
  }
  return videos;
}

async function getJson(url: URL) {
  const response = await fetch(url);
  if (!response.ok) {
    const body = await response.text();
    const quota = response.status === 403 && /quota/i.test(body);
    throw new Error(quota ? "quota exceeded" : `YouTube answered ${response.status}`);
  }
  return await response.json();
}

/** "PT3M42S" → 222 */
function parseDuration(iso: string | undefined): number | undefined {
  if (!iso) return undefined;
  const match = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!match) return undefined;
  const [, days, hours, minutes, seconds] = match;
  return (
    Number(days ?? 0) * 86400 +
    Number(hours ?? 0) * 3600 +
    Number(minutes ?? 0) * 60 +
    Number(seconds ?? 0)
  );
}
