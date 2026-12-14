import { useRouter } from 'next/router'
import { useSocket } from 'lib/socket'
import { NavPanelNavItems } from 'lib/navigation-items'
import Layout from 'components/layout'
import Panel from 'components/panel'

// The galaxy map (charted-star density, live traffic, lanes, best trades) inside the terminal's
// Navigation section. The map itself is the Stellar Atlas page, embedded in its terminal skin, so there
// is one map codebase behind both this tab and the touch panels.
export default function NavGalaxyPage () {
  const { query } = useRouter()
  const { connected, active, ready } = useSocket()

  return (
    <Layout connected={connected} active={active} ready={ready}>
      <Panel layout='full-width' navigation={NavPanelNavItems('Galaxy', query)}>
        <iframe className='navigation-panel__galaxy' title='Galaxy map' src='/atlas.html?embed=1' />
      </Panel>
    </Layout>
  )
}
