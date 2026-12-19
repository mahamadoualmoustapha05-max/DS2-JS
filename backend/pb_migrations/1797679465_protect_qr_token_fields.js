/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const seances = app.findCollectionByNameOrId("seances")
  seances.fields.getByName("code_court").hidden = true
  seances.fields.getByName("qr_token").hidden = true
  seances.fields.getByName("qr_expires_at").hidden = true
  app.save(seances)
}, (app) => {
  const seances = app.findCollectionByNameOrId("seances")
  seances.fields.getByName("code_court").hidden = false
  seances.fields.getByName("qr_token").hidden = false
  seances.fields.getByName("qr_expires_at").hidden = false
  app.save(seances)
})
