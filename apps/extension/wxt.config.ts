import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  // Explicit imports only, so every module's dependencies are visible in the file.
  imports: false,
  modules: ['@wxt-dev/module-react'],
  vite: () => ({ plugins: [tailwindcss()] }),
  manifest: {
    name: 'RULEX',
    description: 'A visual browser agent that works in your side panel.',
    minimum_chrome_version: '118',
    // Add a permission only in the phase that first uses it.
    permissions: ['sidePanel', 'storage', 'scripting', 'debugger'],
    host_permissions: ['http://*/*', 'https://*/*'],
    action: { default_title: 'Open RULEX' },
  },
});
