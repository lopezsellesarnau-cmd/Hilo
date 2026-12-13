/**
 * What a grandparent's documents say that their health profile doesn't have yet (1.4, vault Senior-App/20):
 * conditions and allergies, found with word lists on the phone (Spanish, Catalan, English, Dutch). No AI, no network.
 * Hilo finds; it never interprets: the family decides with Add or No. No imports, so it runs under node --test.
 */

/** Lowercase, no accents, single spaces (the same as doc-read's) */
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ\s/.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export type FindLang = 'es' | 'en' | 'nl';
export type FindingKind = 'condition' | 'allergy';
export type Finding = { key: string; kind: FindingKind; label: string; docId: string; docTitle: string };
type Item = { id: string; label: Record<FindLang, string>; words: string[] };

const CONDITIONS: Item[] = [
  { id: 'diabetes', label: { es: 'Diabetes', en: 'Diabetes', nl: 'Diabetes' }, words: ['diabetes', 'diabetic', 'diabetica', 'diabetico', 'dm2', 'dm tipo 2', 'suikerziekte'] },
  { id: 'hypertension', label: { es: 'Tensión alta', en: 'High blood pressure', nl: 'Hoge bloeddruk' }, words: ['hipertension', 'hipertensio', 'hta', 'hypertension', 'high blood pressure', 'hypertensie', 'hoge bloeddruk'] },
  { id: 'cholesterol', label: { es: 'Colesterol alto', en: 'High cholesterol', nl: 'Hoog cholesterol' }, words: ['hipercolesterolemia', 'dislipemia', 'dislipidemia', 'colesterol alto', 'hypercholesterolemia', 'high cholesterol', 'dyslipidemia', 'hypercholesterolemie', 'hoog cholesterol'] },
  { id: 'heart-failure', label: { es: 'Insuficiencia cardiaca', en: 'Heart failure', nl: 'Hartfalen' }, words: ['insuficiencia cardiaca', 'insuficiencia cardíaca', 'heart failure', 'cardiac failure', 'hartfalen', 'hartinsufficientie'] },
  { id: 'afib', label: { es: 'Fibrilación auricular', en: 'Atrial fibrillation', nl: 'Boezemfibrilleren' }, words: ['fibrilacion auricular', 'fibril·lacio auricular', 'atrial fibrillation', 'boezemfibrilleren', 'atriumfibrilleren'] },
  { id: 'heart-disease', label: { es: 'Cardiopatía isquémica', en: 'Coronary heart disease', nl: 'Coronaire hartziekte' }, words: ['cardiopatia isquemica', 'infarto de miocardio', 'coronary heart disease', 'myocardial infarction', 'hartinfarct', 'coronaire hartziekte'] },
  { id: 'stroke', label: { es: 'Ictus', en: 'Stroke', nl: 'Beroerte' }, words: ['ictus', 'accidente cerebrovascular', 'stroke', 'beroerte', 'herseninfarct'] },
  { id: 'copd', label: { es: 'EPOC', en: 'COPD', nl: 'COPD' }, words: ['epoc', 'mpoc', 'copd', 'enfermedad pulmonar obstructiva', 'chronic obstructive'] },
  { id: 'asthma', label: { es: 'Asma', en: 'Asthma', nl: 'Astma' }, words: ['asma', 'asthma', 'astma'] },
  { id: 'kidney', label: { es: 'Insuficiencia renal', en: 'Kidney disease', nl: 'Nierinsufficiëntie' }, words: ['insuficiencia renal', 'enfermedad renal cronica', 'chronic kidney disease', 'renal failure', 'nierinsufficientie', 'nierfalen'] },
  { id: 'hypothyroidism', label: { es: 'Hipotiroidismo', en: 'Hypothyroidism', nl: 'Traag werkende schildklier' }, words: ['hipotiroidismo', 'hypothyroidism', 'hypothyreoidie', 'traag werkende schildklier'] },
  { id: 'osteoarthritis', label: { es: 'Artrosis', en: 'Osteoarthritis', nl: 'Artrose' }, words: ['artrosis', 'osteoartritis', 'osteoarthritis', 'artrose'] },
  { id: 'osteoporosis', label: { es: 'Osteoporosis', en: 'Osteoporosis', nl: 'Osteoporose' }, words: ['osteoporosis', 'osteoporose'] },
  { id: 'parkinson', label: { es: 'Parkinson', en: "Parkinson's", nl: 'Parkinson' }, words: ['parkinson'] },
  { id: 'dementia', label: { es: 'Demencia', en: 'Dementia', nl: 'Dementie' }, words: ['demencia', 'alzheimer', 'dementia', 'dementie', 'deterioro cognitivo'] },
  { id: 'depression', label: { es: 'Depresión', en: 'Depression', nl: 'Depressie' }, words: ['depresion', 'sindrome depresivo', 'depression', 'depressie'] },
  { id: 'glaucoma', label: { es: 'Glaucoma', en: 'Glaucoma', nl: 'Glaucoom' }, words: ['glaucoma', 'glaucoom'] },
  { id: 'cataract', label: { es: 'Cataratas', en: 'Cataracts', nl: 'Staar' }, words: ['catarata', 'cataract', 'staar'] },
  { id: 'anemia', label: { es: 'Anemia', en: 'Anaemia', nl: 'Bloedarmoede' }, words: ['anemia', 'anaemia', 'bloedarmoede', 'anemie'] },
  { id: 'sleep-apnea', label: { es: 'Apnea del sueño', en: 'Sleep apnoea', nl: 'Slaapapneu' }, words: ['apnea del sueno', 'sahs', 'sleep apnea', 'sleep apnoea', 'slaapapneu', 'osas'] },
  { id: 'gout', label: { es: 'Gota', en: 'Gout', nl: 'Jicht' }, words: ['hiperuricemia', 'gout', 'jicht'] },
];

