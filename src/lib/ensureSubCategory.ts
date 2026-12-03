import SubCategory from "@/lib/models/SubCategory";

// יוצר תת-קטגוריה ל-workspace אם אינה קיימת. במסד הפרודקשן נשאר אינדקס ישן וייחודי
// (category_1_name_1, בלי workspaceId) משלב שלפני ריבוי ה-workspaces, והוא גורם ל-E11000
// כשמוסיפים תת-קטגוריה שכבר קיימת ב-workspace אחר. במקרה כזה מוחקים אותו וחוזרים על הפעולה.
export async function ensureSubCategory(workspaceId: unknown, category: string, name: string) {
  const run = () =>
    SubCategory.updateOne(
      { workspaceId, category, name },
      { $setOnInsert: { workspaceId, category, name } },
      { upsert: true }
    );
  try {
    await run();
  } catch (e) {
    if ((e as { code?: number }).code !== 11000) throw e;
    await SubCategory.collection.dropIndex("category_1_name_1").catch(() => {});
    await run();
  }
}
