export interface CheckOptions {
  /** Run the in-browser AI model (default true). False = metadata + pixels only, no ~23 MB download. */
  useModel?: boolean;
  /** Model download/load progress. phase: "download" | "cached" | "loading" | "running". */
  onProgress?: (p: { phase: string; percent: number }) => void;
  /** Also return noise/spectrum map data URLs and terrain data. */
  includeMaps?: boolean;
  /** Self-host the model file instead of fetching it from Hugging Face. */
  modelUrl?: string;
  /** Self-host onnxruntime-web WASM files instead of the jsDelivr CDN. */
  wasmPaths?: string;
}

export interface Check {
  state: "flag" | "ok" | "info";
  title: string;
  plain: string;
  /** Score weight this check contributed (can be negative). */
  w: number;
}

export type VerdictId = "real" | "possibly-real" | "unclear" | "possibly-ai" | "ai";

export interface CheckResult {
  /** 0-100, higher = more likely AI-generated. */
  score: number;
  verdict: VerdictId;
  verdictLabel: string;
  verdictText: string;
  confidence: "Low" | "Medium" | "High";
  next: string;
  checks: Check[];
  facts: { name?: string; type: string; size: number; w?: number; h?: number; d?: number };
  isVideo: boolean;
  model: null | {
    /** Model probability the file is AI-generated, 0-1. */
    pAi: number;
    screenshot: boolean;
    crops: Array<{ name: string; p: number }>;
    model: string;
  };
  /** True if the model could not load; verdict then uses metadata + pixels only. */
  modelError: boolean;
  pixels: null | {
    sigma: number;
    cv: number;
    peaks: number;
    maxZ: number;
    frames?: number;
    tcv?: number;
    elaRatio: number | null;
    maps?: { noise: string; spectrum: string };
    terrain?: { h: Float32Array; c: Uint8Array };
  };
}

export declare function checkPhoto(file: File | Blob, options?: CheckOptions): Promise<CheckResult>;
export declare const checkVideo: typeof checkPhoto;
export declare const checkFile: typeof checkPhoto;
export declare function releaseModel(): Promise<void>;

export declare const LEVELS: Array<{ id: VerdictId; label: string; text: string }>;
export declare function buildReport(meta: any, px: any, isVideo: boolean, model?: any): any;
export declare function analyzeFile(file: File | Blob): Promise<any>;
export declare function analyzeGray(gray: Float32Array): {
  sigma: number; cv: number; peaks: number; maxZ: number;
  res: Float32Array; spec: Float32Array;
};

export default checkPhoto;
