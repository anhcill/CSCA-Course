import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import compression from 'vite-plugin-compression';
import { VitePWA } from 'vite-plugin-pwa';

const resolveBackendProxyTarget = () => {
    if (process.env.VITE_API_PROXY_TARGET) return process.env.VITE_API_PROXY_TARGET;
    try {
        const configDir = path.dirname(fileURLToPath(import.meta.url));
        const backendEnvPath = path.resolve(configDir, '../backend/.env');
        if (fs.existsSync(backendEnvPath)) {
            const match = fs.readFileSync(backendEnvPath, 'utf8').match(/^\s*PORT\s*=\s*(\d+)/m);
            if (match?.[1]) return `http://localhost:${match[1]}`;
        }
    } catch {
        // Fallback to default local backend port
    }
    return 'http://localhost:7000';
};

// https://vite.dev/config/
export default defineConfig(({ command }) => {
    const isBuild = command === 'build';

    return {
    plugins: [
        react(),
        ...(isBuild
            ? [
                compression(),
                VitePWA({
                    // Activate new deployments on the next reload instead of leaving
                    // an invisible waiting service worker serving the previous UI.
                    registerType: 'autoUpdate',
                    injectRegister: 'script',
                    // Use public/site.webmanifest (linked once in index.html) as the single manifest source
                    manifest: false,
                    includeAssets: [
                        'favicon.ico',
                        'favicon.svg',
                        'apple-touch-icon.png',
                        'favicon-192x192.png',
                        'favicon-512x512.png',
                        'site.webmanifest',
                        'robots.txt'
                    ],
                    workbox: {
                        skipWaiting: true,
                        clientsClaim: true,
                        cleanupOutdatedCaches: true,
                        // Never precache index.html with a cache-only NavigationRoute.
                        // Serving a stale index.html after a deploy breaks lazy chunks across
                        // Student, Teacher, and Admin routes until the SW finishes updating.
                        globPatterns: [],
                        navigateFallback: null,
                        runtimeCaching: [
                            {
                                urlPattern: ({ request, url }) => (
                                    request.mode === 'navigate'
                                    && url.origin === self.location.origin
                                    && !url.pathname.startsWith('/api/')
                                    && !url.pathname.startsWith('/assets/')
                                    && !url.pathname.startsWith('/sso/')
                                ),
                                handler: 'NetworkFirst',
                                options: {
                                    cacheName: 'app-shell-html-cache',
                                    networkTimeoutSeconds: 4,
                                    plugins: [
                                        {
                                            cacheWillUpdate: async ({ response }) => {
                                                if (!response || response.status !== 200) return null;
                                                const contentType = response.headers.get('content-type') || '';
                                                if (!contentType.includes('text/html')) return null;
                                                return response;
                                            }
                                        }
                                    ],
                                    expiration: {
                                        maxEntries: 20,
                                        maxAgeSeconds: 24 * 60 * 60
                                    },
                                    cacheableResponse: {
                                        statuses: [200]
                                    }
                                }
                            },
                            {
                                urlPattern: ({ url }) => url.origin === self.location.origin && url.pathname.startsWith('/assets/'),
                                handler: 'CacheFirst',
                                options: {
                                    cacheName: 'app-assets-cache',
                                    plugins: [
                                        {
                                            cacheWillUpdate: async ({ response }) => {
                                                if (!response || response.status !== 200) return null;
                                                const contentType = response.headers.get('content-type') || '';
                                                if (contentType.includes('text/html')) return null;
                                                return response;
                                            }
                                        }
                                    ],
                                    expiration: {
                                        maxEntries: 300,
                                        maxAgeSeconds: 30 * 24 * 60 * 60
                                    },
                                    cacheableResponse: {
                                        statuses: [200]
                                    }
                                }
                            },
                            {
                                urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
                                handler: 'CacheFirst',
                                options: {
                                    cacheName: 'google-fonts-cache',
                                    expiration: {
                                        maxEntries: 10,
                                        maxAgeSeconds: 60 * 60 * 24 * 365
                                    },
                                    cacheableResponse: {
                                        statuses: [0, 200]
                                    }
                                }
                            },
                            {
                                urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
                                handler: 'CacheFirst',
                                options: {
                                    cacheName: 'gstatic-fonts-cache',
                                    expiration: {
                                        maxEntries: 20,
                                        maxAgeSeconds: 60 * 60 * 24 * 365
                                    },
                                    cacheableResponse: {
                                        statuses: [0, 200]
                                    }
                                }
                            },
                            {
                                urlPattern: /\.(?:png|jpg|jpeg|svg|gif|webp)$/,
                                handler: 'StaleWhileRevalidate',
                                options: {
                                    cacheName: 'images-cache',
                                    expiration: {
                                        maxEntries: 80,
                                        maxAgeSeconds: 30 * 24 * 60 * 60
                                    }
                                }
                            }
                        ]
                    }
                }),
            ]
            : []),
    ],
    css: {
        devSourcemap: false,
    },
    optimizeDeps: {
        include: [
            'react',
            'react-dom',
            'react-router-dom',
            'axios',
            'framer-motion',
            'lucide-react',
            'react-icons/fa',
            'react-icons/fa6',
            'react-icons/fi',
            'react-icons/hi2',
            'react-icons/lu',
            'react-icons/si',
            'i18next',
            'react-i18next',
            'react-hot-toast',
            'react-toastify',
            'react-helmet-async',
            'recharts',
            'chart.js',
            'react-chartjs-2',
            'katex',
            'marked',
            'react-markdown',
        ],
        exclude: ['pdfjs-dist'],
    },
    server: {
        warmup: {
            clientFiles: [
                './src/main.jsx',
                './src/App.jsx',
                './src/index.css',
            ],
        },
        watch: {
            ignored: [
                '**/dist/**',
                '**/.git/**',
                '**/backend/**',
                '**/node_modules/course_react_website/**',
            ],
        },
        proxy: {
            '/api': {
                target: resolveBackendProxyTarget(),
                changeOrigin: true,
                secure: false,
            },
        },
    },
    build: {
        rollupOptions: {
            output: {
                // Keep libraries with a large parse cost out of the first route.
                // Feature pages are lazy-loaded in App.jsx; these stable vendor
                // chunks are then cached across their routes.
                manualChunks: {
                    'react-vendor': ['react', 'react-dom', 'react-router-dom'],
                    charts: ['chart.js', 'react-chartjs-2', 'recharts'],
                    media: ['react-player'],
                },
            },
        },
    },
    };
});
