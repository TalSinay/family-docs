"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Sparkles, Trash2, TrendingDown, TrendingUp, LayoutGrid, Target, ChevronDown, type LucideIcon } from "lucide-react";
import { ListSkeleton } from "@/components/Skeleton";
import { EmptyState } from "@/components/EmptyState";
import { formatDate } from "@/lib/format";

type InsightItem = {
  id: string;
  title: string;
  body: string;
  topic: string;
  kind: "insight" | "recommendation";
  createdAt: string;
};

type Area = { key: string; icon: LucideIcon; chip: string; chipOn: string; iconBox: string; accent: string; badge: string };

// תחומים: כל אחד עם צבע וסמל משלו כדי שאפשר יהיה לסרוק את העמוד במבט.
const AREAS: Area[] = [
  {
    key: "הוצאות",
    icon: TrendingDown,
    chip: "bg-red-50 text-red-700 border-red-100",
    chipOn: "bg-red-600 text-white border-red-600",
    iconBox: "bg-red-100 text-red-600",
    accent: "bg-red-400",
    badge: "bg-red-50 text-red-700",
  },
  {
    key: "הכנסות",
    icon: TrendingUp,
    chip: "bg-emerald-50 text-emerald-700 border-emerald-100",
    chipOn: "bg-emerald-600 text-white border-emerald-600",
    iconBox: "bg-emerald-100 text-emerald-600",
    accent: "bg-emerald-400",
    badge: "bg-emerald-50 text-emerald-700",
  },
  {
    key: "כללי",
    icon: LayoutGrid,
    chip: "bg-sky-50 text-sky-700 border-sky-100",
    chipOn: "bg-sky-600 text-white border-sky-600",
    iconBox: "bg-sky-100 text-sky-600",
    accent: "bg-sky-400",
    badge: "bg-sky-50 text-sky-700",
  },
];

function areaOf(topic: string) {
  return AREAS.find((a) => a.key === topic) ?? AREAS[2];
}

const BULLET = /^\s*(?:[-•*]\s+)/;

