# С чего начать (для Ромы и Платона)

Это стартовая страница на русском. Остальная документация на английском, потому что это
open-source-проект и с английским одинаково хорошо работают все AI-агенты. Если что-то
непонятно, попроси Claude Code: «объясни docs/… по-русски простыми словами».

## Что мы строим

**Vrata** — open-source-сервер идентификации, аналог Keycloak на TypeScript. Он даёт другим
приложениям вход пользователей по стандартам OpenID Connect и OAuth 2.1, вход через
Google/GitHub/Microsoft/Apple, двухфакторную аутентификацию (passkeys, приложение-аутентификатор),
несколько изолированных «realm» и админку.

Главное правило проекта: **безопасность важнее скорости**. Протокол OAuth/OIDC мы не пишем
сами, а берём сертифицированную библиотеку `oidc-provider`. Каждое правило безопасности имеет
ID (`SEC-…`) и тест.

## Что где лежит

| Нужно | Где |
|---|---|
| Общая картина системы | [docs/architecture/overview.md](../architecture/overview.md) |
| Почему выбрано именно так | [docs/adr/](../adr/README.md) |
| Правила безопасности (обязательные) | [docs/security/requirements.md](../security/requirements.md) |
| От чего защищаемся | [docs/security/threat-model.md](../security/threat-model.md) |
| План по фазам | [docs/plan/roadmap.md](../plan/roadmap.md) |
| Что делать дальше, по шагам | [docs/plan/execution.md](../plan/execution.md) |
| Что значит «enterprise-ready» | [docs/architecture/enterprise-readiness.md](../architecture/enterprise-readiness.md) |
| Задачи бэкенда | [docs/plan/backend.md](../plan/backend.md) |
| Задачи фронтенда | [docs/plan/frontend.md](../plan/frontend.md) |
| Кто что делает и как работаем | [docs/plan/team-workflow.md](../plan/team-workflow.md) |
| Как запустить у себя | [docs/contributing/dev-setup.md](../contributing/dev-setup.md) |
| Как работать с Claude Code | [docs/contributing/ai-workflow.md](../contributing/ai-workflow.md) |
| Стек и версии | [docs/stack.md](../stack.md) |

## Архитектура в двух абзацах

Пять приложений в одном монорепо: `idp` (сервер OIDC на NestJS + oidc-provider), `login`
(страницы входа на Next.js), `admin-api` (API управления, **недоступно из интернета**),
`console` (админка на Next.js, токены хранит только на сервере) и `worker` (письма, вебхуки,
фоновые задачи). Это не «микросервисы ради микросервисов»: каждое разделение отвечает реальной
границе безопасности или нагрузки (см. ADR-0002).

`login` и `idp` работают на одном домене (`auth.example.com`), и Caddy распределяет запросы по
путям. Так cookies остаются first-party, и не нужен CORS. Next.js в `login` — это только
«оболочка»: у него нет секретов и доступа к базе, все решения принимает `idp`. Это защищает нас
на случай уязвимостей в самом Next.js (в декабре 2025 там была критическая RCE).

## Фазы коротко

| Фаза | Что получаем |
|---|---|
| 0. Фундамент | Монорепо, Docker, CI с проверками безопасности. Всё собирается и запускается одной командой. |
| 1. MVP | Рабочий OIDC-сервер: регистрация, подтверждение почты, вход по паролю, сброс пароля, токены, минимальная админка (вход админа с TOTP). |
| 2. Соцвход и MFA | Google, GitHub, Microsoft, Apple, любой OIDC; passkeys, TOTP, коды восстановления; личный кабинет пользователя. |
| 3. Платформа | Несколько realm из админки, роли, брендинг, вебхуки, аудит, конфигурация как код. |
| 4. Enterprise | Организации, SAML, SCIM, LDAP, TypeScript-хуки, импорт из Keycloak, Token Exchange для AI-агентов. |
| 5. Версия 1.0 | Пентест, сертификация OpenID, Helm, HA. |

«2FA как у Google» есть в обоих смыслах: **вход через Google** (federation, фаза 2) и
**второй фактор через приложение вроде Google Authenticator** (TOTP: для админов в фазе 1, для
всех в фазе 2). Плюс passkeys, они надёжнее обоих.

## Платон: твой старт

1. Установи Docker Desktop, Node.js 26, pnpm 12, mkcert, VS Code и Claude Code. Для
   ежедневной работы лучше нативная установка (горячая перезагрузка). Dev-контейнер
   (`.devcontainer`, «Reopen in Container») тоже есть: в нём всё уже установлено, но стек
   запускается целиком в Docker (`pnpm docker:up`).
2. Пройди [dev-setup.md](../contributing/dev-setup.md) шаг за шагом. Если какой-то шаг
   непонятен или сломан, это твоя первая задача: исправь документацию (B0.8).
3. Прочитай [ai-workflow.md](../contributing/ai-workflow.md). Важные навыки (skills) в Claude Code:
   - `/plan-task B1.13` — составить план задачи по ID из плана;
   - `/explain` — объяснить изменения простыми словами;
   - `/pr-check` — самопроверка перед PR;
   - `/sec-review` — проверка безопасности (обязательна для жёлтой и красной зон).
4. Твои первые задачи (зелёная зона): F0.1, F0.3, F0.4, F0.5, затем страницы входа F1.3–F1.8.
5. **Красная зона** (крипта, база, `idp`, авторизация) — только вместе с Ромой. GitHub сам не
   даст смержить такие изменения без его ревью.

## Три правила, которые нельзя нарушать

1. **Никаких секретов в чатах, issue, PR и коммитах.** Даже dev-секретов из `.secrets/`. Если
   секрет утёк, его нужно заменить (ротировать), удалить недостаточно.
2. **Не ослабляй проверки, чтобы CI позеленел.** Никаких `@ts-ignore`, `eslint-disable`,
   пропущенных тестов. Если проверка мешает, обсуди это.
3. **Не мержи код, который не можешь объяснить.** Сначала `/explain`, потом вопросы Роме, и
   только потом merge.

## Рома: перед первым коммитом

- [x] Выбрать лицензию: open core, ядро под Apache-2.0, enterprise-функции в `ee/` под
      Vrata Enterprise License ([ADR-0012](../adr/0012-license.md),
      [политика лицензирования](../legal/licensing.md)).
- [ ] Перед первой продажей: юрлицо (вписать в строку `Enterprise Licensor:` в `NOTICE`; до этого `pnpm license:check` не пропустит код в `ee/`), проверка юристом
      `ee/LICENSE`, `TRADEMARKS.md` и политики, регистрация финального названия как товарного
      знака (чек-лист в конце [политики](../legal/licensing.md#before-the-first-sale-checklist)).
- [ ] Заменить `@OWNER_ROMA` / `@OWNER_PLATON` в `.github/CODEOWNERS` на реальные GitHub-логины.
- [ ] Включить в GitHub: branch protection, signed commits, secret scanning + push protection,
      private vulnerability reporting, Dependabot alerts (Renovate делает PR, алерты оставь).
- [ ] Установить Renovate GitHub App и смержить его первый PR: он закрепит все GitHub Actions и
      Docker-образы по SHA/digest. После этого удалить временное исключение `unpinned-uses` в
      `.github/zizmor.yml`.
- [ ] Решить с названием (Vrata — рабочее): поиск `vrata` / `Vrata` по репо.
