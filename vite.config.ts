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
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'autoUpdate',
        devOptions: {
          enabled: false // Disable SW in dev mode to prevent preview iframe reloads
        },
        includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'mask-icon.svg'],
        manifest: {
          id: '/',
          name: 'আমাদের পুঠিয়া - স্মার্ট সিটিজেন পোর্টাল',
          short_name: 'পুঠিয়া পোর্টাল',
          description: 'পুঠিয়া উপজেলার সকল সেবা, হাসপাতাল, রক্তদাতা, শিক্ষা প্রতিষ্ঠান ও রাজবাড়ির তথ্য এক অ্যাপে',
          start_url: '/',
          display: 'standalone',
          orientation: 'portrait',
          background_color: '#064e3b',
          theme_color: '#064e3b',
          lang: 'bn',
          scope: '/',
          categories: ['utilities', 'travel', 'medical', 'news'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'maskable'
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable'
            }
          ]
        },
        injectManifest: {
          rollupFormat: 'iife',
          maximumFileSizeToCacheInBytes: 10000000,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          globIgnores: [
            '**/vendor-pdf-tools*',
            '**/jspdf*',
            '**/pdf*',
            '**/html2canvas*',
            '**/es-*.js',
            '**/index.es*.js',
            '**/canvg*',
            '**/vendor-charts*',
            '**/vendor-lottie*',
            '**/vendor-maps*',
            '**/*[Aa]dmin*',
            '**/Moderator*.js',
            '**/RoleManagement*.js',
            '**/ContentManagement*.js',
            '**/ReportsAndModeration*.js',
            '**/*Management*.js',
            '**/Adda*Control*.js',
            '**/AddaModerationCenter*.js',
            '**/*Page*.js',
            '**/*Modal*.js',
            '**/*Dashboard*.js',
            '**/*Portal*.js',
            '**/*Hub*.js',
            '**/*Section*.js',
            '**/*View*.js',
            '**/*Template*.js',
            '**/*Calculator*.js',
            '**/*Info*.js',
            '**/*Gallery*.js',
            '**/*Guide*.js',
            '**/*List*.js',
            '**/*Messages*.js',
            '**/*Profile*.js',
            '**/*News*.js',
            '**/*Reels*.js',
            '**/*Rental*.js',
            '**/*Support*.js',
            '**/Settings-*.js',
            '**/LanguageSettings-*.js',
            '**/*Business*.js',
            '**/*Services*.js',
            '**/*SubMenu*.js',
            '**/sample-reel.mp4',
            '**/our-puthia.apk',
            '**/puthia_og_banner.jpg'
          ]
        }
      })
    ],
    build: {
      minify: 'esbuild' as const,
      cssMinify: true,
      target: 'es2020',
      sourcemap: false,
      chunkSizeWarningLimit: 1200,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('firebase')) {
                return 'vendor-firebase';
              }
              if (id.includes('lucide-react')) {
                return 'vendor-icons';
              }
              if (id.includes('motion') || id.includes('framer-motion')) {
                return 'vendor-motion';
              }
              if (id.includes('lottie-web') || id.includes('lottie-react')) {
                return 'vendor-lottie';
              }
              if (id.includes('leaflet') || id.includes('react-leaflet')) {
                return 'vendor-maps';
              }
              if (id.includes('recharts')) {
                return 'vendor-charts';
              }
            }
          }
        }
      }
    },
    define: {
      'process.env.GOOGLE_MAPS_PLATFORM_KEY': JSON.stringify(process.env.GOOGLE_MAPS_PLATFORM_KEY || '')
    },
    resolve: {
      dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-is'],
      alias: {
        '@': path.resolve(process.cwd(), './src'),
      },
    },
    optimizeDeps: {
      holdUntilCrawlEnd: true,
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'react-router-dom',
        'react-helmet-async',
        'react-hot-toast',
        'react-leaflet',
        'react-markdown',
        'react-qr-code',
        'recharts',
        'lottie-react',
        'motion/react',
        'lucide-react',
        'date-fns',
        'date-fns/locale',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
        'firebase/storage',
        'firebase/messaging',
        'firebase/analytics',
        'sonner',
        'swiper/react',
        'swiper/modules',
        'leaflet',
        '@vis.gl/react-google-maps',
        'dompurify',
        'dom-to-image-more',
        'html2canvas-pro',
        'jspdf',
        'jsqr',
        'pdf-lib',
        'pdfjs-dist',
      ],
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      // HMR is disabled in AI Studio via DISABLE_HMR or CONTROL_PLANE_PORT env var.
      hmr: (process.env.DISABLE_HMR === 'true' || Boolean(process.env.CONTROL_PLANE_PORT)) ? false : undefined,
      watch: (process.env.DISABLE_HMR === 'true' || Boolean(process.env.CONTROL_PLANE_PORT)) ? null : {},
    },
  };
});
