export default function handler(req, res) {
  res.status(200).json({ok:true, youtube: Boolean(process.env.YOUTUBE_API_KEY)});
}
