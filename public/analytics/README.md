# Umami tracker (pinned copy)

`umami.js` is a copy of the Umami Cloud tracker, served from this site's own origin so no
third-party script runs on the page (AGENTS.md > Security > Dependencies and supply chain).
It only sends anonymous pageviews and tool events to `https://gateway.umami.is/api/send`.

| | |
|---|---|
| Source | https://cloud.umami.is/script.js |
| Downloaded | 2026-12-08 (server `Last-Modified: Tue, 08 Dec 2026 02:13:04 GMT`) |
| sha256 | `417a0b92f86899cb94acadcfabc431f1dbff2cb8d2b131f029580e3fd26713dd` |
| License | MIT, Umami Software, Inc. (see `LICENSE` in this folder) |

Reviewed for this site:

- Sends to `${data-host-url}/api/send` (default `https://gateway.umami.is`), the only host in `connect-src`.
- Error tracking (`data-errors`) and Web Vitals (`data-performance`) are off unless enabled. Keep them off:
  error messages and stacks can contain file names.
- Honors `data-do-not-track`, `data-exclude-search` and `data-exclude-hash`, which
  `components/site/analytics.tsx` sets.
- Sets no cookies. Reads one localStorage key (`umami.disabled`) as an opt-out switch.

## Updating

1. Download https://cloud.umami.is/script.js and diff it against `umami.js`.
2. Review the diff: new network hosts, new data sent, anything enabled by default.
3. Replace `umami.js`, then update the date and sha256 above (`sha256sum public/analytics/umami.js`).
   `lib/analytics/umami-pin.test.ts` fails until the hash here matches the file.
4. Run the full test suite, including the privacy E2E test.
