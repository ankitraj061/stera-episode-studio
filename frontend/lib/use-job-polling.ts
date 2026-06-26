"use client";

import { useEffect, useRef, useState } from "react";
import { api, Job } from "./api";

const POLL_INTERVAL_MS = 4000; // within the requested 3-5s window
const TERMINAL_STATES = new Set(["done", "failed"]);

/**
 * Polls GET /jobs/{id} every ~4s while the job is queued/running, and stops
 * automatically once it reaches a terminal state. This is the one place the
 * "watch jobs run without blocking the UI" requirement actually lives.
 */
export function useJobPolling(jobId: string | null | undefined, onSettled?: () => void) {
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!jobId) return;

    let cancelled = false;

    const poll = async () => {
      try {
        const result = await api.getJob(jobId);
        if (cancelled) return;
        setJob(result);
        setError(null);
        if (TERMINAL_STATES.has(result.status) && intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
          onSettled?.();
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to fetch job status");
      }
    };

    poll();
    intervalRef.current = setInterval(poll, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId]);

  return { job, error };
}
