(function () {
  const MESSAGE_TYPES = {
    appendBulkResults: "APPEND_BULK_RESULTS",
    appendSingleProfile: "APPEND_SINGLE_PROFILE",
    cancelExportJob: "CANCEL_EXPORT_JOB",
    getExportState: "GET_EXPORT_STATE",
    startExportJob: "START_EXPORT_JOB"
  };

  const PROFILE_BUTTON_ID = "sheet-sync-profile-button";
  const PROFILE_BUTTON_WRAPPER_ID = "sheet-sync-profile-button-wrapper";
  const TOOLBAR_ID = "sheet-sync-toolbar";
  const TOAST_ROOT_ID = "sheet-sync-toast-root";
  const BUTTON_POLL_MS = 2500;

  let lastUrl = location.href;
  let isLocalBusy = false;

  ensureToastRoot();
  render();
  observePage();
  setInterval(syncButtons, BUTTON_POLL_MS);

  function observePage() {
    const observer = new MutationObserver(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
      }

      render();
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true
    });

    setInterval(() => {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        render(true);
      }
    }, 1000);
  }

  async function syncButtons() {
    const profileButton = document.getElementById(PROFILE_BUTTON_ID);
    const toolbarButton = document.querySelector(`#${TOOLBAR_ID} button`);

    if (!profileButton && !toolbarButton) {
      return;
    }

    try {
      const response = await sendMessage(MESSAGE_TYPES.getExportState);
      const disabled = Boolean(response.activeJob) || isLocalBusy;
      const label = response.activeJob ? "Export in progress" : null;

      updateButtonState(profileButton, disabled, label || "Save to Sheets");
      updateButtonState(toolbarButton, disabled, label || "Export to Sheets");
    } catch {
      updateButtonState(profileButton, isLocalBusy, "Save to Sheets");
      updateButtonState(toolbarButton, isLocalBusy, "Export to Sheets");
    }
  }

  function render(force = false) {
    const isProfile = isStandard() || isSalesNavigatorLeadPage();
    const isSearch = isSalesNavigatorSearchPage();

    if (!isProfile) {
      removeElement(PROFILE_BUTTON_ID);
      removeElement(PROFILE_BUTTON_WRAPPER_ID);
    }

    if (!isSearch) {
      removeElement(TOOLBAR_ID);
    }

    if (isProfile) {
      injectProfileButton(force);
    }

    if (isSearch) {
      injectSearchToolbar(force);
    }
  }

  function injectProfileButton(force) {
    if (!force && document.getElementById(PROFILE_BUTTON_ID)) {
      return;
    }

    const anchor = findProfileAnchor();

    if (!anchor) {
      return;
    }

    removeElement(PROFILE_BUTTON_ID);
    removeElement(PROFILE_BUTTON_WRAPPER_ID);

    const button = document.createElement("button");
    button.id = PROFILE_BUTTON_ID;
    button.className = "sheet-sync-button";
    button.type = "button";
    button.textContent = "Save to Sheets";
    button.addEventListener("click", handleSingleProfileExport);

    const wrapper = document.createElement("div");
    wrapper.id = PROFILE_BUTTON_WRAPPER_ID;
    wrapper.className = "sheet-sync-inline";
    wrapper.appendChild(button);

    anchor.appendChild(wrapper);
    syncButtons();
  }

  function injectSearchToolbar(force) {
    if (!force && document.getElementById(TOOLBAR_ID)) {
      return;
    }

    removeElement(TOOLBAR_ID);

    const toolbar = document.createElement("div");
    toolbar.id = TOOLBAR_ID;
    toolbar.className = "sheet-sync-toolbar";

    const button = document.createElement("button");
    button.className = "sheet-sync-button sheet-sync-button--toolbar";
    button.type = "button";
    button.textContent = "Export to Sheets";
    button.addEventListener("click", handleBulkExport);

    toolbar.appendChild(button);
    document.body.appendChild(toolbar);
    syncButtons();
  }

  async function handleSingleProfileExport() {
    if (isLocalBusy) {
      return;
    }

    isLocalBusy = true;
    await syncButtons();

    let jobId = "";

    try {
      const job = await sendMessage(MESSAGE_TYPES.startExportJob, { mode: "single" });
      jobId = job.activeJob.id;
      showToast("Saving to Sheets...");

      const row = scrapeSingleProfile();

      if (!row.fullName || !row.linkedInUrl) {
        throw new Error("Could not find enough profile data to export.");
      }

      const response = await sendMessage(MESSAGE_TYPES.appendSingleProfile, { jobId, row });
      showToast(response.count ? "Saved to Sheets" : "Already in sheet — skipped");
    } catch (error) {
      if (jobId) {
        await cancelJob(jobId);
      }

      showToast(mapErrorToMessage(error.message), true);
    } finally {
      isLocalBusy = false;
      await syncButtons();
    }
  }

  async function handleBulkExport() {
    if (isLocalBusy) {
      return;
    }

    isLocalBusy = true;
    await syncButtons();

    let jobId = "";

    try {
      const job = await sendMessage(MESSAGE_TYPES.startExportJob, { mode: "bulk" });
      jobId = job.activeJob.id;
      showToast("Exporting results...");

      const rows = await scrapeVisibleSearchResults();

      if (!rows.length) {
        throw new Error("No exportable results found on the page.");
      }

      const response = await sendMessage(MESSAGE_TYPES.appendBulkResults, {
        jobId,
        rows
      });

      const skipped = response.skipped || 0;
      const msg = skipped
        ? `Exported ${response.count} rows (${skipped} duplicates skipped)`
        : `Export complete (${response.count} rows)`;
      showToast(msg);
    } catch (error) {
      if (jobId) {
        await cancelJob(jobId);
      }

      showToast(mapErrorToMessage(error.message), true);
    } finally {
      isLocalBusy = false;
      await syncButtons();
    }
  }

  function scrapeSingleProfile() {
    return isSalesNavigatorLeadPage() ? scrapeSalesNavigatorLeadProfile() : analyzeStandard();
  }

  function scrapeSalesNavigatorLeadProfile() {
    const fullName = firstText([
      'h1[data-x--lead--name]',
      'main [data-anonymize="person-name"]',
      "main h1"
    ]);

    const headline = firstText([
      '[data-anonymize="headline"]',
      "main .top-card-layout__headline"
    ]);

    const location = getSalesLeadLocation();
    const directProfileLink = getPreferredProfileLink(document);
    const parsed = parseRoleAndCompany(headline);

    return {
      fullName,
      title: parsed.title,
      company: parsed.company,
      location,
      linkedInUrl: directProfileLink || normalize(window.location.href),
      headline
    };
  }

  function analyzeStandard() {
    const headerRoot = findStandardProfileHeaderRoot();
    const fullName = textFromFirst([
      'main a[href*="/in/"] h1',
      'main a[href*="/in/"] h2',
      "main h1",
      ".text-heading-xlarge",
      ".top-card-layout__title"
    ], headerRoot || document);
    const headline = getStandardProfileHeadline(headerRoot);
    const location = getStandardProfileLocation(headerRoot);
    const experienceEntries = collectExperienceEntries();
    const parsedFromHeadline = parseRoleAndCompany(headline);
    const directProfileLink = getPreferredProfileLink(headerRoot || document);

    return {
      fullName,
      title: experienceEntries[0]?.title || parsedFromHeadline.title,
      company: experienceEntries[0]?.company || parsedFromHeadline.company,
      location,
      linkedInUrl: directProfileLink || normalize(window.location.href),
      headline
    };
  }

  async function scrollThroughResults() {
    const container =
      document.querySelector('.ossearch-results-list') ||
      document.querySelector('main [role="list"]') ||
      document.querySelector('main ol') ||
      document.querySelector('main');

    if (!container) {
      return;
    }

    const scrollTarget = container.scrollHeight > container.clientHeight ? container : window;
    const getScroll = () =>
      scrollTarget === window
        ? { top: window.scrollY, max: document.documentElement.scrollHeight - window.innerHeight }
        : { top: container.scrollTop, max: container.scrollHeight - container.clientHeight };

    const scroll = (y) => {
      if (scrollTarget === window) {
        window.scrollTo({ top: y });
      } else {
        container.scrollTop = y;
      }
    };

    const startScroll = getScroll().top;
    let lastMax = -1;

    for (let i = 0; i < 30; i++) {
      const { top, max } = getScroll();

      if (max <= 0) {
        break;
      }

      if (top >= max - 5) {
        break;
      }

      scroll(top + window.innerHeight * 0.7);
      await wait(randomBetween(400, 700));

      const after = getScroll();

      if (after.top === top && after.max === lastMax) {
        break;
      }

      lastMax = after.max;
    }

    scroll(startScroll);
    await wait(300);
  }

  async function scrapeVisibleSearchResults() {
    await scrollThroughResults();
    const allCards = getSearchResultCards();
    const selected = getSelectedCards(allCards);
    const cards = selected.length > 0 ? selected : allCards;
    const rows = [];
    const seen = new Set();

    for (const card of cards) {
      await wait(randomBetween(220, 640));

      const fullName = textFromFirst([
        '[data-anonymize="person-name"]',
        'a[data-lead-search-result*="profile-link"] span',
        "a[href*='/sales/lead/'] span"
      ], card);
      const rawTitle = textFromFirst(['[data-anonymize="title"]'], card);
      const companyText = textFromFirst(['[data-anonymize="company-name"]'], card);
      const location = textFromFirst(['[data-anonymize="location"]'], card);
      const linkElement =
        card.querySelector('a[data-lead-search-result*="profile-link"][href]') ||
        card.querySelector('a[href*="/sales/lead/"], a[href*="/in/"]');
      const linkedInUrl = linkElement ? normalize(linkElement.href) : "";
      const parsed = parseRoleAndCompany(rawTitle, companyText);

      if (!fullName || !linkedInUrl || seen.has(linkedInUrl)) {
        continue;
      }

      seen.add(linkedInUrl);
      rows.push({
        fullName,
        title: parsed.title,
        company: companyText || parsed.company,
        location,
        linkedInUrl,
        headline: rawTitle
      });
    }

    return rows;
  }

  function getSelectedCards(cards) {
    return cards.filter((card) => {
      const checkbox = card.querySelector('input[type="checkbox"]');
      return checkbox && checkbox.checked;
    });
  }

  function getSearchResultCards() {
    const primaryCards = Array.from(document.querySelectorAll('[data-x-search-result="LEAD"]'))
      .map((node) => node.closest("li") || node);
    const fallbackCards = Array.from(
      document.querySelectorAll('main [data-test-search-result], main .artdeco-list__item')
    );
    const candidates = Array.from(new Set([...primaryCards, ...fallbackCards]));

    return candidates.filter((node) => {
      if (!(node instanceof HTMLElement)) {
        return false;
      }

      return Boolean(
        node.querySelector('a[data-lead-search-result*="profile-link"][href]') ||
        node.querySelector('a[href*="/sales/lead/"], a[href*="/in/"]')
      );
    });
  }

  function collectExperienceEntries() {
    const section = findSectionByHeading(/experience/i);

    if (!section) {
      return [];
    }

    return Array.from(section.querySelectorAll("li"))
      .map((item) => {
        const bits = Array.from(item.querySelectorAll("span[aria-hidden='true'], span, div"))
          .map((node) => cleanText(node.textContent || ""))
          .filter(Boolean)
          .filter((text, index, list) => list.indexOf(text) === index)
          .filter((text) => !/show credential|show project|present/i.test(text));

        if (!bits.length) {
          return null;
        }

        return {
          title: bits[0] || "",
          company: bits.find((text, index) => index > 0 && !/\d{4}|yr|mos|full-time|part-time/i.test(text)) || ""
        };
      })
      .filter(Boolean);
  }

  function findProfileAnchor() {
    return (
      document.querySelector(".pv-text-details__left-panel") ||
      document.querySelector(".top-card-layout__card") ||
      findElementContainingText("main section", "About")?.closest("section") ||
      document.querySelector("main")
    );
  }

  function isStandard() {
    return location.hostname === "www.linkedin.com" && /^\/in\/[^/]+\/?$/.test(location.pathname);
  }

  function isSalesNavigatorLeadPage() {
    return location.hostname === "www.linkedin.com" && /^\/sales\/lead\//.test(location.pathname);
  }

  function isSalesNavigatorSearchPage() {
    return location.hostname === "www.linkedin.com" && /^\/sales\/search\/people/.test(location.pathname);
  }

  function firstText(selectors) {
    for (const selector of selectors) {
      const element = document.querySelector(selector);
      const text = cleanText(element?.textContent || "");

      if (text) {
        return text;
      }
    }

    return "";
  }

  function textFromFirst(selectors, scope = document) {
    for (const selector of selectors) {
      const text = cleanText(scope.querySelector(selector)?.textContent || "");

      if (text) {
        return text;
      }
    }

    return "";
  }

  function findStandardProfileHeaderRoot() {
    const nameElement = document.querySelector('main a[href*="/in/"] h1, main a[href*="/in/"] h2, main h1');

    if (!nameElement) {
      return null;
    }

    let current = nameElement.parentElement;

    while (current && current !== document.body) {
      const containsProfileLink = current.querySelector('a[href*="/in/"]');
      const containsContactInfo = current.querySelector('a[href*="/overlay/contact-info/"]');
      const paragraphCount = current.querySelectorAll("p").length;

      if (containsProfileLink && (containsContactInfo || paragraphCount >= 3)) {
        return current;
      }

      current = current.parentElement;
    }

    return nameElement.closest("section") || nameElement.parentElement;
  }

  function getStandardProfileHeadline(headerRoot) {
    if (!headerRoot) {
      return firstText([
        ".text-body-medium.break-words",
        ".pv-text-details__left-panel .text-body-medium",
        ".top-card-layout__headline"
      ]);
    }

    const candidates = Array.from(headerRoot.querySelectorAll("p"))
      .map((node) => cleanText(node.textContent || ""))
      .filter(Boolean)
      .filter((text) => !/^·\s*\d/.test(text))
      .filter((text) => !/contact info/i.test(text))
      .filter((text) => !/followers|connections/i.test(text));

    return (
      candidates.find((text) => /[|•-]/.test(text) && text.length > 12) ||
      candidates.find((text) => text.length > 20) ||
      ""
    );
  }

  function getStandardProfileLocation(headerRoot) {
    const contactLink = headerRoot?.querySelector('a[href*="/overlay/contact-info/"]');

    if (contactLink) {
      const row = contactLink.closest("div");
      const locationText = Array.from(row?.querySelectorAll("p") || [])
        .map((node) => cleanText(node.textContent || ""))
        .find((text) => text && !/contact info/i.test(text) && text !== "·");

      if (locationText) {
        return locationText;
      }
    }

    return firstText([
      ".pv-text-details__left-panel .text-body-small.inline",
      ".top-card__subline-item",
      ".top-card-layout__first-subline"
    ]);
  }

  function getSalesLeadLocation() {
    const headlineElement = document.querySelector('[data-anonymize="headline"]');
    const metadataContainer = headlineElement?.closest("div")?.nextElementSibling;

    if (metadataContainer) {
      const candidate = Array.from(metadataContainer.querySelectorAll("div, span"))
        .map((node) => cleanText(node.textContent || ""))
        .find((text) => text && !/connection/i.test(text) && !/view/i.test(text));

      if (candidate) {
        return candidate;
      }
    }

    return textFromFirst(['[data-anonymize="location"]'], document);
  }

  function getPreferredProfileLink(scope = document) {
    const directProfileLink = scope.querySelector('a[href*="/in/"][href]');

    if (directProfileLink) {
      return normalize(directProfileLink.href);
    }

    const salesLink = scope.querySelector('a[href*="/sales/lead/"][href]');
    return salesLink ? normalize(salesLink.href) : "";
  }

  function parseRoleAndCompany(headline = "", explicitCompany = "") {
    const cleanedHeadline = cleanText(headline);
    const cleanedCompany = cleanText(explicitCompany);

    if (!cleanedHeadline) {
      return {
        title: "",
        company: cleanedCompany
      };
    }

    if (cleanedCompany) {
      const titleWithoutCompany = cleanedHeadline
        .replace(new RegExp(`\\s*[-|]\\s*${escapeRegExp(cleanedCompany)}$`, "i"), "")
        .trim();

      return {
        title: titleWithoutCompany || cleanedHeadline,
        company: cleanedCompany
      };
    }

    const pipeSegments = cleanedHeadline.split("|").map((segment) => segment.trim()).filter(Boolean);

    if (pipeSegments.length >= 2) {
      return {
        title: pipeSegments.slice(0, -1).join(" | "),
        company: pipeSegments.at(-1) || ""
      };
    }

    const hyphenSegments = cleanedHeadline.split(" - ").map((segment) => segment.trim()).filter(Boolean);

    if (hyphenSegments.length === 2) {
      return {
        title: hyphenSegments[0],
        company: hyphenSegments[1]
      };
    }

    return {
      title: cleanedHeadline,
      company: ""
    };
  }

  function findSectionByHeading(pattern) {
    return Array.from(document.querySelectorAll("section")).find((section) => {
      const heading = cleanText(section.querySelector("h2, h3, span[aria-hidden='true']")?.textContent || "");
      return pattern.test(heading);
    });
  }

  function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function findElementContainingText(selector, text) {
    return Array.from(document.querySelectorAll(selector)).find((node) =>
      (node.textContent || "").trim().includes(text)
    );
  }

  function normalize(url) {
    try {
      const parsed = new URL(url, location.origin);
      parsed.search = "";
      parsed.hash = "";
      return parsed.toString();
    } catch {
      return url || "";
    }
  }

  function cleanText(value) {
    return (value || "").replace(/\s+/g, " ").trim();
  }

  function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function randomBetween(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function ensureToastRoot() {
    if (document.getElementById(TOAST_ROOT_ID)) {
      return;
    }

    const root = document.createElement("div");
    root.id = TOAST_ROOT_ID;
    root.className = "sheet-sync-toast-root";
    document.documentElement.appendChild(root);
  }

  function showToast(message, isError = false) {
    ensureToastRoot();

    const toast = document.createElement("div");
    toast.className = `sheet-sync-toast${isError ? " sheet-sync-toast--error" : ""}`;
    toast.textContent = message;

    document.getElementById(TOAST_ROOT_ID).appendChild(toast);

    requestAnimationFrame(() => {
      toast.classList.add("sheet-sync-toast--visible");
    });

    setTimeout(() => {
      toast.classList.remove("sheet-sync-toast--visible");
      setTimeout(() => toast.remove(), 220);
    }, 2600);
  }

  function updateButtonState(button, disabled, label) {
    if (!button) {
      return;
    }

    button.disabled = disabled;
    button.textContent = label;
  }

  async function cancelJob(jobId) {
    try {
      await sendMessage(MESSAGE_TYPES.cancelExportJob, { jobId });
    } catch {
      return;
    }
  }

  function removeElement(id) {
    const element = document.getElementById(id);

    if (element) {
      element.remove();
    }
  }

  function mapErrorToMessage(message) {
    if (/reload this page/i.test(message)) {
      return "Extension was updated — reload this page";
    }

    if (/Connect Google/i.test(message)) {
      return "Connect Google in the extension popup";
    }

    if (/spreadsheet URL/i.test(message)) {
      return "Set a spreadsheet URL in the extension popup";
    }

    if (/already running/i.test(message)) {
      return "Another export is already running";
    }

    return message || "Export failed";
  }

  async function sendMessage(type, payload = {}) {
    let response;

    try {
      response = await chrome.runtime.sendMessage({ type, payload });
    } catch (error) {
      if (error.message?.includes("Extension context invalidated")) {
        throw new Error("Extension was updated — please reload this page.");
      }

      throw error;
    }

    if (!response?.ok) {
      throw new Error(response?.error || "Extension request failed.");
    }

    return response;
  }
})();
