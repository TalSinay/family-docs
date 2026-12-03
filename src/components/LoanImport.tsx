"use client";

import { useMemo, useState } from "react";
import Papa from "papaparse";
import { readSheet } from "read-excel-file/browser";
import { Upload, CheckCircle2 } from "lucide-react";
import { estimateLoanDates, countPayments } from "@/lib/loans";
import { formatCurrency } from "@/lib/format";

// ייבוא הלוואות מקובץ CSV / Excel (.xlsx). שתי צורות נתמכות:
// 1. תאריך ירידה ראשונה + תאריך סיום (כמו בטופס "הוספת הלוואה").
// 2. דוח בנק בלי תאריכים: יתרה + תאריך התשלום הבא (+ ריבית) - התאריכים מחושבים (estimateLoanDates).
// ההלוואות נשמרות בפיננסים בלבד, לא כהוצאות/הכנסות.

type Cols = {
  title: number;
  lender: number;
  amount: number;
  monthly: number;
  rate: number;
  start: number;
  end: number;
  balance: number;
  next: number;
};

const HINTS: Record<keyof Cols, string[]> = {
  title: ["שם ההלוואה", "סוג האשראי", "סוג ההלוואה", "שם הלוואה", "שם", "תיאור"],
  lender: ["גוף מלווה", "מלווה", "בנק"],
  amount: ["סכום מקורי", "קרן הלוואה מקורית", "סכום ההלוואה", "קרן מקורית"],
  monthly: ["תשלום חודשי", "החזר חודשי", "סכום התשלום הבא", "יורד כל חודש"],
  rate: ["ריבית שנתית", "ריבית נוכחית", "ריבית"],
  start: ["תאריך ירידה ראשונה", "תאריך התחלה", "תחילת הלוואה"],
  end: ["תאריך סיום", "סיום הלוואה", "תאריך סיום ההלוואה"],
  balance: ["יתרה נוכחית", "יתרה משוערת", "יתרה"],
  next: ["תאריך תשלום הבא", "תאריך התשלום הבא"],
};

type Parsed = {
  title: string;
  lender: string;
  amount: number;
  monthlyPayment: number;
  interestRate: number | null;
  startDate: string;
  endDate: string;
  estimated: boolean;
  error?: string;
};

function findCol(headers: string[], hints: string[]): number {
  const h = headers.map((x) => x.replace(/\s+/g, " ").trim());
  for (const hint of hints) {
    const i = h.findIndex((x) => x === hint);
    if (i >= 0) return i;
  }
  for (const hint of hints) {
    const i = h.findIndex((x) => x.startsWith(hint) || x.includes(hint));
    if (i >= 0) return i;
  }
  return -1;
}

function detectCols(headers: string[]): Cols {
  const out = {} as Cols;
  for (const k of Object.keys(HINTS) as (keyof Cols)[]) out[k] = findCol(headers, HINTS[k]);
  return out;
}

function parseDate(raw: string): string | null {
  const s = raw.trim();
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  return null;
}

