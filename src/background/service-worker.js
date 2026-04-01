import {
  EXPORT_HEADERS,
  EXPORT_SHEET_TITLE,
  JOB_TIMEOUTS_MS,
  MESSAGE_TYPES
} from "../shared/constants.js";
import { getSettings, saveSettings } from "../shared/storage.js";
import { extractSpreadsheetId } from "../shared/url.js";

let activeJob = null;
let activeJobTimeout = null;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then((response) => sendResponse({ ok: true, ...response }))
    .catch((error) => sendResponse({ ok: false, error: error.message || "Unknown error" }));

  return true;
});

async function handleMessage(message) {
  switch (message?.type) {
    case MESSAGE_TYPES.getPopupState:
      return getPopupState();
    case MESSAGE_TYPES.getExportState:
      return getExportState();
    case MESSAGE_TYPES.connectGoogle:
      await getAccessToken({ interactive: true });
      return getPopupState();
    case MESSAGE_TYPES.clearSpreadsheet:
      return clearSpreadsheet();
    case MESSAGE_TYPES.disconnectGoogle:
      await disconnectGoogle();
      return getPopupState();
    case MESSAGE_TYPES.saveSpreadsheetUrl:
      return saveSpreadsheet(message.payload?.spreadsheetUrl || "");
    case MESSAGE_TYPES.startExportJob:
      return startExportJob(message.payload?.mode || "single");
    case MESSAGE_TYPES.cancelExportJob:
      return cancelExportJob(message.payload?.jobId || "");
    case MESSAGE_TYPES.appendSingleProfile:
      return appendSingleProfile(message.payload);
    case MESSAGE_TYPES.appendBulkResults:
      return appendBulkResults(message.payload);
    default:
      throw new Error("Unsupported message type.");
  }
}

async function getPopupState() {
  const settings = await getSettings();
  const connected = await hasGoogleAuth();

  return {
    settings,
    auth: {
      connected,
      email: connected ? await getGoogleProfileEmail() : ""
    },
    activeJob
  };
}

function getExportState() {
  return { activeJob };
}

async function saveSpreadsheet(spreadsheetUrl) {
  await ensureAuthenticated();

  const spreadsheetId = extractSpreadsheetId(spreadsheetUrl);
  await initializeSpreadsheet(spreadsheetId);
  await saveSettings({ spreadsheetId, spreadsheetUrl });

  return {
    settings: {
      spreadsheetId,
      spreadsheetUrl
    }
  };
}

async function clearSpreadsheet() {
  await saveSettings({ spreadsheetId: "", spreadsheetUrl: "" });

  return {
    settings: {
      spreadsheetId: "",
      spreadsheetUrl: ""
    }
  };
}

function startExportJob(mode) {
  if (activeJob) {
    throw new Error("Another export is already running.");
  }

  const supportedMode = mode === "bulk" ? "bulk" : "single";
  activeJob = {
    id: crypto.randomUUID(),
    mode: supportedMode,
    startedAt: Date.now()
  };

  resetActiveJobTimeout(JOB_TIMEOUTS_MS[supportedMode]);

  return { activeJob };
}

function cancelExportJob(jobId) {
  if (activeJob?.id === jobId) {
    clearActiveJob();
  }

  return { activeJob };
}

async function appendSingleProfile(payload = {}) {
  validateActiveJob(payload.jobId, "single");
  await ensureConfigured();
  await ensureAuthenticated();

  try {
    const row = normalizeRow(payload.row);

    if (!row.fullName || !row.linkedInUrl) {
      throw new Error("Full name and LinkedIn URL are required.");
    }

    const count = await appendRows([row]);
    return { count, skipped: 1 - count };
  } finally {
    clearActiveJob();
  }
}

async function appendBulkResults(payload = {}) {
  validateActiveJob(payload.jobId, "bulk");
  await ensureConfigured();
  await ensureAuthenticated();

  try {
    const rows = (payload.rows || []).map(normalizeRow).filter((row) => row.fullName && row.linkedInUrl);

    if (!rows.length) {
      throw new Error("No exportable results found on the page.");
    }

    const count = await appendRows(rows, { retryOnce: true });
    return { count, skipped: rows.length - count };
  } finally {
    clearActiveJob();
  }
}

function validateActiveJob(jobId, mode) {
  if (!activeJob || activeJob.id !== jobId) {
    throw new Error("No active export job was found.");
  }

  if (activeJob.mode !== mode) {
    throw new Error("Export job type mismatch.");
  }
}

function clearActiveJob() {
  if (activeJobTimeout) {
    clearTimeout(activeJobTimeout);
    activeJobTimeout = null;
  }

  activeJob = null;
}

function resetActiveJobTimeout(timeoutMs) {
  if (activeJobTimeout) {
    clearTimeout(activeJobTimeout);
  }

  activeJobTimeout = setTimeout(() => {
    activeJob = null;
    activeJobTimeout = null;
  }, timeoutMs);
}

async function ensureConfigured() {
  const settings = await getSettings();

  if (!settings.spreadsheetId) {
    throw new Error("Set a spreadsheet URL in the extension popup.");
  }

  return settings;
}

async function ensureAuthenticated() {
  try {
    await getAccessToken({ interactive: false });
  } catch {
    throw new Error("Connect Google in the extension popup.");
  }
}

async function hasGoogleAuth() {
  try {
    await getAccessToken({ interactive: false });
    return true;
  } catch {
    return false;
  }
}

