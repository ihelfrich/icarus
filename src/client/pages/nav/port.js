import { useState, useEffect } from 'react'
import { useRouter } from 'next/router'
import animateTableEffect from 'lib/animate-table-effect'
import { useSocket, sendEvent } from 'lib/socket'
import { NavPanelNavItems } from 'lib/navigation-items'
import Layout from 'components/layout'
import Panel from 'components/panel'
import NavigationNearestPortPanel from 'components/panels/nav/navigation-nearest-port-panel'

export default function NavPortPage () {
  const router = useRouter()
  const { query } = router
  const { connected, active, ready } = useSocket()
  const [componentReady, setComponentReady] = useState(false)
  const [origin, setOrigin] = useState()
  const [selection, setSelection] = useState({ service: 'refuel', pad: 2 })
  const [data, setData] = useState()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState()

  useEffect(animateTableEffect, [data])

  const load = async (opt) => {
    setLoading(true)
    setError(null)
    const result = await sendEvent('getNearestPort', opt)
    setLoading(false)
    if (result?.error === 'POSITION_UNKNOWN') {
      setError('Current position unknown. Enter the game to record your location.')
    } else if (result?.error) {
      setError('Port search failed. The community data source may be unavailable or rate-limited; try again shortly.')
    } else {
      setOrigin(result?.origin)
      setData(result)
    }
  }

  useEffect(async () => {
    if (!connected || !router.isReady) return
    await load(selection)
    setComponentReady(true)
  }, [connected, ready, router.isReady])

  const changeSelection = async (opt) => {
    setSelection(opt)
    await load(opt)
  }

  return (
    <Layout connected={connected} active={active} ready={ready} loader={!componentReady}>
      <Panel layout='full-width' navigation={NavPanelNavItems('Port', query)}>
        <NavigationNearestPortPanel origin={origin} selection={selection} setSelection={changeSelection} data={data} loading={loading} error={error} />
      </Panel>
    </Layout>
  )
}
