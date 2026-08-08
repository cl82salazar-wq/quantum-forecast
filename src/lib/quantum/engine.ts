/**
 * Quantum-inspired stock path engine.
 *
 * Combines geometric Brownian motion with a Feynman-style path integral:
 * each classical path receives a complex amplitude exp(i S / ħ_eff).
 * Decoherence channels (Lindblad-inspired) reshape the terminal density.
 *
 * Educational / research-style model — not financial advice.
 */

import {
  applyDecoherenceChannel,
  type DecoherenceMode,
  type DecoherenceTimelinePoint,
  type DensityMatrixSnapshot,
} from "./decoherence";

export type Complex = { re: number; im: number };

export type MarketParams = {
  mu: number;
  sigma: number;
  days: number;
  paths: number;
  hbar: number;
  /** Overall decoherence strength [0..1] */
  decoherence: number;
  decoherenceMode: DecoherenceMode;
  seed: number;
  spot: number;
};

export type PathResult = {
  series: Float64Array;
  terminal: number;
  action: number;
  amplitude: Complex;
  weight: number;
};

export type DensityBin = {
  price: number;
  classical: number;
  quantum: number;
  pureQuantum: number;
};

export type ForecastResult = {
  paths: PathResult[];
  density: DensityBin[];
  classicalMean: number;
  quantumMean: number;
  classicalMedian: number;
  quantumMedian: number;
  p10: number;
  p50: number;
  p90: number;
  quantumP10: number;
  quantumP50: number;
  quantumP90: number;
  expectedReturnClassical: number;
  expectedReturnQuantum: number;
  confidence: number;
  signal: "bullish" | "bearish" | "neutral";
  interferenceStrength: number;
  wavePacket: { logPrice: number; amplitude: number }[];
  decoherence: DensityMatrixSnapshot;
  decoherenceTimeline: DecoherenceTimelinePoint[];
  decoherenceMode: DecoherenceMode;
};

function createRng(seed: number) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rng: () => number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function cAdd(a: Complex, b: Complex): Complex {
  return { re: a.re + b.re, im: a.im + b.im };
}

function cAbs2(z: Complex): number {
  return z.re * z.re + z.im * z.im;
}

function pathAction(
  logSeries: Float64Array,
  mu: number,
  sigma: number,
  dt: number,
): number {
  let S = 0;
  const invVar = 1 / (sigma * sigma);
  for (let i = 1; i < logSeries.length; i++) {
    const dx = logSeries[i]! - logSeries[i - 1]!;
    const vel = dx / dt;
    const kinetic = 0.5 * invVar * (vel - (mu - 0.5 * sigma * sigma)) ** 2;
    const potential = 0.15 * (logSeries[i]! - logSeries[0]!) ** 2;
    S += (kinetic + potential) * dt;
  }
  return S;
}

function amplitudeFromAction(S: number, hbar: number): Complex {
  const phase = S / Math.max(hbar, 1e-9);
  const damp = Math.exp(-0.02 * Math.abs(S));
  return { re: damp * Math.cos(phase), im: damp * Math.sin(phase) };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo]!;
  const w = idx - lo;
  return sorted[lo]! * (1 - w) + sorted[hi]! * w;
}

function weightedPercentile(
  values: number[],
  weights: number[],
  p: number,
): number {
  const pairs = values
    .map((v, i) => ({ v, w: weights[i]! }))
    .sort((a, b) => a.v - b.v);
  const total = pairs.reduce((s, x) => s + x.w, 0);
  if (total <= 0) return percentile(values.slice().sort((a, b) => a - b), p);
  let acc = 0;
  const target = p * total;
  for (const { v, w } of pairs) {
    acc += w;
    if (acc >= target) return v;
  }
  return pairs[pairs.length - 1]!.v;
}

