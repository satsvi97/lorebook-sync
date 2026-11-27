# Vault — формат и внутренности

Локальный бэкап Lorebook Sync. Один файл — **обычный ZIP** с манифестом и данными
(ранние сборки качали его с расширением `.stvault`; формат тот же, расширение сменилось
на `.zip`, чтобы файл открывался двойным кликом).
Ничего не уходит в сеть: данные собираются через API самого SillyTavern внутри
браузера, история хранится в IndexedDB (`lorebook-sync-vault`).

## Структура архива

```
manifest.json
worlds/<Имя лорбука>.json          — книга целиком, как отдаёт /api/worldinfo/get
characters/<avatar>.png            — оригинальная карточка (данные внутри PNG)
personas/index.json                — personas + persona_descriptions
personas/avatars/<avatar>          — картинки персон
chats/<персонаж>/<чат>.json        — массив сообщений (как /api/chats/get)
groups/<группа>.json               — объект группы (id, name, members, chats...)
group-chats/<группа>/<chatId>.json — массив сообщений группового чата
```

## Манифест

```json
{
  "format": "stvault",
  "version": 1,
  "createdAt": "2026-11-26T22:22:51.000Z",
  "generator": { "name": "lorebook-sync", "version": "0.10.0" },
  "scope": { "worlds": true, "characters": true, "personas": true, "chats": true, "groups": true },
  "counts": { "worlds": 2, "characters": 1, "personas": 0, "chats": 1, "groups": 0, "groupChats": 0 },
  "files": [
    { "path": "worlds/Eldoria.json", "kind": "world", "key": "Eldoria",
      "name": "Eldoria", "bytes": 8123, "sha256": "…" }
  ]
}
```

- `kind` — `world | character | personas | personaAvatar | chat | group | groupChat`.
- `key` — стабильный идентификатор для диффа:
  лорбук → имя; карточка → имя файла аватара; чат → `<папка персонажа>/<файл>`;
  группа → её `id`; групповой чат → `chatId`.
- `sha256` — хеш содержимого файла. По нему считается «изменилось/не изменилось»
  без распаковки и без сети.

## Дифф

`diffManifests(before, after)` сравнивает по `kind + key`:

- `added` — ключ есть в новом, нет в старом;
- `removed` — наоборот;
- `changed` — ключ есть в обоих, но `sha256` отличается.

Детализация поверх этого:

- `diffWorlds` — по записям лора (uid): добавленные, удалённые, изменённые
  (сравнивается `content`, `enabled`, `comment`);
- `diffChats` — дельта по числу сообщений + признак правок внутри.

История хранит сами архивы, поэтому дифф между любыми двумя датами считается
локально, без повторного чтения Таверны.

## Восстановление

Два шага, всегда:

1. `planRestore(manifest, {mode})` читает **только списки** (имена лорбуков,
   аватары персонажей, файлы чатов, id групп, персон) и строит план
   `create | overwrite | skip` на каждый файл.
2. `applyRestore(...)` применяет план по порядку: лорбуки → персонажи → персоны →
   чаты → группы → групповые чаты.

Режимы:

- `add-only` (по умолчанию) — существующее не трогается;
- `overwrite` — существующее перезаписывается.

Через что пишется: `/api/worldinfo/edit`, `/api/characters/import`
(`preserved_name`, чтобы аватар и папка чатов остались прежними), `/api/avatars/upload`,
`/api/settings/save` (персоны), `/api/chats/save`, `/api/groups/edit`,
`/api/chats/group/save`.

Удаление в план не входит: бэкап никогда не стирает данные.

## Telegram (telegram.js)

Отправка идёт напрямую в Bot API из браузера: `POST /bot<token>/sendDocument`
multipart'ом (JSON-тело вызвало бы preflight, который Telegram не обслуживает;
CORS при этом открыт — `Access-Control-Allow-Origin: *`).

Хранилище версий — закреплённое сообщение в канале:

```
🗄 Lorebook Sync · версии

1. 26 ноя 2026, 23:45 · 8.2 MB · tavern-….zip · AgACAgIAAxkBAAI…
2. …
```

Строка = `N. дата · размер · имя файла · file_id`; индекс читается обратно
парсером, файл скачивается по `getFile` → `file_path`. Бот правит закреп через
`editMessageText`, а если править нечего (закреп чужой или сообщение не
правится) — отправляет новый и закрепляет его. Держатся последние 20 версий:
старые файлы остаются в канале, но из индекса выпадают.

## Ограничения и заметки

- Секреты (`secrets.json`), настройки, пресеты, темы и фоны в vault не входят —
  это отдельный разговор и отдельные риски.
- `/api/worldinfo/list` в 1.12.x нет: список лорбуков приходит в
  `/api/settings/get` как `world_names`.
- `getRequestHeaders()` в 1.12.x всегда ставит `Content-Type: application/json`,
  поэтому для FormData заголовок снимается вручную (`formHeaders`).
- Персоны и групповые чаты в текущей сборке протестированы только кодом:
  на тестовой установке их нет.
- Персонажи сравниваются по sha256 PNG-файла. SillyTavern при импорте
  пересобирает контейнер PNG, поэтому сразу после восстановления карточка
  может показаться «изменённой», хотя содержимое то же.

## Тесты

```
node vault/test.mjs
```

Проверяют ZIP-контейнер (сжатие, бинарники, UTF-8), pack/unpack, дифф манифестов,
дифф записей лора и чатов, транслитерацию имён и sha256.
