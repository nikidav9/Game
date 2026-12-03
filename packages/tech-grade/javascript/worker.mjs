import {gradeJavaScript} from './index.mjs';

let body = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) {
  body += chunk;
  if (Buffer.byteLength(body, 'utf8') > 30000) process.exit(1);
}
try {
  const {chapterId,source}=JSON.parse(body);
  const result=await gradeJavaScript(chapterId,source);
  process.stdout.write(JSON.stringify(result));
} catch {
  process.exitCode = 1;
}
