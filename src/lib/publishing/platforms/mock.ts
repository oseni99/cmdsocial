import {
  PermanentPublishError,
  ReconnectRequiredError,
  RetryablePublishError,
} from "@/lib/publishing/errors";
import type {
  PublishablePublication,
  PublishResult,
  PublishingAdapter,
} from "@/lib/publishing/platforms/types";

export class MockPublishingAdapter implements PublishingAdapter {
  async publish(publication: PublishablePublication): Promise<PublishResult> {
    if (
      publication.connectedAccountStatus !== "active" ||
      publication.authorizationStatus !== "active"
    ) {
      throw new ReconnectRequiredError(
        `The ${publication.connectedAccountLabel} connection needs attention before publishing can continue.`,
        "connection_unavailable",
      );
    }

    const normalizedBody = publication.variantBody.toLowerCase();

    if (normalizedBody.includes("#force-reconnect")) {
      throw new ReconnectRequiredError(
        "Publishing was stopped because the connection must be revalidated.",
        "forced_reconnect",
      );
    }

    if (normalizedBody.includes("#force-retry")) {
      throw new RetryablePublishError(
        "The platform returned a temporary error. A retry has been scheduled.",
        "forced_retry",
      );
    }

    if (normalizedBody.includes("#force-fail")) {
      throw new PermanentPublishError(
        "The platform rejected this content and no retry will be attempted.",
        "forced_failure",
      );
    }

    return {
      externalPostId: `${publication.connectedAccountPlatform}-${publication.publicationId}-${Date.now()}`,
      platformResponse: {
        mock: true,
        account: publication.connectedAccountLabel,
        title: publication.variantTitle ?? publication.contentItemTitle ?? "Untitled",
      },
    };
  }
}
