import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const runner = fileURLToPath(new URL('./worker.mjs', import.meta.url));
const sqlDir = fileURLToPath(new URL('./', import.meta.url));
const contentDir = fileURLToPath(new URL('../../../content/', import.meta.url));
const SOURCE_LIMIT = 8000;
const TIME_LIMIT_MS = 1800;
const OUTPUT_LIMIT = 16_384;
const supported = new Set(['filter','category','margins']);
let running = 0;

export async function gradeSql(chapterId, source) {
  if (!supported.has(chapterId)) return {passed:false,message:'Для этой главы нет задания с SQL-редактором.'};
  if (typeof source !== 'string' || source.trim() === '' || Buffer.byteLength(source,'utf8') > SOURCE_LIMIT) {
    return {passed:false,message:'Введи один SQL-запрос не длиннее 8 КБ.'};
  }
  if (running >= 4) return {passed:false,message:'Проверка занята. Повтори попытку через несколько секунд.'};
  running++;
  return new Promise(resolve => {
    const child = spawn(process.execPath, [
      '--max-old-space-size=32', '--disable-warning=ExperimentalWarning',
      '--permission', '--allow-fs-read='+sqlDir, '--allow-fs-read='+contentDir,
      runner,
    ], {cwd:'/tmp', env:{}, stdio:['pipe','pipe','ignore']});
    let done = false;
    let size = 0;
    const output = [];
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    const stop = (message) => {
      child.kill('SIGKILL');
      finish({passed:false,message});
    };
    const timer = setTimeout(() => stop('Запрос превысил лимит времени. Проверь условия соединения и объём группировки.'),TIME_LIMIT_MS);
    child.once('close', () => { running--; });
    child.once('error', () => finish({passed:false,message:'Проверка SQL временно недоступна.'}));
    child.stdin.once('error', () => {});
    child.stdout.on('data', chunk => {
      size += chunk.length;
      if (size > OUTPUT_LIMIT) stop('Результат запроса слишком большой.');
      else output.push(chunk);
    });
    child.once('close', code => {
      if (done) return;
      try {
        if (code !== 0) throw new Error();
        const result = JSON.parse(Buffer.concat(output).toString('utf8'));
        if (typeof result.passed !== 'boolean' || typeof result.message !== 'string') throw new Error();
        finish(result);
      } catch {
        finish({passed:false,message:'Проверка не завершилась. Упрости запрос и попробуй снова.'});
      }
    });
    child.stdin.end(JSON.stringify({chapterId,source}));
  });
}
