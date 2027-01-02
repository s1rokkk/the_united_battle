import {makeMatch, pick, synergy, settle, TOUR_LIMIT} from './tourEngine.js';
import {playWin,playLose,playFlip} from './sfx.js';

export function installTour({profile, catalog, effective, refreshDay, save, esc, authenticated, language}) {
  const host = document.querySelector('#tour');
  const dialog = document.createElement('dialog');
  dialog.id = 'tour-game';
  dialog.setAttribute('aria-label','United Tour');
  document.body.append(dialog);
  let game, owner, boost, review, paid;
  const tr = (ru,en) => language() === 'ru' ? ru : en;
  const label = key => ({mel:tr('Мелодия','Melody'),ins:tr('Инструментал','Instrumental'),lyr:tr('Текст','Lyrics')})[key];
  const title = mode => ({battle:tr('Битва хитов','Hit battle'),daily:tr('Вызов дня','Daily challenge'),quiz:tr('Кто поёт?','Who sings it?')})[mode];
  const btn = (action, text, alt=false) => `<button type="button" class="pulse-btn ${alt?'alt':''}" data-act="${action}">${text}</button>`;
  const identity = () => profile()._ownerId || profile().username;
  function render() {
    if (!authenticated() || (game && owner !== identity())) {
      dialog.close();
      game = null;
      host.replaceChildren();
      if (!authenticated()) return;
    }
    refreshDay();
    const {tour = {},dailyProgress:d} = profile().quests;
    const cups = tour.cups || 0;
    const rank = [tr('Дебют','Debut'),tr('Клуб','Club'),tr('Стадион','Stadium'),tr('Хедлайнер','Headliner')][Math.min(3, Math.floor(cups/100))];
    host.innerHTML = `<div class="tour-panel">
      <div class="tour-copy">
        <div class="tour-tag">UNITED TOUR　/　${rank} · ${cups} ${tr('кубков','cups')}</div>
        <h2>${title('battle')}</h2>
        <p>${tr('Выиграй 3 из 5 раундов. Играй картами из коллекции и временными треками.','Win 3 of 5 rounds with your own cards and loan tracks.')}</p>
        <div class="tour-actions">${btn('battle',tr('▶ Играть','▶ Play'))}${btn('daily',title('daily')+(d.tourDaily?' ✓':' • 100 UC'),true)}${btn('quiz',title('quiz'),true)}</div>
        <small>${tr('Серия','Streak')} ${tour.streak||0}　·　${tr('Рекорд','Best')} ${tour.best||0}　·　${tr('За день','Today')} ${d.tourUC||0}/${TOUR_LIMIT} UC</small>
      </div><div class="tour-wave" aria-hidden="true"></div></div>`;
  }
  function start(mode) {
    if (!authenticated()) return;
    refreshDay();
    const state = profile();
    const ids = new Set(state.collection);
    const cards = catalog().filter(c => c.song && c.artist && c.mel && c.ins && c.lyr);
    if (cards.length < 12) return;
    owner = identity();
    game = makeMatch(mode,cards,cards.filter(c=>ids.has(c.id)).map(effective),state.quests.dailyDateMsk);
    boost = review = false;
    if (!dialog.open) dialog.showModal();
    paint();
  }
  function paint() {
    const {log,mode,points,rounds,hand} = game;
    const quiz = mode === 'quiz';
    const i = log.length;
    const round = rounds[i];
    const last = log.at(-1);
    const won = points >= 3;
    let body = '';
    if (i === 5) {
      body = `<h2>${won?tr('Победа!','Victory!'):tr('Попробуй ещё','Try again')}　${points}/5</h2>
        <h3>+${paid} UC</h3><p>${tr('Кубки','Cups')} · ${profile().quests.tour.cups||0}　/　${tr('Лимит арены','Arena limit')} ${TOUR_LIMIT} UC ${tr('в день','per day')}</p>
        <div class="tour-history">${log.map(r=>`<p>${r.win?'✓':'×'}　${esc(r.card.song)}　·　${quiz?esc(r.card.artist):r.score+' : '+r.target}</p>`).join('')}</div>
        <div class="tour-actions">${btn(mode,tr('Ещё раз','Replay'))}${btn('exit',tr('На главную','Home'),true)}</div>`;
    } else if (review) {
      body = `<h2>${last.win?tr('Есть очко!','Point!'):tr('Мимо!','Miss!')}</h2><h3>${esc(last.card.song)}</h3>
      <p>${esc(last.card.artist)} ${quiz?'':' · '+last.score+' : '+last.target}</p>${btn('next',tr('Дальше →','Next →'))}`;
    } else if (quiz) {
      body = `<p>${tr('Кто исполняет эту песню?','Who performs this song?')}</p><h2>${esc(round.card.song)}</h2>
        <div class="tour-grid quiz">${round.choices.map((a,j)=>btn('pick'+j,esc(a),true)).join('')}</div>`;
    } else {
      const ids = new Set(profile().collection);
      body = `<h2>${label(round.stat)} ≥ ${round.card[round.stat]}</h2>
        <p>${tr('Соперник','Opponent')}　·　${esc(round.card.artist)} — ${esc(round.card.song)}</p>
        <p>${tr('Выбери карту. Повтор сезона даёт +4, иначе та же страна +6. Карты играют один раз.','Pick a card once. Match the previous season for +4, otherwise the same country for +6.')}</p>
        <div class="tour-grid">${hand.map((c,j)=>{
          const bonus = synergy(game,c) + (boost ? 8 : 0);
          return `<button type="button" class="track" data-act="pick${j}"><small>S${c.season} · ${esc(c.country)} ${mode!=='daily'&&ids.has(c.id)?'★':''}</small><b>${esc(c.song)}</b><span>${esc(c.artist)}</span><strong>${c[round.stat]+bonus}${bonus?' <small>(+'+bonus+')</small>':''}</strong></button>`;
        }).join('')}</div>
        <div class="tour-actions">${game.boosted?'':btn('boost',boost?tr('✓ Усиление +8','✓ Boost +8'):tr('Усилить +8','Boost +8'),!boost)}${game.swapped?'':btn('swap',tr('Заменить слабейшую','Swap weakest'),true)}</div>
        <small>${tr('Каждый бонус доступен один раз за матч.','Each bonus is available once per match.')} ${rounds[i+1]?tr('Дальше: ','Next: ')+label(rounds[i+1].stat):''}</small>`;
    }
    dialog.innerHTML = `<div class="tour-bar"><b>${title(mode)}　·　${Math.min(5,i+(review?0:1))}/5</b><span>${log.map(r=>r.win?'●':'×').join(' ')} ${'○ '.repeat(5-i)}</span><button type="button" data-act="exit" aria-label="${tr('Закрыть','Close')}">×</button></div>${body}
      ${mode==='daily'?'<p>'+tr('Одинаковые карты для всех. Награда за первую победу до 00:00 МСК в пределах лимита арены.','Same cards for everyone. First victory before midnight Moscow time pays up to the arena limit.')+'</p>':''}`;
    dialog.scrollTop = 0;
  }
  host.onclick = e => {
    const mode = e.target.closest('[data-act]')?.dataset.act;
    if (mode) start(mode);
  };
  dialog.onclose = () => {game = null};
  dialog.onclick = e => {
    const action = e.target.closest('[data-act]')?.dataset.act;
    if (!action || !game) return;
    if (!authenticated() || owner !== identity() || action==='exit') return dialog.close();
    if (game.paid) return start(game.mode);
    if (action === 'next') review = false;
    else if (action === 'boost') boost = !boost;
    else if (action === 'swap' && !game.swapped) {
      const stat = game.rounds[game.log.length].stat;
      const weak = game.hand.reduce((a,c)=>a[stat] <= c[stat]?a:c);
      game.hand[game.hand.indexOf(weak)] = game.reserve;
      game.swapped = true;
    } else if (action.startsWith('pick') && !review && pick(game,Number(action.slice(4)),boost)) {
      boost = false;
      review = true;
      if (game.log.length === 5) {
        refreshDay();
        const state = profile();
        paid = settle(game,state.quests.dailyProgress,state.quests.tour ||= {},state.quests.dailyDateMsk);
        state.coins += paid;
        save();
        game.points>=3 ? playWin() : playLose();
      } else playFlip();
    }
    paint();
  };
  return render;
}
