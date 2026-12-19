function sigmoid(value) {
  return value >= 0
    ? 1 / (1 + Math.exp(-value))
    : Math.exp(value) / (1 + Math.exp(value))
}

export function predictAbsenceProbability(modelDocument, features) {
  const model = modelDocument?.model
  const values = modelDocument?.input_features?.map((name) => Number(features[name]))
  if (!model || !values || values.some((value) => !Number.isFinite(value))) {
    throw new Error('Données ou paramètres du modèle IA invalides.')
  }

  if (model.architecture === 'logistic_regression') {
    if (model.weights.length !== values.length) {
      throw new Error('Le modèle IA ne correspond pas aux descripteurs disponibles.')
    }
    return sigmoid(model.weights.reduce(
      (total, weight, index) => total + weight * values[index],
      model.bias,
    ))
  }

  if (model.architecture === 'tiny_mlp') {
    if (model.input_weights.some((weights) => weights.length !== values.length)) {
      throw new Error('Le modèle IA ne correspond pas aux descripteurs disponibles.')
    }
    const hidden = model.input_weights.map((weights, index) => Math.tanh(
      weights.reduce((total, weight, featureIndex) => total + weight * values[featureIndex], 0)
      + model.hidden_biases[index],
    ))
    const output = model.output_weights.reduce(
      (total, weight, index) => total + weight * hidden[index],
      model.output_bias,
    )
    return sigmoid(output)
  }

  throw new Error(`Architecture IA non prise en charge : ${model.architecture}`)
}

export function getThresholdSummary(modelDocument, threshold) {
  return modelDocument?.validation_thresholds?.find(
    (item) => Math.abs(item.threshold - threshold) < 0.001,
  ) || null
}

export function explainRiskFactors(student, modelDocument) {
  const descriptors = student.descripteurs
  const names = {
    recent_attendance_rate: `taux récent de présence à ${descriptors.taux_presence_recent.valeur} %`,
    consecutive_absences: `${descriptors.absences_consecutives.valeur} absence(s) consécutive(s)`,
    session_start_hour: `créneau prévu ${new Date(descriptors.creneau_horaire.valeur.heure_debut).toISOString().slice(11, 16)} UTC`,
  }
  const factors = (modelDocument.feature_importance || [])
    .slice(0, 2)
    .map((item) => names[item.feature])
    .filter(Boolean)

  return factors.length
    ? `Signaux les plus pondérés par le modèle : ${factors.join(' et ')}. Ce sont des associations synthétiques, pas une explication causale.`
    : 'Les facteurs disponibles ne permettent pas d’expliquer ce score.'
}
