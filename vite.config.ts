import { defineConfig } from 'vite';

export default defineConfig({
  server: { fs: { deny: ['.env*', '*.pem', 'gh_auth.ps1', '**/.git/**', '**/var/**'] } },
});
