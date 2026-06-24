const express = require('express');
const { execSync, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', '*');
  next();
});

app.get('/', (req, res) => res.json({ status: 'VideoMate Crew API v3.0', ready: true }));

// Get video formats using yt-dlp
app.get('/formats', (req, res) => {
  const url = req.query.url;
  if (!url) return res.status(400).json({ error: 'URL required' });

  try {
    const result = spawnSync('yt-dlp', [
      '--dump-json', '--no-playlist',
      '--no-warnings', '--quiet',
      url
    ], { timeout: 30000, maxBuffer: 10 * 1024 * 1024 });

    if (result.error) throw new Error('yt-dlp not available: ' + result.error.message);
    if (result.status !== 0) throw new Error(result.stderr?.toString() || 'yt-dlp failed');

    const info = JSON.parse(result.stdout.toString());
    const seen = new Set();
    const formats = [{
      id: 'bestvideo+bestaudio/best',
      label: '⭐ Best Quality (auto)',
      type: 'combined'
    }];

    for (const f of [...(info.formats || [])].reverse()) {
      const vcodec = f.vcodec || 'none';
      const acodec = f.acodec || 'none';
      const h = f.height || 0;
      const ext = f.ext || 'mp4';
      const hasV = vcodec !== 'none';
      const hasA = acodec !== 'none';

      let label, type;
      if (hasV && hasA) { type='combined'; label=`▶ ${h}p [${ext.toUpperCase()}] video+audio`; }
      else if (hasV)    { type='video';    label=`🎬 ${h}p [${ext.toUpperCase()}] video only`; }
      else if (hasA)    { type='audio';    label=`🎵 Audio [${ext.toUpperCase()}]${f.abr ? ` ${Math.round(f.abr)}kbps` : ''}`; }
      else continue;

      const key = `${type}-${h}-${ext}`;
      if (seen.has(key)) continue;
      seen.add(key);
      formats.push({ id: f.format_id, label, type, filesize: f.filesize || f.filesize_approx || null });
    }

    res.json({ title: info.title || 'Video', thumbnail: info.thumbnail || '', formats: formats.slice(0, 30) });
  } catch (e) {
    res.status(500).json({ error: e.message.slice(0, 300) });
  }
});

// Get direct download URL (no streaming, just the URL)
app.get('/geturl', (req, res) => {
  const { url, format = 'bestvideo+bestaudio/best' } = req.query;
  if (!url) return res.status(400).json({ error: 'URL required' });

  try {
    const result = spawnSync('yt-dlp', [
      '--get-url', '--no-playlist',
      '--no-warnings', '--quiet',
      '-f', format,
      url
    ], { timeout: 30000, maxBuffer: 1024 * 1024 });

    if (result.error || result.status !== 0) throw new Error('Failed to get URL');

    const urls = result.stdout.toString().trim().split('\n').filter(Boolean);
    res.json({ url: urls[0], urls });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Stream download
app.get('/download', (req, res) => {
  const { url, format = 'bestvideo+bestaudio/best' } = req.query;
  if (!url) return res.status(400).json({ error: 'URL required' });

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vmc-'));
  try {
    const result = spawnSync('yt-dlp', [
      '-f', format,
      '--merge-output-format', 'mp4',
      '--no-playlist', '--no-warnings', '--quiet',
      '-o', path.join(tmp, '%(title)s.%(ext)s'),
      url
    ], { timeout: 300000, maxBuffer: 100 * 1024 * 1024 });

    if (result.error || result.status !== 0) throw new Error('Download failed');

    const files = fs.readdirSync(tmp);
    if (!files.length) throw new Error('No file downloaded');

    const file = path.join(tmp, files[0]);
    const stat = fs.statSync(file);
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', `attachment; filename="${files[0]}"`);
    res.setHeader('Content-Length', stat.size);
    const stream = fs.createReadStream(file);
    stream.pipe(res);
    stream.on('close', () => { try { fs.rmSync(tmp, { recursive: true }); } catch {} });
  } catch (e) {
    try { fs.rmSync(tmp, { recursive: true }); } catch {}
    res.status(500).json({ error: e.message });
  }
});

app.listen(PORT, () => {
  console.log(`VMC API running on port ${PORT}`);
  // Keep yt-dlp updated
  try { execSync('pip install -U yt-dlp --quiet 2>/dev/null || true'); } catch {}
});
