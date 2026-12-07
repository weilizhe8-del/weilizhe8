import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://weilizhe8.com',
  // Android's asset packager skips directories beginning with an underscore.
  build: { assets: process.env.KEJIAN_OFFLINE_PREVIEW === '1' ? 'web-assets' : '_astro' },
  prefetch: true,
  devToolbar: { enabled: false },
});
