const SPREADSHEET_ID_PATTERN = /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/;
const RAW_ID_PATTERN = /^[a-zA-Z0-9-_]{20,}$/;

export function extractSpreadsheetId(value) {
  if (!value) {
    throw new Error("Paste a Google Sheets URL.");
  }

  const trimmed = value.trim();
  const match = trimmed.match(SPREADSHEET_ID_PATTERN);

  if (match) {
    return match[1];
  }

  if (RAW_ID_PATTERN.test(trimmed)) {
    return trimmed;
  }

  throw new Error("Could not extract a spreadsheet ID from that value.");
}

export function normalizeLinkedInUrl(url) {
  try {
    const parsed = new URL(url, window.location.origin);
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return url || "";
  }
}
