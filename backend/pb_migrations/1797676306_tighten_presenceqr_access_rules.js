/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const users = app.findCollectionByNameOrId("users")
  users.listRule = '@request.auth.id != "" && (@request.auth.role = "administrateur" || id = @request.auth.id)'
  users.viewRule = '@request.auth.id != "" && (@request.auth.role = "administrateur" || id = @request.auth.id)'
  users.createRule = null
  users.updateRule = '@request.auth.role = "administrateur" || id = @request.auth.id'
  users.deleteRule = '@request.auth.role = "administrateur"'
  app.save(users)

  const groupes = app.findCollectionByNameOrId("groupes")
  groupes.listRule = '@request.auth.id != ""'
  groupes.viewRule = '@request.auth.id != ""'
  groupes.createRule = '@request.auth.role = "administrateur"'
  groupes.updateRule = '@request.auth.role = "administrateur"'
  groupes.deleteRule = '@request.auth.role = "administrateur"'
  app.save(groupes)

  const modules = app.findCollectionByNameOrId("modules")
  modules.listRule = '@request.auth.id != ""'
  modules.viewRule = '@request.auth.id != ""'
  modules.createRule = '@request.auth.role = "administrateur"'
  modules.updateRule = '@request.auth.role = "administrateur"'
  modules.deleteRule = '@request.auth.role = "administrateur"'
  app.save(modules)

  const seances = app.findCollectionByNameOrId("seances")
  seances.listRule = '@request.auth.id != "" && (@request.auth.role = "administrateur" || enseignant = @request.auth.id || groupe = @request.auth.groupe)'
  seances.viewRule = '@request.auth.id != "" && (@request.auth.role = "administrateur" || enseignant = @request.auth.id || groupe = @request.auth.groupe)'
  seances.createRule = '@request.auth.role = "enseignant" && module.enseignants ?= @request.auth.id'
  seances.updateRule = '@request.auth.role = "administrateur" || enseignant = @request.auth.id'
  seances.deleteRule = '@request.auth.role = "administrateur"'
  app.save(seances)

  const presences = app.findCollectionByNameOrId("presences")
  presences.listRule = '@request.auth.id != "" && (@request.auth.role = "administrateur" || seance.enseignant = @request.auth.id || (etudiant = @request.auth.id && @request.auth.role = "etudiant"))'
  presences.viewRule = '@request.auth.id != "" && (@request.auth.role = "administrateur" || seance.enseignant = @request.auth.id || (etudiant = @request.auth.id && @request.auth.role = "etudiant"))'
  presences.createRule = '@request.auth.id != "" && @request.auth.role = "etudiant" && etudiant = @request.auth.id'
  presences.updateRule = '@request.auth.role = "administrateur" || seance.enseignant = @request.auth.id'
  presences.deleteRule = '@request.auth.role = "administrateur" || seance.enseignant = @request.auth.id'
  app.save(presences)

  const justifications = app.findCollectionByNameOrId("justifications")
  justifications.listRule = '@request.auth.id != "" && (@request.auth.role = "administrateur" || etudiant = @request.auth.id || seance.enseignant = @request.auth.id)'
  justifications.viewRule = '@request.auth.id != "" && (@request.auth.role = "administrateur" || etudiant = @request.auth.id || seance.enseignant = @request.auth.id)'
  justifications.createRule = '@request.auth.role = "etudiant" && etudiant = @request.auth.id'
  justifications.updateRule = '@request.auth.role = "administrateur" || seance.enseignant = @request.auth.id'
  justifications.deleteRule = '@request.auth.role = "administrateur"'
  app.save(justifications)

  const auditLogs = app.findCollectionByNameOrId("audit_logs")
  auditLogs.listRule = '@request.auth.role = "administrateur"'
  auditLogs.viewRule = '@request.auth.role = "administrateur"'
  auditLogs.createRule = null
  auditLogs.updateRule = null
  auditLogs.deleteRule = null
  app.save(auditLogs)
}, (app) => {
  // Access rules are preserved in the initial migration; no destructive rollback is needed.
})
