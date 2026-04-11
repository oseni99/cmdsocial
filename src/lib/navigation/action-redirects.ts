import { isRedirectError } from "next/dist/client/components/redirect-error";

export function rethrowRedirectError(error: unknown) {
  if (isRedirectError(error)) {
    throw error;
  }
}

export function getActionErrorMessage(error: unknown, fallbackMessage: string) {
  rethrowRedirectError(error);

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallbackMessage;
}
