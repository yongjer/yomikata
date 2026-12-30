import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  publicDir: 'public',
  manifest: ({ mode }) => ({
    name: 'Yomikata',
    description: '__MSG_description__',
    default_locale: 'en',
    minimum_chrome_version: '120',
    permissions: ['activeTab', 'scripting', 'contextMenus', 'storage', 'offscreen'],
    // The e2e build talks to a mock API on localhost instead of Google.
    host_permissions: [mode === 'e2e' ? 'http://127.0.0.1/*' : 'https://generativelanguage.googleapis.com/*'],
    action: { default_title: 'Yomikata' },
    commands: {
      speak: { suggested_key: { default: 'Alt+Shift+Y' }, description: '__MSG_menu__' },
    },
  }),
});
