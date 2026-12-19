import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifestVersion: 3,
  manifest: {
    name: 'LinkedIn Jargon Translator & Cringe-O-Meter',
    short_name: 'LI Jargon Translator',
    description:
      'Translate corporate LinkedIn jargon, humblebrags, and broetry into plain English with an AI-powered Cringe-O-Meter.',
    version: '1.0.0',
    permissions: ['storage'],
    host_permissions: [
      'https://www.linkedin.com/*',
      'https://linkedin.com/*',
      'https://generativelanguage.googleapis.com/*',
    ],
    action: {
      default_title: 'LinkedIn Jargon Translator & Cringe-O-Meter',
    },
    commands: {
      'translate-top-post': {
        suggested_key: {
          default: 'Alt+Shift+T',
          mac: 'Alt+Shift+T',
        },
        description:
          'Translate the first visible LinkedIn post in the viewport',
      },
    },
  },
});
