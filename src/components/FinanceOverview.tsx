"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pie, PieChart, Cell, ResponsiveContainer, Tooltip } from "recharts";
import { Pencil, Check, X, ExternalLink, TrendingUp, TrendingDown, Landmark, Plus, Upload } from "lucide-react";
import { Modal } from "./Modal";
import { LoansSection, LoanForm } from "./LoansSection";
import { LoanImport } from "./LoanImport";
import { formatCurrency, formatDate } from "@/lib/format";

export type FinanceDoc = {
  _id: string;
  title: string;
  subcategory?: string;
  amount?: number;
  platformName?: string;
  expectedReturn?: number;
  commissionFee?: number;
  targetAmount?: number;
  isLiability?: boolean;
  loanStartDate?: string;
  loanEndDate?: string;
  loanMonthlyPayment?: number;
  loanInterestRate?: number;
  loanOriginal?: number; // סכום מקורי (amount מוחלף ביתרה משוערת)
  loanTotalPayments?: number;
  loanRemainingPayments?: number;
  loanMonthsLeft?: number;
  isBank?: boolean;
  bankAutoSync?: boolean;
  bankBaseAmount?: number; // היתרה שהוזנה (בסיס) - רק לרשומת הבנק
  bankDelta?: number; // מאזן החודש/ים שנוסף לבסיס במצב אוטומטי
  externalLink?: string;
  amountHistory?: { amount: number; at: string }[];
  uploadedAt: string;
};

const COLORS = ["#4f46e5", "#0ea5e9", "#f59e0b", "#8b5cf6", "#ec4899", "#22c55e", "#ef4444", "#64748b", "#14b8a6", "#f97316"];

type GroupBy = "record" | "type";
export type Slice = { name: string; value: number };

// סוגים שמוצגים בעוגה נפרדת (חיסכון פנסיוני) ולא בעוגה העליונה
const PENSION_TYPES = ["קרן השתלמות", "קרן פנסיה"];

function lastUpdated(d: FinanceDoc): string {
  const h = d.amountHistory;
  return h && h.length ? h[h.length - 1].at : d.uploadedAt;
}

// שינוי מהעדכון הקודם (אם יש לפחות שני רישומים בהיסטוריה)
function changeSincePrev(d: FinanceDoc): number | null {
  const h = d.amountHistory;
  if (!h || h.length < 2) return null;
  return h[h.length - 1].amount - h[h.length - 2].amount;
}

