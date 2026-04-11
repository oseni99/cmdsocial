export class RetryablePublishError extends Error {
  code: string;
  platformResponse: Record<string, unknown> | null;

  constructor(
    message: string,
    code = "temporary_platform_error",
    platformResponse: Record<string, unknown> | null = null,
  ) {
    super(message);
    this.name = "RetryablePublishError";
    this.code = code;
    this.platformResponse = platformResponse;
  }
}

export class ReconnectRequiredError extends Error {
  code: string;
  platformResponse: Record<string, unknown> | null;

  constructor(
    message: string,
    code = "reconnect_required",
    platformResponse: Record<string, unknown> | null = null,
  ) {
    super(message);
    this.name = "ReconnectRequiredError";
    this.code = code;
    this.platformResponse = platformResponse;
  }
}

export class PermanentPublishError extends Error {
  code: string;
  platformResponse: Record<string, unknown> | null;

  constructor(
    message: string,
    code = "publish_failed",
    platformResponse: Record<string, unknown> | null = null,
  ) {
    super(message);
    this.name = "PermanentPublishError";
    this.code = code;
    this.platformResponse = platformResponse;
  }
}
