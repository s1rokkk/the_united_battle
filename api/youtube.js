// Look up the video ID only. Accept catalog entries, never arbitrary search terms.
import {readFileSync} from 'node:fs';
const catalog = JSON.parse(readFileSync(new URL('../data/cards.json', import.meta.url),'utf8'));
const queries = new Set(catalog.map(c => (c.youtubeQuery || c.artist+' '+c.song)+' official video'));

export default async function handler(req,res) {
  const q = String(req.query.q || '').trim();
  if (req.method !== 'GET' || !queries.has(q)) return res.status(400).json({videoId:null});
  if (!process.env.YOUTUBE_API_KEY) return res.status(503).json({videoId:null});
  const params = new URLSearchParams({
    part:'snippet',type:'video',videoCategoryId:'10',maxResults:'1',q,key:process.env.YOUTUBE_API_KEY
  });
  try {
    const response = await fetch('https://www.googleapis.com/youtube/v3/search?'+params, {signal:AbortSignal.timeout(4500)});
    if (!response.ok) return res.status(502).json({videoId:null});
    const data = await response.json();
    res.setHeader('Cache-Control','public, s-maxage=86400, stale-while-revalidate=3600');
    return res.status(200).json({videoId:data.items?.[0]?.id?.videoId || null});
  } catch {
    return res.status(502).json({videoId:null});
  }
}
