import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import ejs from 'ejs';

// Шаблоны проверяются без сервера и БД: меню зависит от роли из сессии.
const views = path.resolve(import.meta.dirname, '..', 'src', 'views');
const render = (file, locals) => ejs.renderFile(path.join(views, file), locals);

const layoutLocals = (currentUser, currentPath) => ({
  title: 'Проверка',
  body: '<p id="page-body">содержимое</p>',
  currentUser,
  currentPath,
});

test('layout: каркас страницы — шапка, main.page > .container, футер, nav.js', async () => {
  const html = await render('layouts/main.ejs', {
    ...layoutLocals(null, '/login'),
    pageClass: 'page--hero',
    scripts: ['/js/login.js'],
  });
  assert.match(html, /<title>Проверка — Тренировочный дневник<\/title>/);
  assert.match(html, /<header class="site-header">/);
  assert.match(html, /<button type="button" class="burger"[^>]*aria-controls="site-nav"/);
  assert.match(html, /<main class="page page--hero">\s*<div class="container">\s*<p id="page-body">/);
  assert.match(html, /<footer class="site-footer">/);
  assert.match(html, /src="\/js\/nav.js"/);
  assert.match(html, /src="\/js\/login.js"/);
});

test('nav: гость видит «Вход» и «Регистрация», без кнопки выхода', async () => {
  const html = await render('partials/nav.ejs', { currentUser: null, currentPath: '/login' });
  assert.match(html, /href="\/login" aria-current="page">Вход</);
  assert.match(html, /href="\/register">Регистрация</);
  assert.doesNotMatch(html, /logout-button/);
});

test('nav: пользователь видит свои пункты, логин и «Выйти»', async () => {
  const html = await render('partials/nav.ejs', {
    currentUser: { id: 2, login: 'ivan', role: 'USER' },
    currentPath: '/programs',
  });
  assert.match(html, /href="\/programs" aria-current="page">Программа</);
  for (const href of ['/workouts/new', '/workouts', '/stats', '/exercises', '/tools/1rm', '/profile']) {
    assert.match(html, new RegExp(`href="${href}"`), href);
  }
  assert.match(html, /<span class="nav__user">ivan<\/span>/);
  assert.match(html, /id="logout-button"/);
  assert.doesNotMatch(html, /\/admin/);
  assert.doesNotMatch(html, /href="\/login"/);
});

test('nav: администратор видит панель администратора', async () => {
  const html = await render('partials/nav.ejs', {
    currentUser: { id: 1, login: 'admin', role: 'ADMIN' },
    currentPath: '/admin',
  });
  assert.match(html, /href="\/admin" aria-current="page">Панель</);
  assert.match(html, /href="\/admin\/templates">Шаблоны</);
  assert.doesNotMatch(html, /href="\/home"/);
  assert.doesNotMatch(html, /href="\/stats"/);
});

test('nav: логин экранируется', async () => {
  const html = await render('partials/nav.ejs', {
    currentUser: { id: 3, login: '<script>', role: 'USER' },
    currentPath: '/home',
  });
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});

test('layout: модуль выхода session.js подключается только для вошедшего пользователя', async () => {
  const guest = await render('layouts/main.ejs', layoutLocals(null, '/xyz'));
  const user = await render('layouts/main.ejs', layoutLocals({ id: 2, login: 'ivan', role: 'USER' }, '/xyz'));
  assert.doesNotMatch(guest, /session\.js/);
  assert.match(user, /src="\/js\/session.js"/);
});

// ---------- Этапы 5–7: меню, профиль, справочник, пользователи ----------

const dictionaries = await import('../src/config/dictionaries.js');
const pageLocals = {
  equipmentList: dictionaries.EQUIPMENT,
  goalNames: dictionaries.goalNames,
  levelNames: dictionaries.levelNames,
  difficultyNames: dictionaries.difficultyNames,
  exerciseKindNames: dictionaries.exerciseKindNames,
  roleNames: { USER: 'Пользователь', ADMIN: 'Администратор' },
  formatDate: (v) => (v ? new Date(v).toLocaleDateString('ru-RU') : ''),
};

test('nav: у пользователя есть «Профиль» и «Упражнения»; на карточке упражнения активен «Упражнения»', async () => {
  const html = await render('partials/nav.ejs', {
    currentUser: { id: 2, login: 'ivan', role: 'USER' },
    currentPath: '/exercises/5',
  });
  assert.match(html, /href="\/profile">Профиль</);
  assert.match(html, /href="\/exercises" aria-current="page">Упражнения</);
  assert.equal(html.match(/aria-current/g).length, 1);
});

