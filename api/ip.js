export default function handler(req, res) {
  const xff = req.headers["x-forwarded-for"];
  const rawIp =
    (typeof xff === "string" ? xff.split(",")[0].trim() : "") ||
    req.headers["x-real-ip"] ||
    req.headers["cf-connecting-ip"] ||
    req.socket?.remoteAddress ||
    "";
  const ip = String(rawIp).replace(/^::ffff:/, "").trim();

  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.status(200).json({
    ip,
    userAgent: req.headers["user-agent"] || ""
  });
}
