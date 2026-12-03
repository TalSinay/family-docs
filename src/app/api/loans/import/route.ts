import { NextRequest, NextResponse } from "next/server";
import { requireWorkspace } from "@/lib/requireWorkspace";
import { connectToDatabase } from "@/lib/mongodb";
import DocumentModel from "@/lib/models/Document";
import SubCategory from "@/lib/models/SubCategory";
import { LOAN_SUBCATEGORY, countPayments } from "@/lib/loans";

// ייבוא הלוואות מקובץ (ראו src/components/LoanImport.tsx): כל שורה נשמרת כרשומת "פיננסים"
// בתת-קטגוריה "הלוואה" (התחייבות) - בדיוק כמו טופס "הוספת הלוואה".
// ההלוואות לא נרשמות כהוצאות/הכנסות: התשלומים החודשיים כבר נכנסים מקובצי הבנק.

type LoanEntry = {
  title: string;
  lender?: string;
  amount: number;
  monthlyPayment: number;
  interestRate?: number | null;
  startDate: string;
  endDate: string;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ENTRIES = 100;

export async function POST(req: NextRequest) {
  try {
    return await handle(req);
  } catch (e) {
    // כמו בשאר נתיבי הייבוא: מחזירים את סיבת הכשל במקום 500 ריק, כדי שאפשר יהיה לאתר אותה
    const detail = e instanceof Error ? e.message : String(e);
    console.error("loans import failed", e);
    return NextResponse.json({ error: `הייבוא נכשל בשרת: ${detail.slice(0, 300)}` }, { status: 500 });
  }
}

async function handle(req: NextRequest) {
  const { session, workspaceId, error } = await requireWorkspace();
  if (error) return error;

  const body = await req.json().catch(() => null);
  const entries = (body as { entries?: unknown } | null)?.entries;
  if (!Array.isArray(entries) || entries.length === 0) {
    return NextResponse.json({ error: "לא נשלחו הלוואות לייבוא" }, { status: 400 });
  }
  if (entries.length > MAX_ENTRIES) {
    return NextResponse.json({ error: `אפשר לייבא עד ${MAX_ENTRIES} הלוואות בפעם אחת` }, { status: 400 });
  }

  const valid: LoanEntry[] = [];
  let invalid = 0;
  for (const raw of entries) {
    const e = raw as Partial<LoanEntry>;
    const title = String(e.title ?? "").trim().slice(0, 200);
    const amount = Number(e.amount);
    const monthlyPayment = Number(e.monthlyPayment);
    const rate = e.interestRate == null || e.interestRate === ("" as unknown) ? null : Number(e.interestRate);
    const startDate = String(e.startDate ?? "");
    const endDate = String(e.endDate ?? "");
    if (
      !title ||
      !(amount > 0) ||
      !(monthlyPayment > 0) ||
      !DATE_RE.test(startDate) ||
      !DATE_RE.test(endDate) ||
      countPayments(startDate, endDate) == null ||
      (rate != null && !Number.isFinite(rate))
    ) {
      invalid++;
      continue;
    }
    valid.push({
      title,
      lender: typeof e.lender === "string" ? e.lender.trim().slice(0, 100) : undefined,
      amount,
      monthlyPayment,
      interestRate: rate,
      startDate,
      endDate,
    });
  }
  if (valid.length === 0) {
    return NextResponse.json({ error: "אף הלוואה לא עברה בדיקה (חסר שם, סכום, תשלום חודשי או תאריכים)" }, { status: 400 });
  }

  await connectToDatabase();
  await SubCategory.updateOne(
    { workspaceId, category: "פיננסים", name: LOAN_SUBCATEGORY },
    { $setOnInsert: { workspaceId, category: "פיננסים", name: LOAN_SUBCATEGORY } },
    { upsert: true }
  );

  // כפילות = הלוואה קיימת באותו שם ובאותו סכום מקורי (למשל אם אותו קובץ הועלה פעמיים)
  const existing = await DocumentModel.find({ workspaceId, category: "פיננסים", subcategory: LOAN_SUBCATEGORY })
    .select("title amount")
    .lean();
  const seen = new Set(existing.map((d) => `${d.title}\u0000${d.amount ?? 0}`));

  const now = new Date();
  const toCreate: Record<string, unknown>[] = [];
  let skipped = 0;
  for (const l of valid) {
    const key = `${l.title}\u0000${l.amount}`;
    if (seen.has(key)) {
      skipped++;
      continue;
    }
    seen.add(key);
    toCreate.push({
      workspaceId,
      title: l.title,
      category: "פיננסים",
      subcategory: LOAN_SUBCATEGORY,
      amount: l.amount,
      platformName: l.lender || undefined,
      isLiability: true,
      loanStartDate: l.startDate,
      loanEndDate: l.endDate,
      loanMonthlyPayment: l.monthlyPayment,
      ...(l.interestRate != null ? { loanInterestRate: l.interestRate } : {}),
      notes: "יובא מקובץ הלוואות",
      isMonthlyPayment: false,
      customFields: [],
      attachments: [],
      amountHistory: [{ amount: l.amount, at: now }],
      uploadedBy: session!.user.id,
    });
  }
  if (toCreate.length) await DocumentModel.insertMany(toCreate);

  return NextResponse.json({ created: toCreate.length, skipped, invalid });
}
