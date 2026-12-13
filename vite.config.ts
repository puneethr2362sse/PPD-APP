import path from 'path'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const port = Number(process.env.VITE_PORT || env.VITE_PORT) || 5173
  const apiTarget = process.env.VITE_API_TARGET || env.VITE_API_TARGET || 'http://localhost:5000'

  const isVitest = Boolean(process.env.VITEST)
  const rnShimPath = path.resolve(process.cwd(), 'tests/appium-mobile/rn-test-shims.ts')

  return {
    plugins: [react()],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        react: path.resolve(process.cwd(), 'node_modules/react'),
        'react-dom': path.resolve(process.cwd(), 'node_modules/react-dom'),
        ...(isVitest
          ? {
              'react-native': rnShimPath,
              'react-native-safe-area-context': rnShimPath,
              '@expo/vector-icons': rnShimPath,
              'expo-image-picker': rnShimPath,
              'expo-image-manipulator': rnShimPath,
              '@react-native-google-signin/google-signin': rnShimPath,
              'firebase/app': path.resolve(process.cwd(), 'node_modules/firebase/app'),
              'firebase/auth': path.resolve(process.cwd(), 'node_modules/firebase/auth'),
              '@react-native-async-storage/async-storage': rnShimPath,
              '@react-navigation/native': rnShimPath,
              '@react-navigation/native-stack': rnShimPath,
              '@react-navigation/bottom-tabs': rnShimPath,
            }
          : {}),
      },
    },
    server: {
      port,
      strictPort: true,
      host: true,
      watch: {
        ignored: ['**/*.zip', '**/data/**', '**/*.log', '**/.git/**'],
      },
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: true,
          secure: false,
        },
      },
    },
  }
})