// מציג את גוף התובנה בצורה קריאה: פסקאות, ורשימות לשורות שמתחילות ב-"- ".
function Body({ text }: { text: string }) {
  const blocks: ({ type: "p"; text: string } | { type: "ul"; items: string[] })[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (BULLET.test(raw)) {
      const item = line.replace(BULLET, "");
      const last = blocks[blocks.length - 1];
      if (last?.type === "ul") last.items.push(item);
      else blocks.push({ type: "ul", items: [item] });
    } else {
      blocks.push({ type: "p", text: line });
    }
  }
  return (
    <div className="space-y-2 text-sm leading-relaxed text-slate-700">
      {blocks.map((b, i) =>
        b.type === "ul" ? (
          <ul key={i} className="space-y-1.5">
            {b.items.map((it, j) => (
              <li key={j} className="flex gap-2">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300" />
                <span>{it}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p key={i} className={b.text.endsWith(":") ? "font-medium text-slate-800" : undefined}>
            {b.text}
          </p>
        )
      )}
    </div>
  );
}

function Card({ item, index, onDelete }: { item: InsightItem; index?: number; onDelete: (id: string) => void }) {
  const area = areaOf(item.topic);
  const long = item.body.length > 320;
  const [open, setOpen] = useState(!long);
  const isRec = item.kind === "recommendation";
  return (
    <article className="card relative overflow-hidden p-4 pr-5">
      <span className={`absolute right-0 top-0 h-full w-1.5 ${area.accent}`} aria-hidden="true" />
      <div className="flex items-start gap-3">
        {isRec && index !== undefined && (
          <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${area.iconBox}`}>{index + 1}</span>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="font-bold leading-snug">{item.title}</h3>
          <p className="mt-1 flex items-center gap-2 text-xs text-slate-400">
            <span className={`rounded-full px-2 py-0.5 ${area.badge}`}>{area.key}</span>
            {formatDate(item.createdAt)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onDelete(item.id)}
          className="shrink-0 rounded-full p-2 text-slate-300 hover:bg-slate-100 hover:text-red-600"
          aria-label={isRec ? "מחיקת המלצה" : "מחיקת תובנה"}
        >
          <Trash2 size={17} />
        </button>
      </div>
      <div className={`relative mt-3 ${open ? "" : "max-h-28 overflow-hidden"}`}>
        <Body text={item.body} />
        {!open && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-white to-transparent" />}
      </div>
      {long && (
        <button type="button" onClick={() => setOpen((o) => !o)} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-teal-700">
          {open ? "הצג פחות" : "הצג הכול"}
          <ChevronDown size={14} className={open ? "rotate-180" : ""} />
        </button>
      )}
    </article>
  );
}

export default function InsightsPage() {
  const [items, setItems] = useState<InsightItem[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("הכל");

  const load = useCallback(async () => {
    try {
      const a = await fetch("/api/insights");
      if (a.ok) setItems(await a.json());
      else setError("הטעינה נכשלה");
    } catch {
      setError("הטעינה נכשלה");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- טעינה ראשונית של התובנות
    load();
  }, [load]);

  async function remove(id: string) {
    if (!confirm("למחוק?")) return;
    await fetch(`/api/insights?id=${id}`, { method: "DELETE" });
    setItems((cur) => (cur ? cur.filter((i) => i.id !== id) : cur));
  }

  const counts = useMemo(() => {
    const c: Record<string, number> = { הכל: items?.length ?? 0 };
    for (const a of AREAS) c[a.key] = items?.filter((i) => areaOf(i.topic).key === a.key).length ?? 0;
    return c;
  }, [items]);

  const visible = useMemo(() => (items ?? []).filter((i) => filter === "הכל" || areaOf(i.topic).key === filter), [items, filter]);
  const recs = visible.filter((i) => i.kind === "recommendation");
  const insights = visible.filter((i) => i.kind !== "recommendation");
  const totalRecs = items?.filter((i) => i.kind === "recommendation").length ?? 0;
  const totalInsights = (items?.length ?? 0) - totalRecs;
  const lastDate = items && items.length > 0 ? formatDate(items[0].createdAt) : "";

  return (
    <div className="space-y-5">
      <div className="rounded-3xl bg-gradient-to-br from-teal-700 to-sky-600 p-5 text-white shadow-lg shadow-teal-900/10">
        <h1 className="flex items-center gap-2 text-xl font-bold">
          <Sparkles size={20} className="text-amber-300" /> תובנות והמלצות
        </h1>
        <p className="mt-1 text-sm text-white/80">מה הנתונים שלך מספרים, ומה כדאי לעשות בהמשך. מתעדכן כשאתה מבקש מ-Claude לנתח.</p>
        {items && items.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-white/15 px-3 py-1">{totalInsights} תובנות</span>
            <span className="rounded-full bg-white/15 px-3 py-1">{totalRecs} המלצות</span>
            <span className="rounded-full bg-white/15 px-3 py-1">עודכן לאחרונה {lastDate}</span>
          </div>
        )}
      </div>

      {error && <div className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
      {!items && !error && <ListSkeleton rows={3} />}

      {items && items.length === 0 && (
        <EmptyState
          title="עוד אין תובנות"
          text='בשיחה עם Claude (כשהחיבור פעיל) כתוב למשל: "נתח את ההוצאות שלי בחצי השנה האחרונה, שמור תובנות והמלצות באפליקציה".'
        />
      )}

      {items && items.length > 0 && (
        <>
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist" aria-label="סינון לפי תחום">
            {[{ key: "הכל", chip: "bg-slate-50 text-slate-700 border-slate-200", chipOn: "bg-slate-800 text-white border-slate-800" }, ...AREAS].map((a) => (
              <button
                key={a.key}
                type="button"
                role="tab"
                aria-selected={filter === a.key}
                onClick={() => setFilter(a.key)}
                className={`shrink-0 rounded-full border px-4 py-1.5 text-sm font-medium transition-colors ${filter === a.key ? a.chipOn : a.chip}`}
              >
                {a.key} <span className="opacity-70">{counts[a.key]}</span>
              </button>
            ))}
          </div>

          {recs.length > 0 && (
            <section className="space-y-3">
              <h2 className="flex items-center gap-2 text-lg font-bold">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-100 text-amber-600">
                  <Target size={18} />
                </span>
                המלצות להמשך
              </h2>
              {recs.map((i, idx) => (
                <Card key={i.id} item={i} index={idx} onDelete={remove} />
              ))}
            </section>
          )}

          {AREAS.map((area) => {
            const rows = insights.filter((i) => areaOf(i.topic).key === area.key);
            if (rows.length === 0) return null;
            const Icon = area.icon;
            return (
              <section key={area.key} className="space-y-3">
                <h2 className="flex items-center gap-2 text-lg font-bold">
                  <span className={`flex h-8 w-8 items-center justify-center rounded-full ${area.iconBox}`}>
                    <Icon size={18} />
                  </span>
                  {area.key}
                  <span className="text-sm font-normal text-slate-400">{rows.length}</span>
                </h2>
                {rows.map((i) => (
                  <Card key={i.id} item={i} onDelete={remove} />
                ))}
              </section>
            );
          })}

          {visible.length === 0 && <p className="py-6 text-center text-sm text-slate-500">אין פריטים בתחום הזה.</p>}
        </>
      )}
    </div>
  );
}
