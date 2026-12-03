import { Exercise, ExerciseMedia, MuscleGroup } from '../models/index.js';
import { EQUIPMENT, difficultyNames, exerciseKindNames, exerciseSortNames } from '../config/dictionaries.js';
import { HttpError } from '../middleware/errorHandler.js';
import { toPlain } from '../utils/toPlain.js';
import { parseId } from '../utils/parseId.js';
import { loadSecondaryMuscles, exerciseKind, normalizeName, sortExercises } from './exerciseView.js';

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

/** Абзацы описания техники (по переводам строк). */
function paragraphs(text) {
  return (text ?? '').split(/\r?\n/).map((p) => p.trim()).filter(Boolean);
}

/**
 * Справочник упражнений: список с фильтрами, карточка упражнения, медиафайлы.
 * Изменение справочника администратором — этап 8 (ФТ-13).
 */
export class ExerciseController {
  /**
   * GET /exercises — список с фильтрами (название, группа мышц, инвентарь, сложность,
   * тип упражнения) и сортировкой. Тип — основное / изолирующее — по вспомогательным группам мышц.
   */
  static async list(req, res) {
    const filter = parseExerciseFilter(req.query);
    const muscles = await MuscleGroup.findAll();
    const [exercises, secondary] = await Promise.all([
      Exercise.search({ muscleId: filter.muscleId, equipment: filter.equipment, difficulty: filter.difficulty }),
      loadSecondaryMuscles(muscles),
    ]);
    const muscleNames = Object.fromEntries(muscles.map((m) => [m.id, m.name]));
    const needle = normalizeName(filter.query);

    const rows = toPlain(exercises)
      .map((e) => ({ ...e, muscleName: muscleNames[e.primaryMuscleId] ?? '', kind: exerciseKind(e.id, secondary) }))
      .filter((e) => (!filter.kind || e.kind === filter.kind) && (!needle || normalizeName(e.name).includes(needle)));

    res.render('exercises', {
      title: 'Справочник упражнений',
      filter,
      muscles: toPlain(muscles),
      sortNames: exerciseSortNames,
      exercises: sortExercises(rows, filter.sort),
    });
  }

  /** GET /exercises/:id — карточка упражнения: техника и медиафайлы. */
  static async show(req, res) {
    const id = parseId(req.params.id);
    const exercise = id && (await Exercise.findById(id));
    if (!exercise || !exercise.isActive) {
      throw new HttpError(404, 'Упражнение не найдено');
    }
    const [muscles, media] = await Promise.all([
      MuscleGroup.findAll(),
      ExerciseMedia.findByExercise(exercise.id),
    ]);
    const muscle = muscles.find((m) => m.id === exercise.primaryMuscleId);
    const secondary = await loadSecondaryMuscles(muscles);
    const secondaryIds = secondary.get(exercise.id) ?? [];

    res.render('exercise', {
      title: exercise.name,
      exercise: toPlain(exercise),
      muscleName: muscle?.name ?? '',
      kind: exerciseKind(exercise.id, secondary),
      secondaryNames: muscles.filter((m) => secondaryIds.includes(m.id)).map((m) => m.name),
      technique: paragraphs(exercise.technique),
      media: toPlain(media),
      scripts: media.length ? ['/js/gallery.js'] : [],
    });
  }

  /** GET /media/:id — медиафайл упражнения с типом mimeType. */
  static async media(req, res) {
    const id = parseId(req.params.id);
    const media = id && (await ExerciseMedia.findById(id));
    if (!media) {
      throw new HttpError(404, 'Файл не найден');
    }
    res.set('Cache-Control', 'private, max-age=3600');
    res.type(media.mimeType).send(media.data);
  }
}
