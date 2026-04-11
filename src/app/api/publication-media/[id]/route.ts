import { NextResponse } from "next/server";

import {
  getPublicationMediaFileById,
  validatePublicationMediaToken,
} from "@/lib/media/publication-media";
import { getMediaStorage } from "@/lib/media/storage";

export const dynamic = "force-dynamic";

type PublicationMediaRouteProps = {
  params: Promise<{ id: string }>;
};

export async function GET(request: Request, { params }: PublicationMediaRouteProps) {
  const { id } = await params;
  const mediaId = Number(id);
  const token = new URL(request.url).searchParams.get("token")?.trim() || "";

  if (!Number.isInteger(mediaId) || mediaId <= 0) {
    return NextResponse.json({ error: "Invalid publication media id." }, { status: 400 });
  }

  if (!token || !validatePublicationMediaToken({ mediaId, token })) {
    return NextResponse.json({ error: "Invalid or expired publication media token." }, { status: 401 });
  }

  try {
    const media = await getPublicationMediaFileById(mediaId);

    if (!media) {
      return NextResponse.json({ error: "Publication media not found." }, { status: 404 });
    }

    const storage = getMediaStorage();
    const signedReadUrl = await storage.getSignedReadUrl?.(media.storageKey, {
      expiresInSeconds: 60 * 10,
    });

    if (signedReadUrl) {
      return NextResponse.redirect(signedReadUrl, {
        status: 307,
      });
    }

    const bytes = await storage.read(media.storageKey);

    if (!bytes) {
      return NextResponse.json({ error: "Stored publication media file not found." }, { status: 404 });
    }

    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "content-type": media.mimeType,
        "content-length": String(bytes.byteLength),
        "cache-control": "private, no-store",
        "content-disposition": `inline; filename="${media.originalFilename ?? `publication-media-${media.id}`}"`,
      },
    });
  } catch {
    return NextResponse.json({ error: "Publication media is temporarily unavailable." }, { status: 503 });
  }
}
