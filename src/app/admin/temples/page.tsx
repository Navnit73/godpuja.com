import type { Metadata } from "next";
import Link from "next/link";
import EmptyState from "@/components/ui/EmptyState";
import Forbidden from "@/components/ui/Forbidden";
import PageHeader from "@/components/ui/PageHeader";
import { formatDateTime } from "@/lib/format";
import { isTempleScoped } from "@/lib/roles";
import { VERIFICATION_LABEL } from "@/lib/validation/temples";
import { currentUser } from "@/server/auth/guard";
import { can } from "@/server/auth/permissions";
import { listTemplesAdmin } from "@/server/services/temples";

export const metadata: Metadata = { title: "Temples" };

export default async function TemplesAdmin({ searchParams }: PageProps<"/admin/temples">) {
  const user = await currentUser();
  if (!user || !can(user.role, "temples:read")) return <Forbidden />;
  const raw = await searchParams;
  const q = typeof raw.q === "string" ? raw.q.slice(0, 100) : "";
  const p = Number(raw.page);
  const page = Number.isInteger(p) && p >= 1 && p <= 1000 ? p : 1;
  const r = await listTemplesAdmin(user, { q: q || undefined, page });
  const canCreate = can(user.role, "temples:write") && !isTempleScoped(user.role);
  const href = (n: number) => `/admin/temples?${new URLSearchParams({ ...(q ? { q } : {}), ...(n > 1 ? { page: String(n) } : {}) })}`;
  return (
    <>
      <PageHeader title="Temples" description={isTempleScoped(user.role) ? "The temples you manage." : "Temple profiles, their poojas and schedules. Only verified, published temples are public."}
        actions={canCreate && <Link href="/admin/temples/new" className="btn-primary">New temple</Link>} />
      <form method="get" role="search" className="mb-4 flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1"><label htmlFor="q" className="label">Search</label><input id="q" name="q" defaultValue={q} placeholder="Name or city" className="input" /></div>
        <button type="submit" className="btn-outline h-10">Search</button>
      </form>
      <div className="card overflow-x-auto p-0">
        {r.items.length === 0 ? <EmptyState title={q ? "No temples match" : "No temples yet"} description={isTempleScoped(user.role) ? "Ask GodPuja to assign your temple to your account." : "Add a temple, then verify and publish it."} /> : (
          <table className="data-table">
            <caption className="sr-only">Temples</caption>
            <thead><tr><th scope="col">Temple</th><th scope="col">Verification</th><th scope="col">Public</th><th scope="col">Bookings</th><th scope="col">Updated</th></tr></thead>
            <tbody>{r.items.map((t) => (
              <tr key={t.id}>
                <td className="font-medium"><Link href={`/admin/temples/${t.id}`} className="hover:text-primary">{t.name}</Link><span className="block text-xs font-normal text-muted">{t.city}, {t.country}</span></td>
                <td><span className={t.verification.status === "verified" ? "badge-success" : "badge-muted"}>{VERIFICATION_LABEL[t.verification.status]}</span></td>
                <td>{t.public ? <span className="badge-success">Live</span> : <span className="badge-muted">Hidden</span>}</td>
                <td>{t.bookingEnabled ? "Open" : "Closed"}</td>
                <td className="whitespace-nowrap text-muted">{formatDateTime(t.updatedAt)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {r.pages > 1 && (
        <nav aria-label="Pagination" className="mt-4 flex items-center justify-between text-sm">
          <p className="text-muted">Page {r.page} of {r.pages}</p>
          <div className="flex gap-2">{r.page > 1 && <Link className="btn-outline btn-sm" href={href(r.page - 1)}>Previous</Link>}{r.page < r.pages && <Link className="btn-outline btn-sm" href={href(r.page + 1)}>Next</Link>}</div>
        </nav>
      )}
    </>
  );
}
