# workers

Web Worker entry points. Heavy PDF work runs here so the UI never freezes.
Validate every message between the page and a worker, and never use a wildcard origin.
