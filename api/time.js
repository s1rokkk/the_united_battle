export default function handler(req, res) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
  const nowMs = Date.now();
  res.status(200).json({ nowMs, iso: new Date(nowMs).toISOString() });
}
