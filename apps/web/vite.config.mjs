import {defineConfig} from 'vite';
import {resolve} from 'node:path';
const proxy={'/api': {target:process.env.API_PROXY ?? 'http://127.0.0.1:3000',changeOrigin:false}};
export default defineConfig({server:{host:'0.0.0.0',fs:{allow:[resolve(import.meta.dirname,'../..')]},proxy},preview:{host:'0.0.0.0',proxy},build:{target:'es2022'}});
