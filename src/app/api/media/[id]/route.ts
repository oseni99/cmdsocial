import { NextResponse } from "next/server";

import { getCurrentSession, isAuthRequiredError } from "@/lib/auth/session";
import { getUserAccessibleMediaAssetFile } from "@/lib/media/assets";
import { getMediaStorage } from "@/lib/media/storage";

export const dynamic = "force-dynamic";
export const AUTHENTICATED_MEDIA_CACHE_CONTROL = "private, max-age=86400";

type MediaRouteProps = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, { params }: MediaRouteProps) {
  const { id } = await params;
  const mediaAssetId = Number(id);

  if (!Number.isInteger(mediaAssetId) || mediaAssetId <= 0) {
    return NextResponse.json({ error: "Invalid media asset id." }, { status: 400 });
  }

  try {
    const session = await getCurrentSession();

    if (!session) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const asset = await getUserAccessibleMediaAssetFile({
      userId: session.userId,
      mediaAssetId,
    });

    if (!asset) {
      return NextResponse.json({ error: "Media asset not found." }, { status: 404 });
    }

    const bytes = await getMediaStorage().read(asset.storageKey);

    if (!bytes) {
      return NextResponse.json({ error: "Stored media file not found." }, { status: 404 });
    }

    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "content-type": asset.mimeType,
        "content-length": String(bytes.byteLength),
        "cache-control": AUTHENTICATED_MEDIA_CACHE_CONTROL,
        "content-disposition": `inline; filename="${asset.originalFilename ?? `asset-${asset.assetId}`}"`,
      },
    });
  } catch (error) {
    if (isAuthRequiredError(error)) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    return NextResponse.json({ error: "Media preview unavailable." }, { status: 503 });
  }
}
