/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const groupe = new Collection({
    type: "base",
    name: "groupes",
    listRule: '@request.auth.id != ""',
    viewRule: '@request.auth.id != ""',
    createRule: '@request.auth.role = "administrateur"',
    updateRule: '@request.auth.role = "administrateur"',
    deleteRule: '@request.auth.role = "administrateur"',
    fields: [
      { name: "nom", type: "text", required: true, max: 100 },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_groupes_nom ON groupes (nom)"],
  })
  app.save(groupe)

  const users = app.findCollectionByNameOrId("users")
  users.listRule = '@request.auth.role = "administrateur" || id = @request.auth.id'
  users.viewRule = '@request.auth.role = "administrateur" || id = @request.auth.id'
  users.createRule = null
  users.updateRule = '@request.auth.role = "administrateur" || id = @request.auth.id'
  users.deleteRule = '@request.auth.role = "administrateur"'
  users.fields.add(new SelectField({
    name: "role",
    required: true,
    maxSelect: 1,
    values: ["etudiant", "enseignant", "administrateur"],
  }))
  users.fields.add(new RelationField({
    name: "groupe",
    required: false,
    maxSelect: 1,
    collectionId: groupe.id,
  }))
  users.fields.add(new BoolField({ name: "actif", required: true }))
  users.fields.add(new BoolField({ name: "must_change_password", required: true }))
  app.save(users)

  const modules = new Collection({
    type: "base",
    name: "modules",
    listRule: '@request.auth.id != ""',
    viewRule: '@request.auth.id != ""',
    createRule: '@request.auth.role = "administrateur"',
    updateRule: '@request.auth.role = "administrateur"',
    deleteRule: '@request.auth.role = "administrateur"',
    fields: [
      { name: "nom", type: "text", required: true, max: 150 },
      { name: "code", type: "text", required: true, max: 50 },
      {
        name: "enseignants",
        type: "relation",
        required: false,
        maxSelect: 100,
        collectionId: users.id,
      },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_modules_code ON modules (code)"],
  })
  app.save(modules)

  const seances = new Collection({
    type: "base",
    name: "seances",
    listRule: '@request.auth.role = "administrateur" || enseignant = @request.auth.id || groupe = @request.auth.groupe',
    viewRule: '@request.auth.role = "administrateur" || enseignant = @request.auth.id || groupe = @request.auth.groupe',
    createRule: '@request.auth.role = "enseignant" && module.enseignants ?= @request.auth.id',
    updateRule: '@request.auth.role = "administrateur" || enseignant = @request.auth.id',
    deleteRule: '@request.auth.role = "administrateur"',
    fields: [
      { name: "module", type: "relation", required: true, maxSelect: 1, collectionId: modules.id },
      { name: "groupe", type: "relation", required: true, maxSelect: 1, collectionId: groupe.id },
      { name: "enseignant", type: "relation", required: true, maxSelect: 1, collectionId: users.id },
      { name: "date", type: "date", required: true },
      { name: "heure_debut", type: "date", required: true },
      { name: "heure_fin", type: "date", required: true },
      { name: "delai_grace", type: "number", required: true, min: 0 },
      { name: "seuil_retard", type: "number", required: true, min: 0 },
      {
        name: "statut",
        type: "select",
        required: true,
        maxSelect: 1,
        values: ["brouillon", "ouverte", "cloturee"],
      },
      { name: "code_court", type: "text", required: true, max: 12 },
      { name: "qr_token", type: "text", required: false, max: 255 },
      { name: "qr_expires_at", type: "date", required: false },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_seances_code_court ON seances (code_court)"],
  })
  app.save(seances)

  const presences = new Collection({
    type: "base",
    name: "presences",
    listRule: '@request.auth.role = "administrateur" || seance.enseignant = @request.auth.id || (etudiant = @request.auth.id && @request.auth.role = "etudiant")',
    viewRule: '@request.auth.role = "administrateur" || seance.enseignant = @request.auth.id || (etudiant = @request.auth.id && @request.auth.role = "etudiant")',
    createRule: '@request.auth.role = "etudiant" && etudiant = @request.auth.id',
    updateRule: '@request.auth.role = "administrateur" || seance.enseignant = @request.auth.id',
    deleteRule: '@request.auth.role = "administrateur" || seance.enseignant = @request.auth.id',
    fields: [
      { name: "seance", type: "relation", required: true, maxSelect: 1, collectionId: seances.id },
      { name: "etudiant", type: "relation", required: true, maxSelect: 1, collectionId: users.id },
      { name: "heure_serveur", type: "date", required: true },
      {
        name: "statut",
        type: "select",
        required: true,
        maxSelect: 1,
        values: ["present", "retard"],
      },
      { name: "ajout_manuel", type: "bool", required: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_presences_seance_etudiant ON presences (seance, etudiant)"],
  })
  app.save(presences)

  const justifications = new Collection({
    type: "base",
    name: "justifications",
    listRule: '@request.auth.role = "administrateur" || etudiant = @request.auth.id || seance.enseignant = @request.auth.id',
    viewRule: '@request.auth.role = "administrateur" || etudiant = @request.auth.id || seance.enseignant = @request.auth.id',
    createRule: '@request.auth.role = "etudiant" && etudiant = @request.auth.id',
    updateRule: '@request.auth.role = "administrateur" || seance.enseignant = @request.auth.id',
    deleteRule: '@request.auth.role = "administrateur"',
    fields: [
      { name: "seance", type: "relation", required: true, maxSelect: 1, collectionId: seances.id },
      { name: "etudiant", type: "relation", required: true, maxSelect: 1, collectionId: users.id },
      { name: "motif", type: "text", required: true, max: 2000 },
      {
        name: "statut",
        type: "select",
        required: true,
        maxSelect: 1,
        values: ["en_attente", "accepte", "refuse"],
      },
      { name: "commentaire", type: "text", required: false, max: 2000 },
    ],
  })
  app.save(justifications)

  const auditLogs = new Collection({
    type: "base",
    name: "audit_logs",
    listRule: '@request.auth.role = "administrateur"',
    viewRule: '@request.auth.role = "administrateur"',
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { name: "auteur", type: "relation", required: true, maxSelect: 1, collectionId: users.id },
      { name: "action", type: "text", required: true, max: 100 },
      { name: "cible", type: "text", required: true, max: 255 },
      { name: "avant", type: "json", required: false },
      { name: "apres", type: "json", required: false },
      { name: "heure_serveur", type: "autodate", required: true, onCreate: true, onUpdate: false },
    ],
  })
  app.save(auditLogs)
}, (app) => {
  for (const name of ["audit_logs", "justifications", "presences", "seances", "modules", "groupes"]) {
    const collection = app.findCollectionByNameOrId(name)
    app.delete(collection)
  }
})
