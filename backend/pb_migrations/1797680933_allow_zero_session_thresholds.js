/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const seances = app.findCollectionByNameOrId("seances")
  seances.fields.getByName("delai_grace").required = false
  seances.fields.getByName("seuil_retard").required = false
  app.save(seances)
}, (app) => {
  const seances = app.findCollectionByNameOrId("seances")
  seances.fields.getByName("delai_grace").required = true
  seances.fields.getByName("seuil_retard").required = true
  app.save(seances)
})
