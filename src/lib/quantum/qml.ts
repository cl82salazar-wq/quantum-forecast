/**
 * Quantum machine learning models for return signals (browser-native).
 *
 * 1) Angle-encoded ZZ feature map + fidelity quantum kernel
 * 2) Kernel ridge regression on next-horizon log-return
 * 3) Shallow variational circuit (RY–CZ–RY) expectation as classifier
 *
 * Educational implementations of common QML building blocks — not a live edge.
 */

export type QmlSample = {
  /** Feature vector (standardized) */
  x: number[];
  /** Label: forward log-return over horizon */
  y: number;
  /** Binary: y > 0 */
  up: number;
};

export type QmlResult = {
  model: "quantum_kernel_ridge" | "variational_classifier" | "ensemble";
  /** Predicted horizon log-return */
  predictedLogReturn: number;
  predictedReturn: number;
  /** P(up) from classifier */
  probUp: number;
  signal: "bullish" | "bearish" | "neutral";
  /** Walk-forward R² on held-out window */
  r2: number;
  /** Classification accuracy on held-out */
  accuracy: number;
  /** Kernel target alignment (train) */
  kernelAlignment: number;
  /** Train / test sizes */
  trainSize: number;
  testSize: number;
  /** Feature importances proxy (length of x) */
  featureNames: string[];
  featureWeights: number[];
  /** Last encoded Bloch-like expectations for viz */
  bloch: { feature: string; expectation: number }[];
  /** Reliability: how much a desk might weight this (0-1), never high */
  reliability: number;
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

/** Build lagged return / vol features from close series */
export function buildFeatures(
  closes: number[],
  horizon: number,
): QmlSample[] {
  const samples: QmlSample[] = [];
  const rets: number[] = [0];
  for (let i = 1; i < closes.length; i++) {
    rets.push(Math.log(closes[i]! / closes[i - 1]!));
  }

  const minI = 21;
  for (let i = minI; i + horizon < closes.length; i++) {
    const window = rets.slice(i - 20, i + 1);
    const r1 = rets[i]!;
    const r5 = Math.log(closes[i]! / closes[i - 5]!);
    const r10 = Math.log(closes[i]! / closes[i - 10]!);
    const r21 = Math.log(closes[i]! / closes[i - 21]!);
    const mean = window.reduce((a, b) => a + b, 0) / window.length;
    const vol =
      Math.sqrt(
        window.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, window.length - 1),
      ) * Math.sqrt(252);
    const mom = r21;
    const meanRev = -r5; // short-term reversion feature
    const y = Math.log(closes[i + horizon]! / closes[i]!);
    samples.push({
      x: [r1, r5, r10, mom, vol, meanRev],
      y,
      up: y > 0 ? 1 : 0,
    });
  }
  return samples;
}

const FEATURE_NAMES = ["r1", "r5", "r10", "mom21", "vol", "meanRev"];

function standardize(samples: QmlSample[]): {
  data: QmlSample[];
  mean: number[];
  std: number[];
} {
  if (samples.length === 0) {
    return { data: [], mean: [], std: [] };
  }
  const d = samples[0]!.x.length;
  const mean = new Array(d).fill(0);
  const std = new Array(d).fill(1);
  for (const s of samples) {
    for (let j = 0; j < d; j++) mean[j] += s.x[j]!;
  }
  for (let j = 0; j < d; j++) mean[j]! /= samples.length;
  for (const s of samples) {
    for (let j = 0; j < d; j++) {
      const z = s.x[j]! - mean[j]!;
      std[j] += z * z;
    }
  }
  for (let j = 0; j < d; j++) {
    std[j] = Math.sqrt(std[j]! / Math.max(1, samples.length - 1)) || 1;
  }
  const data = samples.map((s) => ({
    ...s,
    x: s.x.map((v, j) => (v - mean[j]!) / std[j]!),
  }));
  return { data, mean, std };
}

/**
 * Angle encoding: map features to qubit rotation angles.
 * ZZ feature map fidelity kernel (Havlicek et al. style, simplified):
 * K(x,x') = |∏_i cos((x_i - x'_i)/2) + phase ZZ terms|²
 */
export function quantumKernel(x: number[], z: number[]): number {
  const n = Math.min(x.length, z.length, 6);
  let re = 1;
  let im = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.tanh(x[i]!) * Math.PI;
    const b = Math.tanh(z[i]!) * Math.PI;
    // Single-qubit fidelity cos²((a-b)/2)
    const half = (a - b) / 2;
    const c = Math.cos(half);
    const s = Math.sin(half);
    // multiply complex (c + i*0) roughly; accumulate phase from ZZ
    const nr = re * c - im * 0;
    const ni = re * 0 + im * c;
    re = nr;
    im = ni;
    // ZZ phase interaction with neighbor
    if (i + 1 < n) {
      const zz =
        Math.tanh(x[i]!) * Math.tanh(x[i + 1]!) -
        Math.tanh(z[i]!) * Math.tanh(z[i + 1]!);
      const ph = zz * 0.35;
      const cr = Math.cos(ph);
      const sr = Math.sin(ph);
      const rr = re * cr - im * sr;
      const ii = re * sr + im * cr;
      re = rr;
      im = ii;
    }
    // Keep magnitude from product of cos
    const mag = Math.abs(c);
    re *= mag;
    im *= mag;
  }
  const k = re * re + im * im;
  // Numerical clamp
  return Math.min(1, Math.max(0, k));
}