function parseNum(raw: string): number | null {
  const s = raw.replace(/[^\d.-]/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function cellToString(cell: unknown): string {
  if (cell == null) return "";
  if (cell instanceof Date) {
    return `${cell.getFullYear()}-${String(cell.getMonth() + 1).padStart(2, "0")}-${String(cell.getDate()).padStart(2, "0")}`;
  }
  return String(cell);
}

function toEntries(grid: string[][], defaultLender: string): { entries: Parsed[]; error?: string } {
  // שורת הכותרות: הראשונה שיש בה עמודת שם ועמודת סכום מקורי או תשלום חודשי (דוחות בנק מתחילים בכמה שורות פתיחה)
  const hi = grid.findIndex((r) => {
    const c = detectCols(r);
    return c.title >= 0 && (c.amount >= 0 || c.monthly >= 0);
  });
  if (hi < 0) return { entries: [], error: "לא נמצאה שורת כותרות (צריך לפחות: שם ההלוואה, סכום מקורי, תשלום חודשי)" };
  const c = detectCols(grid[hi]);
  const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");

  const entries: Parsed[] = [];
  for (const r of grid.slice(hi + 1)) {
    const title = get(r, c.title).replace(/\s+/g, " ");
    const amount = parseNum(get(r, c.amount));
    const monthly = parseNum(get(r, c.monthly));
    if (!title || (amount == null && monthly == null)) continue; // שורות ריקות / הערות בסוף הדוח
    const rate = parseNum(get(r, c.rate));
    const p: Parsed = {
      title,
      lender: get(r, c.lender) || defaultLender.trim(),
      amount: amount ?? 0,
      monthlyPayment: monthly ?? 0,
      interestRate: rate,
      startDate: parseDate(get(r, c.start)) ?? "",
      endDate: parseDate(get(r, c.end)) ?? "",
      estimated: false,
    };
    if (!(p.amount > 0)) p.error = "חסר סכום מקורי";
    else if (!(p.monthlyPayment > 0)) p.error = "חסר תשלום חודשי";
    else if (!p.startDate || !p.endDate) {
      const balance = parseNum(get(r, c.balance));
      const next = parseDate(get(r, c.next));
      const est =
        balance != null && next
          ? estimateLoanDates({ originalAmount: p.amount, balance, monthlyPayment: p.monthlyPayment, annualRatePercent: rate, nextPaymentDate: next })
          : null;
      if (est) {
        p.startDate = est.loanStartDate;
        p.endDate = est.loanEndDate;
        p.estimated = true;
      } else p.error = "חסרים תאריכים (או יתרה ותאריך תשלום הבא)";
    } else if (countPayments(p.startDate, p.endDate) == null) p.error = "תאריך הסיום לפני ההתחלה";
    entries.push(p);
  }
  // שמות כפולים בקובץ (למשל שתי הלוואות "פס הזהב") - מוסיפים סכום וריבית כדי להבדיל ביניהן
  const counts = new Map<string, number>();
  for (const e of entries) counts.set(e.title, (counts.get(e.title) ?? 0) + 1);
  for (const e of entries) {
    if ((counts.get(e.title) ?? 0) > 1) e.title = `${e.title} (${formatCurrency(e.amount)}${e.interestRate != null ? `, ${e.interestRate}%` : ""})`;
  }
  return { entries };
}

function fmt(s: string) {
  const [y, m, d] = s.split("-");
  return `${Number(d)}.${Number(m)}.${y}`;
}

export function LoanImport({ onDone }: { onDone?: () => void }) {
  const [fileName, setFileName] = useState("");
  const [lender, setLender] = useState("");
  const [grid, setGrid] = useState<string[][] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ created: number; skipped: number; invalid: number } | null>(null);

  const parsed = useMemo(() => (grid ? toEntries(grid, lender) : null), [grid, lender]);
  const ok = parsed?.entries.filter((e) => !e.error) ?? [];
  const bad = parsed?.entries.filter((e) => e.error) ?? [];

  async function handleFile(file: File) {
    setError("");
    setResult(null);
    setFileName(file.name);
    const lower = file.name.toLowerCase();
    try {
      if (lower.endsWith(".xls")) {
        setGrid(null);
        setError("קובץ ‎.xls ישן לא נתמך - שמרו אותו כ-‎.xlsx או CSV ונסו שוב.");
        return;
      }
      if (lower.endsWith(".xlsx")) {
        const rows = await readSheet(file);
        setGrid(rows.map((r) => r.map(cellToString)));
        return;
      }
      const buf = await file.arrayBuffer();
      let text = new TextDecoder("utf-8").decode(buf);
      if (text.includes("�")) text = new TextDecoder("windows-1255").decode(buf);
      const res = Papa.parse<string[]>(text, { skipEmptyLines: true });
      setGrid(res.data);
    } catch {
      setGrid(null);
      setError("שגיאה בקריאת הקובץ.");
    }
  }

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/loans/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entries: ok.map((e) => ({
            title: e.title,
            lender: e.lender,
            amount: e.amount,
            monthlyPayment: e.monthlyPayment,
            interestRate: e.interestRate,
            startDate: e.startDate,
            endDate: e.endDate,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "הייבוא נכשל");
      setResult(data);
      setGrid(null);
      onDone?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "הייבוא נכשל");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-500">
        קובץ CSV או Excel (.xlsx) עם עמודות: שם ההלוואה, סכום מקורי, תשלום חודשי, ריבית, ותאריך ירידה ראשונה + תאריך סיום.
        אם אין תאריכים (כמו בדוח &quot;הלוואות בשקלים&quot; של הבנק), אפשר במקומם יתרה + תאריך התשלום הבא, והתאריכים יחושבו.
        ההלוואות נשמרות בפיננסים בלבד ולא נספרות בהוצאות - התשלומים כבר נכנסים מקובץ הבנק.
      </p>
      <div>
        <label className="label">גוף מלווה (אם אין עמודה בקובץ)</label>
        <input className="input" value={lender} onChange={(e) => setLender(e.target.value)} placeholder="לדוגמה: בנק יהב" />
      </div>
      <label className="btn-secondary w-full flex items-center justify-center gap-2 cursor-pointer">
        <Upload size={16} /> {fileName ? `קובץ: ${fileName}` : "בחירת קובץ הלוואות"}
        <input
          type="file"
          className="hidden"
          accept=".csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFile(f);
            e.target.value = "";
          }}
        />
      </label>

      {parsed?.error && <p className="text-sm text-red-600">{parsed.error}</p>}

      {parsed && parsed.entries.length > 0 && (
        <div className="space-y-2">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-slate-500 text-right">
                  <th className="py-1 px-1.5">הלוואה</th>
                  <th className="py-1 px-1.5">מקורי</th>
                  <th className="py-1 px-1.5">לחודש</th>
                  <th className="py-1 px-1.5">ריבית</th>
                  <th className="py-1 px-1.5">התחלה</th>
                  <th className="py-1 px-1.5">סיום</th>
                </tr>
              </thead>
              <tbody>
                {parsed.entries.map((e, i) => (
                  <tr key={i} className={`border-t border-slate-100 ${e.error ? "text-red-600" : ""}`}>
                    <td className="py-1 px-1.5">{e.title}{e.error && ` - ${e.error}`}</td>
                    <td className="py-1 px-1.5">{e.amount ? formatCurrency(e.amount) : "—"}</td>
                    <td className="py-1 px-1.5">{e.monthlyPayment ? formatCurrency(e.monthlyPayment) : "—"}</td>
                    <td className="py-1 px-1.5">{e.interestRate != null ? `${e.interestRate}%` : "—"}</td>
                    <td className="py-1 px-1.5">{e.startDate ? `${fmt(e.startDate)}${e.estimated ? "*" : ""}` : "—"}</td>
                    <td className="py-1 px-1.5">{e.endDate ? `${fmt(e.endDate)}${e.estimated ? "*" : ""}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {ok.some((e) => e.estimated) && (
            <p className="text-xs text-slate-400">* תאריך מחושב מהיתרה, הריבית והתשלום הבא, כך שהיתרה המשוערת באפליקציה תתאים היום ליתרה בדוח.</p>
          )}
          <p className="text-sm">
            {ok.length} הלוואות לייבוא · {formatCurrency(ok.reduce((s, e) => s + e.monthlyPayment, 0))} בחודש
            {bad.length > 0 && <span className="text-red-600"> · {bad.length} שורות עם שגיאה לא ייובאו</span>}
          </p>
          <button type="button" disabled={busy || ok.length === 0} onClick={submit} className="btn-primary w-full disabled:opacity-60">
            {busy ? "מייבא..." : `ייבוא ${ok.length} הלוואות`}
          </button>
        </div>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}
      {result && (
        <p className="text-sm text-emerald-700 flex items-center gap-1.5">
          <CheckCircle2 size={16} /> נוספו {result.created} הלוואות
          {result.skipped > 0 && ` · ${result.skipped} כבר קיימות ולא נוספו שוב`}
          {result.invalid > 0 && ` · ${result.invalid} לא תקינות`}
        </p>
      )}
    </div>
  );
}
