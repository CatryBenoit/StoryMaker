import { DialogHost } from './components/Dialogs'
import { ProjectsHome } from './components/ProjectsHome'
import { Workspace } from './components/Workspace'
import { useWorkspace } from './state'

export function App() {
  const { project } = useWorkspace()
  return (
    <>
      {project ? <Workspace /> : <ProjectsHome />}
      <DialogHost />
    </>
  )
}
