# SheetSync

Chrome extension that exports LinkedIn profile data and Sales Navigator search results into Google Sheets.

## Supported MVP Surfaces

- LinkedIn standard profile pages
- Sales Navigator lead pages
- Sales Navigator search results pages

## What It Exports

Columns written into the `LinkedIn Export` sheet tab:

`Full Name | Title | Company | Location | LinkedIn URL | Headline`

Bulk Sales Navigator search export only fills:

- `Full Name`
- `LinkedIn URL`

All other columns are left blank for those rows.

## Setup

1. Create a Google OAuth client for the extension and replace the placeholder `oauth2.client_id` in `manifest.json`.
2. Load the extension in Chrome from `chrome://extensions` using **Load unpacked**.
3. Open the extension popup and click **Connect Google**.
4. Paste a Google Sheets URL and save it.
5. The extension will create or normalize a sheet tab named `LinkedIn Export` and ensure the header row exists.

## Notes

- The extension is append-only. Repeated exports create repeated rows.
- Only one export job can run at a time.
- Bulk export reads only the current loaded Sales Navigator search page. It does not paginate or open profiles.
