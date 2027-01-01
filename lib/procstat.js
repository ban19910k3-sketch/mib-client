// RAM i procesor gry dla okna konsoli (od 1.4.0), co 2 s i tylko gdy okno jest otwarte: Windows — jeden ukryty PowerShell
// (Get-Process), Linux — /proc, Mac — ps. Procesor w procentach całego komputera (wszystkich rdzeni).
'use strict';
const fs = require('fs'), os = require('os');

/** Procent procesora między dwoma odczytami { cpu: ms, at: ms }. */
function cpuPercent(a, b, cores) {
  const dt = b.at - a.at;
  return dt > 0 ? Math.max(0, Math.min(100, Math.round((b.cpu - a.cpu) / dt / cores * 100))) : 0;
}
/** /proc/<pid>/stat i statm → { ram: bajty, cpu: ms } (strony 4 KB, 100 taktów na sekundę). */
function parseProc(stat, statm, page = 4096) {
  const f = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
  return { cpu: (+f[11] + +f[12]) * 10, ram: +statm.split(' ')[1] * page };
}
/** ps -o rss=,time= → { ram, cpu }; czas [[dd-]hh:]mm:ss[.ss]. */
function parsePs(out) {
  const m = /^\s*(\d+)\s+(?:(\d+)-)?([\d:.,]+)/.exec(out);
  if (!m) return null;
  const s = m[3].replace(',', '.').split(':').reduce((a, x) => a * 60 + +x, 0) + (+m[2] || 0) * 86400;
  return { ram: +m[1] * 1024, cpu: Math.round(s * 1000) };
}

/** Pilnuje procesu pid i woła cb({ ram, cpu }); zwraca funkcję zatrzymującą. */
function watch(pid, cb, { platform = process.platform, cores = os.cpus().length || 1, every = 2000, spawn = require('child_process').spawn } = {}) {
  let prev = null, off = false, timer = null, proc = null;
  const got = v => {
    if (off || !v || !(v.ram > 0) || !Number.isFinite(v.cpu)) return;
    const cur = { cpu: v.cpu, at: Date.now() };
    cb({ ram: v.ram, cpu: prev ? cpuPercent(prev, cur, cores) : null }); prev = cur;
  };
  if (!Number.isInteger(pid) || pid <= 0) return () => {};
  if (platform === 'win32') {
    const ps = '$p=Get-Process -Id ' + pid + ' -ErrorAction Stop;while(-not $p.HasExited){$p.Refresh();Write-Output "$([long]$p.WorkingSet64) $([long]$p.TotalProcessorTime.TotalMilliseconds)";Start-Sleep -Milliseconds ' + every + '}';
    let buf = '';
    proc = spawn('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    proc.on('error', () => {});
    proc.stdout.on('data', b => { const l = (buf + b).split(/\r?\n/); buf = l.pop(); for (const x of l) { const [r, c] = x.trim().split(' '); if (c !== undefined) got({ ram: +r, cpu: +c }); } });
  } else {
    const tick = () => {
      if (platform === 'linux') { try { got(parseProc(fs.readFileSync('/proc/' + pid + '/stat', 'utf8'), fs.readFileSync('/proc/' + pid + '/statm', 'utf8'))); } catch {} return; }
      let out = ''; const p = spawn('ps', ['-o', 'rss=,time=', '-p', String(pid)], { stdio: ['ignore', 'pipe', 'ignore'] });
      p.on('error', () => {}); p.stdout.on('data', b => { out += b; }); p.on('close', () => got(parsePs(out)));
    };
    tick(); timer = setInterval(tick, every);
  }
  return () => { off = true; clearInterval(timer); if (proc) { try { proc.kill(); } catch {} } };
}

module.exports = { watch, cpuPercent, parseProc, parsePs };
