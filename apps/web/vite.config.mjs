import {defineConfig} from 'vite';
import {resolve} from 'node:path';
const proxy={'/api': {
  target:process.env.API_PROXY ?? 'http://127.0.0.1:3000',
  changeOrigin:false,
  configure(server){
    server.on('proxyReq', request=>request.removeHeader('X-SkillTools-Client-IP'));
  },
}};
function blockOperatorRoutes(req,res,next) {
  let path;
  try { path=new URL(req.url,'http://operator.invalid').pathname; }
  catch { return next(); }
  if(path==='/api/v1/internal'||path.startsWith('/api/v1/internal/')) {
    res.statusCode=404;
    res.setHeader('Cache-Control','no-store');
    return res.end('Not Found');
  }
  next();
}
const privateOperatorRoutes={
  name:'private-operator-routes',
  configureServer(server){server.middlewares.use(blockOperatorRoutes);},
  configurePreviewServer(server){server.middlewares.use(blockOperatorRoutes);},
};
export default defineConfig({plugins:[privateOperatorRoutes],server:{host:'0.0.0.0',fs:{allow:[resolve(import.meta.dirname,'../..')]},proxy},preview:{host:'0.0.0.0',proxy},build:{target:'es2022'}});
