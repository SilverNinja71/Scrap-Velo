// The few Node APIs the tests use (the project ships no @types/node): reading
// files such as src/style.css, which vitest's CSS pipeline would hand back
// empty, and the licence files.
declare module 'node:fs' {
  export function readFileSync(path: URL | string, encoding: 'utf8'): string;
  export function existsSync(path: URL | string): boolean;
}

// The inspector session the sim allocation test uses to run V8's sampling heap profiler.
declare module 'node:inspector/promises' {
  export class Session {
    connect(): void;
    disconnect(): void;
    post(method: string, params?: object): Promise<unknown>;
  }
}
