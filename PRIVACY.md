# Privacy Policy — SheetSync

**Last updated:** April 1, 2026

## What SheetSync does

SheetSync is a Chrome extension that helps users export publicly visible profile data from LinkedIn and LinkedIn Sales Navigator directly into a Google Sheets spreadsheet of their choosing.

## Data collection

SheetSync does **not** collect, store, transmit, or share any personal data with any server, third party, or analytics service. There is no backend. The extension runs entirely in the user's browser.

## Data flow

- Profile data (name, title, company, location, LinkedIn URL, headline) is read from LinkedIn pages the user is actively viewing.
- This data is sent directly from the user's browser to the user's own Google Sheets spreadsheet via the Google Sheets API.
- No data passes through any intermediary server.

## Permissions used

| Permission | Purpose |
|---|---|
| **identity** | Authenticates the user with their Google account so the extension can write to their Google Sheet. |
| **identity.email** | Displays the connected Google account email in the extension popup for confirmation. |
| **storage** | Saves the user's chosen spreadsheet URL locally in the browser between sessions. |
| **Host access to linkedin.com** | Allows the content script to read profile data from LinkedIn pages and inject export buttons. |
| **Host access to sheets.googleapis.com** | Allows the extension to read and append rows in the user's Google Sheet. |

## Google user data

SheetSync accesses Google Sheets via OAuth 2.0 with the `spreadsheets` scope. The extension only reads and writes to the specific spreadsheet the user has configured. No other Google data is accessed. Access tokens are managed by Chrome's identity API and are not stored or transmitted by the extension.

## Local storage

The only data stored locally (via Chrome's storage API) is the user's configured spreadsheet URL and ID. No personal data, credentials, or LinkedIn data is persisted locally.

## Third-party services

SheetSync does not use any analytics, tracking, advertising, or error-reporting services.

## Changes to this policy

If this policy is updated, the changes will be reflected on this page with an updated date.

## Contact

For questions about this privacy policy, contact: oaksakal@gmail.com
