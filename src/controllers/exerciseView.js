/**
 * Общие функции страниц справочника упражнений: вспомогательные группы мышц,
 * тип упражнения (основное / изолирующее) и сортировка списка.
 */
import { Exercise } from '../models/index.js';
import { exerciseSortNames } from '../config/dictionaries.js';

const collator = new Intl.Collator('ru', { sensitivity: 'base' });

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
