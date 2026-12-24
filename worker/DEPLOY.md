# Деплой MCP-эндпоинта блога: что сделать Андрею

Всё ниже делает Андрей сам. Пока он не выполнил шаги 1–3 и не нажал кнопку в шаге 4, ничего не опубликовано, в
Cloudflare и DNS ничего не менялось.

Что получится: `https://blog-mcp.cxbyte.com/mcp`, только чтение, два инструмента (`search_posts`, `get_post`).

## 1. Токен Cloudflare (только Workers)

Cloudflare dashboard → иконка профиля → **My Profile** → **API Tokens** → **Create Token** → **Create Custom Token**.

- Имя: `cxbyte-blog-mcp-deploy`.
- Permissions (ровно три строки):
  1. **Account** → **Workers Scripts** → **Edit**
  2. **Zone** → **Workers Routes** → **Edit**
  3. **Zone** → **DNS** → **Edit** (Cloudflare сам создаёт запись для `blog-mcp.cxbyte.com` при первом деплое; если
     при первом запуске ошибки про DNS нет, эту строку можно убрать)
- Account Resources: **Include** → только твой аккаунт.
- Zone Resources: **Include** → **Specific zone** → `cxbyte.com`.
- Client IP Filtering и TTL: по желанию (можно поставить срок жизни, например 90 дней).
- **Continue to summary** → **Create Token** → скопировать токен (показывается один раз).

Никаких прав на почту, SSL, фаерволл, Access, Tunnel, KV, R2, D1, билинг: они не нужны. Если первый запуск
остановится на правах, в логе будет названо, чего не хватает: добавь только это.

## 2. Идентификатор аккаунта

Dashboard → **Workers & Pages** → справа **Account ID** (или в адресной строке после `dash.cloudflare.com/`).
Это не секрет в смысле доступа, но в репозиторий мы его не пишем.

## 3. Секреты в GitHub

Репозиторий `cxbyte/cxbyte.github.io` → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:

| Имя | Значение |
|---|---|
| `CLOUDFLARE_API_TOKEN` | токен из шага 1 |
| `CLOUDFLARE_ACCOUNT_ID` | Account ID из шага 2 |

## 4. Первый запуск

После слияния PR: репозиторий → **Actions** → **Deploy blog MCP Worker** → **Run workflow** → ветка `master` → в поле
`confirm` написать `deploy` → **Run workflow**. Workflow запускает тесты, публикует Worker, создаёт хост
`blog-mcp.cxbyte.com` и проверяет `tools/list` по публичному адресу. Зелёный прогон = эндпоинт работает.

## 5. Лимит запросов (решение: 60 в минуту с IP)

Dashboard → зона `cxbyte.com` → **Security** → **WAF** → **Rate limiting rules** → **Create rule**:

- Имя: `blog-mcp 60/min per IP`.
- Условие: **Hostname** *equals* `blog-mcp.cxbyte.com`.
- Характеристика: **IP**; лимит **60** запросов за **1 минуту**; действие **Block**.
- Если на бесплатном плане доступно только окно 10 секунд, поставь 10 запросов за 10 секунд (примерно то же).

Правило задаётся в панели, не в коде. Лимиты внутри самого Worker (размер запроса, длина запроса, число результатов) работают и без него.

## Откат

- Быстро: Dashboard → **Workers & Pages** → `cxbyte-blog-mcp` → **Settings** → **Domains & Routes** → удалить
  `blog-mcp.cxbyte.com`. Эндпоинт перестаёт отвечать сразу; сайт и stdio-сервер не затронуты.
- Полностью: там же **Settings** → **Delete** Worker; запись DNS Cloudflare уберёт вместе с доменом. Токен из шага 1
  можно отозвать в **My Profile** → **API Tokens** → **Roll / Delete**.
- Если эндпоинт снят надолго, выключи ежедневную проверку: **Actions** → **Blog MCP check** → **⋯** → **Disable
  workflow**, иначе она каждый день будет красной.
- Вернуть: снова запустить workflow (шаг 4) и включить **Blog MCP check**, если он был выключен.
