const express = require('express');
const { execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  next();
});

app.get('/', (req, res) => res.json({ status: 'VideoMate Crew API v3.0' }));

app.get('/formats', (req, res) => {
  const url = req.query.url;
  if (!url) return res.status(400).json({ error: 'URL required' });
  try {
    const out = execSync(`yt-dlp --dump-json --no-playlist "${url}"`, 
      { timeout: 30000, maxBuffer: 10*1024*1024 }).toString();
    const info = JSON.parse(out);
    const seen = new Set();
    const formats = [{ id: 'bestvideo+bestaudio/best', label: '⭐ Best Quality (auto)', type: 'combined' }];
    for (const f of [...(info.formats||[])].reverse()) {
      const vcodec = f.vcodec||'none', acodec = f.acodec||'none';
      const h = f.height||0, ext = f.ext||'mp4';
      const hasV = vcodec!=='none', hasA = acodec!=='none';
      let label, type;
      if (hasV&&hasA) { type='combined'; label=`▶ ${h}p [${ext.toUpperCase()}] video+audio`; }
      else if (hasV)  { type='video';    label=`🎬 ${h}p [${ext.toUpperCase()}] video only`; }
      else if (hasA)  { type='audio';    label=`🎵 Audio [${ext.toUpperCase()}]${f.abr?` ${Math.round(f.abr)}kbps`:''}`; }
      else continue;
      const key=`${type}-${h}-${ext}`;
      if (seen.has(key)) continue;
      seen.add(key);
      formats.push({ id: f.format_id, label, type, filesize: f.filesize||f.filesize_approx||null });
    }
    res.json({ title: info.title||'Video', thumbnail: info.thumbnail||'', formats: formats.slice(0,25) });
  } catch(e) { res.status(500).json({ error: e.message.slice(0,300) }); }
});

app.get('/download', (req, res) => {
  const { url, format='bestvideo+bestaudio/best', watermark='0' } = req.query;
  if (!url) return res.status(400).json({ error: 'URL required' });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'vmc-'));
  try {
    execSync(`yt-dlp -f "${format}" --merge-output-format mp4 -o "${tmp}/%(title)s.%(ext)s" --no-playlist "${url}"`,
      { timeout: 300000, maxBuffer: 50*1024*1024 });
    const files = fs.readdirSync(tmp);
    if (!files.length) throw new Error('Download failed');
    let file = path.join(tmp, files[0]);
    if (watermark==='1') {
      try {
        const wm = path.join(tmp,'wm_'+files[0]);
        execSync(`ffmpeg -y -i "${file}" -vf "drawtext=text='VideoMate Crew':fontcolor=white@0.8:fontsize=26:x=w-tw-15:y=15:shadowcolor=black:shadowx=2:shadowy=2" -c:v libx264 -preset ultrafast -crf 23 -c:a aac "${wm}"`,{timeout:300000});
        fs.unlinkSync(file); file=wm;
      } catch(e){ console.warn('watermark failed',e.message); }
    }
    const stat = fs.statSync(file);
    res.setHeader('Content-Type','video/mp4');
    res.setHeader('Content-Disposition',`attachment; filename="${path.basename(file)}"`);
    res.setHeader('Content-Length', stat.size);
    const stream = fs.createReadStream(file);
    stream.pipe(res);
    stream.on('close', ()=>{ try{fs.rmSync(tmp,{recursive:true})}catch{} });
  } catch(e) {
    try{fs.rmSync(tmp,{recursive:true})}catch{}
    res.status(500).json({ error: e.message.slice(0,300) });
  }
});

app.listen(PORT, ()=> console.log(`VMC API on port ${PORT}`));
