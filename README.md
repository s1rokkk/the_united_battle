# UnitedBattle v21 — Release Build

## Что нового в v21
- **Анимация набора цифр при открытии карточки:** при перевороте карты в паке, на Walkout-экране и при открытии карточки в коллекции/составе показатели `OVR`, `MEL`, `LYR`, `STG` быстро и плавно набираются от `0` до итогового значения с эффектом фиксации.
- **Прогрузка всех 213 YouTube-клипов без лимита квоты:**
  - Встроен скрипт `scripts/fetch-all-youtube.mjs` (`npm run fetch-videos`) и готовый **GitHub Actions workflow** `.github/workflows/fetch-videos.yml` — достаточно нажать в GitHub: **Actions → Fetch All YouTube Videos → Run workflow**, и через ~40 секунд все 213 `youtubeId` сами запишутся в `data/cards.json` и улетят в деплой на Vercel.
  - В `js/youtube.js` добавлен автоматический резервный поиск через Piped, если дневная квота YouTube Data API v3 исчерпана, а в админке у кнопки **Prefetch All Videos** появился живой прогресс-бар.
- **Элитный пак (100 UD)** добавлен и в админскую кнопку бесплатного открытия, а кнопка «Открыть ещё» корректно показывает `UD`.
