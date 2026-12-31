import basicSsl from '@vitejs/plugin-basic-ssl'
import { defineConfig } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'

// De camera werkt alleen via https, dus `npm run dev -- --mode https` zet een certificaat aan voor testen op je telefoon.
export default defineConfig(({ mode }) => ({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  plugins: [
    ...(mode === 'https' ? [basicSsl()] : []),
    viteStaticCopy({
      targets: ['xr.js', 'xr-slam.js', 'LICENSE'].map((f) => ({
        src: `node_modules/@8thwall/engine-binary/dist/${f}`,
        dest: 'xr',
        rename: { stripBase: true },
      })),
    }),
  ],
}))
