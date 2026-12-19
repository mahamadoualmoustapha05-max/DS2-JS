import { createRouter, createWebHistory } from 'vue-router'
import { isAuthenticated, getCurrentUser } from '../services/pocketbase'
import LoginView from '../views/LoginView.vue'
import StudentView from '../views/StudentView.vue'
import TeacherView from '../views/TeacherView.vue'
import AdminView from '../views/AdminView.vue'
import ProfileView from '../views/ProfileView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', name: 'login', component: LoginView, meta: { public: true } },
    { path: '/', redirect: '/login' },
    { path: '/etudiant', name: 'student', component: StudentView, meta: { roles: ['etudiant'] } },
    { path: '/pointage', name: 'check-in', component: () => import('../views/CheckInView.vue'), meta: { roles: ['etudiant'] } },
    { path: '/enseignant', name: 'teacher', component: TeacherView, meta: { roles: ['enseignant'] } },
    { path: '/administrateur', name: 'admin', component: AdminView, meta: { roles: ['administrateur'] } },
    { path: '/profil', name: 'profile', component: ProfileView, meta: { roles: ['etudiant', 'enseignant', 'administrateur'] } },
  ],
})

router.beforeEach((to) => {
  if (to.meta.public) {
    if (isAuthenticated() && to.path === '/login') {
      return defaultRoute()
    }
    return true
  }

  if (!isAuthenticated()) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }

  const user = getCurrentUser()
  if (user?.must_change_password && to.name !== 'profile') {
    return { name: 'profile', query: { redirect: to.fullPath } }
  }

  const role = user?.role
  if (to.meta.roles && !to.meta.roles.includes(role)) {
    return defaultRoute()
  }

  return true
})

function defaultRoute() {
  const role = getCurrentUser()?.role
  if (role === 'administrateur') return { name: 'admin' }
  if (role === 'enseignant') return { name: 'teacher' }
  if (role === 'etudiant') return { name: 'student' }
  return { name: 'login' }
}

export default router
