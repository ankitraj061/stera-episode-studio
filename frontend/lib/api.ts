const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem("stera_token");
}

export function setToken(token: string | null) {
  if (typeof window === "undefined") return;
  if (token) window.localStorage.setItem("stera_token", token);
  else window.localStorage.removeItem("stera_token");
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const res = await fetch(`${API_URL}${path}`, { ...options, headers });

  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = body.detail || detail;
    } catch {
      // response had no JSON body
    }
    throw new ApiError(res.status, detail);
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export type RecordingStatus = "discovered" | "invalid" | "processed";
export type JobStatus = "queued" | "running" | "done" | "failed";

export interface Recording {
  id: string;
  filename: string;
  size_bytes: number;
  status: RecordingStatus;
  duration_sec: number | null;
  topic_counts: Record<string, number> | null;
  invalid_reason: string | null;
}

export interface Job {
  id: string;
  recording_id: string;
  status: JobStatus;
  progress_pct: number;
  stage: string | null;
  error_message: string | null;
}

export interface EpisodeResult {
  id: string;
  episode_dir: string;
  video_path: string | null;
  report_path: string | null;
  health_score: number | null;
  manifest: Record<string, unknown> | null;
}

export interface RecordingDetail extends Recording {
  latest_job: Job | null;
  episode_result: EpisodeResult | null;
}

export const api = {
  signup: (email: string, password: string) =>
    request<{ access_token: string }>("/auth/signup", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  login: (email: string, password: string) =>
    request<{ access_token: string }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  scanRecordings: () => request<Recording[]>("/recordings/scan", { method: "POST" }),
  listRecordings: () => request<Recording[]>("/recordings"),
  getRecording: (id: string) => request<RecordingDetail>(`/recordings/${id}`),
  processRecording: (id: string, force = false) =>
    request<Job>(`/recordings/${id}/process${force ? "?force=true" : ""}`, { method: "POST" }),
  getJob: (id: string) => request<Job>(`/jobs/${id}`),
  episodeVideoUrl: (episodeId: string) => `${API_URL}/episodes/${episodeId}/video`,
  episodeReportUrl: (episodeId: string) => `${API_URL}/episodes/${episodeId}/report`,
};

export function authedAssetUrl(url: string): string {
  const token = getToken();
  return token ? `${url}?token=${encodeURIComponent(token)}` : url;
}
