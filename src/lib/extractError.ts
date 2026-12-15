export interface ExtractUiError {
  summary: string;
  detail?: string;
}

export interface ExtractErrorLabels {
  errorGeneric: string;
  errorQuota: string;
  errorKeyMissing: string;
}

/**
 * Format an unsuccessful /api/extract response so the UI displays both a clear
 * localized action summary and the exact upstream error reason.
 */
export function formatExtractHttpError(params: {
  status: number;
  statusText?: string;
  rawText: string;
  labels: ExtractErrorLabels;
}): ExtractUiError {
  let errPayload: { error?: string; code?: string } = {};
  if (params.rawText) {
    try {
      errPayload = JSON.parse(params.rawText) as { error?: string; code?: string };
    } catch {
      // Non-JSON proxy/server error body; fall back to stripped text snippet below.
    }
  }

  const upstreamReason =
    errPayload.error?.trim() ||
    params.rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180) ||
    params.statusText?.trim() ||
    params.labels.errorGeneric;

  const statusTag = errPayload.code
    ? `HTTP ${params.status} (${errPayload.code})`
    : `HTTP ${params.status}`;

  let summary: string;
  if (
    params.status === 429 ||
    errPayload.code === 'FREE_QUOTA_EXCEEDED' ||
    errPayload.code === 'RATE_LIMIT'
  ) {
    summary = params.labels.errorQuota;
  } else if (errPayload.code === 'KEY_NOT_CONFIGURED' && params.status === 503) {
    summary = params.labels.errorKeyMissing;
  } else {
    summary = upstreamReason;
  }

  return {
    summary,
    detail: `${statusTag}: ${upstreamReason}`,
  };
}