test('nav: на /admin/users активен только пункт «Пользователи»', async () => {
  const html = await render('partials/nav.ejs', {
    currentUser: { id: 1, login: 'admin', role: 'ADMIN' },
    currentPath: '/admin/users',
  });
  assert.match(html, /href="\/admin\/users" aria-current="page">Пользователи</);
  assert.match(html, /href="\/admin">Панель</);
  assert.equal(html.match(/aria-current/g).length, 1);
});

test('profile: ошибка поля — aria-invalid, сообщение и введённое значение сохраняются', async () => {
  const html = await render('profile.ejs', {
    ...pageLocals,
    form: { goal: 'STRENGTH', level: '', workoutsPerWeek: '9', equipment: ['гантели'], bodyWeight: '80' },
    errors: { workoutsPerWeek: 'Число тренировок в неделю — целое от 2 до 6' },
    saved: false,
    isNew: true,
  });
  assert.match(html, /name="workoutsPerWeek"[^>]*value="9" aria-invalid="true"/);
  assert.match(html, /id="workoutsPerWeek-error">Число тренировок/);
  assert.match(html, /<option value="STRENGTH" selected>/);
  assert.match(html, /value="гантели" checked/);
  assert.doesNotMatch(html, /value="штанга" checked/);
  assert.match(html, /class="alert alert--error"/);
});

test('profile: после сохранения — сообщение об успехе', async () => {
  const html = await render('profile.ejs', {
    ...pageLocals,
    form: { goal: 'GENERAL', level: 'BEGINNER', workoutsPerWeek: 3, equipment: [], bodyWeight: 70 },
    errors: {},
    saved: true,
    isNew: false,
  });
  assert.match(html, /alert--success[^>]*>Профиль сохранён/);
  assert.doesNotMatch(html, /aria-invalid="true"/);
});

