onRecordCreateRequest((e) => {
  if (e.hasSuperuserAuth()) {
    return e.next()
  }

  if (e.record.collection().name == "users") {
    throw new ForbiddenError("La creation libre de compte est interdite.")
  }

  e.next()
}, "users")

onRecordAuthRequest((e) => {
  if (e.record.collection().name == "users" && !e.record.getBool("actif")) {
    throw new ForbiddenError("Ce compte est desactive.")
  }
  e.next()
}, "users")

onRecordUpdateRequest((e) => {
  if (e.hasSuperuserAuth()) {
    return e.next()
  }

  const auth = e.auth
  if (!auth) {
    throw new ForbiddenError("Authentification requise.")
  }

  if (auth.get("role") != "administrateur") {
    const original = e.record.original()
    e.record.set("role", original.get("role"))
    e.record.set("groupe", original.get("groupe"))
    e.record.set("actif", original.getBool("actif"))
  }

  e.next()
}, "users")

onRecordCreateRequest((e) => {
  if (e.hasSuperuserAuth() || e.auth?.get("role") == "enseignant") {
    e.record.set("heure_serveur", new Date().toISOString())
    return e.next()
  }

  if (e.auth?.get("role") == "etudiant") {
    e.record.set("heure_serveur", new Date().toISOString())
  }

  e.next()
}, "presences")

onRecordUpdateRequest((e) => {
  if (e.hasSuperuserAuth()) {
    return e.next()
  }

  const auth = e.auth
  if (!auth || auth.get("role") == "etudiant") {
    throw new ForbiddenError("Une presence ne peut etre modifiee par un etudiant.")
  }

  e.record.set("heure_serveur", e.record.original().get("heure_serveur"))
  e.next()
}, "presences")
