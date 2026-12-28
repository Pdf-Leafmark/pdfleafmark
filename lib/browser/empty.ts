// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Stands in for Node's "fs" in browser bundles (next.config.ts). The qpdf package mentions "fs"
 * in a branch that only runs in Node, which the bundler would otherwise fail on.
 */
export {};
