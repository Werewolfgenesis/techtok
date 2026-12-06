import { embeddingDocument, vectorLiteral } from "../lib/fill.ts";
import { embedText, hasModelKey } from "../lib/models.ts";
import { database } from "../lib/pool.ts";

if (!hasModelKey()) {
  console.error("GEMINI_API_KEY is unset.");
  process.exit(1);
}

const db = database();
const { rows } = await db.query<{
  id: string;
  principle: string;
  testedDecision: string;
  keyConditions: string[];
  wrongIntuition: string;
}>(`
  SELECT id, principle, tested_decision AS "testedDecision",
    key_conditions AS "keyConditions", wrong_intuition AS "wrongIntuition"
  FROM cards
  WHERE embedding IS NULL AND principle IS NOT NULL AND tested_decision IS NOT NULL
    AND wrong_intuition IS NOT NULL
  ORDER BY feed_position NULLS LAST, id
`);

for (const row of rows) {
  const vector = await embedText(embeddingDocument({
    principle: row.principle,
    testedDecision: row.testedDecision,
    keyConditions: row.keyConditions ?? [],
    wrongIntuition: row.wrongIntuition,
  }));
  await db.query(`UPDATE cards SET embedding = $2::vector WHERE id = $1`, [row.id, vectorLiteral(vector)]);
  console.log(`Embedded ${row.id}`);
}

console.log(`Embedded ${rows.length} cards.`);
await db.end();
