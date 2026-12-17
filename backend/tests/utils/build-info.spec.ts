import { BUILD_VERSION } from '../../src/utils/build-info';

describe('BUILD_VERSION', () => {
  it('expone una versión no vacía y distinta al commit legacy hardcodeado', () => {
    expect(typeof BUILD_VERSION).toBe('string');
    expect(BUILD_VERSION.trim().length).toBeGreaterThan(0);
    expect(BUILD_VERSION).not.toBe('640ef88-v2');
  });
});
