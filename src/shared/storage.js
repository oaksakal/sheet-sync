import { STORAGE_KEYS } from "./constants.js";

export async function getSettings() {
  const values = await chrome.storage.local.get([
    STORAGE_KEYS.spreadsheetId,
    STORAGE_KEYS.spreadsheetUrl
  ]);

  return {
    spreadsheetId: values[STORAGE_KEYS.spreadsheetId] || "",
    spreadsheetUrl: values[STORAGE_KEYS.spreadsheetUrl] || ""
  };
}

export async function saveSettings(settings) {
  await chrome.storage.local.set({
    [STORAGE_KEYS.spreadsheetId]: settings.spreadsheetId || "",
    [STORAGE_KEYS.spreadsheetUrl]: settings.spreadsheetUrl || ""
  });
}
