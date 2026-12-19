/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const presences = app.findCollectionByNameOrId("presences")
  presences.createRule = null
  app.save(presences)
}, (app) => {
  const presences = app.findCollectionByNameOrId("presences")
  presences.createRule = '@request.auth.id != "" && @request.auth.role = "etudiant" && etudiant = @request.auth.id'
  app.save(presences)
})
