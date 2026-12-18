import { ApiError } from "../config";

export class ConnectedError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = "ConnectedError";
  }
}

export function publicConnectedError(error: unknown) {
  return error instanceof ConnectedError || error instanceof ApiError
    ? { status: error.status, body: { error: error.message, code: error.code } }
    : {
        status: 502,
        body: {
          error:
            "The connected investigation could not finish. Please try again later.",
          code: "CONNECTED_UNAVAILABLE",
        },
      };
}
