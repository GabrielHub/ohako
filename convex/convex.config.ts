import cache from "@convex-dev/action-cache/convex.config.js";
import { defineApp } from "convex/server";
import { v } from "convex/values";

const app = defineApp({
  env: {
    // Optional. Without it, song search is off and people paste YouTube links instead.
    YOUTUBE_API_KEY: v.optional(v.string()),
  },
});

app.use(cache);

export default app;
