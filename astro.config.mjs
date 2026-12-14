import { defineConfig } from 'astro/config';

// Pages are output as /page-name.html so every existing URL keeps working.
export default defineConfig({
  site: 'https://customcleanersbaytown.com',
  build: { format: 'file' },
  trailingSlash: 'ignore',
});
