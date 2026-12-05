import { defineConfig } from 'vite';
import uniPlugin from '@dcloudio/vite-plugin-uni';

// The plugin ships as CommonJS; under "type": "module" its factory sits on `.default`.
const uni = uniPlugin.default || uniPlugin;

export default defineConfig({
  plugins: [uni()],
  server: {
    port: 5174,
  },
});