export function FinanceOverview({ initialDocs, sub }: { initialDocs: FinanceDoc[]; sub?: string }) {
  const [docs, setDocs] = useState(initialDocs);
  const [groupBy, setGroupBy] = useState<GroupBy>("record");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loanOpen, setLoanOpen] = useState(false);
  const [loanImportOpen, setLoanImportOpen] = useState(false);
  const router = useRouter();

  const withAmount = docs.filter((d) => typeof d.amount === "number");
  // קרן השתלמות/פנסיה לא נכללות בסה"כ - הן מוצגות בעוגה נפרדת עם סכום משלהן
  const isPension = (d: FinanceDoc) => !!d.subcategory && PENSION_TYPES.includes(d.subcategory);
  const countable = withAmount.filter((d) => !isPension(d));
  const assets = countable.filter((d) => !d.isLiability);
  const liabilities = countable.filter((d) => d.isLiability);
  const assetsTotal = assets.reduce((s, d) => s + (d.amount as number), 0);
  const liabilitiesTotal = liabilities.reduce((s, d) => s + (d.amount as number), 0);
  const net = assetsTotal - liabilitiesTotal;
  const expectedYearly = assets.reduce(
    (s, d) => s + ((d.amount as number) * (d.expectedReturn ?? 0)) / 100,
    0
  );

  // העוגה העליונה: נכסים בסכום חיובי, בלי הקרנות (השתלמות/פנסיה) שמוצגות בעוגה נפרדת.
  // הבנק נכלל בעוגה העליונה.
  const positive = withAmount.filter((d) => !d.isLiability && (d.amount as number) > 0);
  const topSlices: Slice[] = [];
  if (groupBy === "record") {
    for (const d of positive.filter((d) => !isPension(d))) {
      topSlices.push({ name: d.title, value: d.amount as number });
    }
  } else {
    const map = new Map<string, number>();
    for (const d of positive.filter((d) => !isPension(d))) {
      const key = d.subcategory || "ללא סוג";
      map.set(key, (map.get(key) || 0) + (d.amount as number));
    }
    for (const [name, value] of map) topSlices.push({ name, value });
  }
  topSlices.sort((a, b) => b.value - a.value);

  const pensionSlices: Slice[] = positive
    .filter(isPension)
    .map((d) => ({ name: d.platformName ? `${d.title} (${d.platformName})` : d.title, value: d.amount as number }))
    .sort((a, b) => b.value - a.value);

  const bankDoc = docs.find((d) => d.isBank);
  const loans = docs.filter((d) => d.subcategory === "הלוואה" && !d.isBank);

  // רשומת הבנק מוצגת בכרטיס ייעודי למעלה, ולא בתוך הרשימה
  const listDocs = docs.filter((d) => !d.isBank);
  const visible = sub ? listDocs.filter((d) => d.subcategory === sub) : listDocs;

  function startEdit(d: FinanceDoc) {
    setEditingId(d._id);
    setEditValue(d.amount != null ? String(d.amount) : "");
    setError("");
  }

  async function saveEdit(d: FinanceDoc) {
    const trimmed = editValue.trim();
    const n = Number(trimmed);
    if (trimmed === "" || !Number.isFinite(n)) {
      setError("יש להזין סכום תקין");
      return;
    }
    setSavingId(d._id);
    setError("");
    try {
      const res = await fetch(`/api/documents/${d._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: n }),
      });
      if (!res.ok) throw new Error();
      const updated = await res.json();
      setDocs((prev) =>
        prev.map((x) =>
          x._id === d._id
            ? { ...x, amount: updated.amount, amountHistory: updated.amountHistory }
            : x
        )
      );
      setEditingId(null);
    } catch {
      setError("שמירת הסכום נכשלה");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <BankCard bank={bankDoc} />

      <div className="card p-5 text-center">
        <p className="text-sm text-slate-500">סה&quot;כ (נטו)</p>
        <p className="text-3xl font-bold text-teal-800 mt-1">{formatCurrency(net)}</p>
        <div className="flex justify-center gap-4 text-xs text-slate-500 mt-2 flex-wrap">
          <span>נכסים: {formatCurrency(assetsTotal)}</span>
          {liabilitiesTotal > 0 && (
            <span className="text-red-600">התחייבויות: {formatCurrency(liabilitiesTotal)}</span>
          )}
          {expectedYearly !== 0 && <span>רווח צפוי בשנה: {formatCurrency(expectedYearly)}</span>}
        </div>
      </div>

      {topSlices.length > 0 && (
        <PieCard
          slices={topSlices}
          header={
            <div className="flex gap-2 justify-center mb-2">
              {(["record", "type"] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGroupBy(g)}
                  className={`rounded-full px-3.5 py-1 text-sm font-medium border ${
                    groupBy === g
                      ? "bg-teal-700 text-white border-teal-700"
                      : "bg-white text-slate-600 border-slate-300"
                  }`}
                >
                  {g === "record" ? "לפי רשומה" : "לפי סוג"}
                </button>
              ))}
            </div>
          }
        />
      )}

      {pensionSlices.length > 0 && (
        <PieCard
          slices={pensionSlices}
          header={
            <p className="text-center text-sm font-medium text-slate-600 mb-2">
              קרן השתלמות וקרן פנסיה · {formatCurrency(pensionSlices.reduce((s, x) => s + x.value, 0))}
            </p>
          }
        />
      )}

      <LoansSection loans={loans} />

      <button
        type="button"
        onClick={() => setLoanOpen(true)}
        className="btn-secondary w-full flex items-center justify-center gap-2"
      >
        <Plus size={16} /> הוספת הלוואה
      </button>
      <button
        type="button"
        onClick={() => setLoanImportOpen(true)}
        className="btn-secondary w-full flex items-center justify-center gap-2"
      >
        <Upload size={16} /> ייבוא הלוואות מקובץ
      </button>
      <Modal open={loanImportOpen} onClose={() => setLoanImportOpen(false)} title="ייבוא הלוואות מקובץ">
        <LoanImport onDone={() => router.refresh()} />
      </Modal>
      <Modal open={loanOpen} onClose={() => setLoanOpen(false)} title="הוספת הלוואה">
        <LoanForm
          onDone={() => {
            setLoanOpen(false);
            router.refresh();
          }}
        />
      </Modal>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="space-y-2">
        {visible.length === 0 && (
          <p className="text-sm text-slate-400 text-center py-8">אין עדיין רשומות פיננסים.</p>
        )}
        {visible.map((d) => {
          const change = changeSincePrev(d);
          const progress =
            d.targetAmount && d.targetAmount > 0 && typeof d.amount === "number"
              ? Math.min(100, Math.round((d.amount / d.targetAmount) * 100))
              : null;
          const isEditing = editingId === d._id;
          return (
            <div key={d._id} className="card p-4">
              <div className="flex items-start justify-between gap-2">
                <Link href={`/documents/${d._id}`} className="min-w-0 flex-1">
                  <p className="font-medium truncate">{d.title}</p>
                  <p className="text-xs text-slate-500 truncate">
                    {[d.platformName, d.subcategory].filter(Boolean).join(" · ") || "—"}
                    {d.isLiability && <span className="text-red-600"> · התחייבות</span>}
                  </p>
                </Link>
                {d.externalLink && (
                  <a
                    href={d.externalLink}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1.5 text-slate-400 hover:text-teal-700 shrink-0"
                    aria-label="קישור לפלטפורמה"
                  >
                    <ExternalLink size={16} />
                  </a>
                )}
              </div>

              <div className="mt-2 flex items-center gap-2">
                {isEditing ? (
                  <>
                    <input
                      autoFocus
                      type="number"
                      step="0.01"
                      inputMode="decimal"
                      className="input flex-1"
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") saveEdit(d);
                        if (e.key === "Escape") setEditingId(null);
                      }}
                    />
                    <button
                      type="button"
                      disabled={savingId === d._id}
                      onClick={() => saveEdit(d)}
                      className="p-2 rounded-lg bg-teal-700 text-white"
                      aria-label="שמור סכום"
                    >
                      <Check size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="p-2 rounded-lg bg-slate-100 text-slate-600"
                      aria-label="ביטול"
                    >
                      <X size={16} />
                    </button>
                  </>
                ) : (
                  <>
                    <span className={`text-xl font-bold ${d.isLiability ? "text-red-600" : ""}`}>
                      {d.isLiability && typeof d.amount === "number" ? "-" : ""}
                      {formatCurrency(d.amount)}
                    </span>
                    {change !== null && change !== 0 && (
                      <span
                        className={`flex items-center gap-0.5 text-xs font-medium ${
                          change > 0 === !d.isLiability ? "text-emerald-600" : "text-red-600"
                        }`}
                      >
                        {change > 0 ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
                        {change > 0 ? "+" : "-"}
                        {formatCurrency(Math.abs(change))}
                      </span>
                    )}
                    {d.subcategory === "הלוואה" && d.loanMonthlyPayment != null && (
                      <span className="text-xs text-slate-500">
                        {formatCurrency(d.loanMonthlyPayment)} לחודש
                        {d.loanRemainingPayments != null && ` · נשארו ${d.loanRemainingPayments} תשלומים`}
                        {d.loanInterestRate != null && ` · ריבית ${d.loanInterestRate}%`}
                      </span>
                    )}
                    {d.subcategory !== "הלוואה" && (
                    <button
                      type="button"
                      onClick={() => startEdit(d)}
                      className="mr-auto p-2 rounded-full text-slate-400 hover:bg-slate-100 hover:text-teal-700"
                      aria-label="עדכון סכום"
                      title="עדכון סכום"
                    >
                      <Pencil size={16} />
                    </button>
                    )}
                  </>
                )}
              </div>

              {progress !== null && (
                <div className="mt-2">
                  <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div className="h-full bg-teal-600" style={{ width: `${progress}%` }} />
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {progress}% מהיעד ({formatCurrency(d.targetAmount)})
                  </p>
                </div>
              )}

              <div className="flex gap-3 flex-wrap text-xs text-slate-500 mt-2">
                {d.expectedReturn != null && <span>רווח צפוי: {d.expectedReturn}%</span>}
                {d.commissionFee != null && <span>עמלה: {d.commissionFee}%</span>}
                <span>עודכן: {formatDate(lastUpdated(d))}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PieCard({ slices, header }: { slices: Slice[]; header: React.ReactNode }) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  return (
    <div className="card p-4">
      {header}
      <div className="h-56" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={slices} dataKey="value" nameKey="name" innerRadius={50} outerRadius={90} paddingAngle={2}>
              {slices.map((_, i) => (
                <Cell key={i} fill={COLORS[i % COLORS.length]} />
              ))}
            </Pie>
            <Tooltip formatter={(v) => formatCurrency(Number(v))} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="space-y-1 mt-2">
        {slices.map((s, i) => (
          <div key={s.name} className="flex items-center gap-2 text-sm">
            <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
            <span className="truncate flex-1">{s.name}</span>
            <span className="text-slate-400 text-xs">{total > 0 ? Math.round((s.value / total) * 100) : 0}%</span>
            <span className="font-medium">{formatCurrency(s.value)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// כרטיס הבנק הקבוע - הדבר הראשון בעמוד. שתי דרכי עדכון: ידני, או אוטומטי לפי מאזן
// הכנסות-הוצאות (הסכום שמוזן הוא היתרה לתחילת החודש הנוכחי).
function BankCard({ bank }: { bank?: FinanceDoc }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [autoSync, setAutoSync] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function call(method: "POST" | "PATCH", payload: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/bank", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "שמירה נכשלה");
      // רענון מלא של הנתונים המחושבים (יתרה אפקטיבית ומאזן) מהשרת
      window.location.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "שמירה נכשלה");
      setBusy(false);
    }
  }

  if (!bank) {
    return (
      <div className="card p-5">
        <div className="flex items-center gap-2 mb-3">
          <Landmark size={18} className="text-teal-700" />
          <p className="font-medium">הגדרת חשבון הבנק</p>
        </div>
        <input
          type="number"
          step="0.01"
          inputMode="decimal"
          className="input"
          placeholder="יתרה נוכחית (₪)"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <label className="flex items-center gap-2 text-sm text-slate-600 mt-2">
          <input type="checkbox" className="rounded" checked={autoSync} onChange={(e) => setAutoSync(e.target.checked)} />
          עדכון אוטומטי לפי מאזן החודש (הכנסות פחות הוצאות)
        </label>
        {error && <p className="text-sm text-red-600 mt-2">{error}</p>}
        <button
          type="button"
          disabled={busy || value.trim() === ""}
          onClick={() => call("POST", { amount: Number(value), autoSync })}
          className="btn-primary w-full mt-3"
        >
          {busy ? "שומר..." : "צור רשומת בנק"}
        </button>
      </div>
    );
  }

  const auto = !!bank.bankAutoSync;

  return (
    <div className="card p-5 border-teal-200 bg-teal-50/40">
      <div className="flex items-center gap-2">
        <Landmark size={18} className="text-teal-700" />
        <p className="font-medium">בנק</p>
        <Link href={`/documents/${bank._id}`} className="mr-auto text-xs text-teal-700 hover:underline">
          פרטים
        </Link>
      </div>

      {editing ? (
        <div className="flex items-center gap-2 mt-2">
          <input
            autoFocus
            type="number"
            step="0.01"
            inputMode="decimal"
            className="input flex-1"
            placeholder={auto ? "יתרה לתחילת החודש" : "יתרה"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <button
            type="button"
            disabled={busy || value.trim() === ""}
            onClick={() => call("PATCH", { amount: Number(value) })}
            className="p-2 rounded-lg bg-teal-700 text-white"
            aria-label="שמור"
          >
            <Check size={16} />
          </button>
          <button type="button" onClick={() => setEditing(false)} className="p-2 rounded-lg bg-slate-100 text-slate-600" aria-label="ביטול">
            <X size={16} />
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2 mt-1">
          <span className="text-3xl font-bold text-teal-800">{formatCurrency(bank.amount)}</span>
          <button
            type="button"
            onClick={() => {
              setValue(String(auto ? bank.bankBaseAmount ?? 0 : bank.amount ?? 0));
              setEditing(true);
            }}
            className="mr-auto p-2 rounded-full text-slate-400 hover:bg-white hover:text-teal-700"
            aria-label="עדכון יתרה"
            title="עדכון יתרה"
          >
            <Pencil size={16} />
          </button>
        </div>
      )}

      {auto && (
        <p className="text-xs text-slate-500 mt-1">
          {formatCurrency(bank.bankBaseAmount)} (יתרה לתחילת החודש) {(bank.bankDelta ?? 0) >= 0 ? "+" : "-"}{" "}
          {formatCurrency(Math.abs(bank.bankDelta ?? 0))} (מאזן הכנסות-הוצאות)
        </p>
      )}

      <label className="flex items-center gap-2 text-sm text-slate-600 mt-3">
        <input
          type="checkbox"
          className="rounded"
          checked={auto}
          disabled={busy}
          onChange={(e) => call("PATCH", { autoSync: e.target.checked })}
        />
        עדכון אוטומטי לפי מאזן החודש
      </label>
      {error && <p className="text-sm text-red-600 mt-2">{error}</p>}
    </div>
  );
}
