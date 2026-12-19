/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const presences = app.findCollectionByNameOrId("presences")
  presences.createRule = null
  presences.updateRule = null
  presences.deleteRule = null
  app.save(presences)

  const justifications = app.findCollectionByNameOrId("justifications")
  justifications.createRule = null
  justifications.updateRule = null
  justifications.deleteRule = null
  justifications.indexes = [
    ...justifications.indexes,
    "CREATE UNIQUE INDEX idx_justifications_seance_etudiant ON justifications (seance, etudiant)",
  ]
  app.save(justifications)
}, (app) => {
  const presences = app.findCollectionByNameOrId("presences")
  presences.createRule = null
  presences.updateRule = '@request.auth.role = "administrateur" || seance.enseignant = @request.auth.id'
  presences.deleteRule = '@request.auth.role = "administrateur" || seance.enseignant = @request.auth.id'
  app.save(presences)

  const justifications = app.findCollectionByNameOrId("justifications")
  justifications.createRule = '@request.auth.role = "etudiant" && etudiant = @request.auth.id'
  justifications.updateRule = '@request.auth.role = "administrateur" || seance.enseignant = @request.auth.id'
  justifications.deleteRule = '@request.auth.role = "administrateur"'
  justifications.indexes = justifications.indexes.filter((index) =>
    !index.includes("idx_justifications_seance_etudiant"),
  )
  app.save(justifications)
})
