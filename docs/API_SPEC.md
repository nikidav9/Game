# HTTP API первого этапа

Префикс: /api/v1. JSON, кроме ответов 204. Ошибки содержат HTTP-статус; 409 означает изменение версии или конфликт ключа.

| Метод | Путь | Вход |
|---|---|---|
| POST | /auth/register | email, password |
| POST | /auth/login | email, password |
| POST | /auth/logout | сессия |
| GET | /me | сессия |
| GET | /worlds | сессия |
| POST | /worlds | профиль персонажа |
| POST | /worlds/:id/advance | decision, expectedVersion, idempotencyKey |

Ответ мира: id, version, profile, state. Повтор того же действия с тем же ключом не начисляет прогресс второй раз. Отдельные публичные API каталога, админки, уведомлений, оплаты и портфолио пока не заявлены.
