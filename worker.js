// Pobieranie i uruchamianie gry w osobnym procesie, aby dało się je anulować
const { Client } = require('minecraft-launcher-core');
const pp = process.parentPort, out = m => pp.postMessage(m);
pp.once('message', async ({ data }) => {
  const l = new Client();
  l.on('debug', d => out({ t: 'log', d: String(d) })); l.on('data', d => out({ t: 'log', d: String(d), game: true }));
  l.on('progress', p => out({ t: 'progress', d: p.total ? Math.round(p.task / p.total * 100) : 0 }));
  // prędkość pobierania (od 1.2.0): bajty z download-status (MCLC podaje stan każdego pliku), raz na sekundę
  const seen = new Map(); let bytes = 0, last = 0;
  l.on('download-status', d => {
    if (!d || typeof d.current !== 'number') return;
    const k = String(d.name || '') + '|' + String(d.type || ''), was = seen.get(k) || 0;
    if (d.current > was) { bytes += d.current - was; seen.set(k, d.current); }
    if (d.total && d.current >= d.total) seen.delete(k);
    const now = Date.now();
    if (now - last >= 1000) { out({ t: 'speed', d: Math.round(bytes / ((now - (last || now - 1000)) / 1000)) }); bytes = 0; last = now; }
  });
  l.on('close', c => { out({ t: 'close', c }); setTimeout(() => process.exit(0), 200); });
  try {
    const proc = await l.launch(data);
    if (!proc) { out({ t: 'error', d: 'Nie udało się uruchomić gry (sprawdź konsolę).' }); return process.exit(1); }
    out({ t: 'spawned', pid: proc.pid });
  } catch (e) { out({ t: 'error', d: e.message }); process.exit(1); }
});
