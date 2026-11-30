# fallmuz2 — Whiteboard

Минималистичная геометрическая доска в контрастной красно-белой палитре. Интерфейс — Svelte 5, desktop-оболочка — Tauri 2, нативный вспомогательный модуль — C++17.

## Возможности
- Холст с заметками, прямоугольниками, широкими параллелограммами, текстом и линиями.
- Перемещение объектов мышью, редактирование текста, размеров, координат и цвета.
- Слои, поиск, масштабирование и горячие клавиши.
- Автосохранение в локальном хранилище браузера/WebView.
- Импорт JSON и экспорт JSON/SVG.
- PWA-кэш для повторного открытия без сети после первой загрузки.
- C++17 geometry core с CLI, release-safe unit tests и CLI smoke test.
- Vitest unit tests и Playwright browser interaction tests.

## Требования
Node.js 22.12+ и npm. Для desktop-сборки — Rust stable и системные зависимости Tauri 2. Для C++ — CMake 3.16+ и компилятор C++17.

## Браузерный запуск
~~~bash
npm install
npm run dev
~~~
Vite откроется на http://127.0.0.1:1420.

## Desktop
~~~bash
npm install
npm run tauri:dev
npm run tauri:build
~~~
Пакеты появятся в src-tauri/target/release/bundle/.

## Нативный C++ модуль
~~~bash
npm run native:build
npm run native:test
npm run test:unit
npm run build
npm run test:e2e
./native/build/fallmuz-core 10 20 300 180
~~~

## Клавиши
| Клавиша | Действие |
| --- | --- |
| V | Выбор |
| N | Заметка |
| R | Прямоугольник |
| P | Параллелограмм |
| T | Текст |
| Delete | Удалить выделенное |
| Esc | Снять выделение |
| Ctrl/Cmd + K | Перейти к поиску по доске |
| Ctrl/Cmd + S | Подтвердить локальное сохранение |

## Структура
- src/ — интерфейс Svelte 5 и модель доски.
- src-tauri/ — минимальная Tauri 2 оболочка.
- native/ — независимое ядро геометрии C++17.
- tests/ — unit и Playwright browser tests.
- .github/workflows/ci.yml — frontend, browser, C++ и Tauri desktop-crate проверки.

Приложение не требует аккаунта, API-ключей или серверной базы данных. Данные хранятся локально; перенос между устройствами — через JSON.
