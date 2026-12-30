import type { EngineOptions } from './index.js'

/** Numerical overrides are available only in the experimental package. */
export interface WorkerEngineOptions extends EngineOptions {
  robustOrientation?: never
  robustArea?: never
  robustIntersection?: never
  robustGrid?: never
}
export interface OverlayOptions { robustOverlay?: never }
