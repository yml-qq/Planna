import { createRouter, createWebHashHistory, type RouteRecordRaw } from 'vue-router'
import { MODULE_IDS, normalizeModule, type ModuleId } from './navigation'

const pages: Record<ModuleId, () => Promise<unknown>> = {
  tasks: () => import('../features/tasks/TaskPage.vue'),
  calendar: () => import('../features/calendar/CalendarPage.vue'),
  habits: () => import('../features/habits/HabitsPage.vue'),
  focus: () => import('../features/focus/FocusPage.vue'),
  notes: () => import('../features/notes/NotesPage.vue'),
  settings: () => import('../features/settings/SettingsPage.vue')
}

function initialModule(): ModuleId {
  // Always land on 任务清单 when the app opens.
  return 'tasks'
}

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: () => `/${initialModule()}` },
    {
      path: '/auth',
      name: 'auth',
      component: () => import('../features/auth/AuthPage.vue')
    },
    ...MODULE_IDS.map(
      (id): RouteRecordRaw => ({
        path: `/${id}`,
        name: id,
        component: pages[id]
      })
    ),
    {
      path: '/:module(.*)',
      redirect: (to) => `/${normalizeModule(String(to.params.module ?? ''))}`
    }
  ]
})
