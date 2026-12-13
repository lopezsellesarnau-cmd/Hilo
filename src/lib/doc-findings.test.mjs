// Run: node --test src/lib/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findIn, suggestions } from './doc-findings.ts';

test('finds conditions in Spanish, English and Dutch reports', () => {
  assert.deepEqual(findIn('Antecedentes: Diabetes mellitus tipo 2. Hipertensión arterial.').conditions, ['diabetes', 'hypertension']);
  assert.deepEqual(findIn('History of atrial fibrillation and COPD.').conditions, ['afib', 'copd']);
  assert.deepEqual(findIn('Bekend met hartfalen en artrose.').conditions, ['heart-failure', 'osteoarthritis']);
});

test('a negated condition is not a finding', () => {
  assert.deepEqual(findIn('Paciente sin diabetes. No hipertensión.').conditions, []);
  assert.deepEqual(findIn('Patient denies asthma.').conditions, []);
  assert.deepEqual(findIn('Geen diabetes bekend.').conditions, []);
});

test('an allergen only counts right after an allergy word', () => {
  assert.deepEqual(findIn('Alergia a penicilina y a la aspirina.').allergies, ['penicillin', 'aspirin']);
  assert.deepEqual(findIn('Allergic to ibuprofen.').allergies, ['nsaid']);
  // a pill they take is not an allergy
  assert.deepEqual(findIn('Tratamiento: ibuprofeno 600 mg cada 8 horas. Alergias: ninguna.').allergies, []);
  assert.deepEqual(findIn('No alergias conocidas. Amoxicilina 500 mg.').allergies, []);
});

test('suggestions skip what the profile has and what the family said No to, allergies first', () => {
  const docs = [{ id: 'd1', title: 'Informe · Cardiología', text: 'Diabetes tipo 2, fibrilación auricular. Alergia a la penicilina.' }];
  const found = suggestions(docs, { conditions: ['diabetes'], allergies: [], dismissed: ['condition:afib'] }, 'es');
  assert.deepEqual(
    found.map((f) => [f.key, f.label, f.docTitle]),
    [['allergy:penicillin', 'Penicilina', 'Informe · Cardiología']],
  );
});
