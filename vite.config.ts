import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { api } from './local-api'

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'skyfoil-local-weather',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          api(req, res)
            .then((taken) => {
              if (!taken) next()
            })
            .catch(next)
        })
      },
    },
  ],
  server: { host: '127.0.0.1', port: 5386, strictPort: true },
  build: {
    target: 'es2022',
    sourcemap: false,
    assetsInlineLimit: 1024,
    // Keep the stable React runtime independent from the changing chart
    // code. Do not pull the PDF renderer or route tools into initial load.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/ }],
        },
      },
    },
  },
})
