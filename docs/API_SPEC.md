# HTTP API

Префикс `/api/v1`. Машиночитаемые маршруты: [OpenAPI 3.1](openapi.json). JSON, кроме 204. Изменяющие запросы проверяют источник. Результат мира: `{id,version,profile,state}`. 409 означает изменение версии или конфликт ключа; 422 — практическое задание не пройдено, сохранённый мир не меняется.

| Метод | Путь | Вход |
|---|---|---|
| GET | /health | общедоступная проверка запуска |
| POST | /auth/register, /auth/login | email, password |
| POST | /auth/logout | сессия |
| POST | /auth/resend-verification, /auth/forgot-password | email, общее подтверждение принятия |
| POST | /auth/verify-email | одноразовый токен, нужна настройка почты |
| POST | /auth/reset-password | одноразовый токен и newPassword |
| POST | /auth/oauth/:provider/start | настроенный Google или GitHub |
| GET | /auth/oauth/:provider/callback | одноразовый код и state провайдера |
| POST | /auth/change-email, /auth/confirm-email-change | сессия, пароль или токен нового адреса |
| GET | /auth/sessions | сессия |
| DELETE | /auth/sessions/:id | отзыв своего сеанса |
| POST | /auth/change-password | currentPassword, newPassword |
| GET | /me | сессия |
| GET/PATCH | /me/settings | звук и анимация |
| GET | /me/skills, /me/progress, /me/achievements, /me/entitlements | данные владельца |
| POST | /me/export | сессия, только данные владельца |
| DELETE | /me | подтверждённый текущий пароль |
| GET | /categories, /professions, /virtual-jobs, /campaigns/published | общедоступный учебный каталог |
| GET | /learning/tasks, /learning/glossary | общедоступные материалы |
| GET/POST | /learning/progress, /learning/attempts | собственные результаты или попытка |
| GET | /plans | открытый каталог доступов, оплата отключена |
| POST | /me/entitlements/pro-preview | сессия; бесплатная идемпотентная активация, пустое тело |
| GET | /learning/pro/tasks | сессия и активированный Pro; только доступные этапы |
| POST | /learning/pro/attempts | taskId, answer и idempotencyKey |
| GET | /learning/review-lessons | открытый справочник примеров и ошибок |
| GET/POST | /learning/diagnostic/:track | открыть добровольную диагностику или проверить ответы |
| GET | /learning/diagnostics | собственные сохранённые результаты диагностики |
| POST | /learning/hints | taskId, index; серверная отметка использования |
| GET | /me/game-restriction | только состояние игрового ограничения текущего игрока |
| GET/POST | /admin/support/cases/:id/game-restriction | просмотр или временное ограничение обычного игрока |
| POST | /admin/support/cases/:id/game-restriction/revoke | снять актуальное ограничение по expectedRestrictionId |
| GET/POST | /portfolio | список ссылок или явная публикация выбранных миров |
| GET | /portfolio/public/:slug | обезличенная сводка по непросматриваемой из каталога ссылке |
| DELETE | /portfolio/:id | отзыв своей ссылки |
| GET/POST | /support/cases | список своих обращений или создание |
| GET/POST | /support/cases/:id и /replies | своё обращение и ответы |
| GET | /support/inbox, /support/inbox/:id | только поддержка и администратор |
| POST/PATCH | /support/inbox/:id/replies и /status | внутренний ответ или статус |
| GET/PATCH | /notifications и /notifications/preferences | свои уведомления и настройка |
| POST | /notifications/:id/read, /notifications/read-all | отметки прочтения |
| GET | /worlds, /worlds/:id | сессия и владение |
| POST | /worlds | profile, trackId (по умолчанию marketing), необязательно demoChoice для первого мира «Зерно» |
| POST | /worlds/:id/advance | decision, expectedVersion, idempotencyKey |
| PATCH | /worlds/:id/pause | paused (boolean), expectedVersion; возвращает мир с новым статусом |
| GET | /worlds/:id/snapshots | только свои подтверждённые ходы |
| POST | /worlds/:id/restore | version; создаёт независимую ветку |

Кофейня принимает решение о рекламе; технические задания принимают `{optionId,source?}`. Проверка выполняется сервером. Повтор с тем же ключом и решением возвращает тот же результат, не начисляя прогресс повторно. Кабинет и роуты редакции: [ADMIN.md](ADMIN.md).

Кофейня также принимает план `{campaigns,retention,strategy}` вместо одной
кампании. В `campaigns` может быть до четырёх строк:
`{id,name,audience,channel,offer,budget,active}`. Идентификаторы должны быть
уникальны. `active:false` сохраняет настройки, но не расходует текущий
бюджет. Вся отправка рассчитывается как **одна неделя**: общие касса,
лимит, вместимость, операционные расходы и показатели. Отчёт возвращает
нормализованный план в `history[0].decision`, расходы и метрики строк в
`metrics.campaigns`, отложенные результаты прошлых SEO-запусков отдельно
в `metrics.delayedSeoCampaigns`. Пауза конкретной рекламы не отменяет
эффект SEO, который уже был оплачен.

Пауза не меняет игровые параметры, главу, историю, достижения или деньги. Изменение требует текущей версии; успешная смена флага увеличивает версию на единицу, повтор с актуальной версией и тем же флагом оставляет её прежней. Пока мир на паузе, новые ходы получают `409 WORLD_PAUSED`; ранее подтверждённые операции могут вернуть свою старую квитанцию. Очередь не переотправляет старый ход автоматически. Пауза не создаёт контрольную точку.

Почтовый транспорт, ссылки и выключенные по умолчанию опции: [настройка API](../apps/api/README.md).
