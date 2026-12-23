// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Starts qpdf (WebAssembly), which can read encrypted PDFs; pdf-lib cannot. No DOM or React
 * code: it runs in a Web Worker in the browser and in Node for unit tests.
 */

/** The parts of the qpdf module that are used here. It works on files in its own in-memory file system. */
interface QpdfModule {
  callMain: (args: string[]) => number;
  FS: {
    writeFile: (path: string, data: Uint8Array) => void;
    readFile: (path: string) => Uint8Array;
    unlink: (path: string) => void;
  };
}

export interface QpdfRun {
  /** 0 is success, 3 is success with warnings, 2 is failure. */
  code: number;
  /** What qpdf printed. Can hold names and offsets from the file: never show, log or send it. */
  lines: string[];
}

export interface Qpdf {
  files: QpdfModule["FS"];
  /** Runs one qpdf command. `onLine` gets each printed line as it happens, for progress. */
  run: (args: readonly string[], onLine?: (line: string) => void) => QpdfRun;
}

/**
 * @param createModule The default export of @neslinesli93/qpdf-wasm.
 * @param wasmUrl Where qpdf.wasm is.
 */
export async function loadQpdf(
  createModule: (options: { locateFile: () => string }) => Promise<unknown>,
  wasmUrl: string,
): Promise<Qpdf> {
  let print: (line: string) => void = () => {};
  const loading = withConsole((line) => print(line), () => createModule({ locateFile: () => wasmUrl }));
  const qpdf = (await loading) as QpdfModule;
  return {
    files: qpdf.FS,
    run(args, onLine) {
      const lines: string[] = [];
      print = (line) => {
        lines.push(line);
        onLine?.(line);
      };
      try {
        // A copy, because callMain changes the array it is given.
        return { code: qpdf.callMain([...args]), lines };
      } finally {
        print = () => {};
      }
    },
  };
}

/**
 * This build of qpdf has no option for where to print. It looks up console.log and console.error
 * once, while it starts, so they are swapped for exactly that (synchronous) moment. Without
 * this, details of the user's file would show up in the browser console.
 */
function withConsole<T>(print: (line: string) => void, start: () => T): T {
  const { log, error } = console;
  console.log = console.error = (...parts: unknown[]) => print(parts.join(" "));
  try {
    return start();
  } finally {
    console.log = log;
    console.error = error;
  }
}
