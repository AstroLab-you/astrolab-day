#!/usr/bin/env bash
# ===== СБОРКА ПРИЛОЖЕНИЯ ДЛЯ ANDROID =====
#
#   ./build.sh                  → dist/astrolab-day-<версия>.apk (для GitHub)
#   CHANNEL=rustore ./build.sh  → dist/astrolab-day-<версия>-rustore.apk (для RuStore)
#   CHANNEL=web ./build.sh      → dist/astrolab-day-<версия>-web.tar.gz — веб-версия для
#                                 iPhone (astrolab.you/app/): без Gradle, без игры и шагов,
#                                 с манифестом, иконками и sw.js из web/. Её кладёт в релиз
#                                 release.sh, а на сайт забирает deploy/publish.sh
#   ./build.sh www              → только www/ — проверить страницы в браузере без Gradle
#   BETA=1 ./build.sh           → dist/astrolab-day-<версия>-beta.apk — для своих телефонов:
#                                 в игре кнопка «+500 шагов» для проверки. Не для релиза:
#                                 release.sh с BETA откажется
#
# 1. www/: экран дня (index.html) и колесо без вшитых данных — так
#    страница понимает, что она приложение, и считает сама; движок
#    (engine.js, esbuild из src/app-engine.ts), Swiss Ephemeris в WASM
#    (../wasm/sweph.mjs), справочник городов (cities.json), экран «Небо»
#    (sky.html), его звёздный справочник (sky.json) и таблица «ещё в
#    космосе» — кометы, астероиды, зонды (bodies.json), экран игры
#    (game.html) с правилами (game-rules.js, esbuild из src/game.ts)
#    и картинками (game/, у арта своя лицензия — game/LICENSE), «Вопросы
#    о тебе» — каталог (questions.json, собирается из базы знаний, руками
#    не править) и сборка ответа (questions.js, esbuild из src/questions.ts).
# 2. Capacitor переносит www/ в Android-проект, Gradle собирает APK,
#    подписанный ключом из ~/.config/astrolab-day/keystore.properties.
#
# Нужны JDK 17+ и Android SDK: JAVA_HOME и ANDROID_HOME (см. README).
set -euo pipefail
cd "$(dirname "$0")"

VERSION=$(node -p "require('./package.json').version")
# канал: github — обновления из релизов GitHub; rustore — обновляет RuStore,
# ссылок на APK со стороны нет (правила магазина). APK — …-rustore.apk
CHANNEL=${CHANNEL:-github}
case "$CHANNEL" in github) SUFFIX="" ;; rustore) SUFFIX="-rustore" ;; web) SUFFIX="-web" ;; *) echo "CHANNEL: github, rustore или web" >&2; exit 1 ;; esac
# бета — флаг игры, а не канал: обновляется так же, как выбранный канал
BETA=${BETA:-}
[ -n "$BETA" ] && SUFFIX="$SUFFIX-beta"
[ -n "$BETA" ] && [ "$CHANNEL" = web ] && { echo "BETA — флаг игры, а в веб-версии игры нет" >&2; exit 1; }
IFS=. read -r MA MI PA <<<"$VERSION"
CODE=$((MA * 10000 + MI * 100 + PA))

rm -rf www && mkdir -p www dist
node - "$VERSION" "$CHANNEL" "$BETA" <<'JS'
const fs = require('fs');
const version = process.argv[2], channel = process.argv[3], beta = process.argv[4] ? '1' : '0';
// вшитые данные прототипа заменяются на null: дальше считает приложение
const strip = (src, dst, begin, end, id) => {
  const html = fs.readFileSync(src, 'utf8'), a = html.indexOf(begin), b = html.indexOf(end);
  if (a < 0 || b < a) throw new Error(`${src}: нет меток ${begin} … ${end}`);
  const out = html.slice(0, a) + `${begin}\n<script id="${id}" type="application/json">null</script>\n` + html.slice(b);
  fs.writeFileSync(dst, out.replace("'__APP_VERSION__'", JSON.stringify(version)).replace("'__APP_CHANNEL__'", JSON.stringify(channel)));
};
strip('../day.html', 'www/index.html', '<!-- DAY-DATA:BEGIN -->', '<!-- DAY-DATA:END -->', 'day-data');
strip('../wheel.html', 'www/wheel.html', '<!-- CHART-DATA:BEGIN -->', '<!-- CHART-DATA:END -->', 'chart-data');
fs.writeFileSync('www/sky.html', fs.readFileSync('../sky.html', 'utf8'));
const game = fs.readFileSync('../game.html', 'utf8');
if (!game.includes("'__GAME_BETA__'")) throw new Error('game.html: нет метки __GAME_BETA__');
fs.writeFileSync('www/game.html', game.replace("'__GAME_BETA__'", `'${beta}'`));
JS
(cd .. && npx esbuild src/app-engine.ts --bundle --format=esm --platform=browser --target=chrome90 \
   --external:./sweph.mjs --log-level=warning --outfile=app/www/engine.js)
