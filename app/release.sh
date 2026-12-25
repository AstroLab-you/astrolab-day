#!/usr/bin/env bash
# ===== РЕЛИЗ ПРИЛОЖЕНИЯ =====
#
#   ./release.sh ["что нового"]
#   ./release.sh --beta ["что нового"]  — публичная бета (см. ниже)
#
# 1. Собирает APK (build.sh) с версией из app/package.json.
# 2. Кладёт в публичный репозиторий AstroLab-you/astrolab-day снимок
#    закоммиченных файлов tools/natal-calc — исходники ровно той версии,
#    что в APK (этого требует AGPL). История приватного репозитория туда
#    не попадает: только снимки по версиям.
# 3. Создаёт релиз v<версия> с APK — его находит кнопка «Проверить
#    обновление» в приложении — и с веб-версией (CHANNEL=web, …-web.tar.gz).
#    Оба файла сайт забирает сам при выкатке (deploy/publish.sh): APK —
#    в «Скачать APK», веб-версию — на astrolab.you/app/ для iPhone.
# 4. Собирает ту же версию для RuStore (dist/…-rustore.apk) — её загружают
#    в консоль RuStore.
#
# Незакоммиченные правки в tools/natal-calc — отказ: иначе исходники
# в релизе разойдутся со сборкой.
#
# --beta — публичная бета следующей версии: пре-релиз v<версия>-beta
# с одним APK astrolab-day-<версия>-pre.apk. Сайт выкладывает его рядом
# с обычным как «бету» (deploy/publish.sh), пока не выйдет стабильная
# версия с тем же номером. Это обычная сборка канала github, а НЕ BETA=1:
# кнопка «+500 шагов» в открытом доступе накрутила бы шаги экипажу на
# сервере. Без веб-версии и RuStore. Повторный запуск заменяет бету
# этой версии новой сборкой. Исходники — тем же снимком (AGPL).
set -euo pipefail
cd "$(dirname "$0")"
REPO=AstroLab-you/astrolab-day
PUB=${ASTROLAB_PUBLIC_DIR:-$HOME/.cache/astrolab-day-public}
VERSION=$(node -p "require('./package.json').version")
PRE=""
[ "${1:-}" = --beta ] && { PRE=1; shift; }
# «Что нового» по умолчанию — блок из rustore/listing.md («**Что нового**
# (версия X):» и цитата под ним), если он про эту версию: один текст для
# RuStore, GitHub и раскрывашки «Что нового» на сайте
LISTING_NOTES=$(awk -v v="$VERSION" '
  index($0, "**Что нового** (версия " v "):") == 1 { on = 1; next }
  on && /^>/ { sub(/^> ?/, ""); print; next }
  on && NF && !/^>/ { exit }' rustore/listing.md)
NOTES=${1:-${LISTING_NOTES:-"${PRE:+Бета }Версия $VERSION"}}

if [ -n "${BETA:-}" ]; then
  echo "BETA задан — бета со шагами «для проверки» не выпускается; уберите BETA" >&2; exit 1
fi
if [ -n "$(git status --porcelain -- ..)" ]; then
  echo "В tools/natal-calc есть незакоммиченные правки — сначала коммит:" >&2
  git status --short -- .. >&2; exit 1
fi
if gh release view "v$VERSION" --repo "$REPO" >/dev/null 2>&1; then
  echo "Релиз v$VERSION уже есть — поднимите версию в app/package.json" >&2; exit 1
fi

./build.sh
APK="dist/astrolab-day-$VERSION.apk"
if [ -n "$PRE" ]; then
  cp "$APK" "dist/astrolab-day-$VERSION-pre.apk"
  APK="dist/astrolab-day-$VERSION-pre.apk"
else
  CHANNEL=web ./build.sh
  WEB="dist/astrolab-day-$VERSION-web.tar.gz"
fi

# снимок исходников: ровно то, что в git, без node_modules, эфемерид и сборок
if [ -d "$PUB/.git" ]; then git -C "$PUB" pull -q --ff-only || true
else gh repo clone "$REPO" "$PUB" -- -q; git -C "$PUB" symbolic-ref HEAD refs/heads/main; fi
find "$PUB" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
# app/questions.json — тексты ответов «Вопросов»: наш продукт, не код (AGPL на них
# не распространяется), в открытый снимок не выкладываем (решение 25.12.2026)
(cd .. && git ls-files -z | grep -zv '^app/questions\.json$' | tar --null -T - -cf -) | tar -xf - -C "$PUB"
SRC_SHA=$(git rev-parse --short HEAD)
git -C "$PUB" add -A
git -C "$PUB" -c user.name="$(git config user.name)" -c user.email="$(git config user.email)" \
  commit -q -m "${PRE:+Бета }Версия $VERSION" -m "$NOTES" || echo "исходники не менялись"
git -C "$PUB" push -q origin HEAD:main

if [ -n "$PRE" ]; then
  TAG="v$VERSION-beta"
  # прежняя бета этой версии — долой вместе с тегом: тег указывает на новый снимок
  gh release view "$TAG" --repo "$REPO" >/dev/null 2>&1 && gh release delete "$TAG" --repo "$REPO" --cleanup-tag -y
  gh release create "$TAG" "$APK" --repo "$REPO" --prerelease --title "Бета $VERSION" --notes "$NOTES" --target "$(git -C "$PUB" rev-parse HEAD)"
  echo "Готово: https://github.com/$REPO/releases/tag/$TAG (исходники из $SRC_SHA). На сайт — со следующей выкаткой."
  exit 0
fi
gh release create "v$VERSION" "$APK" "$WEB" --repo "$REPO" --title "Версия $VERSION" --notes "$NOTES" --target "$(git -C "$PUB" rev-parse HEAD)"
echo "Готово: https://github.com/$REPO/releases/tag/v$VERSION (исходники из $SRC_SHA)"

# та же версия для RuStore: без ссылок на APK со стороны, обновляет магазин.
# Загружается в консоль RuStore (Приложения → Astrolab → Загрузить версию):
# версия в RuStore не должна отставать от GitHub — правило магазина
CHANNEL=rustore ./build.sh
