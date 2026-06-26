"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FolderSearch, RefreshCw, ChevronRight, Film, AlertCircle } from "lucide-react";
import { api, Recording, ApiError } from "@/lib/api";
import { useRequireAuth } from "@/lib/use-require-auth";
import { formatBytes, formatDuration } from "@/lib/format";
import { Badge, Button, Card, PageHeader } from "@/components/ui";

export default function RecordingsPage() {
  const { ready } = useRequireAuth();
  const [recordings, setRecordings] = useState<Recording[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRecordings(await api.listRecordings());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load recordings");
    }
  }, []);

  useEffect(() => {
    if (ready) load();
  }, [ready, load]);

  const scan = async () => {
    setScanning(true);
    setError(null);
    try {
      setRecordings(await api.scanRecordings());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Scan failed");
    } finally {
      setScanning(false);
    }
  };

  if (!ready) return null;

  return (
    <div>
      <div className="flex items-center justify-between">
        <PageHeader
          title="Recordings"
          subtitle="Egocentric sessions discovered on the configured recordings directory."
        />
        <Button onClick={scan} loading={scanning} variant="secondary">
          <RefreshCw className="h-4 w-4" />
          Rescan directory
        </Button>
      </div>

      {error && (
        <Card className="mb-6 flex items-center gap-3 border-red-500/30 px-5 py-4 text-red-300">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <span className="text-sm">{error}</span>
        </Card>
      )}

      {recordings === null ? (
        <SkeletonList />
      ) : recordings.length === 0 ? (
        <EmptyState onScan={scan} scanning={scanning} />
      ) : (
        <Card className="divide-y divide-border overflow-hidden">
          {recordings.map((r) => (
            <Link
              key={r.id}
              href={`/recordings/${r.id}`}
              className="flex items-center justify-between gap-4 px-6 py-4 transition-colors hover:bg-white/[0.03]"
            >
              <div className="flex items-center gap-3 overflow-hidden">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-raised border border-border">
                  <Film className="h-4.5 w-4.5 text-accent-glow" />
                </div>
                <div className="overflow-hidden">
                  <p className="truncate text-sm font-medium text-gray-100">{r.filename}</p>
                  <p className="mt-0.5 text-xs text-gray-500">
                    {formatBytes(r.size_bytes)} · {formatDuration(r.duration_sec)}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-4">
                <Badge status={r.status} />
                <ChevronRight className="h-4 w-4 text-gray-500" />
              </div>
            </Link>
          ))}
        </Card>
      )}
    </div>
  );
}

function EmptyState({ onScan, scanning }: { onScan: () => void; scanning: boolean }) {
  return (
    <Card className="flex flex-col items-center px-6 py-16 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-surface-raised border border-border">
        <FolderSearch className="h-6 w-6 text-gray-500" />
      </div>
      <h3 className="text-sm font-medium text-gray-200">No recordings found yet</h3>
      <p className="mt-1.5 max-w-sm text-sm text-gray-500">
        Drop <span className="text-gray-300">.mcap</span> files into the configured recordings
        directory, then rescan.
      </p>
      <Button onClick={onScan} loading={scanning} className="mt-5">
        <RefreshCw className="h-4 w-4" />
        Scan now
      </Button>
    </Card>
  );
}

function SkeletonList() {
  return (
    <Card className="divide-y divide-border overflow-hidden">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3 px-6 py-4">
          <div className="h-10 w-10 shrink-0 animate-pulse rounded-xl bg-surface-raised" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-1/3 animate-pulse rounded bg-surface-raised" />
            <div className="h-3 w-1/4 animate-pulse rounded bg-surface-raised" />
          </div>
        </div>
      ))}
    </Card>
  );
}
