import Link from "next/link";
import { devotionalHref } from "@/lib/routes";
import type { DevotionalCard } from "@/server/services/devotional";
import StoreImage from "./StoreImage";

/** An aarti or mantra in a list: cover, kind and deity, title, a short excerpt, and an "Audio" badge when a licensed recording is offered. */
export default function DevotionalCardView({ d }: { d: DevotionalCard }) {
  return (
    <li className="product-tile group">
      <Link href={devotionalHref(d.type, d.slug)} className="flex h-full flex-col gap-3 rounded-lg">
        <div className="relative overflow-hidden rounded-lg bg-sandal-100">
          {d.cover
            ? <StoreImage src={d.cover.url} alt={d.cover.alt} width={400} height={300} sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 90vw" maxWidth={400} className="aspect-[4/3] w-full object-cover transition-transform duration-500 ease-standard group-hover:scale-[1.04]" />
            : <div className="flex aspect-[4/3] w-full items-center justify-center font-sans text-5xl font-semibold text-sandal-400" aria-hidden="true">ॐ</div>}
          {d.hasAudio && <span className="badge-primary absolute left-2 top-2">Audio</span>}
        </div>
        <div className="flex flex-1 flex-col gap-1.5">
          <p className="eyebrow">{d.typeLabel}{d.deity && ` · ${d.deity}`} · {d.languageLabel}</p>
          <h3 className="line-clamp-2 font-display text-base font-bold leading-snug text-foreground">{d.title}</h3>
          {d.excerpt && <p className="line-clamp-2 text-sm text-muted">{d.excerpt}</p>}
        </div>
      </Link>
    </li>
  );
}