/** Kernel ridge: α = (K + λI)^{-1} y  via Gaussian elimination */
function solveKernelRidge(
  K: number[][],
  y: number[],
  lambda: number,
): number[] {
  const n = y.length;
  const A = K.map((row, i) =>
    row.map((v, j) => v + (i === j ? lambda : 0)),
  );
  const b = y.slice();
  // Gaussian elimination
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(A[r]![col]!) > Math.abs(A[piv]![col]!)) piv = r;
    }
    if (Math.abs(A[piv]![col]!) < 1e-12) continue;
    if (piv !== col) {
      [A[col], A[piv]] = [A[piv]!, A[col]!];
      [b[col], b[piv]] = [b[piv]!, b[col]!];
    }
    const div = A[col]![col]!;
    for (let j = col; j < n; j++) A[col]![j]! /= div;
    b[col]! /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = A[r]![col]!;
      for (let j = col; j < n; j++) A[r]![j]! -= f * A[col]![j]!;
      b[r]! -= f * b[col]!;
    }
  }
  return b;
}

function predictKernel(
  alpha: number[],
  trainX: number[][],
  x: number[],
): number {
  let s = 0;
  for (let i = 0; i < alpha.length; i++) {
    s += alpha[i]! * quantumKernel(trainX[i]!, x);
  }
  return s;
}

/**
 * Shallow VQC: encode x with RY, entangle with CZ chain, parameterized RY,
 * measure ⟨Z⟩ on first "qubit" via classical simulation of 2-3 qubits.
 */
function vqcPredict(x: number[], theta: number[]): number {
  // Simulate 2 qubits statevector
  // |00⟩ start
  let a0 = 1,
    a1 = 0,
    a2 = 0,
    a3 = 0; // amplitudes for 00,01,10,11

  const applyRY = (
    qubit: 0 | 1,
    angle: number,
    s: [number, number, number, number],
  ): [number, number, number, number] => {
    const c = Math.cos(angle / 2);
    const si = Math.sin(angle / 2);
    const [b0, b1, b2, b3] = s;
    if (qubit === 0) {
      // act on bit0 (MSB in our 2-qubit ordering: 00,01,10,11 with q0q1)
      return [
        c * b0 - si * b2,
        c * b1 - si * b3,
        si * b0 + c * b2,
        si * b1 + c * b3,
      ];
    }
    return [
      c * b0 - si * b1,
      si * b0 + c * b1,
      c * b2 - si * b3,
      si * b2 + c * b3,
    ];
  };

  const applyCZ = (
    s: [number, number, number, number],
  ): [number, number, number, number] => {
    // CZ on both qubits: phase flip |11⟩
    return [s[0], s[1], s[2], -s[3]];
  };

  let state: [number, number, number, number] = [a0, a1, a2, a3];
  // encode first two features
  const e0 = Math.tanh(x[0] ?? 0) * Math.PI;
  const e1 = Math.tanh(x[1] ?? 0) * Math.PI;
  state = applyRY(0, e0, state);
  state = applyRY(1, e1, state);
  state = applyCZ(state);
  // variational layer
  state = applyRY(0, theta[0] ?? 0.3, state);
  state = applyRY(1, theta[1] ?? -0.2, state);
  state = applyCZ(state);
  state = applyRY(0, theta[2] ?? 0.1, state);

  // ⟨Z⟩ on qubit 0: P(0*) - P(1*)
  const p0 = state[0] * state[0] + state[1] * state[1];
  const p1 = state[2] * state[2] + state[3] * state[3];
  return p0 - p1; // in [-1,1]
}

function trainVqc(
  train: QmlSample[],
  seed: number,
): number[] {
  const rng = createRng(seed);
  let theta = [rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1];
  const lr = 0.08;
  const steps = 40;
  for (let step = 0; step < steps; step++) {
    const grads = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const eps = 0.12;
      const thPlus = theta.slice() as number[];
      const thMinus = theta.slice() as number[];
      thPlus[k]! += eps;
      thMinus[k]! -= eps;
      let lossP = 0;
      let lossM = 0;
      for (const s of train) {
        const yp = vqcPredict(s.x, thPlus);
        const ym = vqcPredict(s.x, thMinus);
        const t = s.up * 2 - 1; // ±1
        lossP += (yp - t) ** 2;
        lossM += (ym - t) ** 2;
      }
      grads[k] = (lossP - lossM) / (2 * eps * train.length);
    }
    theta = theta.map((t, i) => t - lr * grads[i]!) as number[];
  }
  return theta;
}

