import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins:[react()],
  build:{
    sourcemap:false,
    target:'es2022',
    chunkSizeWarningLimit:900,
    rollupOptions:{
      output:{
        // Stable filenames are intentional for this single-service Render deployment.
        // HTML and assets are revalidated instead of relying on deployment-specific hashes.
        entryFileNames:'assets/app.js',
        chunkFileNames:'assets/[name].js',
        assetFileNames:assetInfo=>{
          const name=assetInfo.name||'asset';
          if(name.endsWith('.css'))return 'assets/app.css';
          return 'assets/[name][extname]';
        },
        manualChunks:{
          react:['react','react-dom','react-router-dom'],
          motion:['framer-motion'],
          charts:['recharts'],
          flow:['@xyflow/react'],
          realtime:['socket.io-client']
        }
      }
    }
  },
  server:{
    proxy:{'/api':'http://localhost:5000'}
  }
});
