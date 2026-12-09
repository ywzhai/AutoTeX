(() => {
  "use strict";

  const STORAGE_KEY = "mathAutocompleteSettings";
  const DEFAULTS = {
    enabled: true,
    expressions: true,
    sequences: true,
    autoFractions: true,
    automaticSuggestions: true,
    minPrefix: 3,
    maxSuggestionLength: 400,
    sequenceEnd: "n",
    debounceMs: 50,
  };
  const checkboxes = ["enabled", "expressions", "sequences", "autoFractions", "automaticSuggestions"];
  const controls = Object.fromEntries(checkboxes.map((name) => [name, document.getElementById(name)]));
  const endInput = document.getElementById("sequence-end");
  const endError = document.getElementById("sequence-error");
  const delayInput = document.getElementById("suggestion-delay");
  const prefixInput = document.getElementById("min-prefix");
  const prefixError = document.getElementById("prefix-error");
  const saveStatus = document.getElementById("save-status");
  const connectionStatus = document.getElementById("connection-status");
  const connectionLabel = document.getElementById("connection-label");
  const mathify = document.getElementById("mathify");
  const mathifyStatus = document.getElementById("mathify-status");
  let formatting = false;
  let settings = { ...DEFAULTS };
  let connection = "waiting";
  let ready = false;
  let pendingSave = Promise.resolve();
  let saveRevision = 0;

  function validEnd(value) {
    return /^[A-Za-z]$/.test(value) || (/^\d{1,3}$/.test(value) && Number(value) >= 3 && Number(value) <= 999);
  }

  function setSaveStatus(message, state = "") {
    saveStatus.textContent = message;
    saveStatus.dataset.state = state;
  }

  function renderConnection() {
    const current = settings.enabled ? connection : "disabled";
    const labels = {
      connected: "Connected to your editor",
      waiting: "Waiting for the code editor",
      unsupported: "Switch to Overleaf’s code editor",
      disabled: "AutoTeX is paused",
      unavailable: "Open or reload an Overleaf project",
    };
    connectionStatus.dataset.state = current;
    connectionLabel.textContent = labels[current] || labels.waiting;
    mathify.disabled = !ready || formatting || current !== "connected";
  }

  function updateControls() {
    for (const name of checkboxes) {
      controls[name].checked = settings[name];
      controls[name].disabled = !ready;
    }
    endInput.disabled = !ready || !settings.sequences;
    delayInput.disabled = !ready || !settings.automaticSuggestions;
    prefixInput.disabled = !ready || !settings.expressions;
    renderConnection();
  }

  function save() {
    const revision = ++saveRevision;
    const nextSettings = { ...settings };
    setSaveStatus("Saving…");
    // Serialize writes so rapid changes cannot leave an older preference in storage.
    pendingSave = pendingSave.catch(() => {}).then(async () => {
      try {
        await chrome.storage.local.set({ [STORAGE_KEY]: nextSettings });
        if (revision === saveRevision) setSaveStatus("Changes saved", "saved");
        setTimeout(inspectTab, 200);
      } catch {
        if (revision === saveRevision) setSaveStatus("Couldn’t save. Please try again.", "error");
      }
    });
  }

  function saveEnd() {
    const value = endInput.value.trim();
    const valid = validEnd(value);
    endInput.setAttribute("aria-invalid", String(!valid));
    endError.hidden = valid;
    if (!valid) return;
    const normalized = /^\d+$/.test(value) ? String(Number(value)) : value;
    if (settings.sequenceEnd === normalized) return;
    settings.sequenceEnd = normalized;
    save();
  }

  function savePrefix() {
    const raw = prefixInput.value.trim();
    const value = Number(raw);
    const valid = /^\d{1,2}$/.test(raw) && Number.isInteger(value) && value >= 1 && value <= 20;
    prefixInput.setAttribute("aria-invalid", String(!valid));
    prefixError.hidden = valid;
    if (!valid || settings.minPrefix === value) return;
    settings.minPrefix = value;
    save();
  }

  for (const name of checkboxes) {
    controls[name].addEventListener("change", () => {
      settings[name] = controls[name].checked;
      updateControls();
      save();
    });
  }

  endInput.addEventListener("input", () => {
    const valid = validEnd(endInput.value.trim());
    endInput.setAttribute("aria-invalid", String(!valid));
    endError.hidden = valid;
    // Save valid input immediately: closing a popup must not discard a preference.
    if (valid) saveEnd();
  });
  endInput.addEventListener("change", saveEnd);
  endInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      saveEnd();
      if (!endError.hidden) return;
      endInput.blur();
    }
  });

  delayInput.addEventListener("change", () => {
    const value = Number(delayInput.value);
    if (!Number.isInteger(value) || value < 0 || value > 2000) return;
    settings.debounceMs = value;
    save();
  });
  prefixInput.addEventListener("input", savePrefix);
  prefixInput.addEventListener("change", savePrefix);
  prefixInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      savePrefix();
      if (prefixError.hidden) prefixInput.blur();
    }
  });

  mathify.addEventListener("click", async () => {
    if (mathify.disabled) return;
    formatting = true;
    renderConnection();
    mathifyStatus.textContent = "Checking equations…";
    const messages = {
      updated: "Updated this file. Undo in the editor.",
      unchanged: "No changes needed.",
      unavailable: "Open an editable source file.",
      error: "Couldn’t update this file.",
    };
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) throw new Error("No active tab");
      const result = await chrome.tabs.sendMessage(tab.id, { type: "math-autocomplete-mathify" });
      mathifyStatus.textContent = Object.hasOwn(messages, result?.status) ? messages[result.status] : messages.error;
    } catch {
      mathifyStatus.textContent = "Reload the Overleaf project and try again.";
    } finally {
      formatting = false;
      renderConnection();
    }
  });

  async function inspectTab() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) throw new Error("No active tab");
      const result = await chrome.tabs.sendMessage(tab.id, { type: "math-autocomplete-status" });
      connection = ["connected", "waiting", "unsupported", "disabled"].includes(result?.status) ? result.status : "waiting";
    } catch {
      connection = "unavailable";
    }
    renderConnection();
  }

  async function initialize() {
    try {
      const values = await chrome.storage.local.get(STORAGE_KEY);
      const saved = values?.[STORAGE_KEY];
      if (saved && typeof saved === "object") {
        for (const name of checkboxes) {
          if (typeof saved[name] === "boolean") settings[name] = saved[name];
        }
        for (const [name, minimum, maximum] of [["minPrefix", 1, 20], ["maxSuggestionLength", 20, 2000], ["debounceMs", 0, 2000]]) {
          if (Number.isInteger(saved[name]) && saved[name] >= minimum && saved[name] <= maximum) settings[name] = saved[name];
        }
        if (settings.debounceMs === 160) settings.debounceMs = DEFAULTS.debounceMs;
        if (typeof saved.sequenceEnd === "string" && validEnd(saved.sequenceEnd.trim())) {
          const value = saved.sequenceEnd.trim();
          settings.sequenceEnd = /^\d+$/.test(value) ? String(Number(value)) : value;
        }
      }
      ready = true;
      endInput.value = settings.sequenceEnd;
      prefixInput.value = settings.minPrefix;
      // Keep a previously configured delay visible instead of silently replacing it.
      if (!Array.from(delayInput.options).some((option) => Number(option.value) === settings.debounceMs)) {
        delayInput.add(new Option("Custom · " + settings.debounceMs + " ms", String(settings.debounceMs)));
      }
      delayInput.value = String(settings.debounceMs);
      updateControls();
    } catch {
      setSaveStatus("Couldn’t load settings. Reopen this popup to retry.", "error");
    }
    await inspectTab();
  }

  initialize();
  // The popup can stay open while the editor is loading or its mode changes.
  setInterval(inspectTab, 1500);
})();
