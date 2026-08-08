/**
 * Decoherence diagnostics for quantum-inspired market densities.
 *
 * Models environmental coupling as a Lindblad-style damping of off-diagonal
 * coherences in a coarse-grained "price-bin" density matrix.
 *
 * Modes:
 * - phase_damping: pure dephasing (γ_φ) — destroys interference, keeps populations
 * - amplitude_damping: energy exchange with bath (γ_a) — pulls toward equilibrium
 * - depolarizing: mixes toward maximally mixed state
 * - market_noise: hybrid used for trading desks — dephasing ∝ vol × liquidity proxy
 */

import type { Complex } from "./engine";

export type DecoherenceMode =
  | "phase_damping"
  | "amplitude_damping"
  | "depolarizing"
  | "market_noise";

export type DecoherenceParams = {
  /** Overall strength [0,1] mapped to rates */
  strength: number;
  mode: DecoherenceMode;
  /** Annualized vol — scales market_noise coupling */
  sigma: number;
  /** Horizon in years */
  T: number;
  /** Optional environment temperature proxy [0.2, 2] */
  temperature?: number;
};

export type DensityMatrixSnapshot = {
  /** Diagonal populations (normalized) */
  populations: number[];
  /** Mean off-diagonal |ρ_ij| (coherence mass) */
  meanCoherence: number;
  /** Purity Tr(ρ²) ∈ [1/n, 1] */
  purity: number;
  /** von Neumann entropy approx via diagonal + coherence penalty */
  entropy: number;
  /** Effective decoherence time T2 proxy (years) */
  t2: number;
  /** Rate γ used */
  gamma: number;
};

export type DecoherenceTimelinePoint = {
  t: number;
  purity: number;
  coherence: number;
  classicalWeight: number;
};

function cAbs2(z: Complex): number {
  return z.re * z.re + z.im * z.im;
}

function rateFromParams(p: DecoherenceParams): number {
  const s = Math.min(1, Math.max(0, p.strength));
  const temp = p.temperature ?? 1;
  switch (p.mode) {
    case "phase_damping":
      return 0.5 + 4.5 * s;
    case "amplitude_damping":
      return 0.3 + 3.5 * s * temp;
    case "depolarizing":
      return 0.4 + 4 * s;
    case "market_noise":
      // Higher vol → faster decoherence of path interference (realistic desk intuition)
      return 0.6 + 3 * s + 2.5 * Math.min(1, p.sigma / 0.4);
    default:
      return s * 4;
  }
}

/**
 * Build a low-rank density matrix in price-bin basis from complex amplitudes.
 * ρ_ij = A_i A_j* / norm  (then apply decoherence channel).
 * For n bins this is O(n²); keep n modest (≤ 48).
 */
