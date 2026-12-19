/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const presences = app.findCollectionByNameOrId("presences")
  presences.fields.getByName("ajout_manuel").required = false
  app.save(presences)
}, (app) => {
  const presences = app.findCollectionByNameOrId("presences")
  presences.fields.getByName("ajout_manuel").required = true
  app.save(presences)
})
