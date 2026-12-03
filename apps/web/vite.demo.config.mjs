import {defineConfig} from 'vite';
import {resolve} from 'node:path';

export default defineConfig({
  root:resolve(import.meta.dirname,'demo'),
  base:'./',
  publicDir:resolve(import.meta.dirname,'demo/public'),
  build:{target:'es2022',outDir:resolve(import.meta.dirname,'dist/demo'),emptyOutDir:true},
});
