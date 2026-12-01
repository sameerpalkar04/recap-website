/**
 * Turns a Gemini SDK error into a short, useful line for the server log: the HTTP status and Google's own
 * reason (e.g. "models/x is not found" or "API key not valid"). The SDK keeps that reason in different
 * places depending on the call, so look in each of them. Keys are never included.
 */
export function describeProviderError(error) {
  if (!error) return 'unknown error';
  const status = error.status ?? error.statusCode ?? error.code ?? null;
  const candidates = [error.error?.message, error.data$?.error?.message];
  if (typeof error.body === 'string' && error.body.trim()) {
    try {
      const parsed = JSON.parse(error.body);
      candidates.push(parsed?.error?.message ?? parsed?.message, parsed?.error?.status ? `(${parsed.error.status})` : null);
    } catch {
      candidates.push(error.body);
    }
  }
  candidates.push(error.message);
  let reason = candidates.filter((item) => typeof item === 'string' && item.trim() && !/^API error occurred: \{"httpMeta"/.test(item)).join(' ')
    || String(error.message ?? 'unknown error');
  // Google often returns its error as JSON inside the message text: keep just the readable parts.
  const json = reason.indexOf('{"error"');
  if (json >= 0) {
    try {
      const parsed = JSON.parse(reason.slice(json, reason.lastIndexOf('}') + 1));
      const why = parsed.error?.details?.find((item) => item.reason)?.reason;
      reason = [parsed.error?.message, why ? `(${why})` : parsed.error?.status ? `(${parsed.error.status})` : null].filter(Boolean).join(' ') || reason;
    } catch { /* not JSON after all */ }
  }
  const safe = reason.replace(/(key=|api[_-]?key["':\s]+)[A-Za-z0-9_\-]{10,}/gi, '$1[redacted]').replace(/\s+/g, ' ').trim().slice(0, 500);
  return status ? `${status} ${safe}` : safe;
}

/** What to try, for the statuses that usually mean the setup (not Google) is the problem. */
export function providerHint(error) {
  const status = Number(error?.status ?? error?.statusCode);
  const text = describeProviderError(error);
  if (/API_KEY_INVALID|API key not valid|API_KEY_SERVICE_BLOCKED|PERMISSION_DENIED|API key expired/i.test(text)) {
    return 'Check GEMINI_API_KEY in backend/.env: Google rejected the key. Create a new key in Google AI Studio and paste it in.';
  }
  if (status === 400 && !/not found|model/i.test(text)) return 'Check GEMINI_API_KEY and GEMINI_MODEL in backend/.env; the "Gemini check" line logged at startup says which one is wrong.';
  if (status === 400 || status === 404) return 'Check GEMINI_MODEL in backend/.env: the model name may be wrong or not available to this API key.';
  if (status === 401 || status === 403) return 'Check GEMINI_API_KEY in backend/.env: the key may be invalid, restricted, or the Gemini API is not enabled for its project.';
  if (status === 429) return 'Gemini rate limit or quota reached.';
  return '';
}

/** An error whose message is safe to show to users even though it's a 5xx. */
export function publicError(message, status) {
  const error = new Error(message);
  error.status = status;
  error.expose = true;
  return error;
}
