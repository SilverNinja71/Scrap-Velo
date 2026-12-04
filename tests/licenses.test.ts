import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const file = (path: string) => new URL(`../${path}`, import.meta.url);
const read = (path: string) => readFileSync(file(path), 'utf8');
const json = (path: string) => JSON.parse(read(path));

describe('third-party notices (third-party-licenses-missing)', () => {
  // Vite copies public/ verbatim to the build root, next to index.html.
  const NOTICES = 'public/THIRD_PARTY_LICENSES.txt';

  it('the build carries each bundled dependency’s licence text, verbatim', () => {
    expect(existsSync(file(NOTICES))).toBe(true);
    const notices = read(NOTICES);
    const deps = Object.keys(json('package.json').dependencies).sort();
    expect(deps).toEqual(['lil-gui', 'three']);
    const licenceFile: Record<string, string> = { three: 'node_modules/three/LICENSE', 'lil-gui': 'node_modules/lil-gui/LICENSE.md' };
    for (const dep of deps) {
      const pkg = json(`node_modules/${dep}/package.json`);
      expect(notices).toContain(`${dep} ${pkg.version}`);
      expect(notices).toContain(read(licenceFile[dep]).trim());
    }
  });
});

describe('package licence (package-license-mismatch)', () => {
  it('package.json and its lockfile declare the repository licence, MPL-2.0', () => {
    expect(read('LICENSE').split('\n')[0]).toBe('Mozilla Public License Version 2.0');
    expect(json('package.json').license).toBe('MPL-2.0');
    expect(json('package-lock.json').packages[''].license).toBe('MPL-2.0');
  });
});
