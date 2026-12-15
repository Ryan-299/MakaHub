import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),

      VitePWA({
        registerType: 'autoUpdate',

        manifest: {
          name: 'Rentike 254',
          short_name: 'Rentike 254',
          description: 'Find your next home with Rentike 254.',
          theme_color: '#000000',
          background_color: '#F7F3EC',
          display: 'standalone',
          start_url: '/',
          scope: '/',

          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },

        workbox: {
          importScripts: ['/rentike-push.js'],
          navigateFallback: '/index.html',
          // Open these as real files, not the app, when typed into the
          // address bar (search engines and AI assistants read them).
          navigateFallbackDenylist: [
            /^\/sitemap\.xml$/,
            /^\/robots\.txt$/,
            /^\/llms\.txt$/,
          ],
          cleanupOutdatedCaches: true,
          inlineWorkboxRuntime: true,

          globPatterns: [
            '**/*.{js,css,html,ico,png,jpg,jpeg,webp,svg,woff,woff2,ttf,otf}'
          ],

          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        },
      }),
    ],
    define: {
      __BUILD_ID__: JSON.stringify(
        (process.env.CF_PAGES_COMMIT_SHA || 'local').slice(0, 7)
      ),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify; file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});