export function applyDecoherenceChannel(
  binAmplitudes: Complex[],
  binPopulationsClassical: number[],
  params: DecoherenceParams,
): {
  quantumPopulations: number[];
  snapshot: DensityMatrixSnapshot;
  timeline: DecoherenceTimelinePoint[];
} {
  const n = binAmplitudes.length;
  const gamma = rateFromParams(params);
  const T = Math.max(params.T, 1e-6);
  const damp = Math.exp(-gamma * T); // off-diagonal survival
  const temp = params.temperature ?? 1;

  // Normalize amplitudes into a pure state |ψ⟩ then ρ = |ψ⟩⟨ψ|
  let norm = 0;
  for (const a of binAmplitudes) norm += cAbs2(a);
  norm = Math.sqrt(Math.max(norm, 1e-18));

  const psi: Complex[] = binAmplitudes.map((a) => ({
    re: a.re / norm,
    im: a.im / norm,
  }));

  // Populations after channel
  const pops = new Float64Array(n);
  let meanCoh = 0;
  let cohCount = 0;
  let purity = 0;

  // Diagonal: mode-dependent
  const purePops = psi.map((a) => cAbs2(a));
  const classical = binPopulationsClassical.slice();
  const cSum = classical.reduce((s, x) => s + x, 0) || 1;
  for (let i = 0; i < n; i++) classical[i] = classical[i]! / cSum;

  // Thermal equilibrium proxy = classical histogram (market "bath")
  const eq = classical;

  for (let i = 0; i < n; i++) {
    let p = purePops[i]!;
    if (params.mode === "amplitude_damping") {
      // Relax diagonal toward equilibrium
      const mix = 1 - Math.exp(-gamma * T * 0.7);
      p = (1 - mix) * p + mix * eq[i]!;
    } else if (params.mode === "depolarizing") {
      const mix = 1 - Math.exp(-gamma * T);
      p = (1 - mix) * p + mix / n;
    } else if (params.mode === "market_noise") {
      const mix = 1 - Math.exp(-gamma * T * 0.5);
      p = (1 - mix) * p + mix * ((1 - 0.3 * params.strength) * purePops[i]! + 0.3 * params.strength * eq[i]!);
    }
    // phase_damping: populations unchanged from pure
    pops[i] = p;
  }

  // Renormalize populations
  let pSum = 0;
  for (let i = 0; i < n; i++) pSum += pops[i]!;
  if (pSum <= 0) pSum = 1;
  for (let i = 0; i < n; i++) pops[i]! /= pSum;

  // Coherences: ρ_ij = damp * ψ_i ψ_j*  (phase damping kernel)
  // purity = Σ_i p_i² + Σ_{i≠j} |ρ_ij|²
  for (let i = 0; i < n; i++) {
    purity += pops[i]! * pops[i]!;
  }
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const re = psi[i]!.re * psi[j]!.re + psi[i]!.im * psi[j]!.im;
      const im = psi[i]!.im * psi[j]!.re - psi[i]!.re * psi[j]!.im;
      let coh2 = (re * re + im * im) * damp * damp;

      if (params.mode === "depolarizing") {
        coh2 *= Math.exp(-gamma * T);
      } else if (params.mode === "amplitude_damping") {
        coh2 *= Math.exp(-gamma * T * 0.5 * temp);
      } else if (params.mode === "market_noise") {
        coh2 *= Math.exp(-gamma * T * (0.8 + 0.5 * params.sigma));
      }

      purity += coh2;
      meanCoh += Math.sqrt(Math.max(coh2, 0));
      cohCount++;
    }
  }
  meanCoh = cohCount ? meanCoh / cohCount : 0;
  purity = Math.min(1, Math.max(1 / n, purity));

  // Entropy approx from populations (diagonal approximation)
  let entropy = 0;
  for (let i = 0; i < n; i++) {
    const p = pops[i]!;
    if (p > 1e-15) entropy -= p * Math.log(p);
  }
  // Coherence reduces entropy slightly
  entropy = Math.max(0, entropy * (1 - 0.15 * meanCoh));

  const t2 = 1 / Math.max(gamma, 1e-6);

  // Timeline of purity vs time fraction of horizon
  const timeline: DecoherenceTimelinePoint[] = [];
  for (let k = 0; k <= 20; k++) {
    const frac = k / 20;
    const t = frac * T;
    const d = Math.exp(-gamma * t);
    // Approximate purity decay for pure → mixed
    const pure0 = 1;
    const mixed = 1 / n;
    const pur = mixed + (pure0 - mixed) * d * d;
    const coh = d;
    const classicalWeight = 1 - d;
    timeline.push({
      t: frac,
      purity: pur,
      coherence: coh,
      classicalWeight,
    });
  }

  return {
    quantumPopulations: Array.from(pops),
    snapshot: {
      populations: Array.from(pops),
      meanCoherence: meanCoh,
      purity,
      entropy,
      t2,
      gamma,
    },
    timeline,
  };
}

export const DECOHERENCE_MODES: {
  id: DecoherenceMode;
  label: string;
  blurb: string;
}[] = [
  {
    id: "phase_damping",
    label: "Phase damping",
    blurb: "Destroys interference; populations stay pure-state like",
  },
  {
    id: "amplitude_damping",
    label: "Amplitude damping",
    blurb: "Relaxes toward market bath (classical histogram)",
  },
  {
    id: "depolarizing",
    label: "Depolarizing",
    blurb: "Mixes toward uniform noise — stress-test case",
  },
  {
    id: "market_noise",
    label: "Market noise",
    blurb: "Vol-scaled dephasing + partial classical mix (desk default)",
  },
];
