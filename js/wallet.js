// One UC equals one hundredth of a UD. Store promotional credit as whole UC.
export function cents(ud) {
  const n = Math.round(Number(ud) * 100);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

export function bonus(wallet) {
  return Math.min(cents(wallet.ud), Math.max(0, Math.floor(wallet.quests?.bonusCents || 0)));
}

export function available(wallet) {
  return cents(wallet.ud) - bonus(wallet);
}

export function purchase(wallet, ud, priceUC) {
  if (!Number.isSafeInteger(priceUC) || priceUC <= 0 || priceUC > wallet.coins || !cents(ud)) return false;
  wallet.quests.bonusCents = bonus(wallet) + Math.max(0, cents(ud) - priceUC);
  wallet.ud = (cents(wallet.ud) + cents(ud)) / 100;
  wallet.coins -= priceUC;
  return true;
}

export function spend(wallet, ud, allowBonus = true) {
  const cost = cents(ud);
  if (!cost || cost > (allowBonus ? cents(wallet.ud) : available(wallet))) return false;
  wallet.quests.bonusCents = Math.max(0,bonus(wallet) - (allowBonus ? cost : 0));
  wallet.ud = (cents(wallet.ud) - cost) / 100;
  return true;
}
