export type ApiError = {
  error: { code: string; message: string; fields?: { path: string; message: string }[] };
};

export function apiError(code: string, message: string, fields?: { path: string; message: string }[]): ApiError {
  return { error: fields ? { code, message, fields } : { code, message } };
}
