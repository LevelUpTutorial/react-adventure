import { mergeConfig, defineConfig } from 'vitest/config';
import viteConfig from './vite.config.js';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'node',
      include: ['src/**/__tests__/**/*.test.js'],
      coverage: {
        provider: 'v8',
        reporter: ['text', 'json-summary'],
        include: [
          'src/engine/**/*.js',
          'src/data/affixes.js',
          'src/data/enchantments.js',
          'src/data/enemyArchetypes.js',
          'src/data/items.js',
          'src/data/locations.js',
          'src/data/mechanicsGuide.js',
          'src/data/skills.js',
        ],
        exclude: ['src/**/__tests__/**'],
      },
    },
  }),
);