# отпечаток движка — в ключ кэша прогноза (day.html): новый расчёт
# сбрасывает сохранённый прогноз, даже если номер версии не поднят
ENGINE_HASH=$(sha256sum www/engine.js | cut -c1-12)
grep -q "'__ENGINE_HASH__'" www/index.html || { echo "day.html: нет метки __ENGINE_HASH__" >&2; exit 1; }
sed -i "s/'__ENGINE_HASH__'/'$ENGINE_HASH'/" www/index.html
(cd .. && npx esbuild src/game.ts --bundle --format=esm --platform=browser --target=chrome90 \
   --log-level=warning --outfile=app/www/game-rules.js)
(cd .. && npx esbuild src/questions.ts --bundle --format=esm --platform=browser --target=chrome90 \
   --log-level=warning --outfile=app/www/questions.js)
cp ../wasm/sweph.mjs cities.json sky.json bodies.json www/
# тексты ответов — наш продукт, в открытый снимок исходников (release.sh) они не идут;
# без файла приложение собирается, раздел вопросов просто не показывается
if [ -f questions.json ]; then cp questions.json www/; else echo "build.sh: нет questions.json — раздел вопросов будет скрыт" >&2; fi
cp -R ../game www/

# ----- веб-версия: www/ → сайт -----
# Игры нет (её шаги — плагин Android), значит и её файлов. Страницам —
# манифест и метки «приложения с экрана Домой» для iPhone, экрану дня —
# отступ под строку состояния (black-translucent кладёт страницу под неё).
# sw.js получает список файлов и имя кэша по их отпечатку: любая правка
# любого файла — новый кэш, и телефон скачивает версию целиком.
if [ "$CHANNEL" = web ]; then
  # картинку корабля держит скрытая кнопка игры на экране дня: браузер
  # грузит <img> и у скрытой кнопки — без файла будет 404 при каждом открытии
  find www/game -type f ! -path 'www/game/img/ship_1seat.webp' -delete
  find www/game -type d -empty -delete
  rm -f www/game.html www/game-rules.js
  cp web/manifest.webmanifest web/icon-180.png web/icon-192.png web/icon-512.png www/
  node - <<'JS'
const fs = require('fs');
const head = `<link rel="manifest" href="manifest.webmanifest" crossorigin="use-credentials">
<meta name="theme-color" content="#12162A">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Astrolab">
<link rel="apple-touch-icon" href="icon-180.png">
`;
const inject = (file, extra) => {
  const html = fs.readFileSync(file, 'utf8');
  if (!html.includes('</head>')) throw new Error(`${file}: нет </head>`);
  fs.writeFileSync(file, html.replace('</head>', head + (extra || '') + '</head>'));
};
inject('www/index.html', '<style>.screen { padding-top: calc(16px + env(safe-area-inset-top)); }</style>\n');
inject('www/sky.html');
JS
  FILES=$(cd www && find . -type f ! -name sw.js | sed 's|^\./||' | LC_ALL=C sort)
  CACHE="astrolab-day-$VERSION-$(cd www && sha256sum $FILES | sha256sum | cut -c1-12)"
  node - "$CACHE" $FILES <<'JS'
const fs = require('fs');
const [cache, ...files] = process.argv.slice(2);
const sw = fs.readFileSync('web/sw.js', 'utf8');
if (!sw.includes("'__SW_CACHE__'") || !sw.includes('__SW_FILES__')) throw new Error('web/sw.js: нет меток __SW_CACHE__ / __SW_FILES__');
fs.writeFileSync('www/sw.js', sw.replace("'__SW_CACHE__'", JSON.stringify(cache)).replace('__SW_FILES__', JSON.stringify(['./', ...files])));
JS
  [ "${1:-}" = www ] && { echo "www/ собран, версия $VERSION, канал web, кэш $CACHE"; exit 0; }
  OUT="dist/astrolab-day-$VERSION-web.tar.gz"
  tar --owner=0 --group=0 --numeric-owner -czf "$OUT" -C www .
  echo "$OUT ($(du -h "$OUT" | cut -f1)), версия $VERSION, кэш $CACHE"
  exit 0
fi

[ "${1:-}" = www ] && { echo "www/ собран, версия $VERSION, канал $CHANNEL${BETA:+, бета}"; exit 0; }

npx cap sync android >/dev/null
(cd android && ./gradlew -q assembleRelease -PappVersionCode="$CODE" -PappVersionName="$VERSION")
APK=android/app/build/outputs/apk/release/app-release.apk
[ -f "$APK" ] || { echo "Нет подписанного APK: проверьте ключ в ~/.config/astrolab-day/keystore.properties" >&2; exit 1; }
cp "$APK" "dist/astrolab-day-$VERSION$SUFFIX.apk"
echo "dist/astrolab-day-$VERSION$SUFFIX.apk ($(du -h "dist/astrolab-day-$VERSION$SUFFIX.apk" | cut -f1)), версия $VERSION, код $CODE, канал $CHANNEL${BETA:+, бета}"
