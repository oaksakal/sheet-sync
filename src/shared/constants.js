export const EXPORT_SHEET_TITLE = "LinkedIn Export";
export const EXPORT_HEADERS = [
  "Full Name",
  "Title",
  "Company",
  "Location",
  "LinkedIn URL",
  "Headline"
];

export const STORAGE_KEYS = {
  spreadsheetId: "spreadsheetId",
  spreadsheetUrl: "spreadsheetUrl"
};

export const MESSAGE_TYPES = {
  appendBulkResults: "APPEND_BULK_RESULTS",
  appendSingleProfile: "APPEND_SINGLE_PROFILE",
  cancelExportJob: "CANCEL_EXPORT_JOB",
  clearSpreadsheet: "CLEAR_SPREADSHEET",
  connectGoogle: "CONNECT_GOOGLE",
  disconnectGoogle: "DISCONNECT_GOOGLE",
  getExportState: "GET_EXPORT_STATE",
  getPopupState: "GET_POPUP_STATE",
  saveSpreadsheetUrl: "SAVE_SPREADSHEET_URL",
  startExportJob: "START_EXPORT_JOB"
};

export const JOB_TIMEOUTS_MS = {
  bulk: 2 * 60 * 1000,
  single: 45 * 1000
};
