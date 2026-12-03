/**
 * Общие функции страниц справочника упражнений (/exercises и /admin/exercises):
 * фильтр из строки запроса, вспомогательные группы мышц, тип упражнения
 * (основное / изолирующее) и сортировка списка.
 */
import { Exercise } from '../models/index.js';
import { EQUIPMENT, difficultyNames, exerciseKindNames, exerciseSortNames } from '../config/dictionaries.js';
import { parseId } from '../utils/parseId.js';
import { toPlain } from '../utils/toPlain.js';

const collator = new Intl.Collator('ru', { sensitivity: 'base' });

/** Наибольшая длина строки поиска по названию. */
const QUERY_MAX_LENGTH = 100;

/**
 * Фильтр и сортировка справочника из строки запроса. Некорректные значения
 * отбрасываются (фильтр по ним не применяется, сортировка — по названию).
 * @param {Record<string, unknown>} q
 * @returns {{muscleId: number|null, equipment: string|null, difficulty: number|null,
 *            kind: string|null, query: string, sort: string}}
 */
export function parseExerciseFilter(q) {
  const difficulty = parseId(q.difficulty);
  return {
    muscleId: parseId(q.muscle),
    equipment: typeof q.equipment === 'string' && EQUIPMENT.includes(q.equipment) ? q.equipment : null,
    difficulty: difficulty !== null && difficulty in difficultyNames ? difficulty : null,
    kind: typeof q.kind === 'string' && q.kind in exerciseKindNames ? q.kind : null,
    query: typeof q.q === 'string' ? q.q.trim().slice(0, QUERY_MAX_LENGTH) : '',
    sort: typeof q.sort === 'string' && q.sort in exerciseSortNames ? q.sort : 'name',
  };
}

/**
 * Строки таблицы справочника: поиск в БД по группе мышц, инвентарю и сложности
 * (Exercise.search), затем тип, поиск по названию и сортировка.
 * @param {ReturnType<typeof parseExerciseFilter>} filter
 * @param {Array<{id: number, name: string}>} muscles все группы мышц
 * @param {boolean} [includeInactive] вместе с деактивированными (страница администратора)
 * @returns {Promise<Array<object>>} упражнения (toPlain) с muscleName и kind
 */
export async function loadExerciseRows(filter, muscles, includeInactive = false) {
  const [exercises, secondary] = await Promise.all([
    Exercise.search({ muscleId: filter.muscleId, equipment: filter.equipment, difficulty: filter.difficulty, includeInactive }),
    loadSecondaryMuscles(muscles, includeInactive),
  ]);
  const muscleNames = Object.fromEntries(muscles.map((m) => [m.id, m.name]));
  const needle = normalizeName(filter.query);
  const rows = toPlain(exercises)
    .map((e) => ({ ...e, muscleName: muscleNames[e.primaryMuscleId] ?? '', kind: exerciseKind(e.id, secondary) }))
    .filter((e) => (!filter.kind || e.kind === filter.kind) && (!needle || normalizeName(e.name).includes(needle)));
  return sortExercises(rows, filter.sort);
}

/**
 * Вспомогательные группы мышц упражнений: id упражнения → id групп.
 * У Exercise нет аксессора для них (на диаграмме это ассоциация с MuscleGroup),
 * поэтому они определяются через Exercise.search по каждой группе: группа
 * вспомогательная, если поиск по ней находит упражнение, а основная группа у него другая.
 * @param {Array<{id: number}>} muscles все группы мышц
 * @param {boolean} [includeInactive] учитывать деактивированные упражнения
 * @returns {Promise<Map<number, number[]>>}
 */
export async function loadSecondaryMuscles(muscles, includeInactive = false) {
  const lists = await Promise.all(muscles.map((m) => Exercise.search({ muscleId: m.id, includeInactive })));
  const result = new Map();
  muscles.forEach((m, i) => {
    for (const e of lists[i]) {
      if (e.primaryMuscleId === m.id) continue;
      if (!result.has(e.id)) result.set(e.id, []);
      result.get(e.id).push(m.id);
    }
  });
  return result;
}

/**
 * Тип упражнения: основное (многосуставное) нагружает и вспомогательные группы мышц,
 * изолирующее — только основную.
 * @param {number} exerciseId
 * @param {Map<number, number[]>} secondary результат loadSecondaryMuscles
 * @returns {'compound'|'isolation'}
 */
export function exerciseKind(exerciseId, secondary) {
  return secondary.get(exerciseId)?.length ? 'compound' : 'isolation';
}

/** Строка для поиска по названию: нижний регистр, «ё» = «е». */
export function normalizeName(text) {
  return String(text ?? '').toLocaleLowerCase('ru').replaceAll('ё', 'е').trim();
}

/**
 * Сортировка строк справочника (новый массив). При равенстве ключа — по названию.
 * @param {Array<{name: string, muscleName: string, equipment: string, difficulty: number, kind: string}>} rows
 * @param {string} sort значение из exerciseSortNames
 * @returns {Array} отсортированная копия
 */
export function sortExercises(rows, sort) {
  const byName = (a, b) => collator.compare(a.name, b.name);
  const comparators = {
    name: byName,
    'name-desc': (a, b) => byName(b, a),
    muscle: (a, b) => collator.compare(a.muscleName, b.muscleName) || byName(a, b),
    equipment: (a, b) => collator.compare(a.equipment, b.equipment) || byName(a, b),
    'difficulty-asc': (a, b) => a.difficulty - b.difficulty || byName(a, b),
    'difficulty-desc': (a, b) => b.difficulty - a.difficulty || byName(a, b),
    kind: (a, b) => (a.kind === b.kind ? 0 : a.kind === 'compound' ? -1 : 1) || byName(a, b),
  };
  const compare = comparators[sort in exerciseSortNames ? sort : 'name'];
  return [...rows].sort(compare);
}