export function schrodingerWavePacket(
  spot: number,
  mu: number,
  sigma: number,
  days: number,
  hbar: number,
  points = 120,
): { logPrice: number; amplitude: number }[] {
  const T = days / 252;
  const x0 = Math.log(spot);
  const drift = (mu - 0.5 * sigma * sigma) * T;
  const sigmaX = Math.max(sigma * Math.sqrt(T) * (0.5 + hbar), 1e-6);
  const center = x0 + drift;
  const half = 4 * sigmaX;
  const out: { logPrice: number; amplitude: number }[] = [];
  for (let i = 0; i < points; i++) {
    const x = center - half + (2 * half * i) / (points - 1);
    const z = (x - center) / sigmaX;
    const density = Math.exp(-0.5 * z * z) / (sigmaX * Math.sqrt(2 * Math.PI));
    out.push({ logPrice: x, amplitude: Math.sqrt(density) });
  }
  return out;
}

export function runQuantumForecast(params: MarketParams): ForecastResult {
  const {
    mu,
    sigma,
    days,
    paths: nPaths,
    hbar,
    decoherence,
    decoherenceMode,
    seed,
    spot,
  } = params;

  const rng = createRng(seed);
  const dt = 1 / 252;
  const pathResults: PathResult[] = [];

  for (let p = 0; p < nPaths; p++) {
    const series = new Float64Array(days + 1);
    const logSeries = new Float64Array(days + 1);
    series[0] = spot;
    logSeries[0] = Math.log(spot);
    for (let t = 1; t <= days; t++) {
      const z = normal(rng);
      const ret =
        (mu - 0.5 * sigma * sigma) * dt + sigma * Math.sqrt(dt) * z;
      logSeries[t] = logSeries[t - 1]! + ret;
      series[t] = Math.exp(logSeries[t]!);
    }
    const action = pathAction(logSeries, mu, sigma, dt);
    const amp = amplitudeFromAction(action, hbar);
    pathResults.push({
      series,
      terminal: series[days]!,
      action,
      amplitude: amp,
      weight: 1,
    });
  }

  const terminals = pathResults.map((p) => p.terminal);
  const minP = Math.min(...terminals);
  const maxP = Math.max(...terminals);
  const nBins = 40;
  const binW = (maxP - minP) / nBins || 1;

  type BinAcc = { classical: number; amp: Complex };
  const bins: BinAcc[] = Array.from({ length: nBins }, () => ({
    classical: 0,
    amp: { re: 0, im: 0 },
  }));

  for (const pr of pathResults) {
    let bi = Math.floor((pr.terminal - minP) / binW);
    if (bi < 0) bi = 0;
    if (bi >= nBins) bi = nBins - 1;
    bins[bi]!.classical += 1;
    bins[bi]!.amp = cAdd(bins[bi]!.amp, pr.amplitude);
  }

  const classicalSum = pathResults.length || 1;
  const classicalPops = bins.map((b) => b.classical / classicalSum);
  const binAmps = bins.map((b) => b.amp);

  // Pure coherent quantum density |Σ A|²
  let pureRaw = bins.map((b) => cAbs2(b.amp));
  let pureSum = pureRaw.reduce((a, b) => a + b, 0) || 1;
  pureRaw = pureRaw.map((v) => v / pureSum);

  const T = days / 252;
  const decohered = applyDecoherenceChannel(binAmps, classicalPops, {
    strength: decoherence,
    mode: decoherenceMode,
    sigma,
    T,
    temperature: 1,
  });

  const qPops = decohered.quantumPopulations;

  const density: DensityBin[] = bins.map((b, i) => ({
    price: minP + (i + 0.5) * binW,
    classical: classicalPops[i]!,
    quantum: qPops[i]!,
    pureQuantum: pureRaw[i]!,
  }));

  for (const pr of pathResults) {
    let bi = Math.floor((pr.terminal - minP) / binW);
    if (bi < 0) bi = 0;
    if (bi >= nBins) bi = nBins - 1;
    pr.weight = Math.max(qPops[bi]!, 1e-12);
  }
  const wSum = pathResults.reduce((s, p) => s + p.weight, 0);
  for (const pr of pathResults) pr.weight /= wSum;

  const sorted = terminals.slice().sort((a, b) => a - b);
  const classicalMean = terminals.reduce((a, b) => a + b, 0) / terminals.length;
  const quantumMean = pathResults.reduce(
    (s, p) => s + p.terminal * p.weight,
    0,
  );

  const classicalMedian = percentile(sorted, 0.5);
  const weights = pathResults.map((p) => p.weight);
  const quantumMedian = weightedPercentile(terminals, weights, 0.5);

  const p10 = percentile(sorted, 0.1);
  const p50 = percentile(sorted, 0.5);
  const p90 = percentile(sorted, 0.9);
  const quantumP10 = weightedPercentile(terminals, weights, 0.1);
  const quantumP50 = weightedPercentile(terminals, weights, 0.5);
  const quantumP90 = weightedPercentile(terminals, weights, 0.9);

  const expectedReturnClassical = classicalMean / spot - 1;
  const expectedReturnQuantum = quantumMean / spot - 1;

  let interferenceStrength = 0;
  for (let i = 0; i < density.length; i++) {
    interferenceStrength += Math.abs(
      density[i]!.pureQuantum - density[i]!.classical,
    );
  }
  interferenceStrength = Math.min(1, interferenceStrength / 2);

  // Confidence: purity + agreement + band width — capped for honesty
  const classicalWidth = (p90 - p10) / spot;
  const quantumWidth = (quantumP90 - quantumP10) / spot;
  const widthScore = Math.max(
    0,
    1 - quantumWidth / Math.max(classicalWidth, 1e-6),
  );
  const agree =
    Math.sign(expectedReturnClassical) === Math.sign(expectedReturnQuantum)
      ? 1
      : 0.35;
  const purityScore = decohered.snapshot.purity;
  const confidence = Math.min(
    0.72,
    Math.max(
      0.12,
      0.25 * widthScore +
        0.3 * agree +
        0.25 * purityScore +
        0.2 * (1 - decoherence * 0.6),
    ),
  );

  let signal: ForecastResult["signal"] = "neutral";
  const thr = Math.max(0.012, 0.5 * sigma * Math.sqrt(T));
  if (expectedReturnQuantum > thr && confidence > 0.35) signal = "bullish";
  else if (expectedReturnQuantum < -thr && confidence > 0.35)
    signal = "bearish";

  const wavePacket = schrodingerWavePacket(spot, mu, sigma, days, hbar);

  return {
    paths: pathResults,
    density,
    classicalMean,
    quantumMean,
    classicalMedian,
    quantumMedian,
    p10,
    p50,
    p90,
    quantumP10,
    quantumP50,
    quantumP90,
    expectedReturnClassical,
    expectedReturnQuantum,
    confidence,
    signal,
    interferenceStrength,
    wavePacket,
    decoherence: decohered.snapshot,
    decoherenceTimeline: decohered.timeline,
    decoherenceMode,
  };
}

