# SkillTools

**Осваивай профессии. Создавай свой мир.**

Русскоязычная образовательная браузерная RPG. В первом игровом мире ты становишься маркетологом кофейни «Зерно»: исследуешь район, пробуешь разные рекламные стратегии и видишь, как решения меняют экономику, доверие владельца и саму кофейню.

## Запуск локально

С Docker Compose:

1. Скопируй `.env.example` в `.env` и задай тестовый пароль для PostgreSQL.
2. Запусти `docker compose up --build`.
3. Открой [localhost:5173](http://localhost:5173).

Или используй Node.js 24+ и отдельную PostgreSQL:

```bash
npm ci
export DATABASE_URL='postgresql://USER:PASSWORD@127.0.0.1:5432/skilltools'
npm run migrate -w apps/api
npm run api
# В другом терминале:
npm run dev
```

Перейди по адресу, который выведет Vite. Для другого адреса прокси или строго заданного origin см. [инфраструктуру](infrastructure/README.md).

## Проверки и полное состояние плана

- `npm run check`, `npm run build`, `npm test`
- `node --test infrastructure/*.test.mjs`
- `TEST_DATABASE_URL=… npm test -w apps/api`: только на отдельной тестовой PostgreSQL
- [План](docs/PLAN.md) · [Архитектура](docs/ARCHITECTURE.md) · [Аудит пунктов](docs/PLAN-AUDIT.md)

Python, JavaScript и SQL в работе: стартовый контент и модели есть, полноценные игровые кампании с изолированной проверкой кода не открыты. Рабочий сервер не развёрнут.
