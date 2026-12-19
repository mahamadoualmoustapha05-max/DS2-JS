/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const users = app.findCollectionByNameOrId("users")
  users.fields.getByName("actif").required = false
  users.fields.getByName("must_change_password").required = false
  app.save(users)
}, (app) => {
  const users = app.findCollectionByNameOrId("users")
  users.fields.getByName("actif").required = true
  users.fields.getByName("must_change_password").required = true
  app.save(users)
})