function r2Score(y: number[], yhat: number[]): number {
  const mean = y.reduce((a, b) => a + b, 0) / Math.max(1, y.length);
  let ssTot = 0;
  let ssRes = 0;
  for (let i = 0; i < y.length; i++) {
    ssTot += (y[i]! - mean) ** 2;
    ssRes += (y[i]! - yhat[i]!) ** 2;
  }
  if (ssTot < 1e-12) return 0;
  return 1 - ssRes / ssTot;
}

/**
 * Full QML pipeline on price history.
 * horizonDays: forward label horizon (aligned with forecast horizon, capped).
 */
export function runQuantumML(
  closes: number[],
  horizonDays: number,
  seed = 7,
): QmlResult {
  const horizon = Math.max(5, Math.min(horizonDays, 21));
  const raw = buildFeatures(closes, horizon);
  const empty: QmlResult = {
    model: "ensemble",
    predictedLogReturn: 0,
    predictedReturn: 0,
    probUp: 0.5,
    signal: "neutral",
    r2: 0,
    accuracy: 0.5,
    kernelAlignment: 0,
    trainSize: 0,
    testSize: 0,
    featureNames: FEATURE_NAMES,
    featureWeights: FEATURE_NAMES.map(() => 0),
    bloch: FEATURE_NAMES.map((f) => ({ feature: f, expectation: 0 })),
    reliability: 0.15,
  };
  if (raw.length < 40) return empty;

  const { data } = standardize(raw);
  const split = Math.floor(data.length * 0.75);
  const train = data.slice(0, split);
  const test = data.slice(split);
  // Subsample train for O(n²) kernel (keep last 80)
  const trainUse = train.slice(-80);
  const n = trainUse.length;

  const K: number[][] = Array.from({ length: n }, () => Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      const k = quantumKernel(trainUse[i]!.x, trainUse[j]!.x);
      K[i]![j] = k;
      K[j]![i] = k;
    }
  }

  const y = trainUse.map((s) => s.y);
  const alpha = solveKernelRidge(K, y, 0.15);
  const trainX = trainUse.map((s) => s.x);

  // Kernel-target alignment
  let num = 0;
  let denK = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      num += K[i]![j]! * y[i]! * y[j]!;
      denK += K[i]![j]! * K[i]![j]!;
      denY += y[i]! * y[i]! * y[j]! * y[j]!;
    }
  }
  const kernelAlignment =
    denK > 0 && denY > 0 ? num / Math.sqrt(denK * denY) : 0;

  // Test predictions
  const yhatTest = test.map((s) => predictKernel(alpha, trainX, s.x));
  const yTest = test.map((s) => s.y);
  const r2 = Math.max(-1, Math.min(1, r2Score(yTest, yhatTest)));

  // VQC classifier
  const theta = trainVqc(trainUse, seed);
  let correct = 0;
  for (const s of test) {
    const z = vqcPredict(s.x, theta);
    const pred = z > 0 ? 1 : 0;
    if (pred === s.up) correct++;
  }
  const accuracy = test.length ? correct / test.length : 0.5;

  // Latest point prediction (use last available features — last sample in data)
  const latest = data[data.length - 1]!;
  const predLog = predictKernel(alpha, trainX, latest.x);
  const vqcZ = vqcPredict(latest.x, theta);
  const probUp = 0.5 + 0.5 * Math.tanh(vqcZ);

  // Ensemble: blend kernel return with classifier direction
  const ensLog = 0.7 * predLog + 0.3 * (2 * probUp - 1) * Math.abs(predLog || 0.01);
  const predictedReturn = Math.exp(ensLog) - 1;

  let signal: QmlResult["signal"] = "neutral";
  if (predictedReturn > 0.01 && probUp > 0.55) signal = "bullish";
  else if (predictedReturn < -0.01 && probUp < 0.45) signal = "bearish";

  // Feature weights: average |α_i * x_ij| contribution proxy
  const featureWeights = FEATURE_NAMES.map((_, j) => {
    let w = 0;
    for (let i = 0; i < n; i++) {
      w += Math.abs(alpha[i]! * trainUse[i]!.x[j]!);
    }
    return w / n;
  });
  const wSum = featureWeights.reduce((a, b) => a + b, 0) || 1;
  const fw = featureWeights.map((w) => w / wSum);

  const bloch = FEATURE_NAMES.map((f, j) => ({
    feature: f,
    expectation: Math.tanh(latest.x[j] ?? 0),
  }));

  // Reliability: modest even when metrics look good (desk humility)
  const reliability = Math.min(
    0.55,
    Math.max(
      0.12,
      0.2 +
        0.15 * Math.max(0, r2) +
        0.2 * Math.max(0, accuracy - 0.5) * 2 +
        0.1 * Math.abs(kernelAlignment),
    ),
  );

  return {
    model: "ensemble",
    predictedLogReturn: ensLog,
    predictedReturn,
    probUp,
    signal,
    r2,
    accuracy,
    kernelAlignment,
    trainSize: n,
    testSize: test.length,
    featureNames: FEATURE_NAMES,
    featureWeights: fw,
    bloch,
    reliability,
  };
}
