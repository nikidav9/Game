import {specialtyWorlds} from './specialty-worlds.mjs';

/** All positions are fictional exercises, never outward-facing job ads. */
export const professions = [
  { id: 'marketing', title: 'Интернет-маркетолог', category: 'Маркетинг', summary: 'Развивай кофейню через исследование спроса, рекламу и удержание.', skills: ['Сегментация', 'Рекламная воронка', 'Юнит-экономика', 'Удержание'], difficulty: 'Начальный', requirements: 'Не требуется', example: 'Выбрать аудиторию и бюджет первой кампании.', world: 'Кофейня «Зерно»', available: true },
  { id: 'python', title: 'Python-разработчик', category: 'Программирование', summary: 'Помоги стартапу превратить нестабильный прототип в продукт.', skills: ['Python', 'Автоматизация', 'Тестирование', 'Алгоритмы'], difficulty: 'Начальный', requirements: 'Не требуется', example: 'Автоматизировать обработку заказов и проверить ошибки ввода.', world: 'Первый стартап', available: true },
  { id: 'javascript', title: 'JavaScript-разработчик', category: 'Программирование', summary: 'Преобразуй сайт студии в работающий интернет-магазин.', skills: ['HTML', 'CSS', 'JavaScript', 'DOM', 'События'], difficulty: 'Начальный', requirements: 'Не требуется', example: 'Добавить кнопку заказа и валидацию формы.', world: 'Веб-студия', available: true },
  { id: 'sql', title: 'Аналитик данных (SQL)', category: 'Аналитика', summary: 'Найди причины убытков компании в данных о заказах и возвратах.', skills: ['SQL', 'Метрики', 'Отчёты', 'Когорты'], difficulty: 'Начальный', requirements: 'Не требуется', example: 'Сопоставить строки заказов и возвратов, найти убыточный товар.', world: 'Компания в кризисе', available: true },
];
const futureProfessions = {
  'Маркетинг': [
    ['performance', 'Performance-маркетолог', 'Атрибуция;Бюджетирование;ROAS'],
    ['target', 'Таргетолог', 'Сегменты;Креативы;Оптимизация'],
    ['ppc', 'PPC-специалист', 'Ключевые слова;Ставки;Конверсии'],
    ['seo', 'SEO-специалист', 'Поисковый спрос;Технический аудит;Семантика'],
    ['smm', 'SMM-специалист', 'Редакционный план;Охват;Сообщества'],
    ['crm', 'CRM-маркетолог', 'Сегменты;Цепочки;Удержание'],
    ['content-marketing', 'Контент-маркетолог', 'Контент-стратегия;Редактура;Дистрибуция'],
    ['marketing-analyst', 'Маркетинговый аналитик', 'Атрибуция;Эксперименты;Отчётность'],
  ],
  'Программирование': [
    ['frontend', 'Frontend-разработчик', 'Компоненты;Доступность;Производительность'],
    ['backend', 'Backend-разработчик', 'API;Модели данных;Надёжность'],
    ['fullstack', 'Fullstack-разработчик', 'Веб-интерфейсы;API;Развёртывание'],
    ['java', 'Java-разработчик', 'Типы;Коллекции;Тесты'],
    ['go', 'Go-разработчик', 'Конкурентность;Сервисы;Наблюдаемость'],
    ['csharp', 'C#-разработчик', 'Типизация;Объекты;Асинхронность'],
    ['mobile', 'Мобильный разработчик', 'Мобильный UI;Сеть;Хранение'],
    ['game', 'Game Developer', 'Игровой цикл;Состояния;Управление'],
    ['qa', 'QA Engineer', 'Тест-дизайн;Баг-репорты;Регрессия'],
    ['automation-qa', 'Automation QA', 'Автотесты;Стабилизация;CI'],
  ],
  'Аналитика': [
    ['product-analyst', 'Product Analyst', 'Воронки;Когорты;Эксперименты'],
    ['business-analyst', 'Business Analyst', 'Требования;Процессы;Моделирование'],
    ['system-analyst', 'System Analyst', 'Интеграции;Модели;Спецификации'],
    ['sql-analyst', 'SQL-аналитик', 'Запросы;Схемы;Агрегации'],
    ['bi-analyst', 'BI-аналитик', 'Дашборды;Семантика;Отчёты'],
    ['data-engineer', 'Data Engineer', 'Пайплайны;Контракты;Качество'],
    ['data-scientist', 'Data Scientist', 'Статистика;Оценка моделей;Эксперименты'],
  ],
  'Инфраструктура': [
    ['devops', 'DevOps-инженер', 'CI/CD;Инфраструктура;Наблюдаемость'],
    ['sysadmin', 'Системный администратор', 'Службы;Права;Резервирование'],
    ['cloud', 'Cloud Engineer', 'Сети;Ресурсы;Масштабирование'],
    ['sre', 'SRE', 'SLO;Инциденты;Надёжность'],
    ['security', 'Специалист по кибербезопасности', 'Контроль доступа;Мониторинг;Защита приложений'],
  ],
  'Дизайн': [
    ['uxui', 'UX/UI-дизайнер', 'Сценарии;Типографика;Доступность'],
    ['product-design', 'Product Designer', 'Гипотезы;Прототипирование;Исследования'],
    ['graphic-design', 'Графический дизайнер', 'Композиция;Цвет;Айдентика'],
    ['web-design', 'Веб-дизайнер', 'Сетки;Адаптивность;Визуальные системы'],
    ['ux-research', 'UX-исследователь', 'Интервью;Наблюдение;Проверка гипотез'],
  ],
  'Бизнес и управление': [
    ['founder', 'Предприниматель', 'Выручка;Маржа;Денежный поток'],
    ['product-manager', 'Product Manager', 'Приоритеты;Метрики;Гипотезы'],
    ['project-manager', 'Project Manager', 'План;Риски;Коммуникация'],
    ['finance-analyst', 'Финансовый аналитик', 'Прогнозы;Сценарии;Отчётность'],
    ['sales', 'Менеджер по продажам', 'Квалификация;Воронка;Переговоры'],
    ['hr', 'HR-специалист', 'Подбор;Адаптация;Развитие'],
    ['recruiter', 'IT-рекрутер', 'Поиск;Скрининг;Опыт кандидата'],
    ['accountant', 'Бухгалтер', 'Учёт;Документы;Сверка'],
  ],
  'Дополнительные направления': [
    ['financial-literacy', 'Финансовая грамотность', 'Цели;Резерв;Расходы'],
    ['ecommerce', 'Электронная коммерция', 'Ассортимент;Корзина;Повторные покупки'],
    ['copywriting', 'Копирайтинг', 'Редактура;Аргументация;Структура'],
    ['budgeting', 'Управление личным бюджетом', 'Категории;Планирование;Резерв'],
    ['it-english', 'Английский для IT', 'Документация;Переписка;Лексика'],
  ],
};
for (const [category, rows] of Object.entries(futureProfessions)) {
  for (const [id, title, labels] of rows) {
    const skills = labels.split(';');
    if(Object.hasOwn(specialtyWorlds,id)){
      const world=specialtyWorlds[id];
      professions.push({ id,title:world.title,category,summary:world.target,skills,
        difficulty:'Средний',requirements:'Решения объясняются в учебном брифе',example:world.chapters[0].lab.prompt,world:world.company,available:true });
    }else professions.push({ id,title,category,summary:'Запланированное направление. Кампания пока недоступна.',skills,difficulty:'Не определена',requirements:'Пока не объявлены',example:'Задания появятся с кампанией.',world:'Будущий мир',available:false });
  }
}
const job = j => ({ educational: true, available: false, ...j });
export const jobs = [
  job({ id: 'cafe', professionId: 'marketing', title: 'Маркетолог небольшой кофейни', company: 'Кофейня «Зерно»', world: 'Кофейня «Зерно»', description: 'Независимая кофейня в районе между вузом, офисами и жилыми домами.', state: '12 гостей в день, средний чек 450 ₽, бюджет рекламы 50 000 ₽.', problem: 'Низкая узнаваемость и небольшой поток постоянных гостей.', tasks: ['Исследовать район', 'Запустить рекламу', 'Улучшить прибыль и удержание', 'Оценить расширение'], skills: professions[0].skills, difficulty: 'Начальный', requirements: 'Можно начать сразу, без экзамена', available: true }),
  job({ id: 'agency', professionId: 'marketing', title: 'Стажёр рекламного агентства', company: 'Бюро «Сигнал»', world: 'Рекламное агентство', description: 'Небольшая команда ведёт несколько брендов.', state: 'Клиенты получают отчёты, но не понимают вклад рекламы в продажи.', problem: 'Нужно связать задачи клиента и рекламные метрики.', tasks: ['Принять бриф', 'Собрать отчёт', 'Обосновать перераспределение бюджета'], skills: ['Брифинг', 'Атрибуция', 'Отчётность'], difficulty: 'Средний', requirements: 'Основы рекламных метрик' , available: true }),
  job({ id: 'online-school', professionId: 'marketing', title: 'Маркетолог онлайн-школы', company: 'Школа «Контур»', world: 'Образовательный запуск', description: 'Школа набирает слушателей на новый поток.', state: 'Заявки есть, оплат мало.', problem: 'Нужно оценить качество заявок и найти слабое место в воронке.', tasks: ['Проверить посадочную страницу', 'Сравнить CPL', 'Измерить конверсию заявки в оплату'], skills: ['Лидогенерация', 'CPL', 'Воронка'], difficulty: 'Средний', requirements: 'Рекламная воронка и CPA' , available: true }),
  job({ id: 'store', professionId: 'marketing', title: 'Маркетолог интернет-магазина', company: 'Магазин «Полка»', world: 'Интернет-магазин', description: 'Магазин товаров для дома расширяет ассортимент.', state: 'Часть рекламируемых товаров убыточна.', problem: 'Нужен прибыльный ассортимент и меньше брошенных корзин.', tasks: ['Сравнить маржу категорий', 'Измерить конверсию корзины', 'Оценить повторные покупки'], skills: ['Маржа', 'ROAS категорий', 'Средний чек'], difficulty: 'Средний', requirements: 'ROAS и маржинальность' , available: true }),
  job({ id: 'mobile-app', professionId: 'marketing', title: 'Маркетолог мобильного приложения', company: 'Студия «Точка»', world: 'Мобильное приложение', description: 'Независимая команда выпускает приложение для планирования.', state: 'Установки растут, но мало активных пользователей.', problem: 'Нужно повысить активацию и удержание.', tasks: ['Сравнить CPI', 'Измерить retention D1/D7/D30', 'Оценить отток'], skills: ['CPI', 'Активация', 'Retention', 'Churn'], difficulty: 'Продвинутый', requirements: 'Удержание, CAC и LTV' , available: true }),
  job({ id: 'b2b', professionId: 'marketing', title: 'Маркетолог B2B-компании', company: 'Платформа «Грань»', world: 'B2B-продажи', description: 'Команда продаёт облачную платформу для складов.', state: 'Сделки идут несколько месяцев, лиды теряются.', problem: 'Нужно накопить данные о качестве лидов и отложенном эффекте рекламы.', tasks: ['Квалифицировать заявки', 'Настроить стадии CRM', 'Оценить длинный цикл продаж'], skills: ['CRM', 'Квалификация', 'Длинный цикл'], difficulty: 'Продвинутый', requirements: 'Воронка и экономика привлечения' , available: true }),
  job({ id: 'startup', professionId: 'python', title: 'Начинающий Python-разработчик', company: 'Стартап «Импульс»', world: 'Первый стартап', description: 'Небольшой технологический стартап.', state: 'Прототип нестабилен, обработка заказов ручная.', problem: 'Нужно подготовить первый надёжный релиз.', tasks: ['Автоматизировать заказы', 'Исправлять ошибки', 'Написать тесты'], skills: professions[1].skills, difficulty: 'Начальный', requirements: 'Не требуется', available: true }),
  job({ id: 'web-studio', professionId: 'javascript', title: 'Начинающий JavaScript-разработчик', company: 'Студия «Маяк»', world: 'Веб-студия', description: 'Студия разрабатывает сайт для клиента.', state: 'У клиента есть каталог, но нет работающей формы заказа.', problem: 'Развить сайт до интерактивного магазина.', tasks: ['Сверстать страницу', 'Реализовать заказ', 'Добавить валидацию'], skills: professions[2].skills, difficulty: 'Начальный', requirements: 'Не требуется', available: true }),
  job({ id: 'analytics', professionId: 'sql', title: 'Начинающий аналитик SQL', company: 'Компания «Вектор»', world: 'Компания в кризисе', description: 'Розничной компании нужно восстановить прибыль.', state: 'Убыток растёт, хотя число заказов не падает.', problem: 'Найти, какие товары и возвраты влияют на результат.', tasks: ['Проверить данные', 'Написать запросы', 'Предложить решение по ассортименту'], skills: professions[3].skills, difficulty: 'Начальный', requirements: 'Не требуется', available: true }),
];

for(const [id,world] of Object.entries(specialtyWorlds)) {
  jobs.push(job({id,professionId:id,title:world.job,company:world.company,world:world.company,
    description:world.target,state:world.chapters[0].brief,problem:world.chapters[0].lab.prompt,
    tasks:world.chapters.map(c=>c.title),skills:[...new Set(world.chapters.flatMap(c=>c.skills))].slice(0,8),
    difficulty:'Средний',requirements:'Сценарий учебный, предварительный экзамен не требуется',available:true}));
}