test('admin-users: у своей записи нет кнопок, у заблокированного — «Разблокировать»', async () => {
  const html = await render('admin-users.ejs', {
    ...pageLocals,
    selfId: 1,
    message: '',
    users: [
      { id: 1, login: 'admin', email: 'a@x.ru', role: 'ADMIN', isBlocked: false, locked: false, createdAt: new Date() },
      { id: 2, login: 'ivan', email: 'i@x.ru', role: 'USER', isBlocked: true, locked: false, createdAt: new Date() },
      { id: 3, login: 'olga', email: 'o@x.ru', role: 'USER', isBlocked: false, locked: false, createdAt: new Date() },
    ],
  });
  assert.doesNotMatch(html, /\/admin\/users\/1\//);
  assert.match(html, /Это вы/);
  assert.match(html, /action="\/admin\/users\/2\/unblock"/);
  assert.doesNotMatch(html, /action="\/admin\/users\/2\/block"/);
  assert.match(html, /action="\/admin\/users\/3\/block"/);
  assert.match(html, /chip--error">Заблокирован</);
});

test('exercises: фильтр из строки запроса — некорректные значения отбрасываются', async () => {
  process.env.SESSION_SECRET ??= 'test-secret';
  const { parseExerciseFilter } = await import('../src/controllers/ExerciseController.js');
  assert.deepEqual(parseExerciseFilter({ muscle: '3', equipment: 'гантели', difficulty: '2', kind: 'compound', q: '  жим ', sort: 'muscle' }),
    { muscleId: 3, equipment: 'гантели', difficulty: 2, kind: 'compound', query: 'жим', sort: 'muscle' });
  assert.deepEqual(parseExerciseFilter({ muscle: '0', equipment: 'гиря', difficulty: '9', kind: 'basic', sort: 'id' }),
    { muscleId: null, equipment: null, difficulty: null, kind: null, query: '', sort: 'name' });
  assert.deepEqual(parseExerciseFilter({ muscle: "1 OR 1=1", difficulty: ['1'], q: ['жим'], sort: ['name-desc'] }),
    { muscleId: null, equipment: null, difficulty: null, kind: null, query: '', sort: 'name' });
  assert.equal(parseExerciseFilter({ q: 'ж'.repeat(300) }).query.length, 100);
});

test('exercises: сортировка — по названию, группе мышц, сложности, типу', async () => {
  process.env.SESSION_SECRET ??= 'test-secret';
  const { sortExercises } = await import('../src/controllers/exerciseView.js');
  const rows = [
    { name: 'Махи гантелями в стороны', muscleName: 'Средняя дельта', equipment: 'гантели', difficulty: 1, kind: 'isolation' },
    { name: 'Жим штанги лёжа', muscleName: 'Грудь', equipment: 'штанга', difficulty: 2, kind: 'compound' },
    { name: 'Ёлочка', muscleName: 'Пресс', equipment: 'собственный вес', difficulty: 3, kind: 'isolation' },
    { name: 'Становая тяга', muscleName: 'Спина', equipment: 'штанга', difficulty: 3, kind: 'compound' },
  ];
  const names = (sort) => sortExercises(rows, sort).map((r) => r.name);
  assert.deepEqual(names('name'), ['Ёлочка', 'Жим штанги лёжа', 'Махи гантелями в стороны', 'Становая тяга']);
  assert.deepEqual(names('name-desc'), ['Становая тяга', 'Махи гантелями в стороны', 'Жим штанги лёжа', 'Ёлочка']);
  assert.deepEqual(names('muscle'), ['Жим штанги лёжа', 'Ёлочка', 'Становая тяга', 'Махи гантелями в стороны']);
  assert.deepEqual(names('difficulty-desc'), ['Ёлочка', 'Становая тяга', 'Жим штанги лёжа', 'Махи гантелями в стороны']);
  assert.deepEqual(names('kind'), ['Жим штанги лёжа', 'Становая тяга', 'Ёлочка', 'Махи гантелями в стороны']);
  assert.deepEqual(names('неизвестно'), names('name'));
  assert.equal(rows[0].name, 'Махи гантелями в стороны', 'исходный массив не меняется');
});

test('exercises: тип упражнения — основное при вспомогательных группах мышц', async (t) => {
  process.env.SESSION_SECRET ??= 'test-secret';
  const { Exercise } = await import('../src/models/index.js');
  const { loadSecondaryMuscles, exerciseKind } = await import('../src/controllers/exerciseView.js');
  const bench = new Exercise({ id: 1, name: 'Жим штанги лёжа', primary_muscle_id: 1 });
  const pushdown = new Exercise({ id: 2, name: 'Разгибание рук на блоке', primary_muscle_id: 4 });
  // Поиск по группе находит упражнения, где она основная или вспомогательная.
  const byMuscle = { 1: [bench], 4: [bench, pushdown], 7: [bench] };
  t.mock.method(Exercise, 'search', async (f) => byMuscle[f.muscleId] ?? []);

  const secondary = await loadSecondaryMuscles([{ id: 1 }, { id: 4 }, { id: 7 }]);
  assert.deepEqual(secondary.get(1), [4, 7]);
  assert.equal(secondary.has(2), false);
  assert.equal(exerciseKind(1, secondary), 'compound');
  assert.equal(exerciseKind(2, secondary), 'isolation');
});

test('exercises: таблица со ссылками на карточки, типом и сообщение о пустом результате', async () => {
  const base = {
    ...pageLocals,
    filter: { muscleId: null, equipment: null, difficulty: null, kind: 'compound', query: 'жим', sort: 'kind' },
    muscles: [],
    sortNames: dictionaries.exerciseSortNames,
  };
  const html = await render('exercises.ejs', {
    ...base,
    exercises: [
      { id: 4, name: 'Жим штанги лёжа', muscleName: 'Грудь', primaryMuscleId: 1, equipment: 'штанга', difficulty: 2, kind: 'compound' },
      { id: 9, name: 'Махи гантелями в стороны', muscleName: 'Средняя дельта', primaryMuscleId: 9, equipment: 'гантели', difficulty: 1, kind: 'isolation' },
    ],
  });
  assert.match(html, /<a href="\/exercises\/4">Жим штанги лёжа<\/a>/);
  assert.match(html, /<td>Грудь<\/td>/);
  assert.match(html, /<td>Средняя<\/td>/);
  assert.match(html, /<span class="chip chip--static chip--accent">Основное<\/span>/);
  assert.match(html, /<span class="chip chip--static">Изолирующее<\/span>/);
  assert.match(html, /name="q" value="жим"/);
  assert.match(html, /<option value="compound" selected>Основное<\/option>/);
  assert.match(html, /<option value="kind" selected>Сначала основные<\/option>/);
  const empty = await render('exercises.ejs', { ...base, exercises: [] });
  assert.match(empty, /Ничего не найдено/);
  assert.doesNotMatch(empty, /<table/);
});

test('admin-exercises: тот же фильтр и сортировка, колонка «Тип», статус', async () => {
  const html = await render('admin-exercises.ejs', {
    ...pageLocals,
    message: '',
    filter: { muscleId: null, equipment: null, difficulty: null, kind: null, query: '', sort: 'name' },
    muscles: [],
    sortNames: dictionaries.exerciseSortNames,
    exercises: [{ id: 7, name: 'Тяга горизонтального блока', muscleName: 'Спина', equipment: 'тренажёр', difficulty: 1, kind: 'compound', isActive: false }],
  });
  assert.match(html, /<form class="card" method="get" action="\/admin\/exercises"/);
  assert.match(html, /<a class="button button--ghost" href="\/admin\/exercises">Сбросить<\/a>/);
  assert.match(html, /name="kind"/);
  assert.match(html, /name="sort"/);
  assert.match(html, /<span class="chip chip--static chip--accent">Основное<\/span>/);
  assert.match(html, /<td>Спина<\/td>/);
  assert.match(html, /Деактивировано/);
  assert.match(html, /Найдено упражнений: 1/);
});
