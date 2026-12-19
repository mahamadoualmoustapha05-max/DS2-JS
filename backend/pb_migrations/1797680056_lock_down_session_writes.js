/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const seances = app.findCollectionByNameOrId("seances")
  seances.createRule = null
  seances.updateRule = null
  app.save(seances)
}, (app) => {
  const seances = app.findCollectionByNameOrId("seances")
  seances.createRule = '@request.auth.role = "enseignant" && module.enseignants ?= @request.auth.id'
  seances.updateRule = '@request.auth.role = "administrateur" || enseignant = @request.auth.id'
  app.save(seances)
})
