# teren_backend

Бэкенд приложения Teren на [Convex](https://convex.dev): данные пользователей,
вход, анализ еды с помощью ИИ, нормы питания, пуши, кабинет врача (TerenDesk).

Клиенты: Flutter-приложение (репозиторий Teren) и TerenDesk. Они вызывают
функции по имени, например `meals/getWeekMeals:default`.

## Запуск

```bash
npm install
npx convex dev        # первый раз спросит проект и создаст .env.local
```

`npx convex dev` следит за файлами и сразу выкладывает изменения на
dev-деплоймент. Продакшн: `npx convex deploy`.

Переменные деплоймента задаются через `npx convex env set` (список в `.env.example`).

## Проверки

```bash
npm run typecheck
npm test
npm run lint
```

## Устройство

- `convex/` — функции и схема. Таблицы описаны в `convex/tables/`.
- `convex/meals/analyze/` — анализ блюда: модель находит ингредиенты на фото
  или в описании, векторный поиск подбирает продукты USDA FDC, модель выбирает
  подходящий и уточняет граммы.
- `lib/` — чистые функции без доступа к базе (расчёт нормы, нутриенты, правила пушей).
- `scripts/importFoods.ts` — загрузка справочника продуктов.
