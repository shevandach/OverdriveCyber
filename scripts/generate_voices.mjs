import fs from 'node:fs';
import path from 'node:path';

// Usage (PowerShell):
//   $env:GEMINI_API_KEY="YOUR_KEY"
//   node scripts/generate_voices.mjs

const API_KEY = process.env.GEMINI_API_KEY;
if (!API_KEY) {
  console.error('Missing GEMINI_API_KEY. Set it first: $env:GEMINI_API_KEY="YOUR_KEY"');
  process.exit(1);
}

const VOICE = 'Elio';
const MODEL = 'gemini-3.8-flash-tts';
const OUT_DIR = path.resolve('public/audio');
const STYLE =
  'Crisp, calm, composed, and authoritative male futuristic tactical cockpit AI onboard a cyberpunk starfighter. ' +
  'Deep, confident mid-low register with subtle radio-comms clarity. Slight urgency on warnings, steady on confirmations. ' +
  'Medium-fast arcade pacing, concise military sci-fi delivery, short pause after "Warning.". No heavy robot distortion.';

const LINES = [
  ['vo_trans_2_3.wav', 'Entering bio reactor tunnel.'],
  ['vo_trans_3_4.wav', 'Reactor critical. Launching to rooftop.'],
  ['vo_boss_cybercity.wav', 'Warning. Omega threat detected. Centipede Titan.'],
  ['vo_boss_phase2.wav', 'Warning. Boss regenerated. Phase two sparky coils activated.'],
  ['vo_boss_phase3.wav', 'Warning. Final phase overdrive. Signal blackout detected.'],
  ['vo_orb_charge.wav', 'Warning. Energy sphere charging. Focus fire.'],
  ['vo_orb_clear.wav', 'Energy sphere neutralized.'],
  ['vo_critical_impact.wav', 'Critical impact.'],
  ['vo_blackout.wav', 'Vision obstructed. Spam the key to clear.'],
  ['vo_systems_restored.wav', 'Systems restored.'],
  ['vo_hull_repaired.wav', 'Hull repaired.'],
  ['vo_shield_boosted.wav', 'Shield boosted.'],
  ['vo_mini_emp.wav', 'Mini EMP and auto laser online.'],
  ['vo_victory.wav', 'EMP detonated. HIVE 9 signal terminated.'],
  ['vo_omega_zero.wav', 'Warning. Unknown signal detected beneath the tower. Protocol Omega Zero active.'],
  ['vo_boss_defeat.wav', 'Target neutralized. Reactor meltdown imminent.'],
  ['vo_mini_emp_detonate.wav', 'Mini EMP charged. Detonating.'],
  ['vo_mini_emp_1.wav', 'Mini EMP charge 1 of 3. Auto laser online.'],
  ['vo_mini_emp_2.wav', 'Mini EMP charge 2 of 3. Auto laser online.'],
  ['vo_arc2_intro.wav', 'Arc 2: Lembah Hutan Basah sector. Valkyrie X deploying.'],
  ['vo_arc2_boss.wav', 'Warning. Botanical apex detected. Venom Bloom.'],
  ['vo_arc3_intro.wav', 'Arc 3: Padang Pasir sector. Valkyrie X deploying.'],
  ['vo_arc3_boss.wav', 'Warning. Armored predator detected. Dune Scorpion.'],
  ['vo_arc4_intro.wav', 'Arc 4: Gletser Beku sector. Valkyrie X deploying.'],
  ['vo_arc4_boss.wav', 'Warning. Airborne apex detected. Frost Owl.'],
];

function wrapPcmAsWav(pcm, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const header = Buffer.alloc(44);
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function synthLine(filename, text) {
  const outPath = path.join(OUT_DIR, filename);
  if (fs.existsSync(outPath)) {
    console.log(`SKIP ${filename} (already exists)`);
    return;
  }

  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': API_KEY,
    },
    body: JSON.stringify({
      model: MODEL,
      input: text,
      response_modalities: ['audio'],
      generation_config: {
        speech_config: [{ voice: VOICE, language: 'en-US' }],
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`${filename} HTTP ${res.status}: ${errText.slice(0, 300)}`);
  }

  const data = await res.json();
  let audioBlock = null;
  for (const step of data.steps || []) {
    if (step.type === 'model_output') {
      for (const c of step.content || []) {
        if (c.type === 'audio' && c.data) {
          audioBlock = c;
          break;
        }
      }
    }
    if (audioBlock) break;
  }

  if (!audioBlock) {
    throw new Error(`${filename}: no audio content returned`);
  }

  const raw = Buffer.from(audioBlock.data, 'base64');
  const mime = String(audioBlock.mime_type || '').toLowerCase();
  const wav = raw.subarray(0, 4).toString('ascii') === 'RIFF' || mime.includes('wav')
    ? raw
    : wrapPcmAsWav(raw, audioBlock.sample_rate || 24000, audioBlock.channels || 1, 16);

  fs.writeFileSync(outPath, wav);
  console.log(`OK   ${filename} (${wav.length} bytes)`);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const [filename, text] of LINES) {
  const outPath = path.join(OUT_DIR, filename);
  const existed = fs.existsSync(outPath);
  await synthLine(filename, text);
  if (!existed) {
    // Respect Free Tier 3 req/min limit automatically
    await new Promise((r) => setTimeout(r, 22000));
  }
}
console.log('Done! Now run: npm.cmd run build');
