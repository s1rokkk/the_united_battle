// All daily counters live in quests.dailyProgress, reset at midnight Moscow time.
export const TOUR_LIMIT = 420;
export const TIME_LIMIT = 1200;

export function grantLimited(daily, key, amount, limit) {
  const used = Math.max(0, Math.floor(Number(daily[key]) || 0));
  const paid = Math.min(Math.max(0, limit - used), Math.max(0, Math.floor(amount)));
  daily[key] = used + paid;
  return paid;
}

export function drawCard(pool, counts, random = Math.random) {
  // Keep rarity odds intact. Within a tier, prefer discoveries on half the rolls.
  const unseen = random() < .5 ? pool.filter(c => !counts.has(c.id)) : [];
  const candidates = unseen.length ? unseen : pool;
  return candidates[Math.floor(random() * candidates.length)];
}

function dailyRng(date) {
  let seed = Number(date.replaceAll('-', ''));
  return () => {
    seed = (Math.imul(1664525,seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function shuffled(items, rand) {
  const a = items.slice();
  for (let i=a.length-1; i>0; i--) {
    const j = Math.floor(rand()*(i+1));
    [a[i],a[j]] = [a[j],a[i]];
  }
  return a;
}

export function makeMatch(mode, cards, owned, day, random = Math.random) {
  const rand = mode === 'daily' ? dailyRng(day) : random;
  const deck = shuffled(cards, rand);
  const match = {mode, day, log:[], points:0, boosted:false, swapped:false};
  if (mode === 'quiz') {
    match.rounds = deck.slice(0,5).map(card => {
      const others = [...new Set(deck.filter(c => c.song !== card.song && c.artist !== card.artist).map(c => c.artist))];
      return {card, choices:shuffled([card.artist,...shuffled(others,rand).slice(0,3)],rand)};
    });
    return match;
  }
  const picks = mode === 'daily' ? [] : shuffled(owned,rand).slice(0,3);
  const loan = deck.filter(c => !picks.some(p => p.id === c.id));
  match.hand = shuffled([...picks,...loan.splice(0,6-picks.length)],rand);
  match.reserve = loan.shift();
  const stats = shuffled(['mel','lyr','ins','mel','ins','lyr'],rand);
  match.rounds = loan.slice(0,5).map((card,i) => ({card,stat:stats[i]}));
  if (mode === 'daily' && !solvable(match.hand, match.rounds)) {
    // Pair each target with the stronger of the two cards for its stat.
    match.rounds.forEach((round,i) => {
      if (round.card[round.stat] > match.hand[i][round.stat])
        [match.hand[i],round.card] = [round.card,match.hand[i]];
    });
    match.hand = shuffled(match.hand,rand);
  }
  return match;
}

export function synergy(match, card) {
  const prev = match.log.at(-1)?.card;
  return !prev ? 0 : prev.season === card.season ? 4 : prev.country === card.country ? 6 : 0;
}

export function pick(match, index, boost=false) {
  const round = match.rounds[match.log.length];
  if (!round || !Number.isInteger(index)) return false;
  let result;
  if (match.mode === 'quiz') {
    const answer = round.choices[index];
    if (!answer) return false;
    result = {card:round.card,answer,win:answer === round.card.artist};
  } else {
    const card = match.hand[index];
    if (!card || (boost && match.boosted)) return false;
    const score = card[round.stat] + synergy(match,card) + (boost ? 8 : 0);
    const target = round.card[round.stat];
    match.hand.splice(index,1);
    if (boost) match.boosted = true;
    result = {card,score,target,win:score >= target};
  }
  match.log.push(result);
  if (result.win) match.points++;
  return true;
}

export function settle(match, daily, stats, day) {
  if (match.paid || match.log.length !== 5) return null;
  match.paid = true;
  const won = match.points >= 3;
  const challenge = match.mode === 'daily';
  if (challenge && (match.day !== day || daily.tourDaily)) return 0;
  if (challenge && won) daily.tourDaily = 1;
  stats.played = (stats.played || 0) + 1;
  stats.streak = won ? (stats.streak || 0) + 1 : 0;
  stats.best = Math.max(stats.best || 0, stats.streak);
  stats.cups = Math.max(0,(stats.cups || 0) + (won ? 8 + 2*match.points : -4));
  const amount = challenge ? (won ? 100 : 0) :
    match.points * (match.mode === 'quiz' ? 4 : 6) + (won ? 12 : 0) + (stats.streak >= 3 ? 6 : 0);
  return grantLimited(daily,'tourUC',amount,TOUR_LIMIT);
}

// Daily puzzle has at least one winning line without using the reserve.
export function solvable(hand, rounds, wins=0, boost=true) {
  if (wins >= 3) return true;
  if (rounds.length + wins < 3) return false;
  const [{stat,card},...rest] = rounds;
  return hand.some((c,index) => {
    const gap = card[stat] - c[stat];
    const remaining = hand.filter((_,j)=>j!==index);
    return solvable(remaining,rest,wins + Number(gap <= 0),boost) ||
      (boost && gap>0 && gap<=8 && solvable(remaining,rest,wins+1,false));
  });
}

export function remix(state, cards, sourceId, targetId) {
  const from = cards.find(c=>c.id===sourceId);
  const to = cards.find(c=>c.id===targetId);
  const daily = state.quests.dailyProgress;
  if (from?.baseRarity !== 'common' || to?.baseRarity !== 'rare' ||
      state.collection.includes(targetId) || state.coins < 100 ||
      (daily.remixes || 0) >= 3 ||
      state.collection.filter(id=>id===sourceId).length < 4) return false;
  for (let n=0;n<3;n++) state.collection.splice(state.collection.indexOf(sourceId),1);
  state.collection.push(targetId);
  state.coins -= 100;
  daily.remixes = (daily.remixes || 0) + 1;
  return true;
}
