const express = require('express');
const router = express.Router();

// Maps URL segment -> { radio id, html lang attribute }. /tm /ru /eng each
// serve the same tabbed page but with that language's tab pre-selected.
const LANGS = {
    tm: { tab: 'tk', htmlLang: 'tk' },
    ru: { tab: 'ru', htmlLang: 'ru' },
    eng: { tab: 'en', htmlLang: 'en' },
};

function renderPage(activeTab, htmlLang) {
    const checked = (id) => (id === activeTab ? ' checked' : '');
    return `<!doctype html>
<html lang="${htmlLang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>HAYYRLY — Privacy Policy</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #f4f6f8;
    --card: #ffffff;
    --text: #16181d;
    --muted: #6b7280;
    --brand: #1a73e8;
    --border: #e5e7eb;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #0f1115;
      --card: #1a1d23;
      --text: #f2f3f5;
      --muted: #9aa0ab;
      --border: #2a2e37;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100vh;
    padding: 24px;
    color: var(--text);
    background: var(--bg);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    line-height: 1.6;
  }
  .wrap {
    max-width: 720px;
    margin: 0 auto;
  }
  .card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 28px 28px 8px;
  }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .effective { font-size: 13px; color: var(--muted); margin-bottom: 20px; }
  h2 { font-size: 16px; margin: 24px 0 8px; }
  p, li { font-size: 14px; }
  ul { padding-left: 20px; }
  a { color: var(--brand); }
  .tabs { display: flex; gap: 8px; margin-bottom: 20px; flex-wrap: wrap; }
  .tabs label {
    padding: 8px 16px;
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    color: var(--muted);
    user-select: none;
  }
  input[type="radio"] { display: none; }
  .panel { display: none; padding-bottom: 24px; }
  #tab-tk:checked ~ .tabs label[for="tab-tk"],
  #tab-ru:checked ~ .tabs label[for="tab-ru"],
  #tab-en:checked ~ .tabs label[for="tab-en"] {
    background: var(--brand);
    border-color: var(--brand);
    color: #fff;
  }
  #tab-tk:checked ~ .panels #panel-tk,
  #tab-ru:checked ~ .panels #panel-ru,
  #tab-en:checked ~ .panels #panel-en {
    display: block;
  }
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <input type="radio" name="tab" id="tab-tk"${checked('tk')}>
    <input type="radio" name="tab" id="tab-ru"${checked('ru')}>
    <input type="radio" name="tab" id="tab-en"${checked('en')}>
    <div class="tabs">
      <label for="tab-tk">Türkmen</label>
      <label for="tab-ru">Русский</label>
      <label for="tab-en">English</label>
    </div>
    <div class="panels">
      <div class="panel" id="panel-tk">
        <h1>HAYYRLY ykjam programmasynyň Gizlinlik syýasaty</h1>
        <div class="effective">Güýje girýän senesi: 18.09.2026 ý.</div>
        <p>Bu Gizlinlik syýasaty HAYYRLY ykjam programmasynyň (mundan beýläk — «programma», «biz») Türkmenistandaky ulanyjylaryň (ýolagçylaryň we sürüjileriň) şahsy maglumatlaryny nädip ýygnaýandygyny, ulanýandygyny we goraýandygyny düşündirýär.</p>

        <h2>1. Ýygnaýan maglumatlarymyz</h2>
        <ul>
          <li>Habarlaşmak üçin maglumatlar: telefon belgisi, ady (hasaba alnyş we sürüji/ýolagçy bilen habarlaşmak üçin).</li>
          <li>Geolokasiýa maglumatlary: ýolagçynyň ýa-da sürüjiniň GPS koordinatalary — ýollary gurmak, iň ýakyn sürüjileri gözlemek we ýol hakyny hasaplamak üçin.</li>
          <li>Enjam maglumatlary: telefonyň görnüşi, operatiw ulgamyň wersiýasy.</li>
        </ul>

        <h2>2. Maglumatlary nädip ulanýarys</h2>
        <ul>
          <li>Sürüji we ýolagçy arasynda habarlaşmagy üpjün etmek (sargydy ýerine ýetirmek üçin).</li>
          <li>Kartada ýoly we geolokasiýany görkezmek.</li>
          <li>Hyzmatynyň hilini ýokarlandyrmak.</li>
        </ul>

        <h2>3. Maglumatlary üçünji taraplara bermek</h2>
        <p>Biz şahsy maglumatlaryňyzy hiç kimiň kommersiýa maksatlary üçin satmarys. Maglumatlar diňe bir sargydy ýerine ýetirmek üçin sürüji bilen ýolagçynyň arasynda paýlaşylýar.</p>

        <h2>4. Habarlaşmak üçin</h2>
        <p>E-poçta: <a href="mailto:support@hayyrly.com">support@hayyrly.com</a></p>
      </div>

      <div class="panel" id="panel-ru">
        <h1>Политика конфиденциальности приложения HAYYRLY</h1>
        <div class="effective">Дата вступления в силу: 18 сентября 2026 г.</div>
        <p>Настоящая Политика конфиденциальности описывает, как мобильное приложение HAYYRLY собирает, использует и защищает персональные данные пользователей (пассажиров и водителей) на территории Туркменистана.</p>

        <h2>1. Какую информацию мы собираем</h2>
        <ul>
          <li>Контактные данные: номер телефона, имя (используется для регистрации и связи).</li>
          <li>Данные о геолокации: точные координаты GPS мобильного устройства — для построения маршрутов, поиска ближайших водителей и расчета стоимости поездки.</li>
          <li>Данные об устройстве: модель телефона, версия операционной системы.</li>
        </ul>

        <h2>2. Как мы используем информацию</h2>
        <ul>
          <li>Связь пассажира и водителя (передача данных для выполнения заказа).</li>
          <li>Отображение маршрута и геолокации на карте в реальном времени.</li>
          <li>Улучшение качества работы приложения.</li>
        </ul>

        <h2>3. Передача данных третьим лицам</h2>
        <p>Мы не передаем персональные данные третьим лицам в коммерческих целях. Данные передаются только между участниками конкретной поездки в объеме, необходимом для выполнения заказа.</p>

        <h2>4. Контакты</h2>
        <p>Электронная почта поддержки: <a href="mailto:support@hayyrly.com">support@hayyrly.com</a></p>
      </div>

      <div class="panel" id="panel-en">
        <h1>HAYYRLY Privacy Policy</h1>
        <div class="effective">Effective Date: September 18, 2026</div>
        <p>This Privacy Policy describes how the HAYYRLY mobile application collects, uses, and protects the personal data of users (passengers and drivers) in Turkmenistan.</p>

        <h2>1. Information We Collect</h2>
        <ul>
          <li>Contact Information: phone number, name (used for registration and communication).</li>
          <li>Geolocation Data: precise GPS coordinates of the mobile device — for routing, finding nearby drivers, and calculating trip fares.</li>
          <li>Device Information: phone model, operating system version.</li>
        </ul>

        <h2>2. How We Use Information</h2>
        <ul>
          <li>Connecting passengers and drivers to fulfill ride requests.</li>
          <li>Displaying routes and real-time geolocation on the map.</li>
          <li>Improving app performance and support.</li>
        </ul>

        <h2>3. Sharing Data with Third Parties</h2>
        <p>We do not sell or rent personal data to third parties for commercial purposes. Data is shared exclusively between participants of a specific trip as necessary to complete the order.</p>

        <h2>4. Contact Us</h2>
        <p>Support Email: <a href="mailto:support@hayyrly.com">support@hayyrly.com</a></p>
      </div>
    </div>
  </div>
</div>
</body>
</html>`;
}

// GET /privacy-policy — public, no auth. This is the URL to paste into
// Google Play Console's "Privacy policy" field, so it must never redirect,
// 404, or require auth. CSS-only tabs (no external scripts) to stay clear
// of helmet's default CSP.
router.get('/', (req, res) => {
    res.type('html').send(renderPage('tk', 'tk'));
});

// GET /privacy-policy/tm|ru|eng — same page, deep-linked to one language.
router.get('/:lang', (req, res, next) => {
    const lang = LANGS[req.params.lang];
    if (!lang) return next();
    res.type('html').send(renderPage(lang.tab, lang.htmlLang));
});

module.exports = router;
