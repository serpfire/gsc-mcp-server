import { logger } from "./logger.js";

export class GscError extends Error {
  constructor(message, { code, statusCode, details } = {}) {
    super(message);
    this.name = "GscError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function isAuthError(error) {
  const status = error?.statusCode ?? error?.response?.status ?? error?.code;
  const message = error?.message ?? "";
  const code = error?.code ?? "";

  return (
    status === 401 ||
    status === 403 ||
    code === "UNAUTHENTICATED" ||
    code === "PERMISSION_DENIED" ||
    message.includes("invalid_grant") ||
    message.includes("Token has been expired or revoked") ||
    message.includes("Request had insufficient authentication scopes") ||
    message.includes("The caller does not have permission")
  );
}

function buildAuthRecoveryHint(error) {
  const message = error?.message ?? "";

  if (message.includes("insufficient authentication scopes")) {
    return (
      "\n\nRecovery: Your token lacks the required scopes. " +
      "Run the switch_account tool to re-authenticate with the correct permissions."
    );
  }

  if (message.includes("does not have permission") || error?.statusCode === 403) {
    return (
      "\n\nRecovery: The authenticated account may not have access to this property. " +
      "Run the switch_account tool to sign in with a different Google account, " +
      "or verify your account has been granted access in Google Search Console."
    );
  }

  return (
    "\n\nRecovery: Run the switch_account tool to re-authenticate, " +
    "or restart the MCP server to trigger a fresh login."
  );
}

export function normalizeGoogleError(error) {
  const status = error?.response?.status ?? error?.code;
  const message =
    error?.response?.data?.error?.message ??
    error?.errors?.[0]?.message ??
    error?.message ??
    "Unknown Google API error";
  const code =
    error?.response?.data?.error?.status ??
    error?.errors?.[0]?.reason ??
    "UNKNOWN";

  return new GscError(message, {
    code,
    statusCode: status,
    details: error?.response?.data?.error?.details,
  });
}

export function toMcpError(error) {
  if (error instanceof GscError) {
    const authHint = isAuthError(error) ? buildAuthRecoveryHint(error) : "";

    logger.error("GSC API error", {
      message: error.message,
      code: error.code,
      statusCode: error.statusCode,
    });

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              error: true,
              message: error.message + authHint,
              code: error.code,
              statusCode: error.statusCode,
            },
            null,
            2
          ),
        },
      ],
      isError: true,
    };
  }

  const authHint = isAuthError(error) ? buildAuthRecoveryHint(error) : "";

  logger.error("Unexpected error", { message: error?.message, stack: error?.stack });
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(
          {
            error: true,
            message: (error?.message ?? "An unexpected error occurred") + authHint,
            code: "INTERNAL_ERROR",
          },
          null,
          2
        ),
      },
    ],
    isError: true,
  };
}
