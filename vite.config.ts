import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react-swc'

const allowedHosts = process.env.VITE_ALLOWED_HOSTS
  ? process.env.VITE_ALLOWED_HOSTS.split(',').map((h) => h.trim()).filter(Boolean)
  : undefined

const port = Number(process.env.PORT || 5160)

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port,
    strictPort: true,
    ...(allowedHosts ? { allowedHosts } : {}),
  },
  preview: {
    host: '0.0.0.0',
    port,
    strictPort: true,
    ...(allowedHosts ? { allowedHosts } : {}),
  },
})
