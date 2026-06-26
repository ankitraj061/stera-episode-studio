"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  PlayCircle,
  FileText,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Activity,
  HeartPulse,
  Clock,
  HardDrive,
  Radio,
} from "lucide-react";
import { api, authedAssetUrl, RecordingDetail, ApiError } from "@/lib/api";
import { useRequireAuth } from "@/lib/use-require-auth";
import { useJobPolling } from "@/lib/use-job-polling";
import { formatBytes, formatDuration } from "@/lib/format";
import { Badge, Button, Card, ProgressBar } from "@/components/ui";

const ACTIVE_STATES = new Set(["queued", "running"]);

export default function RecordingDetailPage() {
  const { ready } = useRequireAuth();
  const params = useParams<{ id: string }>();
  const router = useRouter();

  const [recording, setRecording] = useState<RecordingDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [showReport, setShowReport] = useState(false);

  const load = useCallback(async () => {
    try {
      const detail = await api.getRecording(params.id);
      setRecording(detail);
      if (detail.latest_job && ACTIVE_STATES.has(detail.latest_job.status)) {
        setActiveJobId(detail.latest_job.id);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load recording");
    }
  }, [params.id]);

  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  const { job: polledJob } = useJobPolling(activeJobId, load);
  const job = polledJob ?? recording?.latest_job ?? null;

  const onProcess = async (force = false) => {
    setStarting(true);
    setError(null);
    try {
      const newJob = await api.processRecording(params.id, force);
      setActiveJobId(newJob.id);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to start processing");
    } finally {
      setStarting(false);
    }
  };

  if (!ready || !recording) {
    return error ? <ErrorCard error={error} /> : <SkeletonDetail />;
  }

  const isInvalid = recording.status === "invalid";
  const isActive = job && ACTIVE_STATES.has(job.status);
  const episode = recording.episode_result;

  return (
    <div>
      <button
        onClick={() => router.push("/recordings")}
        className="mb-6 flex items-center gap-1.5 text-sm text-gray-400 hover:text-gray-200"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to recordings
      </button>

      <div className="mb-8 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">{recording.filename}</h1>
          <div className="mt-2 flex items-center gap-2">
            <Badge status={recording.status} />
            {job && !isActive && <Badge status={job.status} />}
          </div>
        </div>
        {!isInvalid && !isActive && (
          <Button onClick={() => onProcess(!!episode)} loading={starting}>
            <PlayCircle className="h-4 w-4" />
            {episode ? "Reprocess" : "Process recording"}
          </Button>
        )}
      </div>

      {error && (
        <Card className="mb-6 flex items-center gap-3 border-red-500/30 px-5 py-4 text-red-300">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <span className="text-sm">{error}</span>
        </Card>
      )}

      <MetaRow recording={recording} />

      {isInvalid && (
        <Card className="mt-6 flex items-start gap-3 border-red-500/30 px-5 py-4">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
          <div>
            <p className="text-sm font-medium text-red-300">This recording can&apos;t be processed</p>
            <p className="mt-1 text-sm text-gray-400">{recording.invalid_reason}</p>
          </div>
        </Card>
      )}

      {isActive && job && (
        <Card className="mt-6 p-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-medium text-gray-200">
              <Activity className="h-4 w-4 animate-pulse text-accent-glow" />
              {job.stage ? humanizeStage(job.stage) : "Queued"}
            </div>
            <span className="text-sm text-gray-400">{Math.round(job.progress_pct)}%</span>
          </div>
          <div className="mt-3">
            <ProgressBar value={job.progress_pct} animated />
          </div>
          <p className="mt-3 text-xs text-gray-500">
            Polling every few seconds — this updates automatically, no need to refresh.
          </p>
        </Card>
      )}

      {job?.status === "failed" && (
        <Card className="mt-6 flex items-start gap-3 border-red-500/30 px-5 py-4">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
          <div>
            <p className="text-sm font-medium text-red-300">Processing failed</p>
            <p className="mt-1 text-sm text-gray-400">{job.error_message}</p>
          </div>
        </Card>
      )}

      {episode && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card className="overflow-hidden lg:col-span-2">
            {episode.video_path ? (
              <video
                key={episode.id}
                controls
                className="aspect-video w-full bg-black"
                src={authedAssetUrl(api.episodeVideoUrl(episode.id))}
              />
            ) : (
              <div className="flex aspect-video items-center justify-center text-sm text-gray-500">
                No video was exported for this episode.
              </div>
            )}
          </Card>

          <div className="space-y-4">
            <Card className="p-5">
              <div className="flex items-center gap-2 text-sm font-medium text-gray-300">
                <HeartPulse className="h-4 w-4 text-accent-glow" />
                Health score
              </div>
              <p className="mt-2 text-3xl font-semibold text-white">
                {episode.health_score !== null ? Math.round(episode.health_score) : "—"}
                <span className="text-base text-gray-500">/100</span>
              </p>
            </Card>

            <Card className="p-5">
              {episode.report_path ? (
                <button
                  onClick={() => setShowReport((v) => !v)}
                  className="flex w-full items-center justify-between gap-2 text-sm font-medium text-accent-glow hover:underline"
                >
                  <span className="flex items-center gap-2">
                    <FileText className="h-4 w-4" />
                    {showReport ? "Hide QC report" : "View full QC report"}
                  </span>
                  {showReport ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>
              ) : (
                <p className="text-sm text-gray-500">No QC report available.</p>
              )}
            </Card>
          </div>
        </div>
      )}

      {episode?.report_path && showReport && (
        <Card className="mt-6 overflow-hidden">
          <iframe
            key={episode.id}
            src={authedAssetUrl(api.episodeReportUrl(episode.id))}
            className="h-[80vh] w-full bg-white"
            title="QC report"
          />
        </Card>
      )}
    </div>
  );
}

function MetaRow({ recording }: { recording: RecordingDetail }) {
  const topics = recording.topic_counts ? Object.keys(recording.topic_counts).length : 0;
  const items = [
    { icon: HardDrive, label: "Size", value: formatBytes(recording.size_bytes) },
    { icon: Clock, label: "Duration", value: formatDuration(recording.duration_sec) },
    { icon: Radio, label: "Streams", value: topics ? `${topics} topics` : "—" },
  ];
  return (
    <div className="grid grid-cols-3 gap-4">
      {items.map(({ icon: Icon, label, value }) => (
        <Card key={label} className="p-4">
          <div className="flex items-center gap-2 text-xs text-gray-500">
            <Icon className="h-3.5 w-3.5" />
            {label}
          </div>
          <p className="mt-1.5 text-sm font-medium text-gray-100">{value}</p>
        </Card>
      ))}
    </div>
  );
}

function humanizeStage(stage: string): string {
  return stage.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

function ErrorCard({ error }: { error: string }) {
  return (
    <Card className="flex items-center gap-3 border-red-500/30 px-5 py-4 text-red-300">
      <AlertTriangle className="h-5 w-5 shrink-0" />
      <span className="text-sm">{error}</span>
    </Card>
  );
}

function SkeletonDetail() {
  return (
    <div className="space-y-6">
      <div className="h-7 w-1/3 animate-pulse rounded bg-surface-raised" />
      <div className="grid grid-cols-3 gap-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-20 animate-pulse rounded-2xl bg-surface-raised" />
        ))}
      </div>
    </div>
  );
}
