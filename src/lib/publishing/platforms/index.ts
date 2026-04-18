import { FacebookPublishingAdapter } from "@/lib/publishing/platforms/facebook";
import { InstagramPublishingAdapter } from "@/lib/publishing/platforms/instagram";
import type { PublishingAdapter } from "@/lib/publishing/platforms/types";
import { LinkedInPublishingAdapter } from "@/lib/publishing/platforms/linkedin";
import { MockPublishingAdapter } from "@/lib/publishing/platforms/mock";
import { TikTokPublishingAdapter } from "@/lib/publishing/platforms/tiktok";
import { ThreadsPublishingAdapter } from "@/lib/publishing/platforms/threads";
import { XPublishingAdapter } from "@/lib/publishing/platforms/x";
import { YouTubePublishingAdapter } from "@/lib/publishing/platforms/youtube";

const facebookAdapter = new FacebookPublishingAdapter();
const instagramAdapter = new InstagramPublishingAdapter();
const mockAdapter = new MockPublishingAdapter();
const linkedInAdapter = new LinkedInPublishingAdapter();
const threadsAdapter = new ThreadsPublishingAdapter();
const tikTokAdapter = new TikTokPublishingAdapter();
const xAdapter = new XPublishingAdapter();
const youtubeAdapter = new YouTubePublishingAdapter();

export function getPublishingAdapter(
  platform: "linkedin" | "x" | "instagram" | "facebook" | "threads" | "tiktok" | "youtube",
): PublishingAdapter {
  if (platform === "linkedin") {
    return linkedInAdapter;
  }

  if (platform === "x") {
    return xAdapter;
  }

  if (platform === "facebook") {
    return facebookAdapter;
  }

  if (platform === "instagram") {
    return instagramAdapter;
  }

  if (platform === "threads") {
    return threadsAdapter;
  }

  if (platform === "tiktok") {
    return tikTokAdapter;
  }

  if (platform === "youtube") {
    return youtubeAdapter;
  }

  return mockAdapter;
}
