#!/usr/bin/env node
/**
 * Converte um vídeo em HLS com várias qualidades (streaming adaptativo) + poster.
 *
 *   node scripts/video-hls.mjs <arquivo.mp4> <lp> <nome>
 *   ex.: node scripts/video-hls.mjs ~/Downloads/video.mp4 terminal-btg apresentacao
 *
 * Saída: public/assets/lp/<lp>/video/<nome>/
 *   master.m3u8          → manifesto que o player lê (escolhe a qualidade sozinho)
 *   v0..vN/index.m3u8    → uma playlist por qualidade, segmentos .ts de 4 s
 *   poster.webp          → quadro de capa
 * Requer FFmpeg no PATH. Funciona para vídeo vertical ou horizontal (a escada segue o lado menor).
 * Ao trocar o vídeo, use um <nome> novo: /assets/ tem cache longo (nginx e CDN).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [input, lp, name] = process.argv.slice(2);
if (!input || !lp || !name) {
  console.error('Uso: node scripts/video-hls.mjs <arquivo.mp4> <lp> <nome>');
  process.exit(1);
}
if (!existsSync(input)) { console.error(`Arquivo não encontrado: ${input}`); process.exit(1); }

const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', input]).toString());
const v = probe.streams.find((s) => s.codec_type === 'video');
const hasAudio = probe.streams.some((s) => s.codec_type === 'audio');
const portrait = v.height > v.width;
const short = Math.min(v.width, v.height);

// Escada de qualidades (lado menor → bitrate de vídeo). Só entra o que o original comporta.
const LADDER = [
  { short: 1080, bitrate: 4500 },
  { short: 720, bitrate: 2500 },
  { short: 480, bitrate: 1200 },
  { short: 360, bitrate: 700 },
].filter((r) => r.short <= short);
if (!LADDER.length) LADDER.push({ short: short - (short % 2), bitrate: 700 });

const out = resolve('public/assets/lp', lp, 'video', name);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const SEG = 4; // segundos por segmento
const src = resolve(input);
const args = ['-y', '-v', 'error', '-stats', '-i', src];
const split = LADDER.map((_, i) => `[s${i}]`).join('');
const filters = [`[0:v]split=${LADDER.length}${split}`];
LADDER.forEach((r, i) => {
  const scale = portrait ? `${r.short}:-2` : `-2:${r.short}`;
  filters.push(`[s${i}]scale=${scale}:flags=lanczos,format=yuv420p[o${i}]`);
});
args.push('-filter_complex', filters.join(';'));

LADDER.forEach((r, i) => {
  args.push('-map', `[o${i}]`);
  if (hasAudio) args.push('-map', '0:a:0');
  args.push(
    `-c:v:${i}`, 'libx264', `-profile:v:${i}`, 'high', `-preset:v:${i}`, 'slow',
    `-b:v:${i}`, `${r.bitrate}k`, `-maxrate:v:${i}`, `${Math.round(r.bitrate * 1.07)}k`, `-bufsize:v:${i}`, `${r.bitrate * 1.5}k`,
  );
  if (hasAudio) args.push(`-c:a:${i}`, 'aac', `-b:a:${i}`, r.short >= 720 ? '128k' : '96k', `-ac:a:${i}`, '2');
});
args.push(
  // keyframes alinhados em todas as qualidades → troca de qualidade sem travar
  '-force_key_frames', `expr:gte(t,n_forced*${SEG})`, '-sc_threshold', '0',
  '-f', 'hls', '-hls_time', String(SEG), '-hls_playlist_type', 'vod', '-hls_flags', 'independent_segments',
  '-hls_segment_type', 'mpegts',
  '-hls_segment_filename', 'v%v/seg_%03d.ts',
  '-master_pl_name', 'master.m3u8',
  '-var_stream_map', LADDER.map((_, i) => (hasAudio ? `v:${i},a:${i}` : `v:${i}`)).join(' '),
  'v%v/index.m3u8',
);

console.log(`HLS: ${LADDER.map((r) => `${r.short}p@${r.bitrate}k`).join(', ')} → ${out}`);
// roda dentro da pasta de saída: caminhos relativos com / no manifesto (no Windows sairia \)
execFileSync('ffmpeg', args, { stdio: 'inherit', cwd: out });

// Poster (quadro aos 1,5 s), largura do lado menor de 720
const posterScale = portrait ? '720:-2' : '-2:720';
execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', '1.5', '-i', src, '-frames:v', '1', '-vf', `scale=${posterScale}`, '-c:v', 'libwebp', '-quality', '78', join(out, 'poster.webp')], { stdio: 'inherit' });
console.log('Pronto.');
