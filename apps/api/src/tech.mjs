import { createHash } from 'node:crypto';
import { techTracks } from '../../../content/tech-tracks.mjs';
import { marketingWorlds } from '../../../content/marketing-worlds.mjs';
import { specialtyWorlds } from '../../../content/specialty-worlds.mjs';
import { createTechWorld, advanceTechWorld } from '../../../packages/tech-tracks/index.mjs';
import { Problem } from './problems.mjs';

export { createTechWorld };
export const jobByTrack = Object.freeze({marketing:'cafe', python:'startup', javascript:'web-studio', sql:'analytics',
  ...Object.fromEntries([...Object.keys(marketingWorlds),...Object.keys(specialtyWorlds)].map(id => [id,id]))});
export const isAltMarketing = (id) => Object.hasOwn(marketingWorlds,id);
export const isSpecialty = (id) => Object.hasOwn(specialtyWorlds,id);
export const requiresMarketingExperience = (id) => id === 'mobile-app' || id === 'b2b';
const gradedLab = new Set(['code','dom_task','sql_query']);
const selectableLab = new Set(['decision','table_analysis']);
const invalid = (message) => new Problem(400, 'INVALID_INPUT', message);
const maxSourceBytes = 4000;
const maxPreviewBytes = 2048;

export function readTechDecision(decision) {
  const { optionId, source } = decision;
  if (typeof optionId !== 'string' || !/^[a-z0-9_-]{1,60}$/i.test(optionId))
    throw invalid('Выбери рабочее решение.');
  if (Object.keys(decision).some(key => key !== 'optionId' && key !== 'source'))
    throw invalid('В решении разрешены только выбранное действие и исходный текст.');
  if (source !== undefined && (typeof source !== 'string' || Buffer.byteLength(source,'utf8') > maxSourceBytes))
    throw invalid('Исходный текст должен занимать не больше 4000 байт.');
  const receipt = { optionId };
  if (source !== undefined) receipt.sourceHash = createHash('sha256').update(source).digest('hex');
  return { optionId, source, receipt };
}

function publicGrade(result, source) {
  if (typeof result?.passed !== 'boolean') throw new Error('Invalid grade response');
  const fallbackMessage = result.passed ? 'Решение принято.' : 'Решение не прошло проверку.';
  const message = (typeof result.message === 'string' && result.message.trim() && !result.message.includes(source) ? result.message : fallbackMessage).slice(0, 500);
  let preview;
  if (Object.hasOwn(result,'preview')) {
    const encoded = JSON.stringify(result.preview);
    if (encoded !== undefined && !encoded.includes(JSON.stringify(source).slice(1,-1)) && Buffer.byteLength(encoded,'utf8') <= maxPreviewBytes) preview = JSON.parse(encoded);
  }
  return preview !== undefined ? { passed: result.passed, message, preview } : { passed: result.passed, message };
}

export async function prepareTechAdvance(state, { optionId, source }, gradeTech) {
  const chapter = Object.hasOwn(techTracks,state.trackId) && techTracks[state.trackId].chapters[state.chapter-1];
  if (!chapter || state.status !== 'active') throw invalid('Эту главу уже нельзя изменить.');
  if (!chapter.choices.some(choice => choice.id === optionId)) throw invalid('Решение недоступно в этой главе.');
  let grade;
  if (gradedLab.has(chapter.lab.kind)) {
    if (!source?.trim()) throw invalid('Сначала введи код или запрос для проверки.');
    grade = publicGrade(await gradeTech(state.trackId, chapter.id, source), source);
    if (!grade.passed)
      throw new Problem(422, 'TASK_NOT_PASSED', grade.message, { grade });
  } else if (selectableLab.has(chapter.lab.kind)) {
    if (source !== undefined) throw invalid('Для этого эпизода требуется только рабочее решение.');
  } else {
    throw new Error('Unsupported lab kind');
  }
  const next = advanceTechWorld(state, { optionId });
  if (grade) next.history[0].grade = grade;
  return next;
}