async function disconnectGoogle() {
  try {
    const token = await getAccessToken({ interactive: false });
    await fetch(`https://accounts.google.com/o/oauth2/revoke?token=${encodeURIComponent(token)}`);
    await chrome.identity.removeCachedAuthToken({ token });
  } catch {
    // Token may already be invalid — that's fine.
  }

  try {
    await chrome.identity.clearAllCachedAuthTokens();
  } catch {
    // Not supported in all environments.
  }
}

async function getGoogleProfileEmail() {
  try {
    const profile = await chrome.identity.getProfileUserInfo({ accountStatus: "ANY" });
    return profile.email || "";
  } catch {
    return "";
  }
}

async function getAccessToken({ interactive }) {
  const result = await chrome.identity.getAuthToken({ interactive });
  return typeof result === "string" ? result : result?.token;
}

async function initializeSpreadsheet(spreadsheetId) {
  const spreadsheet = await fetchSheetsJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=sheets.properties(sheetId,title)`,
    {},
    { retryOnUnauthorized: false }
  );

  const existingSheet = spreadsheet.sheets?.find(
    (sheet) => sheet.properties?.title === EXPORT_SHEET_TITLE
  );

  if (!existingSheet) {
    await fetchSheetsJson(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      {
        method: "POST",
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: {
                  title: EXPORT_SHEET_TITLE
                }
              }
            }
          ]
        })
      }
    );
  }

  const headerRange = encodeA1Range(`${quoteSheetTitle(EXPORT_SHEET_TITLE)}!A1:F1`);
  const existingHeaders = await fetchSheetsJson(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${headerRange}`,
    {},
    { retryOnUnauthorized: false }
  );

  const headerRow = existingHeaders.values?.[0] || [];
  const matchesHeader =
    headerRow.length === EXPORT_HEADERS.length &&
    EXPORT_HEADERS.every((header, index) => headerRow[index] === header);

  if (!matchesHeader) {
    await fetchSheetsJson(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${headerRange}?valueInputOption=RAW`,
      {
        method: "PUT",
        body: JSON.stringify({
          range: `${quoteSheetTitle(EXPORT_SHEET_TITLE)}!A1:F1`,
          majorDimension: "ROWS",
          values: [EXPORT_HEADERS]
        })
      }
    );
  }
}

async function appendRows(rows, { retryOnce = false } = {}) {
  const settings = await ensureConfigured();
  const existing = await fetchExistingRows(settings.spreadsheetId);
  const filtered = rows.filter((row) => !isDuplicate(row, existing));

  if (!filtered.length) {
    return 0;
  }

  const appendRange = encodeA1Range(`${quoteSheetTitle(EXPORT_SHEET_TITLE)}!A:F`);
  const body = {
    majorDimension: "ROWS",
    values: filtered.map((row) => [
      row.fullName,
      row.title,
      row.company,
      row.location,
      row.linkedInUrl,
      row.headline
    ])
  };

  try {
    await fetchSheetsJson(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        settings.spreadsheetId
      )}/values/${appendRange}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      {
        method: "POST",
        body: JSON.stringify(body)
      }
    );
  } catch (error) {
    if (!retryOnce) {
      throw error;
    }

    await fetchSheetsJson(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        settings.spreadsheetId
      )}/values/${appendRange}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      {
        method: "POST",
        body: JSON.stringify(body)
      }
    );
  }

  return filtered.length;
}

async function fetchExistingRows(spreadsheetId) {
  const range = encodeA1Range(`${quoteSheetTitle(EXPORT_SHEET_TITLE)}!A:F`);

  try {
    const data = await fetchSheetsJson(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${range}`,
      {},
      { retryOnUnauthorized: true }
    );

    return (data.values || []).slice(1);
  } catch {
    return [];
  }
}

function isDuplicate(row, existingRows) {
  const url = row.linkedInUrl.toLowerCase();
  const name = row.fullName.toLowerCase();
  const title = row.title.toLowerCase();

  return existingRows.some((existing) => {
    const existingUrl = (existing[4] || "").toLowerCase();
    const existingName = (existing[0] || "").toLowerCase();
    const existingTitle = (existing[1] || "").toLowerCase();

    if (url && existingUrl && url === existingUrl) {
      return true;
    }

    if (name && existingName && name === existingName && title && existingTitle && title === existingTitle) {
      return true;
    }

    return false;
  });
}

function normalizeRow(row = {}) {
  return {
    fullName: (row.fullName || "").trim(),
    title: (row.title || "").trim(),
    company: (row.company || "").trim(),
    location: (row.location || "").trim(),
    linkedInUrl: (row.linkedInUrl || "").trim(),
    headline: (row.headline || "").trim()
  };
}

async function fetchSheetsJson(url, init = {}, options = {}) {
  const token = await getAccessToken({ interactive: false });
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(init.headers || {})
    }
  });

  if (response.status === 401 && options.retryOnUnauthorized !== false) {
    await chrome.identity.removeCachedAuthToken({ token });
    const freshToken = await getAccessToken({ interactive: false });
    const retryResponse = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${freshToken}`,
        "Content-Type": "application/json",
        ...(init.headers || {})
      }
    });

    if (!retryResponse.ok) {
      throw await buildSheetsError(retryResponse);
    }

    return retryResponse.json();
  }

  if (!response.ok) {
    throw await buildSheetsError(response);
  }

  return response.json();
}

async function buildSheetsError(response) {
  let message = "Google Sheets request failed.";

  try {
    const data = await response.json();
    message = data.error?.message || message;
  } catch {
    message = `${message} (${response.status})`;
  }

  return new Error(message);
}

function encodeA1Range(range) {
  return encodeURIComponent(range);
}

function quoteSheetTitle(title) {
  return `'${title.replace(/'/g, "''")}'`;
}