const ALLERGENS: Item[] = [
  { id: 'penicillin', label: { es: 'Penicilina', en: 'Penicillin', nl: 'Penicilline' }, words: ['penicilin', 'penicillin', 'amoxicilin', 'amoxicillin', 'betalactam', 'beta-lactam'] },
  { id: 'aspirin', label: { es: 'Aspirina', en: 'Aspirin', nl: 'Aspirine' }, words: ['aspirina', 'aspirin', 'acido acetilsalicilico', 'acetylsalicyl'] },
  { id: 'nsaid', label: { es: 'Antiinflamatorios (AINE)', en: 'Anti-inflammatories (NSAIDs)', nl: 'Ontstekingsremmers (NSAID)' }, words: ['aine', 'aines', 'nsaid', 'ibuprofen', 'naproxen', 'diclofenac'] },
  { id: 'metamizole', label: { es: 'Metamizol (Nolotil)', en: 'Metamizole', nl: 'Metamizol' }, words: ['metamizol', 'nolotil', 'metamizole'] },
  { id: 'sulfa', label: { es: 'Sulfamidas', en: 'Sulfa drugs', nl: 'Sulfonamiden' }, words: ['sulfamida', 'sulfonamid', 'sulfa', 'cotrimoxazol', 'co-trimoxazole'] },
  { id: 'codeine', label: { es: 'Codeína', en: 'Codeine', nl: 'Codeïne' }, words: ['codeina', 'codeine'] },
  { id: 'iodine', label: { es: 'Yodo / contraste', en: 'Iodine / contrast', nl: 'Jodium / contrast' }, words: ['yodo', 'contraste yodado', 'iodine', 'iodinated contrast', 'jodium', 'contrastmiddel'] },
  { id: 'latex', label: { es: 'Látex', en: 'Latex', nl: 'Latex' }, words: ['latex'] },
];

// "no diabetes", "sin alergias", "denies", "geen": a word like these just before a finding cancels it
const NEGATIONS = ['no', 'sin', 'niega', 'descarta', 'descartada', 'descartado', 'negativo para', 'without', 'denies', 'no history of', 'negative for', 'geen', 'zonder', 'niet'];
const NO_ALLERGIES = ['no alergias conocidas', 'sin alergias conocidas', 'no refiere alergias', 'nkda', 'no known allergies', 'no known drug allergies', 'geen bekende allergieen', 'geen allergieen'];
// allergens only count right after one of these (within ~60 letters): a pill they take is not an allergy
const ALLERGY_CUES = ['alergi', 'alergic', 'al·lergi', 'allerg', 'ram ', 'intoleran'];

/** Where a word starts in the text, every time */
function places(text: string, word: string) {
  const out: number[] = [];
  const re = new RegExp(`(^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'g');
  for (let m = re.exec(text); m; m = re.exec(text)) out.push(m.index + m[1].length);
  return out;
}
// a negation word that ends just before the finding (within ~24 letters): "sin diabetes", "no hay diabetes"
const negated = (text: string, at: number) => {
  const before = text.slice(Math.max(0, at - 24), at);
  return NEGATIONS.some((n) => new RegExp(`(^|[^a-z0-9])${n}([^a-z0-9]|$)`).test(before));
};

/** What one document's text mentions: condition ids and allergen ids */
export function findIn(raw: string): { conditions: string[]; allergies: string[] } {
  const text = norm(raw).slice(0, 20000);
  const conditions = CONDITIONS.filter((c) => c.words.some((w) => places(text, norm(w)).some((at) => !negated(text, at)))).map((c) => c.id);
  const noAllergies = NO_ALLERGIES.some((w) => text.includes(w));
  const cues = noAllergies ? [] : ALLERGY_CUES.flatMap((c) => places(text, c));
  const allergies = ALLERGENS.filter((a) => a.words.some((w) => places(text, norm(w)).some((at) => cues.some((c) => at > c && at - c < 60)))).map((a) => a.id);
  return { conditions, allergies };
}

/**
 * Suggestions for the profile: what the documents mention, minus what the profile already has (by name, any case)
 * and what the family said No to (`dismissed` keys like "condition:diabetes"). One per thing, from its newest document.
 */
export function suggestions(
  docs: { id: string; title: string; text?: string }[],
  profile: { conditions: string[]; allergies: string[]; dismissed?: string[] },
  lang: FindLang,
): Finding[] {
  const have = new Set([...profile.conditions, ...profile.allergies].map(norm));
  const no = new Set(profile.dismissed ?? []);
  const out = new Map<string, Finding>();
  for (const d of docs) {
    if (!d.text) continue;
    const f = findIn(d.text);
    const add = (kind: FindingKind, item: Item) => {
      const key = `${kind}:${item.id}`;
      const label = item.label[lang];
      if (out.has(key) || no.has(key) || have.has(norm(label))) return;
      out.set(key, { key, kind, label, docId: d.id, docTitle: d.title });
    };
    f.allergies.forEach((id) => add('allergy', ALLERGENS.find((a) => a.id === id)!));
    f.conditions.forEach((id) => add('condition', CONDITIONS.find((c) => c.id === id)!));
  }
  // allergies first: they matter most to a doctor
  return [...out.values()].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'allergy' ? -1 : 1));
}
