import { Exercise, ExerciseMedia, MuscleGroup } from '../models/index.js';
import { exerciseSortNames } from '../config/dictionaries.js';
import { HttpError } from '../middleware/errorHandler.js';
import { toPlain } from '../utils/toPlain.js';
import { parseId } from '../utils/parseId.js';
import { parseExerciseFilter, loadExerciseRows, loadSecondaryMuscles, exerciseKind } from './exerciseView.js';

export { parseExerciseFilter };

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

    res.render('exercises', {
      title: 'Справочник упражнений',
      filter,
      muscles: toPlain(muscles),
      sortNames: exerciseSortNames,
      exercises: await loadExerciseRows(filter, muscles),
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