export function samplePathsForChart(
  paths: PathResult[],
  count = 40,
): { t: number; price: number; id: number }[][] {
  const step = Math.max(1, Math.floor(paths.length / count));
  const out: { t: number; price: number; id: number }[][] = [];
  for (let i = 0; i < paths.length; i += step) {
    if (out.length >= count) break;
    const p = paths[i]!;
    const series: { t: number; price: number; id: number }[] = [];
    for (let t = 0; t < p.series.length; t++) {
      series.push({ t, price: p.series[t]!, id: out.length });
    }
    out.push(series);
  }
  return out;
}

/** Blend path-integral + QML into a desk-style consensus */
export function consensusSignal(
  pathSignal: ForecastResult["signal"],
  pathRet: number,
  pathConf: number,
  qmlSignal: "bullish" | "bearish" | "neutral",
  qmlRet: number,
  qmlReliability: number,
): {
  signal: "bullish" | "bearish" | "neutral";
  score: number;
  label: string;
} {
  const map = { bullish: 1, neutral: 0, bearish: -1 };
  const score =
    map[pathSignal] * pathConf * 0.55 +
    map[qmlSignal] * qmlReliability * 0.45 +
    Math.sign(pathRet) * Math.min(0.2, Math.abs(pathRet) * 2) * 0.15 +
    Math.sign(qmlRet) * Math.min(0.2, Math.abs(qmlRet) * 2) * 0.1;

  let signal: "bullish" | "bearish" | "neutral" = "neutral";
  if (score > 0.18) signal = "bullish";
  else if (score < -0.18) signal = "bearish";

  const label =
    signal === "bullish"
      ? "Lean long bias (models agree modestly)"
      : signal === "bearish"
        ? "Lean short / hedge bias (models agree modestly)"
        : "No edge — stay flat / hedge";

  return { signal, score, label };
}
