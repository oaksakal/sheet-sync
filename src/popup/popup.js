import { MESSAGE_TYPES } from "../shared/constants.js";

const authEmail = document.querySelector("#auth-email");
const authStatus = document.querySelector("#auth-status");
const cancelChangeButton = document.querySelector("#cancel-change-button");
const changeSheetButton = document.querySelector("#change-sheet-button");
const connectButton = document.querySelector("#connect-button");
const disconnectButton = document.querySelector("#disconnect-button");
const disconnectSheetButton = document.querySelector("#disconnect-sheet-button");
const message = document.querySelector("#message");
const saveButton = document.querySelector("#save-button");
const spreadsheetConnected = document.querySelector("#spreadsheet-connected");
const spreadsheetEditor = document.querySelector("#spreadsheet-editor");
const spreadsheetInput = document.querySelector("#spreadsheet-url");
const spreadsheetLink = document.querySelector("#spreadsheet-link");
const spreadsheetLinkMeta = document.querySelector("#spreadsheet-link-meta");

let isEditingSpreadsheet = false;
let isActionPending = false;
let popupState = {
  activeJob: null,
  auth: {
    connected: false,
    email: ""
  },
  settings: {
    spreadsheetUrl: ""
  }
};

bootstrap().catch((error) => setMessage(error.message, true));

connectButton.addEventListener("click", async () => {
  await runAction(async () => {
    await sendMessage(MESSAGE_TYPES.connectGoogle);
    isEditingSpreadsheet = false;
    return "Google connected.";
  });
});

disconnectButton.addEventListener("click", async () => {
  await runAction(async () => {
    await sendMessage(MESSAGE_TYPES.disconnectGoogle);
    isEditingSpreadsheet = false;
    return "Google disconnected.";
  });
});

changeSheetButton.addEventListener("click", () => {
  isEditingSpreadsheet = true;
  render();
});

disconnectSheetButton.addEventListener("click", async () => {
  await runAction(async () => {
    await sendMessage(MESSAGE_TYPES.clearSpreadsheet);
    isEditingSpreadsheet = false;
    return "Spreadsheet disconnected.";
  });
});

cancelChangeButton.addEventListener("click", () => {
  isEditingSpreadsheet = false;
  render();
});

saveButton.addEventListener("click", async () => {
  const spreadsheetUrl = spreadsheetInput.value.trim();
  await runAction(async () => {
    await sendMessage(MESSAGE_TYPES.saveSpreadsheetUrl, { spreadsheetUrl });
    isEditingSpreadsheet = false;
    return "Spreadsheet saved.";
  });
});

async function bootstrap() {
  await refreshState();
}

async function refreshState(successMessage = "") {
  popupState = await sendMessage(MESSAGE_TYPES.getPopupState);

  if (!popupState.auth.connected || !popupState.settings.spreadsheetUrl) {
    isEditingSpreadsheet = false;
  }

  render();

  if (successMessage) {
    setMessage(successMessage);
  } else if (popupState.activeJob) {
    setMessage(`Export in progress: ${popupState.activeJob.mode}.`);
  } else {
    setMessage("");
  }
}

async function runAction(callback) {
  isActionPending = true;
  setMessage("");
  render();

  try {
    const successMessage = await callback();
    await refreshState(successMessage);
  } catch (error) {
    await refreshState();
    setMessage(error.message, true);
  } finally {
    isActionPending = false;
    render();
  }
}

function render() {
  const { activeJob, auth, settings } = popupState;
  const hasSpreadsheet = Boolean(settings.spreadsheetUrl);
  const isBusy = Boolean(activeJob) || isActionPending;

  authStatus.textContent = auth.connected
    ? "Connected. Ready to validate a spreadsheet."
    : "Not connected.";
  authEmail.hidden = !auth.connected || !auth.email;
  authEmail.textContent = auth.email ? `Connected as ${auth.email}` : "";

  connectButton.hidden = auth.connected;
  disconnectButton.hidden = !auth.connected;
  connectButton.disabled = isBusy;
  disconnectButton.disabled = isBusy;

  renderSpreadsheetState({
    connected: auth.connected,
    spreadsheetUrl: settings.spreadsheetUrl || "",
    activeJob,
    hasSpreadsheet
  });
}

function renderSpreadsheetState({ connected, spreadsheetUrl, activeJob, hasSpreadsheet = Boolean(spreadsheetUrl) }) {
  const isBusy = Boolean(activeJob) || isActionPending;
  const shouldShowReadonly = hasSpreadsheet && !isEditingSpreadsheet;
  const shouldShowEditor = !hasSpreadsheet || isEditingSpreadsheet;

  spreadsheetConnected.hidden = !shouldShowReadonly;
  spreadsheetEditor.hidden = !shouldShowEditor;

  if (shouldShowEditor) {
    spreadsheetInput.value = spreadsheetUrl;
  }

  spreadsheetInput.disabled = !connected || isBusy;
  saveButton.disabled = !connected || isBusy;
  cancelChangeButton.hidden = !connected || !hasSpreadsheet || !isEditingSpreadsheet;
  cancelChangeButton.disabled = isBusy;
  changeSheetButton.disabled = !connected || isBusy;
  disconnectSheetButton.disabled = isBusy;

  spreadsheetLink.textContent = formatDisplayUrl(spreadsheetUrl);
  spreadsheetLink.href = spreadsheetUrl || "#";
  spreadsheetLink.title = spreadsheetUrl || "";
  spreadsheetLinkMeta.textContent = spreadsheetUrl || "";
}

function formatDisplayUrl(url) {
  if (!url) {
    return "";
  }

  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname}`;
  } catch {
    return url;
  }
}

function setMessage(text, isError = false) {
  message.textContent = text || "";
  message.dataset.error = isError ? "true" : "";
  message.style.color = isError ? "#b45309" : "#b45309";
}

async function sendMessage(type, payload = {}) {
  const response = await chrome.runtime.sendMessage({ type, payload });

  if (!response?.ok) {
    throw new Error(response?.error || "Extension request failed.");
  }

  return response;
}
