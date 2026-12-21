# Contributing

Thanks for your interest in improving this project. It is open source so that anyone can read the code and confirm for themselves that **PDF files never leave the browser**. Contributions that keep that promise are very welcome.

## License

This project is licensed under the **GNU Affero General Public License v3.0 only (AGPL-3.0-only)**. See [LICENSE](LICENSE).

By submitting a contribution you agree that:

1. You wrote the contribution, or you have the right to submit it under the project's license (see the Developer Certificate of Origin below).
2. Your contribution is licensed under AGPL-3.0-only, like the rest of the project.
3. You grant the project maintainer a perpetual, worldwide, non-exclusive, royalty-free, irrevocable license to use, modify, and distribute your contribution under any license, including a commercial license offered to others (dual licensing). You keep the copyright to your contribution.

If you do not agree with point 3, please open an issue to discuss it before sending code.

### Developer Certificate of Origin (DCO)

Every commit must be signed off, which states that you agree to the [Developer Certificate of Origin 1.1](https://developercertificate.org/). Add the sign-off with `git commit -s`, which appends a line like this to the commit message:

```
Signed-off-by: Your Name <your.email@example.com>
```

Use your real name and an email you control, and the same email as the commit author. Every commit needs a sign-off, including merge commits you make yourself. Merge commits that GitHub's "Merge pull request" button creates are exempt. A required CI check (`dco`) checks every commit in a pull request, so a pull request with a commit that lacks a sign-off cannot be merged. To fix one, run `git commit --amend -s` for the last commit, or `git rebase --signoff <base>` for several, then force-push your branch.

### Verified (signed) commits

Every commit must also be **cryptographically signed** so GitHub shows it as "Verified". This is not the same as the sign-off above: the sign-off is a line of text, and the signature proves the commit came from you. Both are required.

1. Set up a GPG, SSH, or S/MIME signing key and add it to your GitHub account (see GitHub's guide "Signing commits").
2. Sign every commit, for example with `git config commit.gpgsign true`, or use `git commit -S -s`.

The `main` and `dev` branches require signed commits, so a pull request with unverified commits cannot be merged.

Do not use "Update with rebase" on a GitHub pull request: GitHub rewrites your commits without your signature, so they are no longer verified. A pull request does not have to be up to date with its target branch to be merged. If you do need to update it (for example to resolve a conflict), use "Update with merge commit", or rebase locally and push with `git push --force-with-lease`.

## Ground rules (privacy first)

The core promise of this project is that **files never leave the user's browser**. A contribution will be rejected if it:

- Sends PDF bytes, file names, page text, passwords, or any data derived from a document to any server or third party.
- Adds a backend, a database, an API route, or server-side file processing.
- Adds third-party scripts, CDN-hosted assets, trackers, session recorders, error reporters, chat widgets, or ads.
- Stores file contents, file names, or passwords in `localStorage`, IndexedDB, cookies, or logs.
- Adds analytics events that include anything beyond harmless values (tool used, file count, success or failure).
- Weakens the Content-Security-Policy or other security headers.

Read the **Hard rules** and **Security** sections of [AGENTS.md](AGENTS.md) before you start. They apply to human contributors as much as to AI coding agents.

## Dependencies and licenses

New dependencies need a clear justification in the pull request: what problem they solve, why an existing dependency cannot do it, and that they are actively maintained.

A dependency's license must be compatible with AGPL-3.0. In practice:

- **Welcome:** MIT, ISC, BSD-2-Clause, BSD-3-Clause, Apache-2.0, 0BSD, Unlicense, CC0.
- **Ask first:** MPL-2.0, LGPL, and anything else not listed here.
- **Not accepted:** licenses that are proprietary, non-commercial, "source-available", or unknown, and GPL-2.0-only.

Please also check that the package has no unexpected install scripts, and mention any notable transitive dependencies.

## Reporting bugs and security issues

- **Bugs and feature requests:** open an issue with steps to reproduce, the browser and version, and, if possible, a small sample PDF **that contains no private information**. Never attach real personal documents.
- **Security vulnerabilities:** do not open a public issue. Report them privately as described in `SECURITY.md` (or by contacting the maintainer directly if that file is not present yet).

## Development workflow

1. Fork the repository and create a branch from `main` (for example `fix/merge-page-order`).
2. Install dependencies with the package manager the project uses (see the `packageManager` field in `package.json`), using the lockfile. Do not mix package managers.
3. Make your change in small, focused commits, each signed off and signed (`git commit -S -s`).
4. Add or update tests (see the **Testing** section of [AGENTS.md](AGENTS.md)). Bug fixes should start with a test that reproduces the problem.
5. Before opening a pull request, make sure these pass locally:
   - lint and type-check
   - unit tests
   - end-to-end tests, including the privacy test that fails if any request carries PDF data
   - `next build` with static export
6. Open a pull request against `main`. Describe what changed, why, and how you tested it. For UI changes, include screenshots and note that you checked keyboard use and a mobile viewport.

### Static analysis (SonarQube Cloud)

Every pull request is analyzed by [SonarQube Cloud](https://sonarcloud.io), and it can only be merged when the **SonarCloud Code Analysis** check (the Quality Gate) passes. The gate looks at new code only: no new bugs or vulnerabilities, all new security hotspots reviewed, little duplication, and enough unit-test coverage for new code in `lib/`. Run `pnpm test --coverage` to see your coverage locally.

**Pull requests from forks:** GitHub does not give secrets to workflows run from forks, so the analysis cannot run on your fork's pull request and the check stays pending. This is expected. Once your change has been reviewed, the maintainer pushes your branch (with your signed, signed-off commits unchanged) to a branch in this repository and opens a pull request from there, which runs the analysis. You keep the authorship of your commits.

## Code style

- TypeScript in strict mode; avoid `any`.
- Keep PDF logic in plain TypeScript modules under `lib/pdf/`, separate from React components.
- Keep components small and accessible (keyboard operable, labelled, sufficient contrast).
- Follow the existing formatting, and let the linter and formatter decide style questions.

## Pull request checklist

- [ ] Commits are signed off (`Signed-off-by:` line)
- [ ] Commits are signed and show as "Verified" on GitHub
- [ ] No network request carries file data, and the privacy test passes
- [ ] No new third-party scripts, CDN URLs, trackers, or server-side code
- [ ] No file data, file names, or passwords are stored or logged
- [ ] New dependencies are justified and use an AGPL-compatible license
- [ ] Tests added or updated, and all checks pass
- [ ] Documentation updated where needed

## Trademarks

The code is open source under AGPL-3.0, but the project's **name, logo, and domain are not** covered by that license. Forks and derived sites must use a different name and logo and must not suggest they are the official project.

## Conduct

Be respectful and constructive. Assume good intent, keep feedback about the code, and help newcomers. The maintainer may remove comments or contributions that are abusive or off-topic.
