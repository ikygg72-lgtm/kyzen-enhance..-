'use strict';
const axios = require('axios');
const { scrape: mobileScrape } = require('../lib/tiktokmobile');
const scrapers = require('../lib/scrapers');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36';
const abs = (u) => u && u.startsWith('/') ? `https://www.tikwm.com${u}` : u;
function normalizeDuration(v) { if (typeof v === 'string' && v.trim()) return v; const n=Number(v); if(!Number.isFinite(n)||n<=0)return '00:00'; return `${String(Math.floor(n/60)).padStart(2,'0')}:${String(Math.floor(n%60)).padStart(2,'0')}`; }
function result(title, creator, items, mediaType='video', duration='00:00', thumbnail='') {
 const qualities=(items||[]).filter(x=>x&&/^https?:\/\//i.test(x.url||'')).map((x,i)=>({label:x.quality|| (mediaType==='image'?`Photo ${i+1}`:mediaType==='audio'?'Audio':`Quality ${i+1}`),url:x.url}));
 if(!qualities.length) throw new Error('Sumber downloader tidak memberikan tautan media.');
 return {title:title||'TikTok',creator:creator||'Unknown',duration:normalizeDuration(duration),thumbnail:thumbnail||'',qualities,mediaType};
}
async function tikwm(url) {
 let last;
 for(const endpoint of ['https://www.tikwm.com/api/','https://tikwm.com/api/']) try {
  const r=await axios.post(endpoint,new URLSearchParams({url,hd:'1'}).toString(),{headers:{'User-Agent':UA,'Content-Type':'application/x-www-form-urlencoded; charset=UTF-8','Accept':'application/json, text/plain, */*'},timeout:25000});
  const b=r.data; if(!b||b.code!==0||!b.data) throw new Error(b?.msg||'TikWM tidak memberikan data.');
  const d=b.data, images=Array.isArray(d.images)?d.images.map(abs):[];
  if(images.length) return result(d.title,d.author?.nickname||d.author?.unique_id,images.map((u,i)=>({url:u,quality:`Photo ${i+1}`})),'image',d.duration,d.cover||'');
  const vids=[d.hdplay,d.play].filter(Boolean).map((u,i)=>({url:abs(u),quality:i===0?'HD':'Standard'}));
  if(vids.length) return result(d.title,d.author?.nickname||d.author?.unique_id,vids,'video',d.duration,d.cover||'');
  if(d.music) return result(d.title,d.author?.nickname,[{url:abs(d.music),quality:'Audio'}],'audio',d.duration,d.cover||'');
  throw new Error('TikWM tidak menemukan media.');
 } catch(e){last=e;}
 throw last||new Error('TikWM gagal dihubungi.');
}
module.exports=async(req,res)=>{
 if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).json({error:'Method tidak diizinkan.'});}
 try{
  const url=String(req.body?.url||'').trim(); if(!url||url.length>2048)return res.status(400).json({error:'URL TikTok tidak valid.'});
  let u; try{u=new URL(url)}catch{return res.status(400).json({error:'Format URL tidak valid.'});}
  if(!['http:','https:'].includes(u.protocol)||!/(^|\.)tiktok\.com$/i.test(u.hostname))return res.status(400).json({error:'Hanya tautan TikTok yang didukung.'});
  const errors=[];
  try { const m=await mobileScrape(url); if(m.isSlideshow&&m.images?.length){const a=m.images.map((x,i)=>({url:x,quality:`Photo ${i+1}`})); if(m.music)a.push({url:m.music,quality:'Audio'}); return res.status(200).json(result(m.desc,m.author,a,'image','00:00'));} if(m.videoUrls?.length)return res.status(200).json(result(m.desc,m.author,m.videoUrls.map((x,i)=>({url:x,quality:`Video ${i+1}`})))); errors.push('TikTok Mobile API: media tidak ditemukan'); } catch(e){errors.push(`TikTok Mobile API: ${e.message}`);}
  try { const d=await tikwm(url); return res.status(200).json(d); } catch(e){errors.push(`TikWM: ${e.message}`);}
  try { const d=await scrapers.snaptik(url); const items=(d.items||[]).map(x=>({url:x.url,quality:x.kind})); return res.status(200).json(result(d.title,'',items,items[0]?.quality==='image'?'image':'video')); } catch(e){errors.push(`Snaptik: ${e.message}`);}
  return res.status(502).json({error:'Semua sumber downloader gagal. '+errors.join(' | ')});
 }catch(e){console.error('KYZEN TIKTOK API:',e);return res.status(502).json({error:typeof e?.message==='string'?e.message:'Gagal memproses TikTok.'});}
};
