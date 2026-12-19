import assert from 'node:assert/strict'
import test from 'node:test'
import {
  explainRiskFactors,
  getThresholdSummary,
  predictAbsenceProbability,
} from '../src/services/attendance-risk.js'

test('local inference evaluates exported tiny MLP weights', () => {
  const model = {
    input_features: ['recent_attendance_rate', 'consecutive_absences', 'session_start_hour'],
    model: {
      architecture: 'tiny_mlp',
      input_weights: [[1, 0, 0], [0, 1, 0]],
      hidden_biases: [0, 0],
      output_weights: [1, -1],
      output_bias: 0,
    },
  }
  const score = predictAbsenceProbability(model, {
    recent_attendance_rate: 0.4,
    consecutive_absences: 0.8,
    session_start_hour: 0.5,
  })

  assert.ok(score > 0 && score < 1)
})

test('local inference evaluates exported logistic weights and rejects missing features', () => {
  const model = {
    input_features: ['recent_attendance_rate'],
    model: { architecture: 'logistic_regression', weights: [-2], bias: 0.5 },
  }

  assert.ok(predictAbsenceProbability(model, { recent_attendance_rate: 0.1 }) > 0.5)
  assert.throws(() => predictAbsenceProbability(model, {}), /invalides/)
})

test('threshold calibration and teacher explanation use model artifacts', () => {
  const document = {
    validation_thresholds: [{ threshold: 0.6, absences_detected: 4, false_alerts: 2 }],
    feature_importance: [
      { feature: 'consecutive_absences' },
      { feature: 'recent_attendance_rate' },
    ],
  }
  const student = {
    descripteurs: {
      taux_presence_recent: { valeur: 40 },
      absences_consecutives: { valeur: 2 },
      creneau_horaire: { valeur: { heure_debut: '2026-12-19T08:00:00Z' } },
    },
  }

  assert.equal(getThresholdSummary(document, 0.6).false_alerts, 2)
  assert.match(explainRiskFactors(student, document), /2 absence\(s\) consécutive\(s\)/)
})
