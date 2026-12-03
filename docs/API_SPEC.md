# HTTP API

Префикс `/api/v1`. JSON, кроме 204. Изменяющие запросы проверяют источник. Результат мира: `{id,version,profile,state}`. 409 означает изменение версии или конфликт ключа; 422 — практическое задание не пройдено, сохранённый мир не меняется.

| Метод | Путь | Вход |
|---|---|---|
| GET | /health | общедоступная проверка запуска |
| POST | /auth/register, /auth/login | email, password |
| POST | /auth/logout | сессия |
| POST | /auth/resend-verification, /auth/forgot-password | email, общее подтверждение принятия |
| POST | /auth/verify-email | одноразовый токен, нужна настройка почты |
| POST | /auth/reset-password | одноразовый токен и newPassword |
| GET | /auth/sessions | сессия |
| DELETE | /auth/sessions/:id | отзыв своего сеанса |
| POST | /auth/change-password | currentPassword, newPassword |
| GET | /me | сессия |
| POST | /me/export | сессия, только данные владельца |
| DELETE | /me | подтверждённый текущий пароль |
| GET | /worlds, /worlds/:id | сессия и владение |
| POST | /worlds | profile, trackId (по умолчанию marketing) |
| POST | /worlds/:id/advance | decision, expectedVersion, idempotencyKey |
| GET | /worlds/:id/snapshots | только свои подтверждённые ходы |
| POST | /worlds/:id/restore | version; создаёт независимую ветку |

Кофейня принимает решение о рекламе; технические задания принимают `{optionId,source?}`. Проверка выполняется сервером. Повтор с тем же ключом и решением возвращает тот же результат, не начисляя прогресс повторно. Кабинет и роуты редакции: [ADMIN.md](ADMIN.md).

Почтовый транспорт, ссылки и выключенные по умолчанию опции: [настройка API](../apps/api/README.md).
