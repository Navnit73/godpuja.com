"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { devotionalHref } from "@/lib/routes";
import type { DevotionalTrack } from "@/server/services/devotional";

/**
 * Plays a list of aartis / mantras one after another. Only items with a currently licensed recording play (the server
 * leaves `audio` empty otherwise); the others stay in the list as "Lyrics only" and are skipped.
 */
export default function PlaylistPlayer({ tracks }: { tracks: DevotionalTrack[] }) {
  const playable = tracks.map((t, i) => (t.audio ? i : -1)).filter((i) => i >= 0);
  const [current, setCurrent] = useState<number | null>(null);
  const ref = useRef<HTMLAudioElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => { if (current !== null) ref.current?.play().catch(() => setFailed(true)); }, [current]);
  const step = (dir: 1 | -1) => {
    if (current === null) return;
    const at = playable.indexOf(current) + dir;
    setCurrent(at >= 0 && at < playable.length ? playable[at] : null);
  };
  const t = current !== null ? tracks[current] : null;

  return (
    <div className="space-y-4">
      {playable.length > 0 ? (
        <section aria-label="Player" className="rounded-2xl border border-sandal-200 bg-surface p-4">
          {t?.audio ? (
            <>
              <p className="mb-2 text-sm"><span className="text-muted">Now playing: </span><strong>{t.title}</strong></p>
              <audio ref={ref} key={t.id} src={t.audio.url} controls preload="auto" className="w-full" onEnded={() => step(1)} onError={() => setFailed(true)} />
              {t.audio.credit && <p className="mt-1 text-xs text-muted">Recording: {t.audio.credit}</p>}
            </>
          ) : <p className="text-sm text-muted">{playable.length} recording{playable.length === 1 ? "" : "s"} to play in order.</p>}
          {failed && <p role="alert" className="mt-2 text-sm text-danger">A recording could not be played. Try the next one.</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {current === null
              ? <button type="button" className="btn-primary btn-sm" onClick={() => { setFailed(false); setCurrent(playable[0]); }}>Play all</button>
              : <>
                  <button type="button" className="btn-outline btn-sm" onClick={() => step(-1)} disabled={playable.indexOf(current) === 0}>Previous</button>
                  <button type="button" className="btn-outline btn-sm" onClick={() => { setFailed(false); step(1); }} disabled={playable.indexOf(current) === playable.length - 1}>Next</button>
                </>}
          </div>
        </section>
      ) : tracks.length > 0 && <p className="text-sm text-muted">None of these have a recording we may play right now. The lyrics are on each page.</p>}
      <ol className="divide-y divide-border rounded-2xl border border-sandal-200 bg-surface">
        {tracks.map((x, i) => (
          <li key={x.id} aria-current={i === current ? "true" : undefined} className={`flex flex-wrap items-center justify-between gap-2 p-3 text-sm ${i === current ? "bg-saffron-50" : ""}`}>
            <span><span className="mr-2 text-muted">{i + 1}.</span><Link href={devotionalHref(x.type, x.slug)} className="font-medium hover:text-primary">{x.title}</Link><span className="ml-2 text-xs text-muted">{x.typeLabel}{x.deity && ` · ${x.deity}`}</span></span>
            {x.audio ? <button type="button" className="btn-ghost btn-sm" onClick={() => { setFailed(false); setCurrent(i); }}>Play<span className="sr-only"> {x.title}</span></button> : <span className="text-xs text-muted">Lyrics only</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}
