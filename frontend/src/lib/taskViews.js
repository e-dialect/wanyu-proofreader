export const taskViews = [
  { id: 'active', label: '进行中' },
  { id: 'available', label: '待领取' },
  { id: 'problems', label: '问题与草稿' },
  { id: 'reviewed', label: '已提交' }
]

export function taskViewIndex(route) {
  if (route.name === 'MyProblems') return taskViews.findIndex(({ id }) => id === 'problems')
  if (route.name !== 'TaskHall') return -1
  return Math.max(
    0,
    taskViews.findIndex(({ id }) => id !== 'problems' && id === route.query.view)
  )
}

export function taskViewLocation(view, query) {
  const path = view === 'problems' ? '/tasks/problems' : '/tasks'
  return {
    path,
    query: { ...query, page: undefined, view: view === 'problems' ? undefined : view }
  }
}
